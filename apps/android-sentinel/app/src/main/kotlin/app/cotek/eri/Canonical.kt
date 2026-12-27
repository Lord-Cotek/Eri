package app.cotek.eri

import java.math.BigDecimal
import java.math.RoundingMode

/**
 * Canonical JSON, transcribed from packages/protocol/src/canonical.ts.
 *
 * Keys sorted by UTF-16 code unit, no whitespace, absent values left out. The
 * server re-derives this from what it parsed, so numbers must be written the
 * way JavaScript writes them: 1, not 1.0.
 */
object Canonical {
    fun of(value: Any?): String = StringBuilder().also { write(it, value) }.toString()

    private fun write(out: StringBuilder, value: Any?) {
        when (value) {
            null -> out.append("null")
            is Boolean -> out.append(value.toString())
            is Int, is Long -> out.append(value.toString())
            is Double -> out.append(number(value))
            is String -> string(out, value)
            is Map<*, *> -> {
                out.append('{')
                var first = true
                for (key in value.keys.map { it as String }.sorted()) {
                    if (!first) out.append(',')
                    first = false
                    string(out, key)
                    out.append(':')
                    write(out, value[key])
                }
                out.append('}')
            }
            else -> throw IllegalArgumentException("cannot be signed")
        }
    }

    /** Two decimals is all a confidence is worth, and it keeps clear of exponents. */
    private fun number(value: Double): String {
        require(value == value && value > -1e6 && value < 1e6) { "cannot be signed" }
        val plain = BigDecimal(value).setScale(2, RoundingMode.HALF_UP)
        if (plain.signum() == 0) return "0"
        return plain.stripTrailingZeros().toPlainString()
    }

    private fun string(out: StringBuilder, value: String) {
        out.append('"')
        for (i in value.indices) {
            val c = value[i]
            when {
                c == '"' -> out.append("\\\"")
                c == '\\' -> out.append("\\\\")
                c == '\b' -> out.append("\\b")
                c == '\u000C' -> out.append("\\f")
                c == '\n' -> out.append("\\n")
                c == '\r' -> out.append("\\r")
                c == '\t' -> out.append("\\t")
                c < ' ' -> escape(out, c)
                Character.isHighSurrogate(c) && (i + 1 >= value.length || !Character.isLowSurrogate(value[i + 1])) -> escape(out, c)
                Character.isLowSurrogate(c) && (i == 0 || !Character.isHighSurrogate(value[i - 1])) -> escape(out, c)
                else -> out.append(c)
            }
        }
        out.append('"')
    }

    private fun escape(out: StringBuilder, c: Char) {
        out.append("\\u").append(Integer.toHexString(c.code).padStart(4, '0'))
    }
}
