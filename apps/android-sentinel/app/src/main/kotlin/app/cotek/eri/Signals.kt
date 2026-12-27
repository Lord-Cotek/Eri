package app.cotek.eri

import java.util.Calendar
import java.util.TimeZone

/**
 * The four circumstances, and nothing about content. Pure, for the same reason
 * as Judge. Each is said at most once a night; rapid switching once in three
 * hours. App names are compared in memory and forgotten.
 */
class Signals(private val sent: MutableMap<String, Long>, private val zone: () -> TimeZone = { TimeZone.getDefault() }) {
    /** When each was last said, for keeping across restarts. */
    val said: Map<String, Long> get() = sent

    private var inUseSince = 0L
    private val switches = ArrayDeque<Long>()

    /** Picking the phone up in the small hours after it has lain still. */
    fun unlocked(now: Long, idleMillis: Long): List<String> {
        inUseSince = now
        return if (minuteOfDay(now) < 5 * 60 && idleMillis >= 90 * MINUTE) once("LONG_IDLE_UNLOCK", now, HALF_DAY) else emptyList()
    }

    fun locked() {
        inUseSince = 0L
        switches.clear()
    }

    fun inUse(now: Long, charging: Boolean): List<String> {
        if (inUseSince == 0L) inUseSince = now
        val minute = minuteOfDay(now)
        val out = ArrayList<String>()
        if (minute >= 23 * 60 + 30 || minute < 4 * 60) {
            if (now - inUseSince >= 5 * MINUTE) out += once("LATE_HOUR", now, HALF_DAY)
        }
        if (minute in 60 until 5 * 60 && !charging) out += once("OFF_CHARGER_OVERNIGHT", now, HALF_DAY)
        return out
    }

    fun switched(now: Long): List<String> {
        switches.addLast(now)
        while (switches.isNotEmpty() && now - switches.first() > 2 * MINUTE) switches.removeFirst()
        return if (switches.size >= 10) once("RAPID_APP_SWITCH", now, 3 * 60 * MINUTE) else emptyList()
    }

    private fun once(kind: String, now: Long, every: Long): List<String> {
        val last = sent[kind] ?: 0L
        if (last != 0L && now - last in 0 until every) return emptyList()
        sent[kind] = now
        return listOf(kind)
    }

    private fun minuteOfDay(now: Long): Int {
        val c = Calendar.getInstance(zone())
        c.timeInMillis = now
        return c.get(Calendar.HOUR_OF_DAY) * 60 + c.get(Calendar.MINUTE)
    }

    private companion object {
        const val MINUTE = 60_000L
        const val HALF_DAY = 12 * 60 * MINUTE
    }
}
