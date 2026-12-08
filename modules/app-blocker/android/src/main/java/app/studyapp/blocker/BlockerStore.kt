package app.studyapp.blocker

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale

internal data class LockRule(
  val id: String,
  val packages: Set<String>,
  val mode: String,
  val startMinutes: Int,
  val freeMinutes: Int,
  val enabled: Boolean,
)

internal data class LockConfig(
  val rules: List<LockRule>,
  val noTasksNoLock: Boolean,
  val emergencyMinutes: Int,
)

internal data class OpenTask(val text: String, val importance: String)

internal enum class BlockReason { FROM_TIME, FREE_USED }

internal data class Decision(val rule: LockRule, val reason: BlockReason)

/**
 * Lock state shared between the JS side (which knows the tasks and rules) and the
 * accessibility service (which enforces them even when the JS app is not running).
 * The JS side writes JSON; usage minutes and emergency unlocks are kept here.
 */
internal object BlockerStore {
  private const val PREFS = "app_blocker"
  private const val KEY_CONFIG = "config"
  private const val KEY_DAYS = "day_status"
  private const val KEY_TODAY = "today_tasks"
  private const val KEY_EMERGENCY_LOG = "emergency_log"
  private const val PREFIX_USAGE = "usage_"
  private const val PREFIX_EMERGENCY = "emergency_until_"
  private const val PREFIX_HIDDEN = "hidden_"
  private const val MONTH_MS = 30L * 24 * 60 * 60 * 1000

  private var cachedConfigRaw: String? = null
  private var cachedConfig = LockConfig(emptyList(), noTasksNoLock = true, emergencyMinutes = 10)

  private fun prefs(context: Context): SharedPreferences =
    context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun dayKey(date: Date = Date()): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(date)

  // --- Written by JS ---

  fun setConfig(context: Context, json: String) = prefs(context).edit().putString(KEY_CONFIG, json).apply()

  fun setDayStatus(context: Context, json: String) = prefs(context).edit().putString(KEY_DAYS, json).apply()

  fun setTodayTasks(context: Context, json: String) = prefs(context).edit().putString(KEY_TODAY, json).apply()

  @Synchronized
  fun config(context: Context): LockConfig {
    val raw = prefs(context).getString(KEY_CONFIG, null) ?: return cachedConfig
    if (raw == cachedConfigRaw) return cachedConfig
    cachedConfig = try {
      val obj = JSONObject(raw)
      val rules = obj.optJSONArray("rules") ?: JSONArray()
      LockConfig(
        rules = (0 until rules.length()).map { i ->
          val r = rules.getJSONObject(i)
          val pkgs = r.optJSONArray("packages") ?: JSONArray()
          LockRule(
            id = r.getString("id"),
            packages = (0 until pkgs.length()).map { pkgs.getString(it) }.toSet(),
            mode = r.optString("mode", "from_time"),
            startMinutes = r.optInt("startMinutes", 0),
            freeMinutes = r.optInt("freeMinutes", 30),
            enabled = r.optBoolean("enabled", true),
          )
        },
        noTasksNoLock = obj.optBoolean("noTasksNoLock", true),
        emergencyMinutes = obj.optInt("emergencyMinutes", 10),
      )
    } catch (_: Exception) {
      LockConfig(emptyList(), noTasksNoLock = true, emergencyMinutes = 10)
    }
    cachedConfigRaw = raw
    return cachedConfig
  }

  /** (total, done) tasks for today. */
  fun todayStatus(context: Context): Pair<Int, Int> {
    val raw = prefs(context).getString(KEY_DAYS, null) ?: return 0 to 0
    return try {
      val day = JSONObject(raw).optJSONObject(dayKey()) ?: return 0 to 0
      day.optInt("total", 0) to day.optInt("done", 0)
    } catch (_: Exception) {
      0 to 0
    }
  }

  /** Today's unticked tasks; empty if the list was written on another day. */
  fun openTasks(context: Context): List<OpenTask> {
    val raw = prefs(context).getString(KEY_TODAY, null) ?: return emptyList()
    return try {
      val obj = JSONObject(raw)
      if (obj.optString("date") != dayKey()) return emptyList()
      val tasks = obj.optJSONArray("tasks") ?: return emptyList()
      (0 until tasks.length()).map {
        val t = tasks.getJSONObject(it)
        OpenTask(t.optString("text"), t.optString("importance", "normal"))
      }
    } catch (_: Exception) {
      emptyList()
    }
  }

  // --- Usage of "free minutes" rules, per day ---

  fun usedMs(context: Context, ruleId: String): Long {
    val raw = prefs(context).getString(PREFIX_USAGE + ruleId, null) ?: return 0
    val (date, ms) = raw.split('|').let { (it.getOrNull(0) ?: "") to (it.getOrNull(1)?.toLongOrNull() ?: 0L) }
    return if (date == dayKey()) ms else 0
  }

  fun addUsage(context: Context, ruleId: String, ms: Long) {
    if (ms <= 0) return
    val total = usedMs(context, ruleId) + ms
    prefs(context).edit().putString(PREFIX_USAGE + ruleId, "${dayKey()}|$total").apply()
  }

  // --- Notifications hidden while an app is locked, per app per day ---

  fun hiddenToday(context: Context, pkg: String): Int {
    val raw = prefs(context).getString(PREFIX_HIDDEN + pkg, null) ?: return 0
    val parts = raw.split('|')
    return if (parts.getOrNull(0) == dayKey()) parts.getOrNull(1)?.toIntOrNull() ?: 0 else 0
  }

  fun addHidden(context: Context, pkg: String) {
    prefs(context).edit().putString(PREFIX_HIDDEN + pkg, "${dayKey()}|${hiddenToday(context, pkg) + 1}").apply()
  }

  // --- Emergency unlocks ---

  fun emergencyUntil(context: Context, pkg: String): Long = prefs(context).getLong(PREFIX_EMERGENCY + pkg, 0)

  fun grantEmergency(context: Context, pkg: String) {
    val now = System.currentTimeMillis()
    val minutes = config(context).emergencyMinutes
    val log = (emergencyLog(context) + now).joinToString(",")
    prefs(context).edit()
      .putLong(PREFIX_EMERGENCY + pkg, now + minutes * 60_000L)
      .putString(KEY_EMERGENCY_LOG, log)
      .apply()
  }

  fun emergencyLog(context: Context): List<Long> {
    val cutoff = System.currentTimeMillis() - MONTH_MS
    return (prefs(context).getString(KEY_EMERGENCY_LOG, "") ?: "")
      .split(',')
      .mapNotNull { it.toLongOrNull() }
      .filter { it >= cutoff }
  }

  // --- The decision ---

  /** Enabled rules that include [pkg]. */
  fun rulesFor(context: Context, pkg: String): List<LockRule> =
    config(context).rules.filter { it.enabled && pkg in it.packages }

  /**
   * Whether [pkg] must be covered now. [ongoingMs] is time in the current
   * foreground session that isn't stored yet.
   */
  fun decide(context: Context, pkg: String, ongoingMs: Long): Decision? {
    val rules = rulesFor(context, pkg)
    if (rules.isEmpty()) return null
    val config = config(context)
    val (total, done) = todayStatus(context)
    val tasksHold = if (total == 0) !config.noTasksNoLock else done < total
    if (!tasksHold) return null
    if (emergencyUntil(context, pkg) > System.currentTimeMillis()) return null

    val cal = Calendar.getInstance()
    val minuteOfDay = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
    for (rule in rules) {
      when (rule.mode) {
        "from_time" -> if (minuteOfDay >= rule.startMinutes) return Decision(rule, BlockReason.FROM_TIME)
        "free_minutes" ->
          if (usedMs(context, rule.id) + ongoingMs >= rule.freeMinutes * 60_000L) {
            return Decision(rule, BlockReason.FREE_USED)
          }
      }
    }
    return null
  }
}
