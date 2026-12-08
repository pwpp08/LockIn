package app.studyapp.blocker

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.text.Collator
import java.util.Locale

class AppBlockerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private var screenOffReceiver: BroadcastReceiver? = null

  override fun definition() = ModuleDefinition {
    Name("AppBlocker")

    // The screen went dark: the app shows its full-screen timer, ready for when the phone wakes.
    Events("onScreenOff")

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
    OnActivityEntersForeground { applyShowWhenLocked() }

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

    Function("isServiceEnabled") { isServiceEnabled() }

    Function("isNotificationAccessEnabled") {
      val enabled = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners") ?: ""
      val expected = ComponentName(context, BlockerNotificationService::class.java)
      enabled.split(':').any { ComponentName.unflattenFromString(it) == expected }
    }

    Function("openNotificationAccessSettings") {
      val component = ComponentName(context, BlockerNotificationService::class.java)
      val direct = Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, component.flattenToString())
      if (Build.VERSION.SDK_INT >= 30 && direct.resolveActivity(context.packageManager) != null) startSettings(direct)
      else startSettings(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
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

    Function("openAccessibilitySettings") {
      startSettings(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
    }

    // "Allow restricted settings" (⋮) and battery use live on this screen.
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

    // A changed rule or task list can lock an app right now: clear its notifications too.
    Function("setConfig") { json: String ->
      BlockerStore.setConfig(context, json)
      BlockerNotificationService.sweep()
    }

    Function("setDayStatus") { json: String ->
      BlockerStore.setDayStatus(context, json)
      BlockerNotificationService.sweep()
    }

    Function("setTodayTasks") { json: String -> BlockerStore.setTodayTasks(context, json) }

    Function("getUsedMinutes") { ruleId: String -> BlockerStore.usedMs(context, ruleId) / 60_000.0 }

    // The running timer chain ('' when none): drives the countdown notification and the lock-screen view.
    Function("setTimerState") { json: String ->
      TimerState.set(context, json)
      TimerNotifier.update(context)
      applyShowWhenLocked()
    }

    Function("getEmergencyLog") { BlockerStore.emergencyLog(context).map { it.toDouble() } }
  }

  private fun applyShowWhenLocked() {
    val activity = appContext.currentActivity ?: return
    if (Build.VERSION.SDK_INT < 27) return
    val show = TimerState.snapshot(activity) != null
    activity.runOnUiThread { activity.setShowWhenLocked(show) }
  }

  private fun isServiceEnabled(): Boolean {
    val expected = ComponentName(context, BlockerAccessibilityService::class.java)
    val enabled = Settings.Secure.getString(
      context.contentResolver,
      Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES,
    ) ?: return false
    return enabled.split(':').any { ComponentName.unflattenFromString(it) == expected }
  }

  private fun startSettings(intent: Intent) {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
