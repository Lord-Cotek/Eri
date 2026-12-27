package app.cotek.eri

/**
 * Turns a run of looks into a decision. Pure, so it can be tested on a desk.
 *
 * One look is never enough: a picture scrolling past, or a single wrong score,
 * is not an event. It takes two within half a minute, of the same thing or of
 * the next one down the page.
 *
 * What follows is one event for as long as he goes on, not one for every look.
 * Two minutes without any of it, and the next is a new event. So is anything
 * after he has answered, or after his window has run out: a man who has told his
 * ally has not told him about what he does next.
 */
class Judge(private var lastSeen: Long = 0L) {
    enum class Verdict { NOTHING, LOOK_AGAIN, FLAG, GOES_ON }

    private var previousHit = 0L

    /** `open` is whether the last event still waits for him. */
    fun see(now: Long, score: Double, open: Boolean): Verdict {
        if (score < THRESHOLD) return Verdict.NOTHING
        val confirmed = previousHit != 0L && now - previousHit in 0..CONFIRM_WITHIN
        previousHit = now
        if (!confirmed) return Verdict.LOOK_AGAIN

        val goesOn = open && lastSeen != 0L && now - lastSeen in 0..BREAK
        lastSeen = now
        return if (goesOn) Verdict.GOES_ON else Verdict.FLAG
    }

    companion object {
        const val THRESHOLD = 0.7
        const val CONFIRM_WITHIN = 30_000L
        const val BREAK = 2 * 60_000L
    }
}
