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
    val t = at(12, 0)
    Judge().let {
        check("one look is not enough", it.see(t, 0.99, false) == Judge.Verdict.LOOK_AGAIN)
        check("a second one soon after is", it.see(t + 2_000, 0.99, false) == Judge.Verdict.FLAG)
        check("he keeps watching: the same event goes on", it.see(t + 4_000, 0.99, true) == Judge.Verdict.GOES_ON)
    }
    Judge().let {
        it.see(t, 0.75, false)
        check("two looks far apart are not one event", it.see(t + 31_000, 0.75, false) == Judge.Verdict.LOOK_AGAIN)
    }
    Judge().let {
        it.see(t, 0.75, false); it.see(t + 4_000, 0.1, false)
        check("two of them down one page are", it.see(t + 12_000, 0.75, false) == Judge.Verdict.FLAG)
    }
    Judge().let {
        check("below the line is nothing", it.see(t, 0.69, false) == Judge.Verdict.NOTHING)
        check("and does not count as the first of two", it.see(t + 2_000, 0.7, false) == Judge.Verdict.LOOK_AGAIN)
    }
    Judge().let { judge ->
        val all = (0L until 30 * MIN step 4_000L).map { judge.see(t + it, 0.9, open = it > 4_000) }
        check("half an hour of it is one event", all.count { it == Judge.Verdict.FLAG } == 1)
        check("still going when his window has run out is a new event", judge.see(t + 30 * MIN, 0.9, open = false) == Judge.Verdict.FLAG)
        check("still going after he has answered is a new event", judge.see(t + 30 * MIN + 4_000, 0.9, open = false) == Judge.Verdict.FLAG)
    }
    Judge().let {
        it.see(t, 0.9, false); it.see(t + 2_000, 0.9, false)
        it.see(t + 2 * MIN - 4_000, 0.9, true)
        check("a break of less than two minutes is the same event", it.see(t + 2 * MIN, 0.9, true) == Judge.Verdict.GOES_ON)
        it.see(t + 4 * MIN + 1_000, 0.9, true)
        check("two minutes without, and the next is a new event", it.see(t + 4 * MIN + 3_000, 0.9, true) == Judge.Verdict.FLAG)
    }
    Judge(lastSeen = t).let {
        it.see(t + MIN, 0.9, true)
        check("a restart does not ask him twice", it.see(t + MIN + 2_000, 0.9, true) == Judge.Verdict.GOES_ON)
    }
    Again().let {
        val picture = IntArray(512) { i -> i % 200 }
        val nearly = IntArray(512) { i -> i % 200 + 3 }
        val other = IntArray(512) { i -> (i * 37) % 200 }
        it.remember(picture)
        check("back from answering to the same picture is not a new event", it.excused(nearly, t + MIN, t, mistake = false))
        check("staying on it for two minutes more is", !it.excused(nearly, t + 2 * MIN + 1, t, mistake = false))
        check("another picture is, at once", !it.excused(other, t + 1_000, t, mistake = false))
        check("the picture he called a mistake is not flagged again", it.excused(nearly, t + 60 * MIN, t, mistake = true))
        check("without an answer nothing is excused", !it.excused(nearly, t, 0L, mistake = false))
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
    run {
        val step = 2_000L
        var now = t
        fun Gaps.go(eyes: Gaps.Eyes, millis: Long, settled: Boolean = true): List<Gaps.Change> =
            (0 until millis / step).map { now += step; use(now, step, eyes, settled) }
        fun List<Gaps.Change>.said() = count { it.say }
        fun List<Gaps.Change>.over() = flatMap { it.finished }

        Gaps(emptyList()).let { g ->
            check("a slip of the switch, undone, is nothing", g.go(Gaps.Eyes.OFF, 28_000).said() == 0 && g.go(Gaps.Eyes.SEEING, step).said() == 0 && g.open.isEmpty())
            val from = now + step
            check("half a minute of use with it off is said, once", g.go(Gaps.Eyes.OFF, 30_000).said() == 1 && g.go(Gaps.Eyes.OFF, 5 * MIN).said() == 0)
            now += 8 * 60 * MIN
            check("a night asleep adds nothing to it", g.open.single().minutes == 6)
            g.go(Gaps.Eyes.OFF, 4 * MIN)
            val back = g.go(Gaps.Eyes.SEEING, step)
            check("back on is said, with how long", back.said() == 1 && back.over().single().let { it.startedAt == from && it.minutes == 10 && it.endedAt == now })
            check("and it is over", g.open.isEmpty())
        }
        Gaps(emptyList()).let { g ->
            check("the first time he has longer to find it", g.go(Gaps.Eyes.OFF, 9 * MIN, settled = false).said() == 0 && g.go(Gaps.Eyes.OFF, MIN, settled = false).said() == 1)
        }
        Gaps(emptyList()).let { g ->
            check("starting up is nothing", g.go(Gaps.Eyes.BLOCKED, 2 * MIN).said() == 0 && g.go(Gaps.Eyes.SEEING, step).said() == 0)
            check("three minutes without a picture is said", g.go(Gaps.Eyes.BLOCKED, 3 * MIN).said() == 1)
            check("switched off after that is another gap", g.go(Gaps.Eyes.OFF, 30_000).let { it.over().single().reason == Gaps.Reason.BLOCKED && it.said() == 2 } && g.open.single().reason == Gaps.Reason.OFF)
            check("switched on again but not yet looking is still off", g.go(Gaps.Eyes.BLOCKED, 10_000).said() == 0 && g.open.single().reason == Gaps.Reason.OFF)
            check("a moment of that is not stuck", !g.stuck)
            check("held back by Android for longer is no longer his", g.go(Gaps.Eyes.BLOCKED, 40_000).over().single().reason == Gaps.Reason.OFF && g.open.single().reason == Gaps.Reason.BLOCKED && g.stuck)
            check("one look is enough to be past it", g.go(Gaps.Eyes.SEEING, step).said() == 0 && !g.stuck && g.open.isEmpty())
        }
        Gaps(emptyList()).let { g ->
            check("a visit to the bank is nothing", g.go(Gaps.Eyes.HIDDEN, 6 * MIN).said() == 0 && g.go(Gaps.Eyes.SEEING, 6 * MIN).said() == 0 && g.open.isEmpty())
            g.go(Gaps.Eyes.HIDDEN, 6 * MIN); g.go(Gaps.Eyes.SEEING, 2 * MIN)
            check("coming back to it is the same sitting", g.go(Gaps.Eyes.HIDDEN, 4 * MIN).said() == 1)
            val last = now
            check("over once he has been elsewhere", g.go(Gaps.Eyes.SEEING, 5 * MIN).over().single().let { it.reason == Gaps.Reason.HIDDEN && it.minutes == 10 && it.endedAt == last })
        }
        Gaps(emptyList()).let { g ->
            g.stopped(now - 90 * MIN)
            check("stopped is kept until it looks again", g.go(Gaps.Eyes.OFF, MIN).said() == 0 && g.go(Gaps.Eyes.SEEING, step).over().single().let { it.reason == Gaps.Reason.STOPPED && it.told })
        }
        val kept = Gaps.Gap("k", Gaps.Reason.OFF, t, 40_000, t + 40_000, told = true)
        check("a restart of the app keeps an open gap", Gaps(listOf(kept)).let { g -> now = t + 60 * MIN; g.go(Gaps.Eyes.SEEING, step).over().single().key == "k" })
        val beat = Envelope.heartbeat(t, "d", false, "17", kept.copy(endedAt = t + 60_000))
        check("a check-in about a gap says these things and no others", beat.keys == setOf("v", "kind", "nonce", "sentAt", "deviceId", "sentinelVersion", "classifierVersion", "osVersion", "watching", "gapKey", "gapReason", "gapStartedAt", "gapUsedMinutes", "gapEndedAt"))
        check("and one with none does not mention it", Envelope.heartbeat(t, "d", true, "17").keys.none { it.startsWith("gap") })
    }
    signals().let { s -> check("ten slow moves are nothing", (0..20).all { s.switched(t + it * 15_000).isEmpty() }) }

    println("Messages")
    val event = Envelope.event(t, "d", t, "EXPLICIT_IMAGE", 0.8149, "k")
    check("an event says these things and no others", event.keys == setOf("v", "kind", "nonce", "sentAt", "deviceId", "occurredAt", "category", "confidence", "classifierVersion", "eventKey"))
    check("and one that went on says until when", (Envelope.event(t, "d", t, "EXPLICIT_IMAGE", 0.9, "k", t + 60_000).keys - event.keys) == setOf("lastSeenAt"))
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
        println((Regions.find(pixels, 448, pixels.size / 448) + Regions.tiles(pixels, 448, pixels.size / 448)).joinToString(" ") { "${it.y},${it.x},${it.height},${it.width}" })
    }
}
