package com.example.lifesnap.data.local

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "lifesnap_privacy_prefs")

data class PrivacySettings(
    val requireHumanConfirmation: Boolean = true,
    val highlightUncertainty: Boolean = true,
    val useCloudAiAgents: Boolean = true,
    val cloudAiApiKey: String = "",
    val cloudAiModel: String = "gemini-2.5-flash",
    val gcalConnected: Boolean = false,
    val gcalAutoSync: Boolean = true,
    val gcalConfirmedOnly: Boolean = true,
    val gcalEmail: String = "",
    val gdriveConnected: Boolean = false,
    val gdriveLastBackupMillis: Long = 0L
)

class PrivacyPreferences(private val context: Context) {
    private object Keys {
        val REQUIRE_HUMAN_CONFIRMATION = booleanPreferencesKey("require_human_confirmation")
        val HIGHLIGHT_UNCERTAINTY = booleanPreferencesKey("highlight_uncertainty")
        val USE_CLOUD_AI_AGENTS = booleanPreferencesKey("use_cloud_ai_agents")
        val CLOUD_AI_API_KEY = stringPreferencesKey("cloud_ai_api_key")
        val CLOUD_AI_MODEL = stringPreferencesKey("cloud_ai_model")
        val GCAL_CONNECTED = booleanPreferencesKey("gcal_connected")
        val GCAL_AUTO_SYNC = booleanPreferencesKey("gcal_auto_sync")
        val GCAL_CONFIRMED_ONLY = booleanPreferencesKey("gcal_confirmed_only")
        val GCAL_EMAIL = stringPreferencesKey("gcal_email")
        val GDRIVE_CONNECTED = booleanPreferencesKey("gdrive_connected")
        val GDRIVE_LAST_BACKUP = longPreferencesKey("gdrive_last_backup")
    }

    val settings: Flow<PrivacySettings> = context.dataStore.data.map { prefs ->
        PrivacySettings(
            requireHumanConfirmation = prefs[Keys.REQUIRE_HUMAN_CONFIRMATION] ?: true,
            highlightUncertainty = prefs[Keys.HIGHLIGHT_UNCERTAINTY] ?: true,
            useCloudAiAgents = prefs[Keys.USE_CLOUD_AI_AGENTS] ?: true,
            cloudAiApiKey = prefs[Keys.CLOUD_AI_API_KEY].orEmpty(),
            cloudAiModel = prefs[Keys.CLOUD_AI_MODEL] ?: "gemini-2.5-flash",
            gcalConnected = prefs[Keys.GCAL_CONNECTED] ?: false,
            gcalAutoSync = prefs[Keys.GCAL_AUTO_SYNC] ?: true,
            gcalConfirmedOnly = prefs[Keys.GCAL_CONFIRMED_ONLY] ?: true,
            gcalEmail = prefs[Keys.GCAL_EMAIL].orEmpty(),
            gdriveConnected = prefs[Keys.GDRIVE_CONNECTED] ?: false,
            gdriveLastBackupMillis = prefs[Keys.GDRIVE_LAST_BACKUP] ?: 0L
        )
    }

    suspend fun setRequireHumanConfirmation(enabled: Boolean) {
        context.dataStore.edit { it[Keys.REQUIRE_HUMAN_CONFIRMATION] = enabled }
    }

    suspend fun setHighlightUncertainty(enabled: Boolean) {
        context.dataStore.edit { it[Keys.HIGHLIGHT_UNCERTAINTY] = enabled }
    }

    suspend fun setUseCloudAiAgents(enabled: Boolean) {
        context.dataStore.edit { it[Keys.USE_CLOUD_AI_AGENTS] = enabled }
    }

    suspend fun setCloudAiConfig(apiKey: String, model: String) {
        context.dataStore.edit {
            it[Keys.CLOUD_AI_API_KEY] = apiKey.trim()
            it[Keys.CLOUD_AI_MODEL] = model.trim().ifEmpty { "gemini-2.5-flash" }
        }
    }

    suspend fun setGcalConnection(connected: Boolean, email: String = "") {
        context.dataStore.edit {
            it[Keys.GCAL_CONNECTED] = connected
            it[Keys.GCAL_EMAIL] = email.trim()
        }
    }

    suspend fun setGcalAutoSync(enabled: Boolean) {
        context.dataStore.edit { it[Keys.GCAL_AUTO_SYNC] = enabled }
    }

    suspend fun setGcalConfirmedOnly(enabled: Boolean) {
        context.dataStore.edit { it[Keys.GCAL_CONFIRMED_ONLY] = enabled }
    }

    suspend fun setGdriveBackupState(connected: Boolean, lastBackupMillis: Long) {
        context.dataStore.edit {
            it[Keys.GDRIVE_CONNECTED] = connected
            it[Keys.GDRIVE_LAST_BACKUP] = lastBackupMillis
        }
    }
}
