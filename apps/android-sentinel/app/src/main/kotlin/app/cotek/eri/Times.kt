package app.cotek.eri

import android.content.Context
import android.text.format.DateFormat
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

object Times {
    fun parse(instant: String): Long = try {
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }
            .parse(instant)?.time ?: 0L
    } catch (_: java.text.ParseException) {
        0L
    }

    /** The time as his own phone writes it. */
    fun clock(context: Context, at: Long): String = DateFormat.getTimeFormat(context).format(Date(at))

    /** With the seconds, for telling one look from the next. */
    fun exact(at: Long): String = SimpleDateFormat("HH:mm:ss", Locale.ROOT).format(Date(at))

    fun ago(millis: Long): String {
        val minutes = millis / 60_000
        return when {
            minutes < 1 -> "just now"
            minutes == 1L -> "1 minute ago"
            minutes < 60 -> "$minutes minutes ago"
            minutes < 120 -> "1 hour ago"
            minutes < 48 * 60 -> "${minutes / 60} hours ago"
            else -> "${minutes / (24 * 60)} days ago"
        }
    }
}
