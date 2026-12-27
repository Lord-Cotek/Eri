package app.cotek.eri

/** Longer passages that appear in more than one place. */
object Copy {
    fun ended(why: Store.Status): Pair<String, String> = when (why) {
        Store.Status.ENDED -> Pair("The covenant has ended.", "Ẹ̀rí has stopped on this phone and forgotten its key. Nothing more is reported. You can remove it.")
        Store.Status.RETIRED -> Pair("This phone was retired.", "It was retired on the website, or the covenant ended. Ẹ̀rí has stopped here, and nothing more is reported. To use it again, pair it again.")
        else -> Pair("This phone has to be paired again.", "Ẹ̀rí can no longer prove that this phone is yours, so it has stopped. Until you pair it again, he will be told that it went quiet.")
    }

    const val WHAT_IT_DOES =
        "While you use this phone, Ẹ̀rí looks at the screen every few seconds. A small program on the phone decides one thing: explicit, or not. Then the picture is gone."

    const val WHAT_IT_SENDS =
        "If it is explicit, one message goes out: that something was flagged, when, and how sure it was. Never a picture, a web address, words, or the name of an app."

    const val WHO_HEARS =
        "You hear first. You get a window to tell him yourself, and he hears nothing until it closes or you speak."

    const val WHAT_IT_CANNOT_SEE =
        "It cannot see everything. Some windows hide themselves from it, such as a browser's private mode. It makes mistakes both ways. It does not read the words, and it does not look at photos in your files."

    const val HOW_IT_SEES =
        "Ẹ̀rí uses Android's accessibility permission to take a picture of the screen every few seconds while you use the phone. You allow it once. It stays after a lock and a restart, and it does not cover your notifications."

    const val WHAT_IT_NEVER_ASKED_FOR =
        "The same permission can let an app read the words on the screen, see what you type and press buttons for you. Ẹ̀rí has not asked Android for any of that, so Android would refuse it. It gets pictures and nothing else."

    const val WHEN_IT_IS_OFF =
        "If you switch it off and go on using the phone, it reports that it was off and for how long. The same goes for stopping the app, and for ten minutes or more on screens that hide themselves. Never what was open. A locked phone, a night and a restart do not count."

    const val NEVER_HIDDEN =
        "It is never hidden. A notification says it is running for as long as it is here. You can switch it off or remove it whenever you like, and he is told that."
}
