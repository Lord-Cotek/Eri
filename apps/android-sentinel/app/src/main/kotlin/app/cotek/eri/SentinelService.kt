package app.cotek.eri

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.KeyguardManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.PowerManager

/**
 * The part that runs. Its notification is always there and says so.
 *
 * While he uses the phone it looks every few seconds, sooner after he moves to
 * another app. While the phone is locked it does nothing at all.
 */
class SentinelService : Service() {
    private lateinit var store: Store
    private lateinit var thread: HandlerThread
    private lateinit var loop: Handler
    private lateinit var signals: Signals
    private lateinit var switches: AppSwitches
    private lateinit var judge: Judge
    private lateinit var gaps: Gaps

    // All of these belong to the loop thread.
    private var watcher: Watcher? = null
    private var classifier: Classifier? = null
    private var ticking = false
    private var nextLook = 0L
    private var eyes = Gaps.Eyes.BLOCKED

    /** Until when the last event was seen to go on, and until when that has been said. */
    private val again = Again()
    private var seenUntil = 0L
    private var saidUntil = 0L
    private var triedAt = 0L
    private var lastTick = 0L
    private var closing = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        val mentioned = store.mentioned()
        signals = Signals(mentioned)
        switches = AppSwitches(this)
        judge = Judge(store.lastSeenAt)
        gaps = Gaps(store.openGaps())
        stoppedBefore()
        thread = HandlerThread("eri").apply { start() }
        loop = Handler(thread.looper)
        registerReceiver(events, IntentFilter().apply {
            addAction(Intent.ACTION_USER_PRESENT)
            addAction(Intent.ACTION_SCREEN_ON)
            addAction(Intent.ACTION_SCREEN_OFF)
        })
        (getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager).registerDefaultNetworkCallback(online)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (!store.paired) {
            // Android still expects the notification it was promised.
            show()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        show()
        loop.post { wake() }
        return START_STICKY
    }

    private fun show() {
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        try {
            startForeground(Notices.RUNNING, Notices.running(this, LookService.on(this), stuck), type)
        } catch (_: IllegalStateException) {
            // Android will not have it from the background just now. The next tick tries again.
        }
    }

    /**
     * Stopped in Android's settings, nothing of this app runs until he opens it
     * again. Android remembers when that was, so it can be said afterwards.
     */
    private fun stoppedBefore() {
        if (store.exitSeen == 0L) {
            // The first time this version runs. What ended an older one is not looked into.
            store.exitSeen = System.currentTimeMillis()
            return
        }
        val manager = getSystemService(ACTIVITY_SERVICE) as ActivityManager
        val last = manager.getHistoricalProcessExitReasons(packageName, 0, 1).firstOrNull() ?: return
        if (last.timestamp <= store.exitSeen) return
        store.exitSeen = last.timestamp
        val updated = packageManager.getPackageInfo(packageName, 0).lastUpdateTime
        if (!store.paired || !store.ready || last.reason != ApplicationExitInfo.REASON_USER_REQUESTED) return
        // An update stops it too, for a moment.
        if (kotlin.math.abs(updated - last.timestamp) < Gaps.STOPPED_AFTER) return
        if (System.currentTimeMillis() - last.timestamp < Gaps.STOPPED_AFTER) return
        gaps.stopped(last.timestamp)
        store.saveOpenGaps(gaps.open)
        Sync.run(this, checkIn = true)
    }

    /* ── The loop ─────────────────────────────────────────────────────── */

    private fun wake() {
        if (ticking || !inUse()) return
        ticking = true
        lastTick = 0L
        tick()
    }

    private fun tick() {
        if (closing || !inUse() || !store.paired) {
            ticking = false
            return
        }
        val now = System.currentTimeMillis()
        say(signals.inUse(now, charging()), now)

        val moved = switches.poll(now)
        repeat(moved) { say(signals.switched(now), now) }
        if (moved > 0) nextLook = minOf(nextLook, now + 1_500)

        val passed = if (lastTick == 0L) 0L else (now - lastTick).coerceIn(0, MOST_PASSED)
        lastTick = now
        val service = LookService.here
        if (!LookService.on(this)) {
            if (eyes != Gaps.Eyes.OFF) turnedOff()
            eyes = Gaps.Eyes.OFF
        } else if (service == null) {
            eyes = Gaps.Eyes.BLOCKED
        } else {
            if (eyes == Gaps.Eyes.OFF) nextLook = 0L
            if (now >= nextLook) {
                nextLook = now + EVERY
                look(service, now)
            }
        }
        if (looking != (eyes == Gaps.Eyes.SEEING || eyes == Gaps.Eyes.HIDDEN)) {
            looking = !looking
            show()
        }
        account(now, passed)
        if (stuck != gaps.stuck) {
            stuck = gaps.stuck
            show()
            if (stuck && store.ready) Notices.askAgain(this) else if (!stuck && LookService.on(this)) Notices.clearAsk(this)
        }
        if (now - seenUntil > Judge.CONFIRM_WITHIN) stillGoing()
        // Android may hold the next try back for minutes, and he is using the phone now.
        if (now - triedAt >= TRY_AGAIN && (store.finishedGaps().isNotEmpty() || store.queue().isNotEmpty())) {
            triedAt = now
            Sync.run(this, checkIn = store.finishedGaps().isNotEmpty())
        }
        loop.postDelayed({ tick() }, STEP)
    }

    private fun look(service: LookService, now: Long) {
        val watcher = watcher ?: Watcher(Classifier(this).also { classifier = it }).also { watcher = it }
        val sight = try {
            watcher.look(service)
        } catch (_: RuntimeException) {
            Watcher.Sight.NOTHING
        }
        val score = watcher.score.total
        Looks.add(Looks.Look(now, sight, watcher.score, watcher.same, System.currentTimeMillis() - now))
        Hooks.looked(sight, score, System.currentTimeMillis() - now)
        eyes = when (sight) {
            Watcher.Sight.SEEN -> Gaps.Eyes.SEEING
            Watcher.Sight.HIDDEN -> Gaps.Eyes.HIDDEN
            Watcher.Sight.NOTHING -> Gaps.Eyes.BLOCKED
        }
        if (sight != Watcher.Sight.SEEN) return
        val event = store.windows().firstOrNull { it.getString("key") == store.goingOn }
        val open = event != null && (event.getLong("expires") == 0L || event.getLong("expires") > now)
        if (score >= Judge.THRESHOLD && !open && again.excused(watcher.outline, now, store.answeredAt, store.mistake)) return
        when (judge.see(now, score, open)) {
            Judge.Verdict.NOTHING -> Unit
            Judge.Verdict.LOOK_AGAIN -> nextLook = now + STEP
            Judge.Verdict.FLAG -> {
                again.forget()
                again.remember(watcher.outline)
                store.goingOn = Sync.flagged(this, now, score)
                store.lastSeenAt = now
                seenUntil = now
                saidUntil = now
            }
            Judge.Verdict.GOES_ON -> {
                again.remember(watcher.outline)
                store.lastSeenAt = now
                seenUntil = now
                // Often enough that he and his ally are told right, and that this phone hears when he has answered.
                if (now - saidUntil >= SAY_IT_WENT_ON) stillGoing()
            }
        }
    }

    /** Until when, on the event he has already been asked about. He is not asked again. */
    private fun stillGoing() {
        if (store.goingOn.isEmpty() || seenUntil <= saidUntil) return
        saidUntil = seenUntil
        Sync.goesOn(this, store.goingOn, seenUntil)
    }

    /** Quiet must never be mistaken for having seen nothing, so what it did not see is counted and said. */
    private fun account(now: Long, passed: Long) {
        if (eyes != Gaps.Eyes.OFF && !store.allowed) store.allowed = true
        val change = gaps.use(now, passed, eyes, store.allowed)
        if (change.finished.isNotEmpty()) store.finishGaps(change.finished)
        if (change.save) store.saveOpenGaps(gaps.open)
        if (change.say) Sync.run(this, checkIn = true)
    }

    /** He is told at once, before anything is said about it. It may have been a slip. */
    private fun turnedOff() {
        looking = false
        show()
        if (store.ready) Notices.askToLook(this)
    }

    private fun say(kinds: List<String>, now: Long) {
        if (kinds.isEmpty()) return
        store.saveMentioned(signals.said)
        kinds.forEach { Sync.circumstance(this, now, it) }
    }

    private fun inUse(): Boolean =
        (getSystemService(POWER_SERVICE) as PowerManager).isInteractive &&
            !(getSystemService(KEYGUARD_SERVICE) as KeyguardManager).isKeyguardLocked

    /** What still waits for an answer says less while the phone is locked. Only what is still showing is touched. */
    private fun windows(discreet: Boolean) {
        val showing = Notices.windowsShowing(this)
        store.windows().map { it.getString("key") }.filter { it in showing }.forEach { Notices.window(this, it, alert = false, discreet = discreet) }
    }

    private fun charging(): Boolean = (getSystemService(BATTERY_SERVICE) as BatteryManager).isCharging

    private val events = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val action = intent.action
            loop.post {
                val now = System.currentTimeMillis()
                if (action == Intent.ACTION_SCREEN_OFF) {
                    store.lastLocked = now
                    signals.locked()
                    stillGoing()
                    windows(discreet = true)
                    return@post
                }
                if (action == Intent.ACTION_USER_PRESENT) {
                    windows(discreet = false)
                    val locked = store.lastLocked
                    if (locked != 0L) say(signals.unlocked(now, now - locked), now)
                    if (store.ready && !LookService.on(this@SentinelService)) Notices.askToLook(this@SentinelService)
                }
                nextLook = 0L
                wake()
            }
        }
    }

    private val online = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            val late = System.currentTimeMillis() - store.lastCheckIn > 15 * 60_000L
            val gap = store.finishedGaps().isNotEmpty() || store.openGaps().any { it.told }
            if (store.paired && (late || gap || store.queue().isNotEmpty())) Sync.run(this@SentinelService, checkIn = late || gap)
        }
    }

    override fun onDestroy() {
        closing = true
        unregisterReceiver(events)
        (getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(online)
        loop.post {
            looking = false
            stuck = false
            store.saveOpenGaps(gaps.open)
            classifier?.close()
            classifier = null
            thread.quitSafely()
        }
        super.onDestroy()
    }

    companion object {
        private const val STEP = 2_000L
        private const val EVERY = 4_000L
        /** Under the sixty an hour that the server takes. */
        private const val SAY_IT_WENT_ON = 90_000L
        private const val TRY_AGAIN = 60_000L
        private const val MOST_PASSED = 60_000L

        /** Whether it can see the screen right now. Read by the first screen. */
        @Volatile
        var looking = false
            private set

        /** On in Android's settings, and Android gives it nothing all the same. */
        @Volatile
        var stuck = false
            private set

        fun start(context: Context) = launch(context, Intent(context, SentinelService::class.java))

        fun stop(context: Context) {
            context.stopService(Intent(context, SentinelService::class.java))
        }

        private fun launch(context: Context, intent: Intent) {
            try {
                context.startForegroundService(intent)
            } catch (_: IllegalStateException) {
                // Not allowed from the background at this moment. The check-in still goes.
            }
        }
    }
}
