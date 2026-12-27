package app.cotek.eri

/** Empty in the version he installs. The debug build has a way to pretend. */
internal object Hooks {
    fun looked(sight: Watcher.Sight, score: Double, millis: Long) = Unit

    fun score(@Suppress("UNUSED_PARAMETER") frame: Frame): Double? = null
}
