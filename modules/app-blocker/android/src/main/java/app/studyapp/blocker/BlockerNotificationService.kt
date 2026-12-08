package app.studyapp.blocker

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * While an app is locked, its notifications are removed as they arrive, so a
 * locked Instagram can't pull her back in from the status bar. Calls and ongoing
 * notifications (music, navigation, downloads) are left alone. The message itself
 * is still in the app once it opens again.
 */
class BlockerNotificationService : NotificationListenerService() {
  companion object {
    @Volatile private var instance: BlockerNotificationService? = null

    /** Clears what's already in the shade for apps that are locked now (after a rule or the list changes). */
    fun sweep() {
      instance?.sweepActive()
    }
  }

  override fun onListenerConnected() {
    super.onListenerConnected()
    instance = this
    sweepActive()
  }

  override fun onListenerDisconnected() {
    if (instance === this) instance = null
    super.onListenerDisconnected()
  }

  override fun onNotificationPosted(sbn: StatusBarNotification) {
    if (!shouldHide(sbn)) return
    cancelNotification(sbn.key)
    BlockerStore.addHidden(this, sbn.packageName)
  }

  private fun sweepActive() {
    val active = try {
      activeNotifications
    } catch (_: SecurityException) {
      null
    } ?: return
    active.filter(::shouldHide).forEach { cancelNotification(it.key) }
  }

  private fun shouldHide(sbn: StatusBarNotification): Boolean {
    if (sbn.packageName == packageName || sbn.isOngoing) return false
    if (sbn.notification.category == Notification.CATEGORY_CALL) return false
    return BlockerStore.decide(this, sbn.packageName, 0) != null
  }
}
