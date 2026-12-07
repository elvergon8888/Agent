package ai.opencode.android.data.prefs

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

class SecurePrefs(context: Context) {
    private val masterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context,
        "opencode_secure_prefs",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun setApiKey(envKey: String, value: String) {
        if (value.isBlank()) {
            prefs.edit().remove("key_$envKey").apply()
        } else {
            prefs.edit().putString("key_$envKey", value.trim()).apply()
        }
    }

    fun getApiKey(envKey: String): String {
        return prefs.getString("key_$envKey", "") ?: ""
    }

    fun getAllApiKeys(): Map<String, String> {
        val out = mutableMapOf<String, String>()
        for ((k, v) in prefs.all) {
            if (k.startsWith("key_") && v is String && v.isNotBlank()) {
                out[k.removePrefix("key_")] = v
            }
        }
        return out
    }

    var bootAutoStart: Boolean
        get() = prefs.getBoolean("boot_auto_start", false)
        set(value) = prefs.edit().putBoolean("boot_auto_start", value).apply()

    var customWorkspacePath: String?
        get() = prefs.getString("custom_workspace_path", null)
        set(value) = prefs.edit().putString("custom_workspace_path", value).apply()
}
