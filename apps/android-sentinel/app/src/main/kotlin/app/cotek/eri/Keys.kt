package app.cotek.eri

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.google.crypto.tink.subtle.Ed25519Sign
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * This phone's identity: an Ed25519 pair whose private half never leaves it.
 *
 * The seed is kept encrypted under an AES key that lives in the Android
 * Keystore. Keystore's own Ed25519 begins at Android 13 and depends on the
 * maker's hardware, so one path that works on every phone was chosen over two.
 */
object Keys {
    private const val ALIAS = "eri.device"

    /** Makes a new pair, keeps the private half sealed, and returns the public half. */
    fun create(context: Context): String {
        val pair = Ed25519Sign.KeyPair.newKeyPair()
        val seed = pair.privateKey
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, wrappingKey(renew = true))
        val sealed = cipher.doFinal(seed)
        seed.fill(0)
        Store(context).saveKey(b64(sealed), b64(cipher.iv))
        return b64(pair.publicKey)
    }

    fun sign(context: Context, text: String): String {
        val (sealed, iv) = Store(context).key() ?: throw IllegalStateException("not paired")
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, wrappingKey(renew = false), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        val seed = cipher.doFinal(Base64.decode(sealed, Base64.NO_WRAP))
        try {
            return b64(Ed25519Sign(seed).sign(text.toByteArray(Charsets.UTF_8)))
        } finally {
            seed.fill(0)
        }
    }

    fun destroy() {
        try {
            KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(ALIAS)
        } catch (_: Exception) {
            // Nothing to delete.
        }
    }

    private fun wrappingKey(renew: Boolean): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        if (!renew) (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        if (!renew) throw IllegalStateException("key is gone")
        if (store.containsAlias(ALIAS)) store.deleteEntry(ALIAS)
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private fun b64(bytes: ByteArray): String = Base64.encodeToString(bytes, Base64.NO_WRAP)
}
