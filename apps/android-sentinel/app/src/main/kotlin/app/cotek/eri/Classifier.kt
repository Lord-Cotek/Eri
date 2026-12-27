package app.cotek.eri

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer

/**
 * Two small models that run on the phone and have to agree.
 *
 * `sorter` (nsfwjs, MIT) knows five kinds of picture. `checker` (open_nsfw,
 * BSD) answers one question. They were trained by different people on different
 * pictures, so they are seldom wrong about the same one: together they raised
 * about a tenth of the false alarms that `sorter` raises alone. See README.md for the
 * figures and models/ for how the files were made.
 *
 * What comes out is one number. The pixels go in and are overwritten.
 */
class Classifier(context: Context) : AutoCloseable {
    private val env = OrtEnvironment.getEnvironment()
    private val sorter = open(context, "sorter.onnx")
    private val checker = open(context, "checker.onnx")
    private val input: FloatBuffer =
        ByteBuffer.allocateDirect(SIDE * SIDE * 3 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer()

    private fun open(context: Context, name: String): OrtSession {
        val bytes = context.assets.open(name).use { it.readBytes() }
        return OrtSession.SessionOptions().use { options ->
            options.setIntraOpNumThreads(2)
            env.createSession(bytes, options)
        }
    }

    /** The highest score of any picture on the screen, and of three overlapping squares that cover all of it. */
    fun score(frame: Frame): Score {
        var worst = Score(0.0, 0.0, 0)
        var parts = 0
        try {
            val side = minOf(frame.width, frame.height)
            val run = maxOf(frame.width, frame.height) - side
            val squares = (0..2).map { part ->
                val along = run * part / 2
                if (frame.width > frame.height) Piece(along, 0, side, side) else Piece(0, along, side, side)
            }
            fun judge(piece: Piece): Score {
                fill(frame, piece)
                parts++
                return together()
            }
            for (piece in Regions.find(frame.pixels, frame.width, frame.height) + squares) {
                val here = judge(piece)
                if (here.total > worst.total) worst = here
            }
            // A gallery shows dozens of small pictures at once, so a doubt about one of them is
            // not enough. It takes two, or one that is beyond doubt.
            val tiles = Regions.tiles(frame.pixels, frame.width, frame.height).map { judge(it) }.sortedByDescending { it.total }
            val gallery = tiles.firstOrNull { it.total >= SURE } ?: tiles.getOrNull(1)
            if (gallery != null && gallery.total > worst.total) worst = gallery
        } finally {
            for (i in 0 until input.capacity()) input.put(i, 0f)
        }
        return worst.copy(parts = parts)
    }

    /** What each model said about the piece that worried them most, and how many pieces there were. */
    data class Score(val first: Double, val second: Double, val parts: Int) {
        val total: Double get() = (first + second) / 2
    }

    private fun together(): Score {
        val kinds = ask(sorter)
        val first = (kinds[DRAWN] + kinds[PHOTO]).toDouble().coerceIn(0.0, 1.0)
        // Below this the average cannot reach the threshold whatever the other says.
        if (first < 2 * Judge.THRESHOLD - 1) return Score(first, 0.0, 1)
        return Score(first, ask(checker)[1].toDouble().coerceIn(0.0, 1.0), 1)
    }

    private fun ask(session: OrtSession): FloatArray {
        input.rewind()
        OnnxTensor.createTensor(env, input, SHAPE).use { tensor ->
            session.run(mapOf("input" to tensor)).use { result ->
                val out = (result.get(0) as OnnxTensor).floatBuffer
                return FloatArray(out.remaining()).also { out.get(it) }
            }
        }
    }

    /**
     * Shrinks one piece to the size the models want, averaging as it goes. A
     * piece that is not square is squeezed into one, which is how both models
     * were shown their own pictures.
     */
    private fun fill(frame: Frame, piece: Piece) {
        var at = 0
        for (row in 0 until SIDE) {
            val y0 = piece.y + row * piece.height / SIDE
            val y1 = maxOf(y0 + 1, piece.y + (row + 1) * piece.height / SIDE)
            for (column in 0 until SIDE) {
                val x0 = piece.x + column * piece.width / SIDE
                val x1 = maxOf(x0 + 1, piece.x + (column + 1) * piece.width / SIDE)
                var r = 0
                var g = 0
                var b = 0
                for (y in y0 until y1) for (x in x0 until x1) {
                    val p = frame.pixels[y * frame.width + x]
                    r += p ushr 16 and 255
                    g += p ushr 8 and 255
                    b += p and 255
                }
                val n = (y1 - y0) * (x1 - x0) * 255f
                input.put(at++, r / n)
                input.put(at++, g / n)
                input.put(at++, b / n)
            }
        }
    }

    override fun close() {
        sorter.close()
        checker.close()
    }

    companion object {
        /** Bump whenever a model, a threshold or the way the screen is cut changes. */
        const val VERSION = "android-1.2.0"

        /** What one small picture in a gallery has to reach by itself. */
        const val SURE = 0.9
        private const val SIDE = 224
        private val SHAPE = longArrayOf(1, 224, 224, 3)

        // The order of nsfwjs: Drawing, Hentai, Neutral, Porn, Sexy.
        private const val DRAWN = 1
        private const val PHOTO = 3
    }
}

/** One look at the screen, small, in memory, and only until it has been scored. */
class Frame(val width: Int, val height: Int, val pixels: IntArray) {
    /**
     * Apps may forbid others to see their windows; banking apps do, and so does
     * a browser's private mode. Android then hands over plain black. The bars at
     * the top and bottom still show, so only the middle counts.
     */
    fun hidden(): Boolean {
        val from = height / 10 * width
        val to = height * 9 / 10 * width
        var lit = 0
        for (i in from until to) if (pixels[i] and 0xF8F8F8 != 0) lit++
        return lit < (to - from) / 1000
    }

    /**
     * The screen as 16 by 32 shades of grey: enough to tell that nothing has
     * moved since the last look, and not to look at the same thing twice.
     */
    fun outline(): IntArray {
        val out = IntArray(16 * 32)
        for (row in 0 until 32) for (column in 0 until 16) {
            var sum = 0
            var n = 0
            for (y in row * height / 32 until (row + 1) * height / 32 step 2) {
                for (x in column * width / 16 until (column + 1) * width / 16 step 2) {
                    val p = pixels[y * width + x]
                    sum += (p ushr 16 and 255) + (p ushr 8 and 255) + (p and 255)
                    n++
                }
            }
            out[row * 16 + column] = if (n == 0) 0 else sum / (3 * n)
        }
        return out
    }

    fun forget() = pixels.fill(0)
}
