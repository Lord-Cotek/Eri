package app.cotek.eri

/**
 * DEBUG BUILD ONLY. Lets a test run the whole path, from the screen to the
 * server, without anything explicit: a screen that is mostly one odd magenta
 * counts as a hit. This file is not compiled into a release.
 */
internal object Hooks {
    /** How each look went and how long it took. In a release this does nothing. */
    fun looked(sight: Watcher.Sight, score: Double, millis: Long) {
        android.util.Log.d("EriTest", "$sight $score in $millis ms")
    }

    fun score(frame: Frame): Double? {
        var magenta = 0
        for (p in frame.pixels) {
            if ((p ushr 16 and 255) > 235 && (p ushr 8 and 255) < 20 && (p and 255) in 100..150) magenta++
        }
        if (magenta > frame.pixels.size / 2) return 0.97
        // An emulated processor needs a minute for one look. `setprop log.tag.EriQuick DEBUG` skips the models.
        return if (android.util.Log.isLoggable("EriQuick", android.util.Log.DEBUG) && !frame.hidden()) 0.01 else null
    }
}
