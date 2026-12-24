package app.studyapp.blocker

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Base64
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.text.Collator
import java.util.Locale

class AppBlockerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private var screenOffReceiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("AppBlocker")

    // The screen went dark: the app shows its full-screen timer, ready for when the phone wakes.
    Events("onScreenOff", "onUpdateProgress")

    OnCreate {
      val ctx = appContext.reactContext ?: return@OnCreate
      val receiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) = sendEvent("onScreenOff", emptyMap<String, Any>())
      }
      val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
      if (Build.VERSION.SDK_INT >= 33) ctx.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
      else ctx.registerReceiver(receiver, filter)
      screenOffReceiver = receiver
    }

    OnDestroy {
      try {
        screenOffReceiver?.let { appContext.reactContext?.unregisterReceiver(it) }
      } catch (_: IllegalArgumentException) {
      }
      screenOffReceiver = null
    }

    // While a chain runs, the app itself may show over the lock screen (only its timer view is reachable then).
    // Back from Android settings, Usage Access may be on now: start the monitor if a rule needs it.
    OnActivityEntersForeground {
      applyShowWhenLocked()
      appContext.reactContext?.let { BlockerMonitorService.sync(it) }
    }

    Function("isDeviceLocked") {
      (context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked
    }

    // Asks for the PIN or fingerprint; the timer view stays where it is behind it.
    Function("requestUnlock") {
      val activity = appContext.currentActivity
      if (activity != null && Build.VERSION.SDK_INT >= 26) {
        activity.runOnUiThread {
          (activity.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager).requestDismissKeyguard(activity, null)
        }
      }
    }

    // Usage Access: lets the blocker see which app is in front.
    Function("hasUsageAccess") { BlockerMonitorService.hasUsageAccess(context) }

    Function("openUsageAccessSettings") {
      val direct = Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:${context.packageName}"))
      try {
        startSettings(direct)
      } catch (_: Exception) {
        startSettings(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS))
      }
    }

    // Do Not Disturb access, for the optional "Ne zavarjanak" while a lock holds.
    Function("hasDndAccess") { DndController.hasAccess(context) }

    Function("openDndAccessSettings") { startSettings(Intent(Settings.ACTION_NOTIFICATION_POLICY_ACCESS_SETTINGS)) }

    // "Display over other apps": lets the blocker put its screen over a locked app.
    Function("canCoverApps") { BlockerMonitorService.canCover(context) }

    // Whether the monitor service is alive right now: without it nothing gets covered.
    Function("isMonitorRunning") { BlockerMonitorService.running }

    Function("openOverlaySettings") {
      startSettings(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")))
    }

    Function("isBatteryUnrestricted") {
      (context.getSystemService(Context.POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(context.packageName)
    }

    // The system's own "let it run in the background?" dialog: one tap instead of three screens.
    Function("requestBatteryUnrestricted") {
      val ask = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.fromParts("package", context.packageName, null))
      if (ask.resolveActivity(context.packageManager) != null) startSettings(ask)
      else startSettings(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
    }

    // Battery use lives on this screen.
    Function("openAppDetails") {
      startSettings(
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)),
      )
    }

    Function("getLaunchableApps") {
      val pm = context.packageManager
      val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      val collator = Collator.getInstance(Locale("hu"))
      pm.queryIntentActivities(launcher, 0)
        .map { it.activityInfo.packageName to it.loadLabel(pm).toString() }
        .filter { (pkg, _) -> pkg != context.packageName }
        .distinctBy { it.first }
        .sortedWith { a, b -> collator.compare(a.second, b.second) }
        .map { (pkg, label) -> mapOf("packageName" to pkg, "label" to label) }
    }

    // An app's launcher icon as a PNG data URI (null when the app is gone), for the lock cards and the picker.
    Function("getAppIcon") { packageName: String, size: Int ->
      try {
        val drawable = context.packageManager.getApplicationIcon(packageName)
        val px = size.coerceIn(16, 256)
        val bitmap = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
        drawable.setBounds(0, 0, px, px)
        drawable.draw(Canvas(bitmap))
        val out = ByteArrayOutputStream()
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
        bitmap.recycle()
        "data:image/png;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
      } catch (_: PackageManager.NameNotFoundException) {
        null
      }
    }

    // Rules switched on or off: the monitor service starts or stops with them.
    Function("setConfig") { json: String ->
      BlockerStore.setConfig(context, json)
      BlockerMonitorService.sync(context)
    }

    // Ticking off the last task lifts the locks: Do Not Disturb goes off with them.
    Function("setDayStatus") { json: String ->
      BlockerStore.setDayStatus(context, json)
      DndController.update(context)
    }

    Function("setTodayTasks") { json: String -> BlockerStore.setTodayTasks(context, json) }

    Function("getUsedMinutes") { ruleId: String -> BlockerStore.usedMs(context, ruleId) / 60_000.0 }

    // The running timer chain ('' when none): drives the countdown notification and the lock-screen view.
    Function("setTimerState") { json: String ->
      TimerState.set(context, json)
      TimerNotifier.update(context)
      applyShowWhenLocked()
    }

    // What rings and vibrates when a study or break segment is up: { study: { sound, vibrate }, break: {...} }.
    Function("setAlertSettings") { json: String -> TimerAlert.setSettings(context, json) }

    Function("testAlert") { kind: String -> TimerAlert.play(context, kind) }

    Function("stopAlert") { TimerAlert.stop() }

    // --- Updates: the APK of a newer GitHub release, downloaded and handed to Android's installer.

    Function("getAppVersion") {
      val info = context.packageManager.getPackageInfo(context.packageName, 0)
      val code = if (Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
      mapOf("name" to (info.versionName ?: "0"), "code" to code.toDouble())
    }

    Function("canInstallPackages") {
      Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()
    }

    // "Install unknown apps" for LockIn: Android asks once before an app may install updates.
    Function("openInstallPermissionSettings") {
      startSettings(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
    }

    AsyncFunction("downloadUpdate") { url: String, promise: Promise ->
      val ctx = context
      Thread {
        try {
          val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
          val file = File(dir, "lockin-update.apk")
          // Without limits a stalled network leaves "Letöltés…" on screen for ever.
          fun open(address: String) = (URL(address).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 30_000
          }
          var conn = open(url)
          // GitHub answers with a redirect to its file storage.
          var hops = 0
          while (conn.responseCode in 300..399 && hops < 5) {
            val next = conn.getHeaderField("Location")
            conn.disconnect()
            conn = open(next)
            hops++
          }
          if (conn.responseCode != 200) throw Exception("HTTP ${conn.responseCode}")
          val total = conn.contentLengthLong
          var read = 0L
          var lastSent = -1
          conn.inputStream.use { input ->
            file.outputStream().use { output ->
              val buffer = ByteArray(64 * 1024)
              while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                output.write(buffer, 0, n)
                read += n
                if (total > 0) {
                  val pct = (read * 100 / total).toInt()
                  if (pct != lastSent) {
                    lastSent = pct
                    sendEvent("onUpdateProgress", mapOf("progress" to pct / 100.0))
                  }
                }
              }
            }
          }
          conn.disconnect()
          promise.resolve(file.absolutePath)
        } catch (e: Exception) {
          promise.reject("ERR_UPDATE_DOWNLOAD", e.message ?: "Letöltési hiba", e)
        }
      }.start()
    }

    Function("installUpdate") { path: String ->
      val uri = FileProvider.getUriForFile(context, "${context.packageName}.updates", File(path))
      val install = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, "application/vnd.android.package-archive")
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(install)
    }

    Function("getEmergencyLog") { BlockerStore.emergencyLog(context).map { it.toDouble() } }
  }

  private fun applyShowWhenLocked() {
    val activity = appContext.currentActivity ?: return
    if (Build.VERSION.SDK_INT < 27) return
    val show = TimerState.snapshot(activity) != null
    activity.runOnUiThread { activity.setShowWhenLocked(show) }
  }

  private fun startSettings(intent: Intent) {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
