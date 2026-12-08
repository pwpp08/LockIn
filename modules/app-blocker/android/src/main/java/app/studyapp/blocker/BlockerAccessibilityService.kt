package app.studyapp.blocker

import android.accessibilityservice.AccessibilityService
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent

/**
 * Watches which app comes to the front, covers locked apps with [BlockedActivity]
 * and counts the time spent in apps of "free minutes" rules.
 */
class BlockerAccessibilityService : AccessibilityService() {
  private val handler = Handler(Looper.getMainLooper())

  /** The app in front, as far as we care (system UI and the keyboard don't count). */
  private var foreground: String? = null
  private var sessionStart = 0L
  private var lastCovered: String? = null
  private var lastCoveredAt = 0L

  private val recheck = Runnable { foreground?.let { evaluate(it) } }

  private val screenOff = object : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
      endSession()
      foreground = null
      handler.removeCallbacks(recheck)
      // A chain is running: bring the app forward, so its full-screen timer is waiting
      // over the lock screen when the phone wakes (the app routes to it on this same event).
      if (TimerState.snapshot(context) != null) {
        try {
          packageManager.getLaunchIntentForPackage(packageName)?.let {
            startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
          }
        } catch (_: Exception) {
          // Refused: the countdown notification is still on the lock screen.
        }
      }
    }
  }

  override fun onServiceConnected() {
    super.onServiceConnected()
    val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenOff, filter, RECEIVER_NOT_EXPORTED)
    else registerReceiver(screenOff, filter)
  }

  override fun onDestroy() {
    endSession()
    handler.removeCallbacks(recheck)
    try {
      unregisterReceiver(screenOff)
    } catch (_: IllegalArgumentException) {
    }
    super.onDestroy()
  }

  override fun onAccessibilityEvent(event: AccessibilityEvent?) {
    if (event?.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) return
    val pkg = event.packageName?.toString() ?: return
    if (pkg == "com.android.systemui" || pkg == keyboardPackage()) return

    if (pkg != foreground) {
      endSession()
      foreground = pkg
      sessionStart = SystemClock.elapsedRealtime()
    }
    if (pkg == packageName) {
      handler.removeCallbacks(recheck)
      return
    }
    evaluate(pkg)
  }

  override fun onInterrupt() = Unit

  private fun evaluate(pkg: String) {
    handler.removeCallbacks(recheck)
    if (BlockerStore.rulesFor(this, pkg).isEmpty()) return

    val decision = BlockerStore.decide(this, pkg, ongoingMs())
    if (decision != null) {
      cover(pkg, decision)
      return
    }
    // Still open: look again soon, for a running-out time budget, a start time or an expiring emergency unlock.
    handler.postDelayed(recheck, RECHECK_MS)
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
    // One app often fires several window events in a row; cover it once.
    val now = SystemClock.elapsedRealtime()
    if (pkg == lastCovered && now - lastCoveredAt < 800) return
    lastCovered = pkg
    lastCoveredAt = now

    endSession()
    // A time budget can run out while the app is open; from now on its notifications go too.
    BlockerNotificationService.sweep()
    startActivity(
      Intent(this, BlockedActivity::class.java).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        putExtra(BlockedActivity.EXTRA_PACKAGE, pkg)
        putExtra(BlockedActivity.EXTRA_REASON, decision.reason.name)
        putExtra(BlockedActivity.EXTRA_FREE_MINUTES, decision.rule.freeMinutes)
      },
    )
  }

  private fun keyboardPackage(): String? =
    Settings.Secure.getString(contentResolver, Settings.Secure.DEFAULT_INPUT_METHOD)?.substringBefore('/')

  private companion object {
    const val RECHECK_MS = 30_000L
  }
}
