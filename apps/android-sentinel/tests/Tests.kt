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
        check("two looks far apart are not one event", it.see(t + 13_000, 0.75, grace) == Judge.Verdict.LOOK_AGAIN)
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
