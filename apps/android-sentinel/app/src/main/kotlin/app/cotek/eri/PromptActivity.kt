package app.cotek.eri

import android.app.Activity
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import org.json.JSONObject

/**
 * One screen, one question. The answer is given on the web app, where the
 * window lives; this phone never decides how one ends.
 */
class PromptActivity : Activity() {
    private lateinit var store: Store
    private val ui = Handler(Looper.getMainLooper())
    private var drawn = ""

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        store = Store(this)
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
    }

    override fun onResume() {
        super.onResume()
        Sync.refresh(this)
        draw()
        ui.postDelayed(refresh, 1_000)
    }

    override fun onPause() {
        super.onPause()
        ui.removeCallbacks(refresh)
    }

    private val refresh = object : Runnable {
        override fun run() {
            Sync.refresh(this@PromptActivity, notSooner = 45_000)
            if (standing() != drawn) draw()
            ui.postDelayed(this, 1_000)
        }
    }

    private fun standing(): String = store.windows().joinToString { "${it.getString("key")} ${state(it)} ${left(it) / 60_000}" }

    private enum class State { WAITING, OPEN, ANSWERING, CLOSED }

    private fun left(window: JSONObject): Long = maxOf(0L, window.getLong("expires") - System.currentTimeMillis())

    private fun state(window: JSONObject): State = when {
        window.getLong("expires") == 0L -> State.WAITING
        left(window) == 0L -> State.CLOSED
        window.optBoolean("opened") -> State.ANSWERING
        else -> State.OPEN
    }

    private fun draw() {
        // A closed window is told once, then forgotten here. The record is on the web app.
        val old = System.currentTimeMillis() - 12 * 60 * 60_000L
        store.windows().filter { state(it) == State.CLOSED && it.getLong("expires") < old }.forEach { store.dropWindow(it.getString("key")) }

        val windows = store.windows().sortedWith(compareBy({ state(it) == State.CLOSED }, { it.getLong("expires") }))
        val page = Page(this)
        page.mark()
        if (windows.isEmpty()) {
            page.eyebrow("Nothing is open")
            page.title("There is no window to answer.")
            page.body("What was flagged has been answered, or its window has closed.")
            page.button("Close", primary = false, top = 28) { finish() }
        }
        windows.forEachIndexed { i, window -> if (i == 0) question(page, window) else page.card(top = 32) { question(this, window) } }
        page.show(keepPlace = true)
        drawn = standing()
    }

    private fun question(page: Page, window: JSONObject) = with(page) {
        val at = Times.clock(this@PromptActivity, window.getLong("at"))
        val expires = window.getLong("expires")
        when (state(window)) {
            State.CLOSED -> {
                eyebrow("The window closed")
                title("It closed at ${Times.clock(this@PromptActivity, expires)}.")
                body("Something was flagged at $at. If you answered on the website, he has your answer. If not, he is told that it was not disclosed.")
                button("Open the website", primary = false, top = 24) { Links.open(this@PromptActivity, Links.home()) }
            }
            State.ANSWERING -> {
                eyebrow("Something was flagged")
                title("You went to answer it.")
                body("If you finished there, nothing is left to do here. If not, you have until ${Times.clock(this@PromptActivity, expires)}.")
                answers(this, window)
            }
            State.OPEN -> {
                eyebrow("Something was flagged")
                title("Do you want to tell him yourself?")
                body("It was flagged at $at. Nothing has been sent to him. You have until ${Times.clock(this@PromptActivity, expires)}, ${minutes(left(window))} from now.")
                answers(this, window)
            }
            State.WAITING -> {
                eyebrow("Something was flagged")
                title("Do you want to tell him yourself?")
                body("It was flagged at $at. This phone has not reached Ẹ̀rí yet, so nobody knows and your window has not started. It starts when the phone is online.")
                button("Try again now", top = 24) { Sync.run(this@PromptActivity, checkIn = false) }
            }
        }
    }

    private fun answers(page: Page, window: JSONObject) = with(page) {
        button("Tell him yourself", top = 28) { answer(window, contest = false) }
        button("This was a false positive", primary = false, top = 12) { answer(window, contest = true) }
        body("Either way he hears about it. A false positive is passed on with your word that it was one. The website opens for you to finish, and may ask you to sign in.", top = 16)
    }

    private fun answer(window: JSONObject, contest: Boolean) {
        window.put("opened", true)
        store.saveWindow(window)
        Notices.clearWindow(this, window.getString("key"))
        Links.open(this, Links.window(window, contest))
    }

    private fun minutes(left: Long): String {
        val n = (left + 59_999) / 60_000
        return if (n == 1L) "1 minute" else "$n minutes"
    }
}
