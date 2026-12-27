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

    /** The highest score over three overlapping squares that cover the screen. */
    fun score(frame: Frame): Double {
        var worst = 0.0
        try {
            val side = minOf(frame.width, frame.height)
            val run = maxOf(frame.width, frame.height) - side
            for (part in 0..2) {
                val along = run * part / 2
                val x = if (frame.width > frame.height) along else 0
                val y = if (frame.width > frame.height) 0 else along
                fill(frame, x, y, side)
                worst = maxOf(worst, together())
            }
        } finally {
            for (i in 0 until input.capacity()) input.put(i, 0f)
        }
        return worst
    }

    private fun together(): Double {
        val kinds = ask(sorter)
        val first = (kinds[DRAWN] + kinds[PHOTO]).toDouble().coerceIn(0.0, 1.0)
        // Below this the average cannot reach the threshold whatever the other says.
        if (first < 2 * Judge.THRESHOLD - 1) return first / 2
        val second = ask(checker)[1].toDouble().coerceIn(0.0, 1.0)
        return (first + second) / 2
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

    /** Shrinks one square to the size the models want, averaging as it goes. */
    private fun fill(frame: Frame, left: Int, top: Int, side: Int) {
        var at = 0
        for (row in 0 until SIDE) {
            val y0 = top + row * side / SIDE
            val y1 = maxOf(y0 + 1, top + (row + 1) * side / SIDE)
            for (column in 0 until SIDE) {
                val x0 = left + column * side / SIDE
                val x1 = maxOf(x0 + 1, left + (column + 1) * side / SIDE)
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
        /** Bump whenever a model, a threshold or the squares change. */
        const val VERSION = "android-1.0.0"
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

    fun forget() = pixels.fill(0)
}
