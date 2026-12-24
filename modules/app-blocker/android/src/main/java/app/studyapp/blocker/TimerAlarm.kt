package app.studyapp.blocker

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationAttributes
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import org.json.JSONObject

/**
 * Wakes the phone at the end of the running segment, even in deep sleep (a Handler
 * would wait for the phone to wake up on its own), to ring and vibrate as she chose.
 */
internal object TimerAlarm {
  private const val REQUEST = 4712

  private fun intent(context: Context) = Intent(context, TimerAlarmReceiver::class.java)

  fun schedule(context: Context, snap: TimerSnapshot?) {
    val ctx = context.applicationContext
    val alarms = ctx.getSystemService(AlarmManager::class.java) ?: return
    if (snap == null || snap.paused) {
      alarms.cancel(PendingIntent.getBroadcast(ctx, REQUEST, intent(ctx), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
      return
    }
    val fire = intent(ctx)
      .putExtra("kind", if (snap.isStudy) "study" else "break")
      .putExtra("last", snap.nextName == null)
    val pending = PendingIntent.getBroadcast(ctx, REQUEST, fire, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    try {
      if (Build.VERSION.SDK_INT >= 31 && !alarms.canScheduleExactAlarms()) {
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, snap.endsAt, pending)
      } else {
        alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, snap.endsAt, pending)
      }
    } catch (_: SecurityException) {
      alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, snap.endsAt, pending)
    }
  }
}

/** A segment's time is up: ring and vibrate, then move the notification on to the next one. */
class TimerAlarmReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val kind = intent.getStringExtra("kind") ?: "study"
    val done = goAsync()
    TimerAlert.play(context, kind) { done.finish() }
    TimerNotifier.update(context)
  }
}

/** The sound and vibration for "study time is up" and "break is over", as set in the app. */
internal object TimerAlert {
  private const val PREFS = "app_blocker_timer"
  private const val KEY = "alerts"
  private const val ALARM_MS = 8_000L
  private const val CHIME_MS = 4_000L

  private val handler = Handler(Looper.getMainLooper())
  private var ringtone: Ringtone? = null
  private var vibrator: Vibrator? = null
  private var finishing: Runnable? = null
  /** Ends the alarm broadcast that is waiting for the sound to be over. */
  private var waiting: (() -> Unit)? = null

  fun setSettings(context: Context, json: String) {
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
  }

  private fun choice(context: Context, kind: String): Pair<String, String> {
    val raw = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "") ?: ""
    return try {
      val o = JSONObject(raw).getJSONObject(kind)
      o.optString("sound", "chime") to o.optString("vibrate", "long")
    } catch (_: Exception) {
      "chime" to "long"
    }
  }

  fun play(context: Context, kind: String, onDone: (() -> Unit)? = null) {
    val ctx = context.applicationContext
    stop()
    val (sound, vibrate) = choice(ctx, kind)
    if (vibrate != "off") vibrate(ctx, vibrate == "long")
    if (sound != "none") ring(ctx, sound == "alarm")
    waiting = onDone
    val end = Runnable { stop() }
    finishing = end
    handler.postDelayed(end, if (sound == "alarm") ALARM_MS else CHIME_MS)
  }

  fun stop() {
    finishing?.let { handler.removeCallbacks(it) }
    finishing = null
    try {
      ringtone?.stop()
    } catch (_: Exception) {
    }
    ringtone = null
    vibrator?.cancel()
    vibrator = null
    // Silenced early or rung out: either way the broadcast must be finished.
    val done = waiting
    waiting = null
    done?.invoke()
  }

  private fun ring(ctx: Context, alarm: Boolean) {
    val type = if (alarm) RingtoneManager.TYPE_ALARM else RingtoneManager.TYPE_NOTIFICATION
    val uri = RingtoneManager.getActualDefaultRingtoneUri(ctx, type)
      ?: RingtoneManager.getDefaultUri(type)
      ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
      ?: return
    val tone = RingtoneManager.getRingtone(ctx, uri) ?: return
    // An alarm rings even with the ringer on silent; a chime follows the phone's sound mode.
    tone.audioAttributes = AudioAttributes.Builder()
      .setUsage(if (alarm) AudioAttributes.USAGE_ALARM else AudioAttributes.USAGE_NOTIFICATION_EVENT)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    if (alarm && Build.VERSION.SDK_INT >= 28) tone.isLooping = true
    try {
      tone.play()
      ringtone = tone
    } catch (_: Exception) {
    }
  }

  private fun vibrate(ctx: Context, long: Boolean) {
    val v = if (Build.VERSION.SDK_INT >= 31) {
      ctx.getSystemService(VibratorManager::class.java)?.defaultVibrator
    } else {
      @Suppress("DEPRECATION")
      ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
    } ?: return
    if (!v.hasVibrator()) return
    val pattern = if (long) longArrayOf(0, 700, 300, 700, 300, 700, 300, 1200) else longArrayOf(0, 300, 150, 300)
    val effect = VibrationEffect.createWaveform(pattern, -1)
    if (Build.VERSION.SDK_INT >= 33) v.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_ALARM))
    else @Suppress("DEPRECATION") v.vibrate(effect, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
    vibrator = v
  }
}
