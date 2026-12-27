package app.cotek.eri

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

/**
 * Everything this app can say to the server. There is no fifth message.
 *
 * PRIVACY INVARIANT: these four functions are the only place a request body is
 * built. None of them accepts a picture, an address, an app, or a sentence.
 * The label is the one piece of text, and the man types it himself at pairing.
 * scripts/privacy-check.sh reads this file.
 */
object Envelope {
    private fun base(kind: String, sentAt: Long): MutableMap<String, Any> = mutableMapOf(
        "v" to "1",
        "kind" to kind,
        "nonce" to UUID.randomUUID().toString(),
        "sentAt" to instant(sentAt),
    )

    fun register(sentAt: Long, pairingCode: String, publicKey: String, label: String, osVersion: String): Map<String, Any> =
        base("register", sentAt).apply {
            put("pairingCode", pairingCode)
            put("publicKey", publicKey)
            put("platform", "ANDROID")
            put("label", label)
            put("sentinelVersion", Config.VERSION)
            put("classifierVersion", Classifier.VERSION)
            put("osVersion", osVersion)
        }

    /** `eventKey` stays the same across retries, so one event is never counted twice. */
    fun event(sentAt: Long, deviceId: String, occurredAt: Long, category: String, confidence: Double, eventKey: String): Map<String, Any> =
        base("event", sentAt).apply {
            put("deviceId", deviceId)
            put("occurredAt", instant(occurredAt))
            put("category", category)
            put("confidence", confidence)
            put("classifierVersion", Classifier.VERSION)
            put("eventKey", eventKey)
        }

    /** `watching` is false while the phone is in use and Ẹ̀rí has not been allowed to look. */
    fun heartbeat(sentAt: Long, deviceId: String, watching: Boolean, osVersion: String): Map<String, Any> =
        base("heartbeat", sentAt).apply {
            put("deviceId", deviceId)
            put("sentinelVersion", Config.VERSION)
            put("classifierVersion", Classifier.VERSION)
            put("osVersion", osVersion)
            put("watching", watching)
        }

    fun antecedent(sentAt: Long, deviceId: String, occurredAt: Long, antecedent: String): Map<String, Any> =
        base("antecedent", sentAt).apply {
            put("deviceId", deviceId)
            put("occurredAt", instant(occurredAt))
            put("antecedent", antecedent)
        }

    fun instant(millis: Long): String =
        SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.ROOT)
            .apply { timeZone = TimeZone.getTimeZone("UTC") }
            .format(Date(millis))
}
