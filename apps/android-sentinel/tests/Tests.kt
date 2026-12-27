package app.cotek.eri

import java.util.TimeZone
import kotlin.system.exitProcess

/** Plain checks of the parts that need no phone. Run by tests/run.sh. */
private var failed = 0

private fun check(name: String, ok: Boolean) {
    if (!ok) failed++
    println((if (ok) "  PASS  " else "  FAIL  ") + name)
}

private const val MIN = 60_000L
private val UTC = TimeZone.getTimeZone("UTC")

/** Midnight in a zone with no offset, so a time of day is easy to write. */
private fun at(hour: Int, minute: Int) = 1_798_329_600_000L + (hour * 60 + minute) * MINUTES

private const val MINUTES = 60_000L

fun main(args: Array<String>) {
    if (args.firstOrNull() == "canonical") return canonical()
    if (args.firstOrNull() == "regions") return regions(args.drop(1))

    println("Judge")
    val grace = 30 * MIN
    val t = at(12, 0)
    Judge().let {
        check("one look is not enough", it.see(t, 0.99, grace) == Judge.Verdict.LOOK_AGAIN)
        check("a second one soon after is", it.see(t + 2_000, 0.99, grace) == Judge.Verdict.FLAG)
        check("the same sitting is one event", it.see(t + 4_000, 0.99, grace) == Judge.Verdict.NOTHING)
    }
    Judge().let {
        it.see(t, 0.75, grace)
        check("two looks far apart are not one event", it.see(t + 31_000, 0.75, grace) == Judge.Verdict.LOOK_AGAIN)
    }
    Judge().let {
        it.see(t, 0.75, grace); it.see(t + 4_000, 0.1, grace)
        check("two of them down one page are", it.see(t + 12_000, 0.75, grace) == Judge.Verdict.FLAG)
    }
    Judge().let {
        check("below the line is nothing", it.see(t, 0.69, grace) == Judge.Verdict.NOTHING)
        check("and does not count as the first of two", it.see(t + 2_000, 0.7, grace) == Judge.Verdict.LOOK_AGAIN)
    }
    Judge().let { judge ->
        val flags = (0L until 45 * MIN step 9_000L).count { judge.see(t + it, 0.9, grace) == Judge.Verdict.FLAG }
        check("still going when his window has run out is a new event", flags == 2)
    }
    Judge().let {
        it.see(t, 0.9, grace); it.see(t + 2_000, 0.9, grace)
        it.see(t + 11 * MIN, 0.9, grace)
        check("a new sitting is a new event", it.see(t + 11 * MIN + 2_000, 0.9, grace) == Judge.Verdict.FLAG)
    }
    Judge(lastFlagAt = t).let {
        it.see(t + 2 * MIN, 0.9, grace)
        check("a restart does not ask him twice", it.see(t + 2 * MIN + 2_000, 0.9, grace) == Judge.Verdict.NOTHING)
    }

    println("Finding the pictures on a screen")
    fun screen(back: Int, paint: (IntArray) -> Unit) = IntArray(448 * 970) { back }.also(paint)
    fun IntArray.picture(x: Int, y: Int, w: Int, h: Int) { for (r in y until y + h) for (c in x until x + w) this[r * 448 + c] = (r * 7919 + c * 104729) and 0xFFFFFF }
    fun IntArray.words(y: Int) { for (r in y until y + 9) for (c in 60 until 400) if ((c / 3 + r) % 3 == 0) this[r * 448 + c] = 0xE7E9EA }
    check("a plain page has none", Regions.find(screen(0xFFFFFF) {}, 448, 970).isEmpty())
    check("words are not pictures", Regions.find(screen(0) { for (y in 100 until 900 step 16) it.words(y) }, 448, 970).isEmpty())
    check("a post's picture, exactly", Regions.find(screen(0) { it.words(100); it.words(120); it.picture(60, 150, 374, 300); it.words(470) }, 448, 970) == listOf(Piece(60, 150, 374, 300)))
    check("four in a grid are four", Regions.find(screen(0) { p -> for (x in listOf(60, 248)) for (y in listOf(150, 292)) p.picture(x, y, 186, 140) }, 448, 970).size == 4)
    check("an icon is too small", Regions.find(screen(0) { it.picture(20, 20, 60, 60) }, 448, 970).isEmpty())
    check("a picture filling the screen is left to the squares", Regions.find(screen(0) { it.picture(0, 0, 448, 970) }, 448, 970).isEmpty())

    println("Circumstances")
    fun signals() = Signals(HashMap()) { UTC }
    signals().let {
        check("the evening is nothing", it.inUse(at(22, 0), true).isEmpty() && it.inUse(at(22, 30), true).isEmpty())
        check("late, but only just picked up", it.apply { locked() }.inUse(at(23, 40), true).isEmpty())
        check("late, and still there five minutes on", it.inUse(at(23, 45), true) == listOf("LATE_HOUR"))
        check("said once a night", it.inUse(at(24, 30), true).isEmpty())
    }
    signals().let {
        check("in the small hours and off the charger", it.inUse(at(2, 0), false) == listOf("OFF_CHARGER_OVERNIGHT"))
        check("not in the morning", signals().inUse(at(5, 1), false).isEmpty())
        check("not on the charger", signals().inUse(at(2, 0), true).isEmpty())
    }
    check("picked up after lying still at night", signals().unlocked(at(3, 0), 90 * MIN) == listOf("LONG_IDLE_UNLOCK"))
    check("not after a short rest", signals().unlocked(at(3, 0), 89 * MIN).isEmpty())
    check("not by day", signals().unlocked(at(14, 0), 200 * MIN).isEmpty())
    signals().let { s ->
        check("nine moves in two minutes is nothing", (0..8).all { s.switched(t + it * 5_000).isEmpty() })
        check("ten is", s.switched(t + 45_000) == listOf("RAPID_APP_SWITCH"))
        check("said once in three hours", s.switched(t + 50_000).isEmpty())
    }
    signals().let { s -> check("ten slow moves are nothing", (0..20).all { s.switched(t + it * 15_000).isEmpty() }) }

    println("Messages")
    val event = Envelope.event(t, "d", t, "EXPLICIT_IMAGE", 0.8149, "k")
    check("an event says these things and no others", event.keys == setOf("v", "kind", "nonce", "sentAt", "deviceId", "occurredAt", "category", "confidence", "classifierVersion", "eventKey"))
    check("no two messages share a nonce", (1..1000).map { Envelope.heartbeat(t, "d", true, "16")["nonce"] }.toSet().size == 1000)
    check("times are UTC", Envelope.instant(at(1, 14)) == "2026-12-27T01:14:00.000Z")

    println(if (failed == 0) "all passed" else "$failed failed")
    if (failed != 0) exitProcess(1)
}

/** Prints awkward values for run.sh to hand to the JavaScript that will check the signature. */
private fun canonical() {
    val awkward = listOf(
        "plain", "Tayo’s phone", "Ẹ̀rí", "quote \" back \\ slash /", "tab\tnew\nline\r\b\u000C", "\u0001\u001f\u007f",
        "😀", "\uD83D", "\uDE00x", "\u2028\u2029", "<&>'",
    )
    for (word in awkward) println(Canonical.of(mapOf("z" to word, "a" to 1, "Z" to true, "_" to false, "é" to 2L)))
    for (n in listOf(0.0, 1.0, 0.5, 0.97, 0.999, 0.996, 0.0049, 0.005, 0.1, 0.30000000000000004)) println(Canonical.of(mapOf("n" to n)))
}

/** Cuts up raw screens and prints the pieces, for models/ to compare with its own. */
private fun regions(files: List<String>) {
    for (file in files) {
        val raw = java.io.File(file).readBytes()
        val pixels = IntArray(raw.size / 3) { (raw[it * 3].toInt() and 255 shl 16) or (raw[it * 3 + 1].toInt() and 255 shl 8) or (raw[it * 3 + 2].toInt() and 255) }
        println(Regions.find(pixels, 448, pixels.size / 448).joinToString(" ") { "${it.y},${it.x},${it.height},${it.width}" })
    }
}
