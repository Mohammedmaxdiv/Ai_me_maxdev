package ai.aethernet.app

import android.content.SharedPreferences
import android.os.Build
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "AetherSecureStorage")
class AetherSecureStoragePlugin : Plugin() {

    private val prefsName = "aethernet_keystore_keys"
    private val storageKey = "api_keys_payload"

    private fun getEncryptedPrefs(): SharedPreferences {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

        return EncryptedSharedPreferences.create(
            context,
            prefsName,
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    }

    @PluginMethod
    fun saveKeys(call: PluginCall) {
        val payload = call.getString("payload")
        if (payload == null) {
            call.reject("Missing payload")
            return
        }
        try {
            getEncryptedPrefs().edit().putString(storageKey, payload).apply()
            call.resolve()
        } catch (e: Exception) {
            call.reject("Failed to encrypt API keys with Android Keystore", e)
        }
    }

    @PluginMethod
    fun loadKeys(call: PluginCall) {
        try {
            val payload = getEncryptedPrefs().getString(storageKey, null)
            val result = JSObject()
            result.put("payload", payload)
            call.resolve(result)
        } catch (e: Exception) {
            call.reject("Failed to decrypt API keys from Android Keystore", e)
        }
    }

    @PluginMethod
    fun isHardwareBacked(call: PluginCall) {
        val result = JSObject()
        result.put("backed", Build.VERSION.SDK_INT >= Build.VERSION_CODES.M)
        result.put("mechanism", "Android Keystore AES256-GCM")
        call.resolve(result)
    }

    @PluginMethod
    fun saveSecret(call: PluginCall) {
        val key = call.getString("key")?.trim()
        val value = call.getString("value")
        if (key.isNullOrEmpty() || value == null) {
            call.reject("Missing secret key or value")
            return
        }
        try {
            getEncryptedPrefs().edit().putString("secret_$key", value).apply()
            call.resolve()
        } catch (e: Exception) {
            call.reject("Failed to store secret in Android Keystore", e)
        }
    }

    @PluginMethod
    fun loadSecret(call: PluginCall) {
        val key = call.getString("key")?.trim()
        if (key.isNullOrEmpty()) {
            call.reject("Missing secret key")
            return
        }
        try {
            val value = getEncryptedPrefs().getString("secret_$key", null)
            val result = JSObject()
            result.put("value", value)
            call.resolve(result)
        } catch (e: Exception) {
            call.reject("Failed to read secret from Android Keystore", e)
        }
    }

    @PluginMethod
    fun deleteSecret(call: PluginCall) {
        val key = call.getString("key")?.trim()
        if (key.isNullOrEmpty()) {
            call.reject("Missing secret key")
            return
        }
        try {
            getEncryptedPrefs().edit().remove("secret_$key").apply()
            call.resolve()
        } catch (e: Exception) {
            call.reject("Failed to delete secret from Android Keystore", e)
        }
    }
}
