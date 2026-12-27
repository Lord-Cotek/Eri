package app.cotek.eri

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.AccessibilityService.ScreenshotResult
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.provider.Settings
import android.view.Display
import android.view.accessibility.AccessibilityEvent
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * How Ẹ̀rí sees the screen: Android's accessibility permission, which he gives
 * once and which stays through locks and restarts.
 *
 * It can do one thing. res/xml/look.xml asks for pictures of the screen and for
 * nothing else, so Android tells it of no event and gives it no window, no word,
 * no key and no button to press. It holds no picture of its own either: it hands
 * one to Watcher, which wipes it.
 */
class LookService : AccessibilityService() {
    override fun onServiceConnected() {
        here = this
        Store(this).allowed = true
        Notices.clearAsk(this)
        SentinelService.start(this)
    }

    /** One picture, or null when Android would not give it. Never called on the main thread. */
    fun picture(): Bitmap? = ask() ?: run {
        // Android allows about three a second. Asked too soon, it says no, and yes a moment later.
        Thread.sleep(400)
        ask()
    }

    private fun ask(): Bitmap? {
        val done = CountDownLatch(1)
        var picture: Bitmap? = null
        var late = false
        val lock = Any()
        takeScreenshot(Display.DEFAULT_DISPLAY, { it.run() }, object : TakeScreenshotCallback {
            override fun onSuccess(result: ScreenshotResult) {
                val buffer = result.hardwareBuffer
                val screen = Bitmap.wrapHardwareBuffer(buffer, result.colorSpace)
                val copy = screen?.copy(Bitmap.Config.ARGB_8888, false)
                screen?.recycle()
                buffer.close()
                synchronized(lock) { if (late) copy?.recycle() else picture = copy }
                done.countDown()
            }

            override fun onFailure(error: Int) = done.countDown()
        })
        done.await(10, TimeUnit.SECONDS)
        return synchronized(lock) { late = true; picture }
    }

    /** Android has nothing to tell it: no kind of event was asked for. */
    override fun onAccessibilityEvent(event: AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    override fun onDestroy() {
        if (here === this) here = null
        // The running notification stays, and now says that it is off.
        if (Store(this).paired) SentinelService.start(this)
        super.onDestroy()
    }

    companion object {
        @Volatile
        var here: LookService? = null
            private set

        /** Whether he has it switched on. It can be on and not here yet, just after a restart. */
        fun on(context: Context): Boolean {
            val all = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
            val mine = ComponentName(context, LookService::class.java)
            return all.split(':').any { ComponentName.unflattenFromString(it) == mine }
        }
    }
}
