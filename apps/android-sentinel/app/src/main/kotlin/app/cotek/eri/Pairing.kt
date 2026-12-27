package app.cotek.eri

import android.content.Context

object Pairing {
    /** Null when it worked. Otherwise what to tell him. */
    fun pair(context: Context, code: String, label: String): String? {
        val store = Store(context)
        val publicKey = try {
            Keys.create(context)
        } catch (_: Exception) {
            return "This phone could not make a safe key. Restart it and try again."
        }
        val reply = try {
            Server.send(context, "register") { sentAt, _ -> Envelope.register(sentAt, code, publicKey, label, Sync.osVersion) }
        } catch (_: Exception) {
            return "This phone could not sign the request. Restart it and try again."
        } ?: return "Ẹ̀rí could not be reached. Check that this phone is online, then try again."

        if (reply.ok) {
            store.pairedAs(reply.body.getString("deviceId"), reply.body.optInt("graceWindowMinutes", 30), System.currentTimeMillis())
            return null
        }
        return when (reply.error) {
            "BAD_PAIRING_CODE" -> "That code did not work. It may have been used or run out. Get a new one on the website."
            "COVENANT_INACTIVE" -> "There is no active covenant for that code. Your ally has to sign first."
            "RATE_LIMITED" -> "Too many tries. Wait ten minutes, then try again."
            "CLOCK_SKEW" -> "This phone's clock is wrong. Set it to automatic, then try again."
            else -> "Something failed on the website's side. Try again in a minute."
        }
    }
}
