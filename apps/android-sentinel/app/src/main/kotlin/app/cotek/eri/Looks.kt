package app.cotek.eri

/**
 * How the last looks went, for the man whose phone it is and nobody else.
 *
 * Kept in memory only, so it is gone when the app stops, and never sent. Times
 * and numbers: there is no picture and no name of an app to be had from it.
 */
object Looks {
    data class Look(val at: Long, val sight: Watcher.Sight, val score: Classifier.Score, val same: Boolean, val millis: Long)

    private const val MOST = 900
    private val all = ArrayDeque<Look>()

    fun add(look: Look) = synchronized(all) {
        all.addLast(look)
        while (all.size > MOST) all.removeFirst()
    }

    /** Newest first. */
    fun last(): List<Look> = synchronized(all) { all.reversed() }

    fun forget() = synchronized(all) { all.clear() }
}
