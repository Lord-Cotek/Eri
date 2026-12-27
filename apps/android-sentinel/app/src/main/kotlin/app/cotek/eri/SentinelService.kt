package app.cotek.eri

import android.app.Activity
import android.app.KeyguardManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.projection.MediaProjectionManager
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
    private lateinit var images: HandlerThread
    private lateinit var loop: Handler
    private lateinit var signals: Signals
    private lateinit var switches: AppSwitches
    private lateinit var judge: Judge

    // All of these belong to the loop thread.
    private var watcher: Watcher? = null
    private var classifier: Classifier? = null
    private var ticking = false
    private var nextLook = 0L
    private var blindFrom = 0L
    private var blindAt = 0L
    private var blindFor = 0L
    private var closing = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        val mentioned = store.mentioned()
        signals = Signals(mentioned)
        switches = AppSwitches(this)
        judge = Judge(store.lastFlagAt)
        thread = HandlerThread("eri").apply { start() }
        images = HandlerThread("eri.images").apply { start() }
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
            show(capturing = false)
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        if (intent?.action == ACTION_LOOK) {
            // The service has to be of this type before Android hands over the screen.
            show(capturing = true)
            begin(intent)
        } else {
            show(capturing = looking)
        }
        loop.post { wake() }
        return START_STICKY
    }

    private fun show(capturing: Boolean) {
        val type = when {
            Build.VERSION.SDK_INT >= 34 && capturing ->
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            Build.VERSION.SDK_INT >= 34 -> ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            capturing -> ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION
            else -> 0
        }
        try {
            startForeground(Notices.RUNNING, Notices.running(this, capturing), type)
        } catch (_: IllegalStateException) {
            // Android will not have it from the background just now. The next tick tries again.
        }
    }

    private fun begin(intent: Intent) {
        @Suppress("DEPRECATION")
        val leave: Intent = intent.getParcelableExtra(EXTRA_LEAVE) ?: return
        loop.post {
            stopLooking()
            try {
                val projection = (getSystemService(MEDIA_PROJECTION_SERVICE) as MediaProjectionManager)
                    .getMediaProjection(Activity.RESULT_OK, leave) ?: throw SecurityException()
                val models = classifier ?: Classifier(this).also { classifier = it }
                var mine: Watcher? = null
                mine = Watcher(this, projection, Handler(images.looper), models) {
                    loop.post { if (watcher === mine) stoppedByAndroid() }
                }
                watcher = mine
                looking = true
                nextLook = 0L
                store.ready = true
                Notices.clearAsk(this)
            } catch (_: SecurityException) {
                stopLooking()
            }
            show(capturing = looking)
            wake()
        }
    }

    /** He pressed stop, or the phone locked: newer Androids end it at every lock. */
    private fun stoppedByAndroid() {
        if (closing || watcher == null) return
        stopLooking()
        show(capturing = false)
        if (inUse()) Notices.askToLook(this, Notices.Why.STOPPED)
    }

    private fun stopLooking() {
        val old = watcher
        watcher = null
        looking = false
        try {
            old?.close()
        } catch (_: RuntimeException) {
            // Already gone.
        }
    }

    /* ── The loop ─────────────────────────────────────────────────────── */

    private fun wake() {
        if (ticking || !inUse()) return
        ticking = true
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

        val eyes = watcher
        if (eyes == null) {
            blind(now)
        } else if (now >= nextLook) {
            nextLook = now + EVERY
            look(eyes, now)
        }
        loop.postDelayed({ tick() }, STEP)
    }

    private fun look(eyes: Watcher, now: Long) {
        val sight = try {
            eyes.look()
        } catch (_: RuntimeException) {
            Watcher.Sight.NOTHING
        }
        val score = eyes.score.total
        Looks.add(Looks.Look(now, sight, eyes.score, eyes.same, System.currentTimeMillis() - now))
        Hooks.looked(sight, score, System.currentTimeMillis() - now)
        if (sight != Watcher.Sight.SEEN) {
            blind(now)
            return
        }
        blindFrom = 0L
        blindFor = 0L
        if (store.unseenSince != 0L) {
            store.unseenSince = 0L
            Sync.run(this, checkIn = true)
        }
        when (judge.see(now, score, store.graceMinutes * 60_000L)) {
            Judge.Verdict.NOTHING -> Unit
            Judge.Verdict.LOOK_AGAIN -> nextLook = now + STEP
            Judge.Verdict.FLAG -> {
                store.lastFlagAt = now
                Sync.flagged(this, now, score)
            }
        }
    }

    /**
     * In use, and Ẹ̀rí cannot see. After three minutes of that, added up across
     * locks, it is said to the server, because quiet must never be mistaken for
     * having seen nothing. A glance at the time before he allows it is not that.
     */
    private fun blind(now: Long) {
        if (blindFrom == 0L) blindFrom = now
        blindFor += (now - blindAt).coerceIn(0, EVERY + STEP)
        blindAt = now
        if (store.unseenSince == 0L && blindFor >= BLIND_AFTER) {
            store.unseenSince = blindFrom
            Sync.run(this, checkIn = true)
        }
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
                    windows(discreet = true)
                    return@post
                }
                if (action == Intent.ACTION_USER_PRESENT) {
                    windows(discreet = false)
                    val locked = store.lastLocked
                    if (locked != 0L) say(signals.unlocked(now, now - locked), now)
                    if (watcher == null && store.ready) {
                        offered = false
                        Notices.askToLook(this@SentinelService, Notices.Why.LOCKED)
                    }
                }
                nextLook = 0L
                wake()
            }
        }
    }

    private val online = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
            val late = System.currentTimeMillis() - store.lastCheckIn > 15 * 60_000L
            if (store.paired && (late || store.queue().isNotEmpty())) Sync.run(this@SentinelService, checkIn = late)
        }
    }

    override fun onDestroy() {
        closing = true
        unregisterReceiver(events)
        (getSystemService(CONNECTIVITY_SERVICE) as ConnectivityManager).unregisterNetworkCallback(online)
        loop.post {
            stopLooking()
            classifier?.close()
            classifier = null
            images.quitSafely()
            thread.quitSafely()
        }
        super.onDestroy()
    }

    companion object {
        private const val ACTION_LOOK = "app.cotek.eri.LOOK"
        private const val EXTRA_LEAVE = "leave"
        private const val STEP = 2_000L
        private const val EVERY = 4_000L
        private const val BLIND_AFTER = 180_000L

        /** True once the app has put Android's question in front of him since the last unlock. */
        @Volatile
        var offered = false

        /** Whether it can see the screen right now. Read by the first screen. */
        @Volatile
        var looking = false
            private set

        fun start(context: Context) = launch(context, Intent(context, SentinelService::class.java))

        fun look(context: Context, leave: Intent) =
            launch(context, Intent(context, SentinelService::class.java).setAction(ACTION_LOOK).putExtra(EXTRA_LEAVE, leave))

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
