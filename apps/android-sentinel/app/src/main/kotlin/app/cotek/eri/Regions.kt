package app.cotek.eri

/** A piece of the screen. */
data class Piece(val x: Int, val y: Int, val width: Int, val height: Int)

/**
 * Finds the pictures on a screen, so that each one can be judged by itself.
 *
 * The models were taught on whole pictures. A post in a feed fills a third of
 * the screen, with words around it, and a model shown all of that at once says
 * "a page of words". So the screen is cut along every straight line that is one
 * plain colour, again and again, until what is left has no such line through
 * it. Rows of words fall apart into strips too thin to keep. Pictures do not.
 *
 * Pure, so it can be tested on a desk. The same steps in Python are in
 * models/false_alarms.py, where they were measured.
 */
object Regions {
    /** Smaller than this, a picture on the screen is an icon. A sixth of the screen's width. */
    const val SMALLEST = 72
    private const val PLAIN = 97
    private const val MOST = 8

    fun find(pixels: IntArray, width: Int, height: Int): List<Piece> {
        val found = ArrayList<Piece>()
        cut(pixels, width, Piece(0, 0, width, height), across = true, stuck = false, found = found)
        // The whole screen is what the squares are for.
        found.removeAll { it.width == width && it.height == height }
        return found.sortedByDescending { it.width * it.height }.take(MOST)
    }

    private fun cut(pixels: IntArray, stride: Int, part: Piece, across: Boolean, stuck: Boolean, found: MutableList<Piece>) {
        if (part.width < SMALLEST || part.height < SMALLEST) return
        val lines = if (across) part.height else part.width
        var start = -1
        var whole = false
        for (line in 0..lines) {
            val gap = line == lines || plain(pixels, stride, part, across, line)
            if (!gap && start < 0) start = line
            if (gap && start >= 0) {
                if (start == 0 && line == lines) {
                    whole = true
                } else if (across) {
                    cut(pixels, stride, Piece(part.x, part.y + start, part.width, line - start), false, false, found)
                } else {
                    cut(pixels, stride, Piece(part.x + start, part.y, line - start, part.height), true, false, found)
                }
                start = -1
            }
        }
        if (!whole) return
        if (stuck) found += part else cut(pixels, stride, part, !across, true, found)
    }

    /** Whether nearly all of one line is one colour, give or take a shade. */
    private fun plain(pixels: IntArray, stride: Int, part: Piece, across: Boolean, line: Int): Boolean {
        val length = if (across) part.width else part.height
        val step = if (across) 1 else stride
        val first = if (across) (part.y + line) * stride + part.x else part.y * stride + part.x + line
        // The only colour that can hold more than half of the line, then a count of it.
        var colour = 0
        var votes = 0
        var at = first
        repeat(length) {
            val c = pixels[at] and SHADE
            if (votes == 0) colour = c
            if (c == colour) votes++ else votes--
            at += step
        }
        var same = 0
        at = first
        repeat(length) {
            if (pixels[at] and SHADE == colour) same++
            at += step
        }
        return same * 100 >= length * PLAIN
    }

    private const val SHADE = 0xF8F8F8
}
