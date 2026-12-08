package app.studyapp.blocker

import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.CountDownTimer
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.window.OnBackInvokedDispatcher

/**
 * Full-screen cover shown over a locked app: today's open tasks, a way back to
 * studying, and the emergency exit (a 10-second wait that can be cancelled).
 */
class BlockedActivity : Activity() {
  companion object {
    const val EXTRA_PACKAGE = "package"
    const val EXTRA_REASON = "reason"
    const val EXTRA_FREE_MINUTES = "freeMinutes"
    private const val EMERGENCY_SECONDS = 10

    private val BG = Color.parseColor("#262523")
    private val SURFACE = Color.parseColor("#33312E")
    private val INK = Color.parseColor("#F2EFE9")
    private val MUTED = Color.parseColor("#9E9B96")
    private val ON_ACCENT = Color.parseColor("#1E1D1B")
    private val BLUE = Color.parseColor("#8EA4BA")
    private val PINK = Color.parseColor("#FF8FCF")
  }

  private var blockedPackage: String? = null
  private var appName = "Ez az app"
  private var countdown: CountDownTimer? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    window.statusBarColor = BG
    window.navigationBarColor = BG
    if (Build.VERSION.SDK_INT >= 33) {
      onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT) { goHome() }
    }
    bind(intent)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    bind(intent)
  }

  // Leaving during the countdown cancels it: the wait only counts while you watch it.
  override fun onPause() {
    super.onPause()
    if (countdown != null) {
      countdown?.cancel()
      countdown = null
      showList()
    }
  }

  @Deprecated("Back on Android 12 and older")
  override fun onBackPressed() = goHome()

  private fun bind(intent: Intent) {
    blockedPackage = intent.getStringExtra(EXTRA_PACKAGE)
    appName = blockedPackage?.let(::labelOf) ?: "Ez az app"
    showList()
  }

  private fun showList() {
    val reason = intent.getStringExtra(EXTRA_REASON)
    val freeMinutes = intent.getIntExtra(EXTRA_FREE_MINUTES, 0)
    val tasks = BlockerStore.openTasks(this)
    val (total, done) = BlockerStore.todayStatus(this)

    val body = column()
    body.addView(text("Előbb a mai lista!", 40f, INK, bold = true).apply { setLineSpacing(0f, 0.95f) })
    body.addView(
      text(
        if (reason == BlockReason.FREE_USED.name) {
          "Elfogyott a mai $freeMinutes perc: $appName akkor nyílik ki, ha minden mai feladat kész."
        } else {
          "$appName zárva, amíg minden mai feladatot ki nem pipálsz."
        },
        18f,
        MUTED,
      ).apply { setPadding(0, dp(14), 0, dp(24)) },
    )
    val hidden = blockedPackage?.let { BlockerStore.hiddenToday(this, it) } ?: 0
    if (hidden > 0) {
      body.addView(text("Ma $hidden értesítését elrejtettük. Amit hozott, az appban megtalálod.", 15f, MUTED).apply { setPadding(0, 0, 0, dp(20)) })
    }

    if (total > 0) {
      body.addView(text("$done / $total kész", 15f, MUTED, bold = true).apply { setPadding(0, 0, 0, dp(10)) })
    }
    if (tasks.isNotEmpty()) {
      val card = column().apply {
        background = rounded(SURFACE, 24)
        setPadding(dp(20), dp(18), dp(20), dp(18))
      }
      tasks.take(8).forEachIndexed { i, task -> card.addView(taskRow(task, first = i == 0)) }
      if (tasks.size > 8) card.addView(text("és még ${tasks.size - 8}", 14f, MUTED).apply { setPadding(0, dp(10), 0, 0) })
      body.addView(card)
      body.addView(text("Pipáld ki őket a LockIn appban.", 14f, MUTED).apply { setPadding(0, dp(10), 0, 0) })
    }

    body.addView(spacer(28))
    body.addView(pill("Vissza tanulni", filled = true) { openStudyApp() })
    body.addView(spacer(12))
    body.addView(pill("Vészhelyzet", filled = false) { startEmergency() })
    setContentView(scroll(body))
  }

  private fun startEmergency() {
    val minutes = BlockerStore.config(this).emergencyMinutes
    val body = column().apply { gravity = Gravity.CENTER_HORIZONTAL }
    val number = text("$EMERGENCY_SECONDS", 120f, PINK, bold = true).apply { gravity = Gravity.CENTER }
    body.addView(spacer(40))
    body.addView(number)
    body.addView(
      text("Biztos? $appName $minutes percre kinyílik, és ez feljegyzésre kerül.", 18f, INK).apply {
        gravity = Gravity.CENTER
        setPadding(0, dp(12), 0, dp(36))
      },
    )
    body.addView(pill("Mégse, vissza tanulni", filled = true) { openStudyApp() })
    setContentView(scroll(body))

    countdown?.cancel()
    countdown = object : CountDownTimer(EMERGENCY_SECONDS * 1000L, 200) {
      override fun onTick(millisUntilFinished: Long) {
        number.text = "${(millisUntilFinished + 999) / 1000}"
      }

      override fun onFinish() {
        countdown = null
        val pkg = blockedPackage ?: return goHome()
        BlockerStore.grantEmergency(this@BlockedActivity, pkg)
        packageManager.getLaunchIntentForPackage(pkg)?.let {
          it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          startActivity(it)
        }
        finish()
      }
    }.start()
  }

  private fun openStudyApp() {
    countdown?.cancel()
    countdown = null
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      startActivity(it)
    }
    finish()
  }

  private fun goHome() {
    countdown?.cancel()
    countdown = null
    startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    finish()
  }

  private fun labelOf(pkg: String): String? =
    try {
      packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString()
    } catch (_: PackageManager.NameNotFoundException) {
      null
    }

  // --- Small view helpers (no XML layouts, so the module stays self-contained) ---

  private fun taskRow(task: OpenTask, first: Boolean): View {
    val (size, color, bold) = when (task.importance) {
      "high" -> Triple(20f, INK, true)
      "low" -> Triple(15f, MUTED, false)
      else -> Triple(17f, INK, false)
    }
    return LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      if (!first) setPadding(0, dp(12), 0, 0)
      addView(
        View(this@BlockedActivity).apply {
          background = GradientDrawable().apply {
            cornerRadius = dp(7).toFloat()
            setStroke(dp(2), MUTED)
          }
          layoutParams = LinearLayout.LayoutParams(dp(20), dp(20)).apply { marginEnd = dp(14) }
        },
      )
      addView(
        text(task.text, size, color, bold).apply {
          layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        },
      )
    }
  }

  private fun column() = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

  private fun scroll(content: LinearLayout) =
    ScrollView(this).apply {
      setBackgroundColor(BG)
      isFillViewport = true
      content.gravity = content.gravity or Gravity.CENTER_VERTICAL
      content.setPadding(dp(28), dp(56), dp(28), dp(40))
      addView(content, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT))
    }

  private fun spacer(heightDp: Int) =
    View(this).apply { layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(heightDp)) }

  private fun text(value: String, sizeSp: Float, color: Int, bold: Boolean = false) =
    TextView(this).apply {
      text = value
      setTextColor(color)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
      if (bold) typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
    }

  private fun rounded(color: Int, radiusDp: Int) =
    GradientDrawable().apply {
      cornerRadius = dp(radiusDp).toFloat()
      setColor(color)
    }

  private fun pill(label: String, filled: Boolean, onClick: () -> Unit) =
    TextView(this).apply {
      text = label
      gravity = Gravity.CENTER
      setTextColor(if (filled) ON_ACCENT else INK)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
      typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
      paintFlags = paintFlags or Paint.ANTI_ALIAS_FLAG
      background = GradientDrawable().apply {
        cornerRadius = dp(999).toFloat()
        setColor(if (filled) BLUE else BG)
        if (!filled) setStroke(dp(2), MUTED)
      }
      layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(56))
      isClickable = true
      setOnClickListener { onClick() }
    }

  private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
