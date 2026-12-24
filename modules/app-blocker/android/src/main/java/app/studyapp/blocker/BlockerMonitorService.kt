package app.studyapp.blocker

import android.app.AppOpsManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.usage.UsageEvents
import android.app.usage.UsageStatsManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.Process
import android.os.SystemClock
import android.provider.Settings

/**
 * Watches which app comes to the front, covers locked apps with [BlockedActivity]
 * and counts the time spent in apps of "free minutes" rules.
 *
 * It reads the foreground app from Usage Access (UsageStatsManager) rather than
 * from an accessibility service: Play Protect blocks sideloaded apps that ask for
 * accessibility or notification access, so with these the APK installs with Play
 * Protect left on. Covering an app from the background needs "Display over other
 * apps". It runs as a foreground service while at least one lock rule is on.
 */
class BlockerMonitorService : Service() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var usage: UsageStatsManager

  /** The app in front, as far as we care (system UI and the keyboard don't count). */
  private var foreground: String? = null
  private var sessionStart = 0L
  private var lastCovered: String? = null
  private var lastCoveredAt = 0L

  /** Usage events up to this time (wall clock) have been read. */
  private var readUntil = 0L
  /** Timestamp of the newest foreground event handled, so the overlapping window doesn't replay it. */
  private var lastEventAt = 0L
  private var polling = false
  private var nextRecheckAt = Long.MAX_VALUE

  private val tick = object : Runnable {
    override fun run() {
      poll()
      if (polling) handler.postDelayed(this, POLL_MS)
    }
  }

  /** Do Not Disturb follows the locks, also while the screen is off (a start time can pass then). */
  private val dndTick = object : Runnable {
    override fun run() {
      DndController.update(this@BlockerMonitorService)
      handler.postDelayed(this, DND_CHECK_MS)
    }
  }

  private val screen = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      when (intent.action) {
        Intent.ACTION_SCREEN_OFF -> onScreenOff()
        Intent.ACTION_SCREEN_ON -> startPolling()
      }
    }
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    running = true
    usage = getSystemService(UsageStatsManager::class.java)
    goForeground()
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_SCREEN_OFF)
      addAction(Intent.ACTION_SCREEN_ON)
    }
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(screen, filter, RECEIVER_NOT_EXPORTED)
    else registerReceiver(screen, filter)
    if (getSystemService(PowerManager::class.java).isInteractive) startPolling()
    handler.post(dndTick)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    goForeground()
    return START_STICKY
  }

  override fun onDestroy() {
    running = false
    stopPolling()
    handler.removeCallbacks(dndTick)
    DndController.release(this)
    endSession()
    try {
      unregisterReceiver(screen)
    } catch (_: IllegalArgumentException) {
    }
    super.onDestroy()
  }

  private fun startPolling() {
    if (polling) return
    polling = true
    // Catch up on the last few seconds, so the app in front right now is known.
    readUntil = System.currentTimeMillis() - CATCH_UP_MS
    lastEventAt = 0L
    handler.post(tick)
  }

  private fun stopPolling() {
    polling = false
    handler.removeCallbacks(tick)
  }

  private fun onScreenOff() {
    stopPolling()
    endSession()
    foreground = null
    nextRecheckAt = Long.MAX_VALUE
    // A chain is running: bring the app forward, so its full-screen timer is waiting
    // over the lock screen when the phone wakes (the app routes to it on this same event).
    if (TimerState.snapshot(this) != null) {
      try {
        packageManager.getLaunchIntentForPackage(packageName)?.let {
          startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
        }
      } catch (_: Exception) {
        // Refused: the countdown notification is still on the lock screen.
      }
    }
  }

  private fun poll() {
    val now = System.currentTimeMillis()
    var latest: String? = null
    try {
      // Android can log an event a moment after its timestamp, so a window that starts
      // exactly where the last one ended would miss it for good (and the locked app would
      // stay open). Look back a little and skip what was already handled.
      val events = usage.queryEvents(readUntil - OVERLAP_MS, now)
      val event = UsageEvents.Event()
      while (events.hasNextEvent()) {
        events.getNextEvent(event)
        // MOVE_TO_FOREGROUND, called ACTIVITY_RESUMED from Android 10 (same value).
        if (event.eventType != 1 || event.timeStamp <= lastEventAt) continue
        val name = event.packageName
        if (name == "com.android.systemui" || name == keyboardPackage()) continue
        latest = name
        lastEventAt = event.timeStamp
      }
    } catch (_: Exception) {
      // Usage Access was taken away: nothing to read until it's back.
    }
    readUntil = now

    val pkg = latest
    if (pkg != null) onForeground(pkg)
    else if (SystemClock.elapsedRealtime() >= nextRecheckAt) foreground?.let { evaluate(it) }
  }

  private fun onForeground(pkg: String) {
    if (pkg != foreground) {
      endSession()
      foreground = pkg
      sessionStart = SystemClock.elapsedRealtime()
    }
    if (pkg == packageName) {
      nextRecheckAt = Long.MAX_VALUE
      return
    }
    evaluate(pkg)
  }

  private fun evaluate(pkg: String) {
    nextRecheckAt = Long.MAX_VALUE
    if (BlockerStore.rulesFor(this, pkg).isEmpty()) return

    // Save the minutes used so far at every look, or a reboot or a killed service gives them back.
    endSession()
    val decision = BlockerStore.decide(this, pkg, ongoingMs())
    if (decision != null) {
      cover(pkg, decision)
      // Android can drop a start from the background without an error. Until the cover's own
      // foreground event arrives, the locked app is still in front: try again shortly.
      nextRecheckAt = SystemClock.elapsedRealtime() + COVER_RETRY_MS
      return
    }
    // Still open: look again soon, for a running-out time budget, a start time or an expiring emergency unlock.
    nextRecheckAt = SystemClock.elapsedRealtime() + RECHECK_MS
  }

  /** Time in the current foreground session not yet stored. */
  private fun ongoingMs(): Long = if (foreground == null) 0 else SystemClock.elapsedRealtime() - sessionStart

  private fun endSession() {
    val pkg = foreground ?: return
    val elapsed = ongoingMs()
    BlockerStore.rulesFor(this, pkg)
      .filter { it.mode == "free_minutes" }
      .forEach { BlockerStore.addUsage(this, it.id, elapsed) }
    sessionStart = SystemClock.elapsedRealtime()
  }

  private fun cover(pkg: String, decision: Decision) {
    // One app often fires several events in a row; cover it once.
    val now = SystemClock.elapsedRealtime()
    if (pkg == lastCovered && now - lastCoveredAt < 800) return
    lastCovered = pkg
    lastCoveredAt = now

    endSession()
    try {
      startActivity(
        Intent(this, BlockedActivity::class.java).apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION)
          putExtra(BlockedActivity.EXTRA_PACKAGE, pkg)
          putExtra(BlockedActivity.EXTRA_REASON, decision.reason.name)
          putExtra(BlockedActivity.EXTRA_FREE_MINUTES, decision.rule.freeMinutes)
        },
      )
    } catch (_: Exception) {
      // No "Display over other apps": Android doesn't let a background service open a screen.
    }
  }

  private fun keyboardPackage(): String? =
    Settings.Secure.getString(contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)?.substringBefore('/')

  private fun goForeground() {
    val manager = getSystemService(NotificationManager::class.java)
    if (manager.getNotificationChannel(CHANNEL) == null) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Zárolás", NotificationManager.IMPORTANCE_MIN).apply {
          description = "Amíg van bekapcsolt zár, a LockIn figyeli, melyik app van előtérben."
          setShowBadge(false)
        },
      )
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 1, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val notification = Notification.Builder(this, CHANNEL)
      .setSmallIcon(R.drawable.lockin_status)
      .setContentTitle("A zárolás figyel")
      .setContentText("Ezt az értesítést elrejtheted: hosszan nyomd meg → Értesítések kikapcsolása.")
      .setOngoing(true)
      .setContentIntent(open)
      .build()
    try {
      if (Build.VERSION.SDK_INT >= 34) {
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
      } else {
        startForeground(NOTIFICATION_ID, notification)
      }
    } catch (_: Exception) {
      // Android refused to run it in the foreground now; the next sync starts it again.
      stopSelf()
    }
  }

  companion object {
    private const val CHANNEL = "blocker"
    private const val NOTIFICATION_ID = 4712
    private const val POLL_MS = 700L
    private const val RECHECK_MS = 30_000L
    private const val CATCH_UP_MS = 10_000L
    private const val OVERLAP_MS = 3_000L
    private const val COVER_RETRY_MS = 1_500L

    /** Whether the monitor is alive in this process, for the "is it really locking?" check. */
    @Volatile var running = false
      private set
    private const val DND_CHECK_MS = 60_000L

    fun hasUsageAccess(context: Context): Boolean {
      val ops = context.getSystemService(AppOpsManager::class.java)
      val mode = if (Build.VERSION.SDK_INT >= 29) {
        ops.unsafeCheckOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
      } else {
        @Suppress("DEPRECATION")
        ops.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), context.packageName)
      }
      return mode == AppOpsManager.MODE_ALLOWED
    }

    fun canCover(context: Context): Boolean = Settings.canDrawOverlays(context)

    /** Runs the service while a lock rule is on and Usage Access is granted; stops it otherwise. */
    fun sync(context: Context) {
      val ctx = context.applicationContext
      DndController.update(ctx)
      val needed = hasUsageAccess(ctx) && BlockerStore.config(ctx).rules.any { it.enabled }
      val intent = Intent(ctx, BlockerMonitorService::class.java)
      try {
        if (needed) ctx.startForegroundService(intent) else ctx.stopService(intent)
      } catch (_: Exception) {
        // Not allowed from the background right now: the app's next start or a reboot tries again.
      }
    }
  }
}

/** Starts the monitor after a reboot or an update, without waiting for the app to be opened. */
class BlockerBootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> {
        BlockerMonitorService.sync(context)
        // A restart drops alarms: a running chain gets its countdown and its ring back.
        TimerNotifier.update(context)
      }
    }
  }
}
