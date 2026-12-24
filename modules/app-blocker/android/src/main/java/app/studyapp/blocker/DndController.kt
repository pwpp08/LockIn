package app.studyapp.blocker

import android.app.NotificationManager
import android.content.Context

/**
 * Optional "Ne zavarjanak" while a lock holds: turns on Do Not Disturb (priority
 * only, so the user's own exceptions such as calls from favourites still ring)
 * and turns it off again once nothing is locked. It only ever turns off a DND it
 * turned on itself. DND access isn't something Play Protect blocks sideloaded
 * apps for, unlike a notification listener, so this is how LockIn quiets the
 * locked apps; it silences every app's notifications, not only theirs.
 */
internal object DndController {
  private const val PREFS = "app_blocker_dnd"
  private const val KEY_OURS = "ours"

  fun hasAccess(context: Context): Boolean =
    context.getSystemService(NotificationManager::class.java).isNotificationPolicyAccessGranted

  /** Whether any enabled rule shuts at least one of its apps right now. */
  private fun anyLocked(context: Context): Boolean =
    BlockerStore.config(context).rules
      .filter { it.enabled }
      .flatMap { it.packages }
      .toSet()
      .any { BlockerStore.decide(context, it, 0) != null }

  @Synchronized
  fun update(context: Context) {
    val ctx = context.applicationContext
    // Quiet only when the lock can really hold: otherwise the apps stay open and the phone just goes silent.
    val enforced = BlockerMonitorService.hasUsageAccess(ctx) && BlockerMonitorService.canCover(ctx)
    val want = BlockerStore.config(ctx).dndWhileLocked && enforced && anyLocked(ctx)
    apply(ctx, want)
  }

  /** The monitor is stopping: hand back a DND we turned on. */
  @Synchronized
  fun release(context: Context) = apply(context.applicationContext, false)

  private fun apply(ctx: Context, want: Boolean) {
    if (!hasAccess(ctx)) return
    val manager = ctx.getSystemService(NotificationManager::class.java)
    val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    val ours = prefs.getBoolean(KEY_OURS, false)
    try {
      if (want && !ours) {
        // The user already has DND on: leave it as it is, and don't take it over.
        if (manager.currentInterruptionFilter != NotificationManager.INTERRUPTION_FILTER_ALL) return
        manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_PRIORITY)
        prefs.edit().putBoolean(KEY_OURS, true).apply()
      } else if (!want && ours) {
        if (manager.currentInterruptionFilter == NotificationManager.INTERRUPTION_FILTER_PRIORITY) {
          manager.setInterruptionFilter(NotificationManager.INTERRUPTION_FILTER_ALL)
        }
        prefs.edit().putBoolean(KEY_OURS, false).apply()
      }
    } catch (_: SecurityException) {
      // Access was taken away meanwhile.
    }
  }
}
