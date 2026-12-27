package app.cotek.eri

import android.app.Activity
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.graphics.fonts.Font
import android.graphics.fonts.FontFamily
import android.os.Build
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/** The brand, in plain Android views. See docs/BRAND.md. No library, so nothing to keep up with. */
object Type {
    private var serif: Typeface? = null
    private var mono: Typeface? = null

    fun serif(context: Context): Typeface = serif ?: build(context, R.font.playfair, R.font.playfair_ext, R.font.yoruba).also { serif = it }
    fun mono(context: Context): Typeface = mono ?: build(context, R.font.yoruba, R.font.plex_mono, R.font.plex_mono_ext).also { mono = it }

    /** The Yoruba file carries the marks that the other two families lack. */
    private fun build(context: Context, vararg files: Int): Typeface {
        fun family(id: Int) = FontFamily.Builder(Font.Builder(context.resources, id).build()).build()
        val builder = Typeface.CustomFallbackBuilder(family(files[0]))
        for (id in files.drop(1)) builder.addCustomFallback(family(id))
        return builder.setSystemFallback("sans-serif").build()
    }
}

class Page(private val activity: Activity) {
    val column = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }

    fun dp(value: Int): Int = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), activity.resources.displayMetrics).toInt()

    private fun add(view: View, top: Int, width: Int = MATCH_PARENT) {
        column.addView(view, LinearLayout.LayoutParams(width, WRAP_CONTENT).apply { topMargin = dp(top) })
    }

    fun mark() = add(
        ImageView(activity).apply {
            setImageResource(R.drawable.mark)
            contentDescription = "Ẹ̀rí"
            adjustViewBounds = true
            maxHeight = dp(40)
        }, 0, dp(40),
    )

    fun eyebrow(words: String, top: Int = 28) = text(words.uppercase(), R.color.steel, 11f, top).apply { letterSpacing = 0.18f }

    fun title(words: String, top: Int = 12) = text(words, R.color.ink, 28f, top).apply {
        typeface = Type.serif(activity)
        setLineSpacing(0f, 1.08f)
        if (Build.VERSION.SDK_INT >= 28) isAccessibilityHeading = true
    }

    fun body(words: String, top: Int = 14, color: Int = R.color.muted) = text(words, color, 14f, top).apply { setLineSpacing(0f, 1.35f) }

    fun text(words: String, color: Int, size: Float, top: Int): TextView {
        val view = TextView(activity).apply {
            text = words
            setTextColor(activity.getColor(color))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
            typeface = Type.mono(activity)
        }
        add(view, top)
        return view
    }

    fun button(words: String, primary: Boolean = true, top: Int = 20, press: () -> Unit): Button {
        val line = activity.getColor(if (primary) R.color.steel else R.color.border)
        val view = Button(activity).apply {
            text = words
            isAllCaps = false
            gravity = Gravity.CENTER
            minHeight = dp(50)
            stateListAnimator = null
            setPadding(dp(16), dp(12), dp(16), dp(12))
            setTextColor(activity.getColor(if (primary) R.color.steel else R.color.ink))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            typeface = Type.mono(activity)
            background = RippleDrawable(
                ColorStateList.valueOf(activity.getColor(R.color.ripple)),
                GradientDrawable().apply { setStroke(dp(1), line); setColor(activity.getColor(R.color.surface)) },
                null,
            )
            setOnClickListener { press() }
        }
        add(view, top)
        return view
    }

    fun link(words: String, top: Int = 10, press: () -> Unit): TextView = text(words, R.color.muted, 13f, top).apply {
        paint.isUnderlineText = true
        minHeight = dp(48)
        gravity = Gravity.CENTER_VERTICAL
        isClickable = true
        isFocusable = true
        accessibilityDelegate = object : View.AccessibilityDelegate() {
            override fun onInitializeAccessibilityNodeInfo(host: View, info: android.view.accessibility.AccessibilityNodeInfo) {
                super.onInitializeAccessibilityNodeInfo(host, info)
                info.className = Button::class.java.name
            }
        }
        setOnClickListener { press() }
    }

    /** A bordered panel. Colour carries state and nothing else. */
    fun card(line: Int = R.color.border, top: Int = 20, inside: Page.() -> Unit) {
        val page = Page(activity)
        page.column.setPadding(dp(18), dp(18), dp(18), dp(18))
        page.column.background = GradientDrawable().apply { setStroke(dp(1), activity.getColor(line)); setColor(activity.getColor(R.color.surface)) }
        page.inside()
        add(page.column, top)
    }

    fun field(view: View, top: Int = 14) = add(view, top)

    /** Puts the page on screen, clear of the clock, the buttons and the keyboard. */
    /** `keepPlace` when the same page is drawn again under his finger, and not a new one. */
    fun show(keepPlace: Boolean = false): ScrollView {
        val place = if (keepPlace) shown(activity)?.scrollY ?: 0 else 0
        val scroll = ScrollView(activity).apply { isFillViewport = true }
        column.setPadding(dp(24), dp(28), dp(24), dp(32))
        val holder = FrameLayout(activity)
        holder.addView(column, FrameLayout.LayoutParams(minOf(dp(560), activity.resources.displayMetrics.widthPixels), WRAP_CONTENT, Gravity.CENTER_HORIZONTAL))
        scroll.addView(holder, FrameLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        scroll.setBackgroundColor(activity.getColor(R.color.bg))
        scroll.setOnApplyWindowInsetsListener { view, insets ->
            if (Build.VERSION.SDK_INT >= 30) {
                val bars = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            } else {
                @Suppress("DEPRECATION")
                view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            }
            insets
        }
        activity.setContentView(scroll)
        scroll.requestApplyInsets()
        if (place > 0) scroll.post { scroll.scrollTo(0, place) }
        return scroll
    }

    private fun shown(activity: Activity): ScrollView? =
        (activity.findViewById<android.view.ViewGroup>(android.R.id.content))?.getChildAt(0) as? ScrollView
}
