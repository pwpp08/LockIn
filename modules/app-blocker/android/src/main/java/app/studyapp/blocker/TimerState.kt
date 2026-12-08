package app.studyapp.blocker

import android.content.Context
import org.json.JSONObject

/** Where the running chain is at a given moment. */
internal data class TimerSnapshot(
  val index: Int,
  val count: Int,
  val name: String,
  val isStudy: Boolean,
  val remainingMs: Long,
  val segmentMs: Long,
  val paused: Boolean,
  /** Wall-clock end of the current segment (only meaningful when not paused). */
  val endsAt: Long,
  val nextName: String?,
  val nextMinutes: Int,
)

/**
 * The running timer chain, as the JS side last sent it. Kept natively so the
 * notification and the lock-screen view stay right while the app sleeps; the same
 * arithmetic as features/timer/model.ts (time comes from timestamps, not ticks).
 */
internal object TimerState {
  private const val PREFS = "app_blocker_timer"
  private const val KEY = "run"

  private class Segment(val name: String, val study: Boolean, val ms: Long)
  private class Run(val segments: List<Segment>, val index: Int, val startedAt: Long, val pausedAt: Long?)

  private var cachedRaw: String? = null
  private var cached: Run? = null

  fun set(context: Context, json: String) {
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
  }

  private fun run(context: Context): Run? {
    val raw = context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "") ?: ""
    if (raw == cachedRaw) return cached
    cachedRaw = raw
    cached = try {
      if (raw.isEmpty()) null
      else {
        val o = JSONObject(raw)
        val list = o.getJSONArray("segments")
        val segments = (0 until list.length()).map {
          val s = list.getJSONObject(it)
          Segment(s.getString("name"), s.getString("kind") == "study", s.getLong("minutes") * 60_000L)
        }
        Run(segments, o.getInt("index"), o.getLong("segmentStartedAt"), if (o.isNull("pausedAt")) null else o.getLong("pausedAt"))
      }
    } catch (_: Exception) {
      null
    }
    return cached
  }

  /** Null when no chain runs, or it has already ended. */
  fun snapshot(context: Context, now: Long = System.currentTimeMillis()): TimerSnapshot? {
    val r = run(context) ?: return null
    var index = r.index
    var startedAt = r.startedAt
    if (r.pausedAt == null) {
      while (index < r.segments.size && now - startedAt >= r.segments[index].ms) {
        startedAt += r.segments[index].ms
        index++
      }
    }
    if (index >= r.segments.size) return null
    val seg = r.segments[index]
    val at = r.pausedAt ?: now
    val remaining = (seg.ms - (at - startedAt)).coerceAtLeast(0)
    val next = r.segments.getOrNull(index + 1)
    return TimerSnapshot(
      index = index,
      count = r.segments.size,
      name = seg.name,
      isStudy = seg.study,
      remainingMs = remaining,
      segmentMs = seg.ms,
      paused = r.pausedAt != null,
      endsAt = now + remaining,
      nextName = next?.name,
      nextMinutes = ((next?.ms ?: 0) / 60_000).toInt(),
    )
  }

  fun formatClock(ms: Long): String {
    val total = (ms + 999) / 1000
    val h = total / 3600
    val m = (total % 3600) / 60
    val s = total % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
  }
}
