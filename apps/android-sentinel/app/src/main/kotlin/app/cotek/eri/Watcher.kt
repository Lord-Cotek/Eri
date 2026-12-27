package app.cotek.eri

import android.graphics.Bitmap

/**
 * Looks at the screen, one picture at a time, when it is asked to.
 *
 * It looks, it does not record. One picture exists at a time, never on disk. It
 * is made small at once, and wiped as soon as it has a score.
 */
class Watcher(private val classifier: Classifier) {
    enum class Sight { SEEN, HIDDEN, NOTHING }

    private var pixels = IntArray(0)

    /** Set by the last look, and only numbers. */
    var score = NOTHING
        private set

    /** Whether the last look found the screen as the one before had left it. */
    var same = false
        private set

    /** The last screen it could see, as 16 by 32 greys. */
    var outline: IntArray? = null
        private set

    fun look(eyes: LookService): Sight {
        val before = score
        score = NOTHING
        same = false
        val picture = eyes.picture() ?: return Sight.NOTHING
        val small = shrink(picture)
        val frame = Frame(small.width, small.height, pixels(small))
        try {
            val now = frame.outline()
            val pretend = Hooks.score(frame)
            if (pretend != null) {
                outline = now
                score = Classifier.Score(pretend, pretend, 1)
                return Sight.SEEN
            }
            if (frame.hidden()) {
                outline = null
                return Sight.HIDDEN
            }
            same = outline?.let { old -> now.indices.all { kotlin.math.abs(now[it] - old[it]) <= STILL } } ?: false
            // Judging the same screen again would say the same, and cost the battery for it.
            score = if (same) before else classifier.score(frame).also { outline = now }
            return Sight.SEEN
        } finally {
            frame.forget()
        }
    }

    /**
     * 448 across the short side: enough to tell, too little to read. Halved first,
     * so that every pixel of the screen counts for something in the small one.
     */
    private fun shrink(picture: Bitmap): Bitmap {
        var at = picture
        while (true) {
            val short = minOf(at.width, at.height)
            if (short == SHORT) return at
            val next = if (short >= SHORT * 2) {
                Bitmap.createScaledBitmap(at, at.width / 2, at.height / 2, true)
            } else {
                Bitmap.createScaledBitmap(at, at.width * SHORT / short, at.height * SHORT / short, true)
            }
            at.recycle()
            at = next
        }
    }

    private fun pixels(small: Bitmap): IntArray {
        if (pixels.size != small.width * small.height) pixels = IntArray(small.width * small.height)
        small.getPixels(pixels, 0, small.width, 0, 0, small.width, small.height)
        small.recycle()
        for (i in pixels.indices) pixels[i] = pixels[i] and 0xFFFFFF
        return pixels
    }

    private companion object {
        val NOTHING = Classifier.Score(0.0, 0.0, 0)
        const val STILL = 3
        const val SHORT = 448
    }
}
