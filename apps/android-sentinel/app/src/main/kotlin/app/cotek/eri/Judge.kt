package app.cotek.eri

/**
 * Turns a run of looks into a decision. Pure, so it can be tested on a desk.
 *
 * One look is never enough: a picture scrolling past, or a single wrong score,
 * is not an event. It takes two within half a minute, of the same thing or of
 * the next one down the page. What follows is one
 * event for one sitting, not one for every look. If it is still going on when
 * his window has run out, that is a new event.
 */
class Judge(private var lastFlagAt: Long = 0L) {
    enum class Verdict { NOTHING, LOOK_AGAIN, FLAG }

    private var previousHit = 0L
    private var lastConfirmed = lastFlagAt

    fun see(now: Long, score: Double, graceMillis: Long): Verdict {
        if (score < THRESHOLD) return Verdict.NOTHING
        val confirmed = previousHit != 0L && now - previousHit in 0..CONFIRM_WITHIN
        previousHit = now
        if (!confirmed) return Verdict.LOOK_AGAIN

        val sameSitting = lastConfirmed != 0L && now - lastConfirmed in 0..SITTING_GAP
        lastConfirmed = now
        if (sameSitting && now - lastFlagAt < graceMillis) return Verdict.NOTHING
        lastFlagAt = now
        return Verdict.FLAG
    }

    companion object {
        const val THRESHOLD = 0.7
        const val CONFIRM_WITHIN = 30_000L
        const val SITTING_GAP = 10 * 60_000L
    }
}
