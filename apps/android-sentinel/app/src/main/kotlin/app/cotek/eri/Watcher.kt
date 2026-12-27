package app.cotek.eri

import android.content.Context
import android.graphics.PixelFormat
import android.graphics.Point
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.Image
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.os.Handler
import android.view.Display

/**
 * Looks at the screen through Android's own screen capture, which he allowed.
 *
 * It looks, it does not record: between looks the display has nowhere to draw,
 * so Android draws nothing. One frame exists at a time, in one buffer, never on
 * disk, and it is wiped as soon as it has a score.
 */
class Watcher(
    context: Context,
    private val projection: MediaProjection,
    private val images: Handler,
    private val classifier: Classifier,
    onStopped: () -> Unit,
) {
    enum class Sight { SEEN, HIDDEN, NOTHING }

    private val screen = (context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).getDisplay(Display.DEFAULT_DISPLAY)
    private var size = measure()
    private var reader = open()
    private var pixels = IntArray(size.x * size.y)
    private val display: VirtualDisplay

    /** Set by the last look, and only numbers. */
    var score = NOTHING
        private set

    /** Whether the last look found the screen as the one before had left it. */
    var same = false
        private set
    private var outline: IntArray? = null

    init {
        // Android requires this before a display may be made, and it is how the
        // app learns that he, or a locked screen, has ended it.
        projection.registerCallback(object : MediaProjection.Callback() {
            override fun onStop() = onStopped()
        }, images)
        display = projection.createVirtualDisplay(
            "Eri", size.x, size.y, DENSITY, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, null, null, images,
        ) ?: throw SecurityException()
    }

    fun look(): Sight {
        val now = measure()
        if (now != size) {
            size = now
            reader.close()
            reader = open()
            pixels = IntArray(size.x * size.y)
            display.resize(size.x, size.y, DENSITY)
        }
        val before = score
        score = NOTHING
        same = false
        val frame = Frame(size.x, size.y, pixels)
        try {
            if (!take()) return Sight.NOTHING
            val pretend = Hooks.score(frame)
            if (pretend != null) {
                score = Classifier.Score(pretend, pretend, 1)
                return Sight.SEEN
            }
            if (frame.hidden()) {
                outline = null
                return Sight.HIDDEN
            }
            val now = frame.outline()
            same = outline?.let { old -> now.indices.all { kotlin.math.abs(now[it] - old[it]) <= STILL } } ?: false
            // Judging the same screen again would say the same, and cost the battery for it.
            score = if (same) before else classifier.score(frame).also { outline = now }
            return Sight.SEEN
        } finally {
            frame.forget()
        }
    }

    private fun take(): Boolean {
        drop()
        display.surface = reader.surface
        try {
            val image = next() ?: return false
            image.use {
                val plane = it.planes[0]
                val buffer = plane.buffer
                val row = ByteArray(plane.rowStride)
                for (y in 0 until size.y) {
                    buffer.position(y * plane.rowStride)
                    buffer.get(row, 0, minOf(row.size, buffer.remaining()))
                    var at = 0
                    for (x in 0 until size.x) {
                        pixels[y * size.x + x] = (row[at].toInt() and 255 shl 16) or (row[at + 1].toInt() and 255 shl 8) or (row[at + 2].toInt() and 255)
                        at += plane.pixelStride
                    }
                }
                row.fill(0)
            }
            return true
        } finally {
            display.surface = null
            drop()
        }
    }

    /** Asked for rather than listened for: Android does not announce a frame that replaces an unread one. */
    private fun next(): Image? {
        repeat(80) {
            reader.acquireLatestImage()?.let { return it }
            Thread.sleep(25)
        }
        return null
    }

    /** Whatever drew between looks is let go unread, so a look is always at now. */
    private fun drop() {
        while (true) (reader.acquireLatestImage() ?: return).close()
    }

    /** 448 across the short side: enough to tell, too little to read. */
    @Suppress("DEPRECATION")
    private fun measure(): Point {
        val real = Point()
        screen.getRealSize(real)
        val short = minOf(real.x, real.y).coerceAtLeast(1)
        return Point(real.x * SHORT / short, real.y * SHORT / short)
    }

    private fun open(): ImageReader = ImageReader.newInstance(size.x, size.y, PixelFormat.RGBA_8888, 2)

    fun close() {
        display.release()
        reader.close()
        projection.stop()
        pixels.fill(0)
    }

    private companion object {
        val NOTHING = Classifier.Score(0.0, 0.0, 0)
        const val STILL = 3
        const val SHORT = 448
        const val DENSITY = 160
    }
}
