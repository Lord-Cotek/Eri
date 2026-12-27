package app.cotek.eri

/**
 * What he has already answered for. Pure, and only in memory.
 *
 * He answers on the website and comes back to the page he left, and the same
 * picture is still there. That is not a new event yet: he gets the same two
 * minutes to leave that end a sitting. If he said that it was a mistake, the
 * same picture is not held against him a second time at all.
 *
 * A shape is the screen as 16 by 32 shades of grey. It cannot be turned back
 * into a picture, it is never kept or sent, and a video never holds still.
 */
class Again {
    private val shapes = ArrayDeque<IntArray>()

    fun remember(shape: IntArray?) {
        if (shape == null || shapes.any { alike(it, shape) }) return
        shapes.addLast(shape.copyOf())
        while (shapes.size > MOST) shapes.removeFirst()
    }

    fun forget() = shapes.clear()

    fun excused(shape: IntArray?, now: Long, answeredAt: Long, mistake: Boolean): Boolean =
        shape != null && answeredAt != 0L && (mistake || now - answeredAt in 0..Judge.BREAK) && shapes.any { alike(it, shape) }

    private fun alike(a: IntArray, b: IntArray): Boolean =
        a.size == b.size && a.indices.sumOf { kotlin.math.abs(a[it] - b[it]) } <= ALIKE * a.size

    private companion object {
        const val MOST = 40
        const val ALIKE = 6
    }
}
