package app.cotek.eri

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/**
 * The few facts this app keeps, in its own private storage, never backed up.
 * Coarse labels and times, the same ones that go on the wire. Nothing seen.
 */
class Store(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("eri", Context.MODE_PRIVATE)

    enum class Status { NEW, PAIRED, ENDED, RETIRED, BROKEN }

    var status: Status
        get() = Status.valueOf(prefs.getString("status", null) ?: "NEW")
        set(value) = put { putString("status", value.name) }

    val paired: Boolean get() = status == Status.PAIRED
    val deviceId: String get() = prefs.getString("deviceId", "") ?: ""

    var graceMinutes: Int
        get() = prefs.getInt("grace", 30)
        set(value) = put { putInt("grace", value) }

    /** When the server last answered a check-in. */
    var lastCheckIn: Long
        get() = prefs.getLong("lastCheckIn", 0)
        set(value) = put { putLong("lastCheckIn", value) }

    /** How far this phone's clock is from the server's. */
    var clockOffset: Long
        get() = prefs.getLong("clockOffset", 0)
        set(value) = put { putLong("clockOffset", value) }

    /** True once he has been through the permissions. */
    var ready: Boolean
        get() = prefs.getBoolean("ready", false)
        set(value) = put { putBoolean("ready", value) }

    /** True once it has been switched on in Android's settings at all. */
    var allowed: Boolean
        get() = prefs.getBoolean("allowed", false)
        set(value) = put { putBoolean("allowed", value) }

    /** The last time Android ended this app that has been looked into. */
    var exitSeen: Long
        get() = prefs.getLong("exitSeen", 0)
        set(value) = put { putLong("exitSeen", value) }

    /** When something explicit was last on the screen, so that a restart does not ask him twice. */
    var lastSeenAt: Long
        get() = prefs.getLong("lastFlagAt", 0)
        set(value) = put { putLong("lastFlagAt", value) }

    var lastLocked: Long
        get() = prefs.getLong("lastLocked", 0)
        set(value) = put { putLong("lastLocked", value) }

    fun saveKey(sealed: String, iv: String) = put { putString("key", sealed).putString("iv", iv) }

    fun key(): Pair<String, String>? {
        val sealed = prefs.getString("key", null) ?: return null
        val iv = prefs.getString("iv", null) ?: return null
        return Pair(sealed, iv)
    }

    fun pairedAs(deviceId: String, graceMinutes: Int, now: Long) = put {
        putString("deviceId", deviceId).putInt("grace", graceMinutes).putLong("lastCheckIn", now)
        putString("status", Status.PAIRED.name)
    }

    /** Forget everything except why it stopped. */
    fun wipe(why: Status) {
        Keys.destroy()
        Looks.forget()
        put { clear().putString("status", why.name) }
    }

    /* The things waiting to be sent. Events and circumstances, oldest first. */

    fun queue(): List<JSONObject> = list("queue")

    fun enqueue(item: JSONObject) = synchronized(LOCK) {
        val items = list("queue")
        // A phone offline for weeks keeps every event; circumstances go stale first.
        val kept = if (items.size < 500) items else items.filter { it.getString("kind") == "event" }
        save("queue", kept + item)
    }

    /**
     * The event is still going on. If it waits to be sent, that is added to it.
     * If not, it is sent again with the same key, once, and with the newest time.
     */
    fun goesOn(key: String, until: Long) = synchronized(LOCK) {
        val window = list("windows").firstOrNull { it.getString("key") == key } ?: return@synchronized
        val items = list("queue")
        val waiting = items.firstOrNull { it.getString("kind") == "event" && it.getString("key") == key }
        val item = (waiting ?: JSONObject().put("kind", "event").put("key", key).put("at", window.getLong("at"))
            .put("category", "EXPLICIT_IMAGE").put("confidence", window.optDouble("confidence", Judge.THRESHOLD))).put("until", until)
        save("queue", if (waiting == null) items + item else items.map { if (it.getString("key") == key && it.getString("kind") == "event") item else it })
    }

    /** Exactly this one: if it was added to while it was being sent, the newer one still has to go. */
    fun dequeue(item: JSONObject) = synchronized(LOCK) { save("queue", list("queue").filter { it.toString() != item.toString() }) }

    /* Windows he can still answer. The server decides how they end, not this. */

    fun windows(): List<JSONObject> = list("windows")

    fun saveWindow(window: JSONObject) = synchronized(LOCK) {
        save("windows", list("windows").filter { it.getString("key") != window.getString("key") } + window)
    }

    fun dropWindow(key: String) = synchronized(LOCK) {
        val before = list("windows")
        val gone = before.firstOrNull { it.getString("key") == key }
        if (gone != null) save("windows", before - gone)
        // Dropped while it was open means that he has answered it.
        if (gone != null && key == goingOn && gone.getLong("expires") > System.currentTimeMillis()) answeredAt = System.currentTimeMillis()
    }

    /** The last event, while it may still be going on. */
    var goingOn: String
        get() = prefs.getString("goingOn", "") ?: ""
        set(value) = put { putString("goingOn", value).putLong("answeredAt", 0).putBoolean("mistake", false) }

    /** When this phone heard that he has answered it. 0 while he has not. */
    var answeredAt: Long
        get() = prefs.getLong("answeredAt", 0)
        private set(value) = put { putLong("answeredAt", value) }

    /** He says that it was a false positive. */
    var mistake: Boolean
        get() = prefs.getBoolean("mistake", false)
        set(value) = put { putBoolean("mistake", value) }

    /* Time in use that it did not see. Only what has been counted long enough is ever sent. */

    fun openGaps(): List<Gaps.Gap> = list("gaps").map { gap(it) }

    fun saveOpenGaps(gaps: List<Gaps.Gap>) = synchronized(LOCK) { if (paired) save("gaps", gaps.map { json(it) }) }

    /** Over, and not yet sent. */
    fun finishedGaps(): List<Gaps.Gap> = list("gapsOver").map { gap(it) }

    fun finishGaps(gaps: List<Gaps.Gap>) = synchronized(LOCK) { save("gapsOver", (list("gapsOver") + gaps.map { json(it) }).takeLast(100)) }

    fun gapSent(key: String) = synchronized(LOCK) { save("gapsOver", list("gapsOver").filter { it.getString("key") != key }) }

    private fun json(gap: Gaps.Gap) = JSONObject().put("key", gap.key).put("reason", gap.reason.name).put("startedAt", gap.startedAt)
        .put("used", gap.used).put("lastAt", gap.lastAt).put("endedAt", gap.endedAt).put("told", gap.told)

    private fun gap(json: JSONObject) = Gaps.Gap(
        json.getString("key"), Gaps.Reason.valueOf(json.getString("reason")), json.getLong("startedAt"),
        json.getLong("used"), json.getLong("lastAt"), json.getLong("endedAt"), json.getBoolean("told"),
    )

    /* When each circumstance was last mentioned. */

    fun mentioned(): MutableMap<String, Long> {
        val json = JSONObject(prefs.getString("mentioned", "{}") ?: "{}")
        val out = HashMap<String, Long>()
        for (key in json.keys()) out[key] = json.getLong(key)
        return out
    }

    fun saveMentioned(values: Map<String, Long>) = put { putString("mentioned", JSONObject(values).toString()) }

    private fun list(name: String): List<JSONObject> {
        val array = JSONArray(prefs.getString(name, "[]") ?: "[]")
        return (0 until array.length()).map { array.getJSONObject(it) }
    }

    private fun save(name: String, items: List<JSONObject>) =
        put { putString(name, JSONArray().also { a -> items.forEach { i -> a.put(i) } }.toString()) }

    /** Written through at once: a dropped event is a silent failure of the covenant. */
    private inline fun put(change: SharedPreferences.Editor.() -> Unit) {
        prefs.edit().apply(change).commit()
    }

    private companion object {
        val LOCK = Any()
    }
}
