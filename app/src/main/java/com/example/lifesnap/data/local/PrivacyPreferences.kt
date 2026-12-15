package com.example.lifesnap.data.local

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "lifesnap_privacy_prefs")

data class PrivacySettings(
    val requireHumanConfirmation: Boolean = true,
    val highlightUncertainty: Boolean = true,
    val localOnlyMode: Boolean = true
)

class PrivacyPreferences(private val context: Context) {
    private object Keys {
        val REQUIRE_HUMAN_CONFIRMATION = booleanPreferencesKey("require_human_confirmation")
        val HIGHLIGHT_UNCERTAINTY = booleanPreferencesKey("highlight_uncertainty")
        val LOCAL_ONLY_MODE = booleanPreferencesKey("local_only_mode")
    }

    val settings: Flow<PrivacySettings> = context.dataStore.data.map { prefs ->
        PrivacySettings(
            requireHumanConfirmation = prefs[Keys.REQUIRE_HUMAN_CONFIRMATION] ?: true,
            highlightUncertainty = prefs[Keys.HIGHLIGHT_UNCERTAINTY] ?: true,
            localOnlyMode = prefs[Keys.LOCAL_ONLY_MODE] ?: true
        )
    }

    suspend fun setRequireHumanConfirmation(enabled: Boolean) {
        context.dataStore.edit { it[Keys.REQUIRE_HUMAN_CONFIRMATION] = enabled }
    }

    suspend fun setHighlightUncertainty(enabled: Boolean) {
        context.dataStore.edit { it[Keys.HIGHLIGHT_UNCERTAINTY] = enabled }
    }

    suspend fun setLocalOnlyMode(enabled: Boolean) {
        context.dataStore.edit { it[Keys.LOCAL_ONLY_MODE] = enabled }
    }
}
