package app.cotek.eri

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.text.InputFilter
import android.text.InputType
import android.view.inputmethod.EditorInfo
import android.widget.EditText
import android.widget.TextView
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher

/**
 * The few screens there are: what this is, pairing, permissions, how it stands.
 * Everything reflective lives on the web app.
 */
class MainActivity : Activity() {
    private enum class Screen { WELCOME, PAIR, SETUP, ALLOW, HOME, LOOKS, ABOUT, LICENCES, ENDED }

    private lateinit var store: Store
    private var screen = Screen.WELCOME
    private var code = ""
    private var label = "My phone"
    private var problem: String? = null
    private var pairing = false
    private var asked = false
    private val ui = Handler(Looper.getMainLooper())
    private var backCallback: Any? = null

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        store = Store(this)
        if (Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false)
        screen = state?.getString("screen")?.let { Screen.valueOf(it) } ?: first()
        code = state?.getString("code") ?: ""
        label = state?.getString("label") ?: label
        asked = state?.getBoolean("asked") ?: false
        if (state == null) allowIfAsked(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        allowIfAsked(intent)
    }

    /** He tapped the notification that says it is off. */
    private fun allowIfAsked(intent: Intent) {
        if (intent.action == ALLOW && store.paired && !LookService.on(this)) screen = Screen.ALLOW
    }

    override fun onSaveInstanceState(out: Bundle) {
        super.onSaveInstanceState(out)
        out.putString("screen", screen.name)
        out.putString("code", code)
        out.putString("label", label)
        out.putBoolean("asked", asked)
    }

    private fun first(): Screen = when (store.status) {
        Store.Status.NEW -> Screen.WELCOME
        Store.Status.PAIRED -> if (store.ready) Screen.HOME else Screen.SETUP
        else -> Screen.ENDED
    }

    override fun onResume() {
        super.onResume()
        if (store.paired) {
            Clock.start(this)
            SentinelService.start(this)
            Sync.refresh(this)
        }
        // Something may have changed while he was in Android's settings.
        if (screen == Screen.ALLOW && LookService.on(this)) screen = first()
        if (!fits()) screen = first()
        draw()
        ui.post(refresh)
    }

    override fun onPause() {
        super.onPause()
        ui.removeCallbacks(refresh)
    }

    private fun fits(): Boolean = when (screen) {
        Screen.ABOUT, Screen.LICENCES, Screen.PAIR -> true
        Screen.SETUP, Screen.ALLOW, Screen.HOME, Screen.LOOKS -> store.paired
        Screen.WELCOME -> store.status == Store.Status.NEW
        Screen.ENDED -> !store.paired && store.status != Store.Status.NEW
    }

    private var drawn = ""
    private val refresh = object : Runnable {
        override fun run() {
            Sync.refresh(this@MainActivity, notSooner = 45_000)
            if (screen == Screen.LOOKS && Looks.last().firstOrNull()?.at != newest) draw()
            if (screen == Screen.ALLOW && LookService.on(this@MainActivity)) go(first())
            if ((screen == Screen.HOME || screen == Screen.SETUP) && standing() != drawn) {
                if (!fits()) screen = first()
                draw()
            }
            ui.postDelayed(this, 1_000)
        }
    }

    /** What the page depends on, so it is only redrawn when something is different. */
    private fun standing(): String = listOf(
        store.status, LookService.on(this), SentinelService.looking, SentinelService.stuck, store.openGaps().map { listOf(it.reason, it.minutes, it.told) }, store.lastCheckIn, store.windows().size, store.queue().size,
        notificationsOn(), unrestricted(), AppSwitches.allowed(this), (System.currentTimeMillis() - store.lastCheckIn) / 60_000,
    ).joinToString()

    private fun go(next: Screen) {
        screen = next
        problem = null
        draw()
    }

    private var last: Screen? = null

    private fun draw() {
        val page = Page(this)
        when (screen) {
            Screen.WELCOME -> welcome(page)
            Screen.PAIR -> pair(page)
            Screen.SETUP -> setup(page)
            Screen.ALLOW -> allow(page)
            Screen.HOME -> home(page)
            Screen.LOOKS -> looks(page)
            Screen.ABOUT -> about(page)
            Screen.LICENCES -> licences(page)
            Screen.ENDED -> ended(page)
        }
        page.show(keepPlace = last == screen)
        last = screen
        drawn = standing()
        watchBack()
    }

    /* ── What this is ─────────────────────────────────────────────────── */

    private fun welcome(page: Page) = with(page) {
        mark()
        eyebrow("Ẹ̀rí on this phone")
        title("You are installing this on yourself.")
        body(Copy.WHAT_IT_DOES)
        body(Copy.WHAT_IT_SENDS)
        body(Copy.WHO_HEARS)
        body(Copy.NEVER_HIDDEN)
        body("If somebody else is asking you to install this, stop here.", color = R.color.ink)
        button("I am doing this myself", top = 28) { go(Screen.PAIR) }
        link("Read the terms") { Links.open(this@MainActivity, Links.terms()) }
    }

    /* ── Pairing ──────────────────────────────────────────────────────── */

    private fun pair(page: Page) = with(page) {
        eyebrow("Pair this phone", top = 0)
        title("Type the code from the website.")
        body("Sign in at ${Config.BASE.substringAfter("://")}, open Devices and press Add a device. The code works once, for fifteen minutes.")
        button("Open the website", primary = false) { Links.open(this@MainActivity, Links.devices()) }

        text("Pairing code", R.color.muted, 12f, 26)
        val codeField = input(this, code, "Pairing code", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS, 32) { code = it }
        codeField.letterSpacing = 0.2f
        text("What to call this phone", R.color.muted, 12f, 18)
        val labelField = input(this, label, "What to call this phone", InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES, 40) { label = it }
        body("If it goes quiet, he is told by this name.", top = 8)
        labelField.imeOptions = EditorInfo.IME_ACTION_DONE

        problem?.let { body(it, top = 18, color = R.color.alert) }
        button(if (pairing) "Pairing" else "Pair this phone") { register() }.isEnabled = !pairing
    }

    private fun input(page: Page, value: String, name: String, type: Int, max: Int, changed: (String) -> Unit): EditText {
        val field = EditText(this).apply {
            setText(value)
            contentDescription = name
            inputType = type
            filters = arrayOf(InputFilter.LengthFilter(max))
            setSingleLine()
            setTextColor(getColor(R.color.ink))
            textSize = 18f
            typeface = Type.mono(this@MainActivity)
            setPadding(page.dp(14), page.dp(12), page.dp(14), page.dp(12))
            background = GradientDrawable().apply { setStroke(page.dp(1), getColor(R.color.border)); setColor(getColor(R.color.surface)) }
            addTextChangedListener(object : android.text.TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) = Unit
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) = changed(s?.toString() ?: "")
                override fun afterTextChanged(s: android.text.Editable?) = Unit
            })
        }
        page.field(field, 8)
        return field
    }

    private fun register() {
        val typed = code.uppercase().filter { it in 'A'..'Z' || it in '0'..'9' || it == '-' }
        val name = label.trim().ifEmpty { "My phone" }
        if (typed.length < 6) {
            problem = "That is not a whole code yet."
            draw()
            return
        }
        pairing = true
        problem = null
        draw()
        val app = applicationContext
        Thread {
            val said = Pairing.pair(app, typed, name)
            ui.post {
                pairing = false
                if (said == null) {
                    code = ""
                    SentinelService.start(app)
                    Clock.start(app)
                    screen = Screen.SETUP
                }
                problem = said
                if (!isFinishing) draw()
            }
        }.start()
    }

    /* ── Permissions, one at a time and each explained ────────────────── */

    private fun setup(page: Page) = with(page) {
        eyebrow("Paired", top = 0)
        title("Four things to allow.")
        body("Each one is yours to give. The first two are needed. Without the others it still works, less well.")

        step(
            this, "1. Notifications", notificationsOn(), "Allow notifications",
            "So that you hear first when something is flagged, and can always see that Ẹ̀rí is running.",
        ) { allowNotifications() }

        step(
            this, "2. The screen", LookService.on(this@MainActivity), "Read how it sees",
            "You allow this once. Read what it is for first, because Android gives a strong warning about it.",
        ) { go(Screen.ALLOW) }

        step(
            this, "3. Running in the background", unrestricted(), "Let it keep running",
            "Phones put quiet apps to sleep. If this one sleeps, he is told your phone went quiet when it did not.",
        ) { allowBackground() }

        step(
            this, "4. Moving between apps", AppSwitches.allowed(this@MainActivity), "Open the setting",
            "Optional. Lets Ẹ̀rí look sooner when you change apps, and notice restless switching. It never keeps or sends which apps." +
                if (Build.VERSION.SDK_INT >= 33) "\n\nIf Android says it is restricted: open Settings, Apps, Ẹ̀rí, the three dots, Allow restricted settings. Then come back." else "",
        ) { launch(Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS, Uri.parse("package:$packageName"))) }

        if (LookService.on(this@MainActivity) && notificationsOn()) {
            button("Done", top = 28) { store.ready = true; go(Screen.HOME) }
        } else {
            body("The first two are still to do.", top = 28)
        }
    }

    /** Said here in full and agreed to here, before Android's own page is opened. */
    private fun allow(page: Page) = with(page) {
        eyebrow("The screen", top = 0)
        title("Allow it once.")
        body(Copy.HOW_IT_SEES)
        body(Copy.WHAT_IT_NEVER_ASKED_FOR)
        body(Copy.WHEN_IT_IS_OFF)
        body("Android will say that Ẹ̀rí can have full control of the phone. It says that about every app with this permission. Some bank apps do not open while any app has it.")
        card {
            text("In Android's settings", R.color.ink, 15f, 0)
            body("1. Find Ẹ̀rí. On a Samsung, open Installed apps first.\n2. Switch it on and press Allow.\n3. Come back here.", top = 8)
        }
        button("I agree. Open the setting", top = 24) { openAllow() }
        button("Not now", primary = false, top = 12) { go(first()) }
        if (Build.VERSION.SDK_INT >= 33) {
            card {
                text("If Android says it is restricted", R.color.ink, 15f, 0)
                body("Android first holds this back for an app that did not come from a store.\n\n1. Try the switch once, so that Android says so.\n2. Open Ẹ̀rí's page with the button below.\n3. Press the three dots at the top, then Allow restricted settings.\n4. Come back and open the setting again.", top = 8)
                button("Open Ẹ̀rí's page", primary = false, top = 16) { launch(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))) }
            }
        }
    }

    /** Android has no way to open the one switch, only the list. On some phones this points at the right line. */
    private fun openAllow() {
        val mine = android.content.ComponentName(this, LookService::class.java).flattenToString()
        launch(
            Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                .putExtra(":settings:fragment_args_key", mine)
                .putExtra(":settings:show_fragment_args", Bundle().apply { putString(":settings:fragment_args_key", mine) }),
        )
    }

    private fun step(page: Page, name: String, done: Boolean, action: String, why: String, press: () -> Unit) =
        page.card(line = if (done) R.color.steel else R.color.border) {
            text(name, R.color.ink, 15f, 0)
            body(why, top = 8)
            if (done) text("Allowed", R.color.steel, 13f, 14) else button(action, top = 16, press = press)
        }

    /* ── How it stands ────────────────────────────────────────────────── */

    private fun home(page: Page) = with(page) {
        mark()
        val on = LookService.on(this@MainActivity)
        eyebrow("This phone")
        val stuck = on && SentinelService.stuck
        title(if (stuck) "Ẹ̀rí cannot see the screen." else if (on) "Ẹ̀rí can see the screen." else "Ẹ̀rí is switched off.")
        if (stuck) {
            body("Android has stopped it from looking, though its switch is still on. While you use the phone like this, it is counted and reported as Android's doing, not yours.")
            body("1. Open the setting and find Ẹ̀rí.\n2. Switch it off, then on again, and press Allow.\n3. Come back here.")
            button("Open the setting") { openAllow() }
        }
        if (!on) {
            body("While you use the phone like this, it is counted and reported: that it was off, and for how long.")
            button("Switch it on") { go(Screen.ALLOW) }
        }

        val now = System.currentTimeMillis()
        val open = store.windows().filter { it.getLong("expires") == 0L || it.getLong("expires") > now }
        if (open.isNotEmpty()) {
            card(line = R.color.steel) {
                text(if (open.size == 1) "A window is open." else "${open.size} windows are open.", R.color.ink, 15f, 0)
                body("Something was flagged. You can still tell him yourself.", top = 8)
                button("Answer", top = 16) { startActivity(Intent(this@MainActivity, PromptActivity::class.java)) }
            }
        }

        card {
            fact(this, "Last check-in", if (store.lastCheckIn == 0L) "Not yet" else Times.ago(now - store.lastCheckIn), 0)
            fact(this, "Waiting to be sent", store.queue().size.let { if (it == 0) "Nothing" else "$it" }, 14)
            fact(this, "Notifications", if (notificationsOn()) "On" else "Off. You would not hear first.", 14)
            fact(this, "Background", if (unrestricted()) "Allowed" else "Restricted. It may go quiet.", 14)
            for (gap in store.openGaps().filter { it.told }) {
                val since = Times.clock(this@MainActivity, gap.startedAt)
                val used = if (gap.minutes == 1) "1 minute" else "${gap.minutes} minutes"
                val said = when (gap.reason) {
                    Gaps.Reason.OFF -> "Off since $since. In use for $used of that."
                    Gaps.Reason.STOPPED -> "The app was stopped at $since."
                    Gaps.Reason.BLOCKED -> "Android has given no picture since $since. In use for $used of that."
                    Gaps.Reason.HIDDEN -> "$used on hidden screens since $since."
                }
                fact(this, "Reported", said, 14)
            }
        }
        button("Check in now", primary = false) { Sync.run(this@MainActivity, checkIn = true) { ui.post { if (screen == Screen.HOME) draw() } } }
        button("Open the website", primary = false, top = 12) { Links.open(this@MainActivity, Links.home()) }
        link("How the last looks went", top = 16) { go(Screen.LOOKS) }
        link("Permissions", top = 0) { go(Screen.SETUP) }
        link("What this app does, and how to stop it", top = 0) { go(Screen.ABOUT) }
    }

    private fun fact(page: Page, name: String, value: String, top: Int) {
        page.text(name, R.color.muted, 12f, top)
        page.text(value, R.color.ink, 14f, 3)
    }

    /* ── How the last looks went ──────────────────────────────────────── */

    private var newest = 0L

    /** For the time being, while Ẹ̀rí is being tried out: whether a miss was a look that failed, or one that judged wrongly. */
    private fun looks(page: Page) = with(page) {
        val all = Looks.last()
        newest = all.firstOrNull()?.at ?: 0L
        eyebrow("The last looks", top = 0)
        title("What each one came to.")
        body("Numbers only, kept on this phone until the app stops, and never sent. 0 is ordinary and 100 is explicit. It asks you at ${percent(Judge.THRESHOLD)}, reached twice within half a minute.")
        if (all.isEmpty()) {
            body("It has not looked yet.", color = R.color.ink)
        } else {
            val judged = all.filter { it.sight == Watcher.Sight.SEEN }
            val fresh = judged.filter { !it.same }
            card {
                val top = judged.maxByOrNull { it.score.total }
                fact(this, "Looks since ${Times.clock(this@MainActivity, all.last().at)}", "${all.size}", 0)
                fact(this, "Could see", "${judged.size}", 14)
                fact(this, "Hidden by the app on the screen", "${all.count { it.sight == Watcher.Sight.HIDDEN }}", 14)
                fact(this, "Got no picture", "${all.count { it.sight == Watcher.Sight.NOTHING }}", 14)
                if (top != null) fact(this, "Highest", "${percent(top.score.total)} at ${Times.exact(top.at)}", 14)
                if (fresh.isNotEmpty()) fact(this, "Time for one look", "${fresh.map { it.millis }.sorted()[fresh.size / 2]} ms, longest ${fresh.maxOf { it.millis }} ms", 14)
            }
            text("Time, result, the two models, pictures judged", R.color.muted, 11f, 22)
            for (look in all.filter { !it.same }.take(40)) {
                val said = when (look.sight) {
                    Watcher.Sight.SEEN -> "${percent(look.score.total)}  (${percent(look.score.first)} and ${percent(look.score.second)})  ${look.score.parts}"
                    Watcher.Sight.HIDDEN -> "hidden"
                    Watcher.Sight.NOTHING -> "no picture"
                }
                text("${Times.exact(look.at)}  $said", if (look.score.total >= Judge.THRESHOLD) R.color.amber else R.color.ink, 13f, 8)
            }
        }
        button("Back", top = 24) { go(first()) }
    }

    private fun percent(value: Double): String = Math.round(value * 100).toString()

    /* ── The whole account of it ──────────────────────────────────────── */

    private fun about(page: Page) = with(page) {
        eyebrow("What this app does", top = 0)
        title("Plainly.")
        body(Copy.WHAT_IT_DOES)
        body(Copy.WHAT_IT_SENDS)
        body("It also sends, every fifteen minutes, that it is still here and whether it can see. And now and then a circumstance, such as a late hour. Those are for you, and he never sees them one by one.")
        body(Copy.WHO_HEARS)
        body(Copy.WHEN_IT_IS_OFF)
        body(Copy.HOW_IT_SEES)
        body(Copy.WHAT_IT_NEVER_ASKED_FOR)
        body(Copy.WHAT_IT_CANNOT_SEE)
        body(Copy.NEVER_HIDDEN)
        eyebrow("To stop")
        body("Retire this phone under Devices on the website, then remove the app. He is told that you retired it. If you only remove the app, he is told that this phone went quiet.")
        button("Open Devices", primary = false) { Links.open(this@MainActivity, Links.devices()) }
        link("Privacy", top = 16) { Links.open(this@MainActivity, Links.privacy()) }
        link("Terms", top = 0) { Links.open(this@MainActivity, Links.terms()) }
        link("Licences", top = 0) { go(Screen.LICENCES) }
        text("Version ${Config.VERSION}, classifier ${Classifier.VERSION}.\n\nThe classifier is built from nsfwjs, © Infinite Red, MIT licence, and open_nsfw, © Yahoo Inc., BSD licence. It runs on ONNX Runtime, © Microsoft, MIT licence. Signing by Tink, © Google, Apache licence. Type: IBM Plex Mono, Playfair Display and JetBrains Mono, SIL Open Font Licence.\n\nA COTEK product.", R.color.muted, 11f, 20)
        button("Back", top = 24) { go(first()) }
    }

    private fun licences(page: Page) = with(page) {
        eyebrow("Licences", top = 0)
        title("What this app is built from.")
        text(assets.open("licences.txt").use { it.readBytes().toString(Charsets.UTF_8) }, R.color.muted, 11f, 20)
        button("Back", top = 24) { go(Screen.ABOUT) }
    }

    private fun ended(page: Page) = with(page) {
        mark()
        val (title, words) = Copy.ended(store.status)
        eyebrow("Stopped")
        title(title)
        body(words)
        button("Pair this phone again", top = 28) { go(Screen.PAIR) }
        button("Open the website", primary = false, top = 12) { Links.open(this@MainActivity, Links.home()) }
        link("Remove Ẹ̀rí from this phone", top = 16) { launch(Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName"))) }
    }

    /* ── Asking Android ───────────────────────────────────────────────── */

    private fun notificationsOn(): Boolean = (getSystemService(NOTIFICATION_SERVICE) as NotificationManager).areNotificationsEnabled()

    private fun unrestricted(): Boolean = (getSystemService(POWER_SERVICE) as PowerManager).isIgnoringBatteryOptimizations(packageName)

    private fun allowNotifications() {
        val canAsk = Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        // Android asks twice at most. After that only its settings can change it.
        if (canAsk && (!asked || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            asked = true
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        } else {
            launch(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName))
        }
    }

    override fun onRequestPermissionsResult(request: Int, permissions: Array<out String>, results: IntArray) {
        // The running notification could not be shown until now.
        SentinelService.start(this)
        draw()
    }

    @SuppressLint("BatteryLife")
    private fun allowBackground() = launch(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))

    private fun launch(intent: Intent) {
        try {
            startActivity(intent)
        } catch (_: android.content.ActivityNotFoundException) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }
    }

    /* ── Back ─────────────────────────────────────────────────────────── */

    private fun previous(): Screen? = when (screen) {
        Screen.PAIR -> if (store.status == Store.Status.NEW) Screen.WELCOME else Screen.ENDED
        Screen.ABOUT, Screen.LOOKS, Screen.ALLOW -> first()
        Screen.LICENCES -> Screen.ABOUT
        Screen.SETUP -> if (store.ready) Screen.HOME else null
        else -> null
    }

    private fun watchBack() {
        if (Build.VERSION.SDK_INT < 33) return
        val wanted = previous() != null
        if (wanted && backCallback == null) {
            val callback = OnBackInvokedCallback { previous()?.let { go(it) } }
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback)
            backCallback = callback
        } else if (!wanted && backCallback != null) {
            onBackInvokedDispatcher.unregisterOnBackInvokedCallback(backCallback as OnBackInvokedCallback)
            backCallback = null
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val back = previous()
        @Suppress("DEPRECATION")
        if (back == null) super.onBackPressed() else go(back)
    }

    companion object {
        /** Open on the page that asks for the screen. */
        const val ALLOW = "app.cotek.eri.ALLOW"
    }
}
