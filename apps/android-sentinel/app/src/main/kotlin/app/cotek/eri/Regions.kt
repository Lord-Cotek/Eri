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
 * A chat has no plain colour: its wallpaper is a drawing, or a slow change of
 * colours. There, plain means "like the wallpaper", which shows at both edges of
 * every line. A gallery has hardly anything between its pictures, so it is known
 * by its evenly spaced hairlines.
 *
 * Pure, so it can be tested on a desk. The same steps in Python are in
 * models/false_alarms.py, where they were measured.
 */
object Regions {
    /** Smaller than this, a picture on the screen is an icon. A sixth of the screen's width. */
    const val SMALLEST = 72
    private const val PLAIN = 97
    private const val MOST = 8
    private const val MOST_TILES = 50

    /** How far a wallpaper's lines may be from its colour. */
    private const val WALLPAPER = 26

    /** Pictures on a plain page or in a chat. */
    fun find(pixels: IntArray, width: Int, height: Int): List<Piece> {
        val whole = Piece(0, 0, width, height)
        // The whole screen is what the squares are for.
        val found = largest(onPlain(pixels, width, whole).filter { it != whole }).toMutableList()
        for (piece in largest(inChat(pixels, width, height).filter { it != whole })) if (found.none { same(it, piece) }) found += piece
        return found
    }

    private fun largest(pieces: List<Piece>) = pieces.sortedByDescending { it.width * it.height }.take(MOST)

    private fun onPlain(pixels: IntArray, stride: Int, part: Piece): List<Piece> =
        ArrayList<Piece>().also { cut(part, across = true, stuck = false, found = it) { p, across, line -> plain(pixels, stride, p, across, line) } }

    private fun inChat(pixels: IntArray, width: Int, height: Int): List<Piece> {
        val back = wallpaper(pixels, width, height)
        val whole = Piece(0, 0, width, height)
        val bubbles = ArrayList<Piece>()
        cut(whole, across = true, stuck = false, found = bubbles) { p, across, line ->
            val length = if (across) p.width else p.height
            val step = if (across) 1 else width
            var at = if (across) (p.y + line) * width + p.x else p.y * width + p.x + line
            var count = 0
            repeat(length) { if (back[at]) count++; at += step }
            count * 100 >= length * PLAIN
        }
        // Inside a bubble its own plain colour is what is cut away.
        return bubbles.filter { it != whole }.flatMap { onPlain(pixels, width, it) }
    }

    /** Which pixels are no more than the wallpaper behind the chat. */
    private fun wallpaper(pixels: IntArray, width: Int, height: Int): BooleanArray {
        val out = BooleanArray(width * height) { true }
        val five = IntArray(5)
        val window = IntArray(25)
        for (shift in intArrayOf(16, 8, 0)) {
            fun edge(from: Int): IntArray {
                val rows = IntArray(height) { y ->
                    for (i in 0 until 5) five[i] = pixels[y * width + from + i] ushr shift and 255
                    five.sort()
                    five[2]
                }
                return IntArray(height) { y ->
                    for (i in 0 until 25) window[i] = rows[(y + i - 12).coerceIn(0, height - 1)]
                    window.sort()
                    window[12]
                }
            }
            val left = edge(1)
            val right = edge(width - 6)
            val span = width - 1
            for (y in 0 until height) for (x in 0 until width) {
                val at = y * width + x
                val off = (pixels[at] ushr shift and 255) * span - (left[y] * (span - x) + right[y] * x)
                if (off > WALLPAPER * span || off < -WALLPAPER * span) out[at] = false
            }
        }
        return out
    }

    /**
     * The pictures of a gallery: three, four or five squares across. Empty when
     * this is not one. They are small, so they are judged more carefully.
     */
    fun tiles(pixels: IntArray, width: Int, height: Int): List<Piece> {
        val light = IntArray(pixels.size) { (pixels[it] ushr 16 and 255) + (pixels[it] ushr 8 and 255) + (pixels[it] and 255) }
        val whole = Piece(0, 0, width, height)
        val bands = runs(height) { plain(pixels, width, whole, across = true, line = it) }.filter { (a, b) -> b - a >= 50 }
        if (bands.sumOf { (a, b) -> b - a } * 10 < height * 3) return emptyList()

        // How far each column stands out from what is two pixels to either side of it.
        val rows = bands.sumOf { (a, b) -> b - a }
        val stands = DoubleArray(width)
        for (x in 2 until width - 3) {
            var sum = 0L
            for ((a, b) in bands) for (y in a until b) {
                val at = y * width + x
                sum += light[at] + light[at + 1] - light[at - 2] - light[at + 3]
            }
            stands[x] = sum / (6.0 * rows)
        }
        var best = 0.0
        var count = 0
        var sign = 1
        for (n in 3..5) for (way in intArrayOf(1, -1)) {
            val lines = (1 until n).map { k ->
                val x = (width * k + n / 2) / n
                (x - 2 until x + 2).maxOf { way * stands[it] }
            }
            val mean = lines.sum() / lines.size
            if (lines.min() >= 6 && mean >= 10 && (count == 0 || mean > best * 1.3)) {
                best = mean
                count = n
                sign = way
            }
        }
        if (count == 0) return emptyList()

        val n = count
        val pitch = (width + n / 2) / n
        val out = ArrayList<Piece>()
        for ((top, bottom) in bands) {
            val high = bottom - top
            var offset = 0
            if (high * n * 10 >= width * 11) {
                val line = DoubleArray(high)
                for (y in 2 until high - 3) {
                    var sum = 0L
                    var at = (top + y) * width
                    repeat(width) {
                        sum += light[at] + light[at + width] - light[at - 2 * width] - light[at + 3 * width]
                        at++
                    }
                    line[y] = sign * (sum / (6.0 * width))
                }
                var most = Double.NEGATIVE_INFINITY
                for (o in 0 until pitch) {
                    var sum = 0.0
                    var used = 0
                    for (k in 0..high * n / width) {
                        val y = o + k * width / n
                        if (y in 2 until high - 3) { sum += line[y]; used++ }
                    }
                    val mean = if (used == 0) 0.0 else sum / used
                    if (mean > most) { most = mean; offset = o }
                }
            }
            for (k in -1..high * n / width + 1) {
                val y = offset + Math.floorDiv(k * width, n)
                val from = maxOf(y, 0)
                val to = minOf(y + pitch, high)
                if ((to - from) * n * 10 < width * 6) continue
                for (c in 0 until n) {
                    val x0 = (width * c + n / 2) / n + 1
                    val x1 = (width * (c + 1) + n / 2) / n - 1
                    out += Piece(x0, top + from + 1, x1 - x0, to - from - 2)
                }
            }
        }
        return if (out.size >= 6) out.take(MOST_TILES) else emptyList()
    }

    private fun same(a: Piece, b: Piece): Boolean {
        val h = minOf(a.y + a.height, b.y + b.height) - maxOf(a.y, b.y)
        val w = minOf(a.x + a.width, b.x + b.width) - maxOf(a.x, b.x)
        if (h <= 0 || w <= 0) return false
        return h * w * 10 >= (a.width * a.height + b.width * b.height - h * w) * 8
    }

    /** The stretches between gaps. */
    private inline fun runs(lines: Int, gap: (Int) -> Boolean): List<Pair<Int, Int>> {
        val out = ArrayList<Pair<Int, Int>>()
        var start = -1
        for (line in 0..lines) {
            val here = line == lines || gap(line)
            if (!here && start < 0) start = line
            if (here && start >= 0) { out += Pair(start, line); start = -1 }
        }
        return out
    }

    private fun cut(part: Piece, across: Boolean, stuck: Boolean, found: MutableList<Piece>, gap: (Piece, Boolean, Int) -> Boolean) {
        if (part.width < SMALLEST || part.height < SMALLEST) return
        val lines = if (across) part.height else part.width
        for ((from, to) in runs(lines) { gap(part, across, it) }) {
            if (from == 0 && to == lines) {
                if (stuck) found += part else cut(part, !across, true, found, gap)
            } else if (across) {
                cut(Piece(part.x, part.y + from, part.width, to - from), false, false, found, gap)
            } else {
                cut(Piece(part.x + from, part.y, to - from, part.height), true, false, found, gap)
            }
        }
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
