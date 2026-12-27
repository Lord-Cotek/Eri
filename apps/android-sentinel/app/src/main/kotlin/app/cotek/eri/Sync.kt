package app.cotek.eri

import android.content.Context
import android.os.Build
import android.os.PowerManager
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Sends what is waiting, then says "still here".
 *
 * One thread, so nothing is sent twice at once. Nothing leaves the queue until
 * the server has it, or has said it never wants it.
 */
object Sync {
    /** False with a server that does not say which windows are open. */
    @Volatile
    private var tellsOpen = true

    private val worker = Executors.newSingleThreadExecutor()

    /** Kept coarse on purpose: a platform version, not a fingerprint. */
    val osVersion: String = Build.VERSION.RELEASE.filter { it.isLetterOrDigit() || it in "._+-" }.take(32).ifEmpty { "0" }

    fun flagged(context: Context, at: Long, confidence: Double): String {
        val key = UUID.randomUUID().toString()
        val store = Store(context)
        store.enqueue(
            JSONObject().put("kind", "event").put("key", key).put("at", at)
                .put("category", "EXPLICIT_IMAGE").put("confidence", confidence),
        )
        // He is told by his own phone, first and at once, whether or not it is online.
        store.saveWindow(JSONObject().put("key", key).put("at", at).put("id", "").put("expires", 0L).put("opened", false).put("confidence", confidence))
        Notices.window(context, key, alert = true)
        run(context, checkIn = false)
        return key
    }

    /** Not said every few seconds: the server is told now and then, and once more when it is over. */
    fun goesOn(context: Context, key: String, until: Long) {
        Store(context).goesOn(key, until)
        run(context, checkIn = false)
    }

    fun circumstance(context: Context, at: Long, kind: String) {
        Store(context).enqueue(
            JSONObject().put("kind", "antecedent").put("key", UUID.randomUUID().toString()).put("at", at).put("antecedent", kind),
        )
        run(context, checkIn = false)
    }

    fun run(context: Context, checkIn: Boolean, done: (() -> Unit)? = null) {
        val app = context.applicationContext
        worker.execute {
            val lock = (app.getSystemService(Context.POWER_SERVICE) as PowerManager)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "eri:sync")
            lock.acquire(90_000)
            try {
                if (Store(app).paired) {
                    val sent = flush(app)
                    val beat = if (checkIn && Store(app).paired) heartbeat(app) else true
                    if (Store(app).paired && (!sent || !beat)) Clock.retrySoon(app) else Clock.settled()
                }
            } catch (e: IllegalStateException) {
                // The private key cannot be read any more. Only pairing again can mend that.
                if (Store(app).paired) stop(app, Store.Status.BROKEN)
            } catch (_: Exception) {
                Clock.retrySoon(app)
            } finally {
                if (lock.isHeld) lock.release()
                done?.invoke()
            }
        }
    }

    private fun flush(app: Context): Boolean {
        val store = Store(app)
        for (item in store.queue()) {
            val at = item.getLong("at")
            val key = item.getString("key")
            val isEvent = item.getString("kind") == "event"
            val reply = Server.send(app, item.getString("kind")) { sentAt, shift ->
                if (isEvent) {
                    Envelope.event(sentAt, store.deviceId, at + shift, item.getString("category"), item.getDouble("confidence"), key, item.optLong("until", 0L).let { if (it == 0L) 0L else it + shift })
                } else {
                    Envelope.antecedent(sentAt, store.deviceId, at + shift, item.getString("antecedent"))
                }
            } ?: return false

            if (reply.ok) {
                if (isEvent) opened(app, key, reply)
                store.dequeue(item)
                continue
            }
            if (ended(app, reply)) return true
            // Our own mistake: the server will never take it, and it must not block the rest.
            if (reply.error == "MALFORMED") {
                store.dequeue(item)
                continue
            }
            return false
        }
        return true
    }

    private fun opened(app: Context, key: String, reply: Reply) {
        val store = Store(app)
        // Sent again because it went on, and he has answered it meanwhile.
        val state = reply.body.optString("state", "PENDING")
        if (state != "PENDING") {
            if (state == "CONTESTED" && key == store.goingOn) store.mistake = true
            store.dropWindow(key)
            Notices.clearWindow(app, key)
            return
        }
        val window = store.windows().firstOrNull { it.getString("key") == key } ?: return
        val expires = Times.parse(reply.body.optString("windowExpiresAt"))
        if (window.getString("id").isNotEmpty()) return
        window.put("id", reply.body.optString("eventId"))
        window.put("expires", if (expires == 0L) System.currentTimeMillis() + store.graceMinutes * 60_000L else expires - store.clockOffset)
        store.saveWindow(window)
        Notices.window(app, key, alert = false)
    }

    /** One check-in, and one more for each further gap there is to speak of. */
    private fun heartbeat(app: Context): Boolean {
        val store = Store(app)
        val open = store.openGaps().filter { it.told }
        val watching = open.none { it.reason != Gaps.Reason.HIDDEN }
        val gaps: List<Gaps.Gap?> = store.finishedGaps() + open
        for (gap in gaps.ifEmpty { listOf(null) }) {
            val reply = Server.send(app, "heartbeat") { sentAt, shift ->
                Envelope.heartbeat(sentAt, store.deviceId, watching, osVersion, gap, shift)
            } ?: return false
            if (!reply.ok) return ended(app, reply)
            if (gap != null && gap.endedAt != 0L) store.gapSent(gap.key)
            store.lastCheckIn = System.currentTimeMillis()
            store.graceMinutes = reply.body.optInt("graceWindowMinutes", store.graceMinutes)
            settle(app, reply)
            if (store.queue().isNotEmpty()) Clock.retrySoon(app)
            if (!reply.body.optBoolean("covenantActive", true)) {
                stop(app, Store.Status.ENDED)
                return true
            }
        }
        return true
    }

    /** He answers on the website. What is no longer open there is let go here. */
    private fun settle(app: Context, reply: Reply) {
        val open = reply.body.optJSONArray("openEvents")
        tellsOpen = open != null
        if (open == null) return
        val ids = (0 until open.length()).map { open.getString(it) }
        val store = Store(app)
        store.windows()
            .filter { it.getString("id").isNotEmpty() && it.getString("id") !in ids && it.getLong("expires") > System.currentTimeMillis() }
            .forEach {
                // Which answer it was is learnt by sending it once more.
                if (it.getString("key") == store.goingOn) store.goesOn(store.goingOn, store.lastSeenAt)
                store.dropWindow(it.getString("key"))
                Notices.clearWindow(app, it.getString("key"))
            }
    }

    /** Coming back from the website: ask whether it is settled, but not over and over. */
    fun refresh(context: Context, notSooner: Long = 3_000) {
        if (!tellsOpen) return
        val store = Store(context)
        val waiting = store.windows().any { it.getString("id").isNotEmpty() && it.getLong("expires") > System.currentTimeMillis() }
        if (store.paired && waiting && System.currentTimeMillis() - store.lastCheckIn > notSooner) run(context, checkIn = true)
    }

    /** True when the answer means this phone should stop for good. */
    private fun ended(app: Context, reply: Reply): Boolean {
        val why = when (reply.error) {
            "COVENANT_INACTIVE" -> Store.Status.ENDED
            "DEVICE_RETIRED" -> Store.Status.RETIRED
            "BAD_SIGNATURE" -> Store.Status.BROKEN
            else -> return false
        }
        stop(app, why)
        return true
    }

    private fun stop(app: Context, why: Store.Status) {
        Store(app).wipe(why)
        Clock.cancel(app)
        SentinelService.stop(app)
        Notices.stopped(app, why)
    }
}
