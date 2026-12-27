package app.cotek.eri

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** One signed request. The bytes that are signed are the bytes that are sent. */
class Reply(val status: Int, val error: String?, val body: JSONObject, val serverTime: Long, val retryAfter: Long) {
    val ok: Boolean get() = status == 200
}

object Server {
    private const val HEADER_SIGNATURE = "x-eri-signature"
    private const val HEADER_PROTOCOL = "x-eri-protocol"

    /**
     * Returns null when the server could not be reached at all.
     *
     * `build` is called with the time to put in `sentAt`. If the phone's clock
     * is wrong, the server's own is learned from its answer and it is asked once
     * more.
     */
    fun send(context: Context, kind: String, build: (sentAt: Long, shift: Long) -> Map<String, Any>): Reply? {
        val store = Store(context)
        val first = post(context, kind, build(now(store), store.clockOffset)) ?: return null
        if (first.error != "CLOCK_SKEW" || first.serverTime == 0L) return first
        store.clockOffset = first.serverTime - System.currentTimeMillis()
        return post(context, kind, build(now(store), store.clockOffset))
    }

    private fun now(store: Store): Long = System.currentTimeMillis() + store.clockOffset

    private fun post(context: Context, kind: String, envelope: Map<String, Any>): Reply? {
        val text = Canonical.of(envelope)
        val signature = Keys.sign(context, text)
        var connection: HttpURLConnection? = null
        return try {
            connection = URL("${Config.BASE}/api/v1/sentinel/$kind").openConnection() as HttpURLConnection
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000
            connection.readTimeout = 20_000
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.doOutput = true
            connection.setRequestProperty("content-type", "application/json")
            connection.setRequestProperty(HEADER_SIGNATURE, signature)
            connection.setRequestProperty(HEADER_PROTOCOL, "1")
            connection.outputStream.use { it.write(text.toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val stream = if (status < 400) connection.inputStream else connection.errorStream
            val answer = stream?.use { it.readBytes() }?.toString(Charsets.UTF_8) ?: ""
            // A café login page answers 200 with something that is not ours.
            val json = try { JSONObject(answer) } catch (_: Exception) { null }
            if (json == null) {
                Reply(0, null, JSONObject(), 0, 0)
            } else {
                Reply(status, json.optString("error").ifEmpty { null }, json, connection.getHeaderFieldDate("Date", 0), connection.getHeaderFieldInt("Retry-After", 0) * 1000L)
            }
        } catch (_: java.io.IOException) {
            null
        } finally {
            connection?.disconnect()
        }
    }
}
