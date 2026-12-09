package app.studyapp.blocker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * The ongoing countdown notification of a running chain. It shows on the lock
 * screen, and on Android 16 it asks to be a Live Update (One UI's Now Bar). The
 * countdown itself is drawn by the system, so it stays live while the app sleeps;
 * at each segment's end TimerAlarm rings and re-posts it for the next one.
 */
internal object TimerNotifier {
  private const val CHANNEL = "timer"
  private const val ID = 4711

  fun update(context: Context) {
    val ctx = context.applicationContext
    val manager = ctx.getSystemService(NotificationManager::class.java)
    val snap = TimerState.snapshot(ctx)
    TimerAlarm.schedule(ctx, snap)
    if (snap == null) {
      manager.cancel(ID)
      return
    }
    ensureChannel(manager)

    val time = SimpleDateFormat("H:mm", Locale.US)
    val text = buildString {
      append(if (snap.paused) "Szünetel · " else "Vége ${time.format(Date(snap.endsAt))}-kor · ")
      append(if (snap.nextName != null) "utána ${snap.nextName} ${snap.nextMinutes}p" else "utolsó kör")
    }
    val open = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.let {
      PendingIntent.getActivity(ctx, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    val builder = Notification.Builder(ctx, CHANNEL)
      .setSmallIcon(R.drawable.lockin_status)
      .setContentTitle(if (snap.paused) "${snap.name} · ${TimerState.formatClock(snap.remainingMs)}" else snap.name)
      .setContentText(text)
      .setSubText("${snap.index + 1}. kör a ${snap.count}-ból")
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setCategory(Notification.CATEGORY_STOPWATCH)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .setColor(if (snap.isStudy) 0xFF8EA4BA.toInt() else 0xFF9AA851.toInt())
      .setContentIntent(open)
      .setProgress(snap.segmentMs.toInt(), (snap.segmentMs - snap.remainingMs).toInt(), false)
    if (!snap.paused) {
      builder.setWhen(snap.endsAt).setShowWhen(true).setUsesChronometer(true).setChronometerCountDown(true)
    }
    // Android 16 "Live Update" request; older versions ignore the extra.
    builder.extras.putBoolean("android.requestPromotedOngoing", true)

    try {
      manager.notify(ID, builder.build())
    } catch (_: SecurityException) {
      // Notifications not allowed: the lock-screen view still works.
    }
  }

  private fun ensureChannel(manager: NotificationManager) {
    if (manager.getNotificationChannel(CHANNEL) != null) return
    manager.createNotificationChannel(
      NotificationChannel(CHANNEL, "Időzítő", NotificationManager.IMPORTANCE_LOW).apply {
        description = "A futó időzítő visszaszámlálása, a zárképernyőn is."
        lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        setShowBadge(false)
      },
    )
  }
}
