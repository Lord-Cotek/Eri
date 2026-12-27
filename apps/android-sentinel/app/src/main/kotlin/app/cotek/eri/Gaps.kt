package app.cotek.eri

import java.util.UUID

/**
 * Keeps account of the time the phone was in use and Ẹ̀rí did not see it.
 * Pure, so it can be tested on a desk.
 *
 * Only use counts. A phone that is locked, asleep or switched off is not being
 * looked at by anybody, so a night or a restart is never a gap. What is reported
 * is that there was one, of which kind, and how long. Never what was open.
 */
class Gaps(saved: List<Gap>) {
    enum class Reason {
        /** The permission is off. */
        OFF,

        /** It is on, and Android gives no picture. Not his doing, as far as anybody can tell. */
        BLOCKED,

        /** The app itself was stopped in Android's settings, and nothing of it ran until he opened it. */
        STOPPED,

        /** It looked, and the app on the screen had made itself black. */
        HIDDEN,
    }

    enum class Eyes { SEEING, HIDDEN, OFF, BLOCKED }

    data class Gap(
        val key: String,
        val reason: Reason,
        val startedAt: Long,
        val used: Long = 0L,
        val lastAt: Long = startedAt,
        val endedAt: Long = 0L,
        val told: Boolean = false,
    ) {
        /** At least one: a reported gap was never nothing. */
        val minutes: Int get() = Math.round(used / 60_000.0).toInt().coerceAtLeast(1)
    }

    /** What has to be done about it now. */
    class Change(val say: Boolean, val finished: List<Gap>, val save: Boolean)

    /** Cannot look at all. */
    private var blind: Gap? = saved.firstOrNull { it.reason != Reason.HIDDEN }

    /** Can look, and is shown nothing. */
    private var hidden: Gap? = saved.firstOrNull { it.reason == Reason.HIDDEN }
    private var seen = 0L
    private var savedAt = 0L
    private var blockedFor = 0L

    /** Switched on, and Android has not let it look for a while. Only he can put that right. */
    val stuck: Boolean get() = blockedFor >= STUCK_AFTER

    val open: List<Gap> get() = listOfNotNull(blind, hidden)

    /** The app was stopped at `at`. The gap lasts until it can look again. */
    fun stopped(at: Long) {
        blind = Gap(UUID.randomUUID().toString(), Reason.STOPPED, at, told = true)
    }

    /**
     * Called every two seconds while the phone is in use, and at no other time.
     * `passed` is the use since the last call. `settled` is false until he has
     * first switched it on, when he needs time to find his way.
     */
    fun use(now: Long, passed: Long, eyes: Eyes, settled: Boolean): Change {
        val finished = ArrayList<Gap>()
        var say = false

        val reason = when (eyes) {
            Eyes.OFF -> Reason.OFF
            Eyes.BLOCKED -> Reason.BLOCKED
            else -> null
        }
        blockedFor = if (eyes == Eyes.BLOCKED) blockedFor + passed else 0L
        if (reason == null) {
            blind?.let { if (it.told) { finished += it.copy(endedAt = now); say = true } }
            blind = null
        } else {
            val before = blind
            // Switched off while it was blocked is his doing from then on. Switched on again, and
            // held back by Android for longer than a moment, is no longer his.
            val same = before != null && (before.reason == reason || before.reason == Reason.STOPPED || (before.reason == Reason.OFF && !stuck))
            if (before != null && !same && before.told) { finished += before.copy(endedAt = now); say = true }
            val gap = (if (same) before!! else Gap(UUID.randomUUID().toString(), reason, now)).let { it.copy(used = it.used + passed, lastAt = now) }
            val enough = when {
                !settled -> FINDING_HIS_WAY
                reason == Reason.OFF -> OFF_AFTER
                else -> BLOCKED_AFTER
            }
            val tell = !gap.told && gap.used >= enough
            blind = if (tell) gap.copy(told = true) else gap
            say = say || tell
        }

        // One sitting, though he looks at something else in between.
        if (eyes == Eyes.HIDDEN) {
            seen = 0L
            val gap = (hidden ?: Gap(UUID.randomUUID().toString(), Reason.HIDDEN, now)).let { it.copy(used = it.used + passed, lastAt = now) }
            val tell = !gap.told && gap.used >= HIDDEN_AFTER
            hidden = if (tell) gap.copy(told = true) else gap
            say = say || tell
        } else {
            hidden?.let {
                if (eyes == Eyes.SEEING) seen += passed
                if (seen >= SITTING || now - it.lastAt >= AWAY || eyes == Eyes.OFF) {
                    if (it.told) { finished += it.copy(endedAt = it.lastAt); say = true }
                    hidden = null
                    seen = 0L
                }
            }
        }

        val save = say || now - savedAt !in 0 until SAVE_EVERY
        if (save) savedAt = now
        return Change(say, finished, save)
    }

    companion object {
        /** Long enough to notice a slip of the finger and undo it. */
        const val OFF_AFTER = 30_000L
        const val BLOCKED_AFTER = 3 * 60_000L
        const val STUCK_AFTER = 30_000L
        const val FINDING_HIS_WAY = 10 * 60_000L

        /** A bank app or a password is hidden too, so it takes more than a visit. */
        const val HIDDEN_AFTER = 10 * 60_000L
        const val SITTING = 5 * 60_000L
        const val AWAY = 30 * 60_000L
        const val SAVE_EVERY = 60_000L

        /** Stopped for less than this is Android tidying up, not a gap. */
        const val STOPPED_AFTER = 2 * 60_000L
    }
}
