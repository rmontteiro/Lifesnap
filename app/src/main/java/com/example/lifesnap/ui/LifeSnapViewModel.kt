package com.example.lifesnap.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.example.lifesnap.data.local.LifeSnapDatabase
import com.example.lifesnap.data.local.PrivacyPreferences
import com.example.lifesnap.data.local.PrivacySettings
import com.example.lifesnap.data.model.EntryMethod
import com.example.lifesnap.data.model.FamilyMember
import com.example.lifesnap.data.model.ItemCategory
import com.example.lifesnap.data.model.PendingSnapDraft
import com.example.lifesnap.data.model.SnapItem
import com.example.lifesnap.data.model.UncertaintyLevel
import com.example.lifesnap.domain.DocumentExtractor
import com.example.lifesnap.domain.DocumentPreset
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

class LifeSnapViewModel(application: Application) : AndroidViewModel(application) {
    private val dao = LifeSnapDatabase.getInstance(application).snapDao()
    private val privacyPrefs = PrivacyPreferences(application)

    val items: StateFlow<List<SnapItem>> = dao.observeAllItems()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val familyMembers: StateFlow<List<FamilyMember>> = dao.observeFamilyMembers()
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), emptyList())

    val privacySettings: StateFlow<PrivacySettings> = privacyPrefs.settings
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5_000), PrivacySettings())

    private val _pendingDraft = MutableStateFlow<PendingSnapDraft?>(null)
    val pendingDraft: StateFlow<PendingSnapDraft?> = _pendingDraft.asStateFlow()

    private val _inviteLink = MutableStateFlow(DocumentExtractor.generateHighEntropyInviteLink())
    val inviteLink: StateFlow<String> = _inviteLink.asStateFlow()

    private val _snackbarMessage = MutableStateFlow<String?>(null)
    val snackbarMessage: StateFlow<String?> = _snackbarMessage.asStateFlow()

    init {
        viewModelScope.launch {
            LifeSnapDatabase.seedDefaultsIfEmpty(dao)
        }
    }

    fun startDraftFromPhoto(photoUri: String?) {
        _pendingDraft.value = DocumentExtractor.createDraftFromPhoto(photoUri)
    }

    fun startDraftFromPreset(preset: DocumentPreset) {
        _pendingDraft.value = DocumentExtractor.createDraftFromPreset(preset)
    }

    fun startDraftFromTranscript(transcript: String, method: EntryMethod) {
        if (transcript.isBlank()) {
            _snackbarMessage.value = "Digite ou dite algo antes de continuar."
            return
        }
        _pendingDraft.value = DocumentExtractor.createDraftFromTranscript(transcript, method)
    }

    fun startManualDraft() {
        _pendingDraft.value = PendingSnapDraft(
            title = "",
            category = ItemCategory.HOME,
            dueDateEpochMillis = System.currentTimeMillis() + 86_400_000L,
            amountText = "",
            notes = "",
            assigneeName = familyMembers.value.firstOrNull()?.name ?: "Você",
            entryMethod = EntryMethod.MANUAL,
            titleUncertainty = UncertaintyLevel.LOW,
            dateUncertainty = UncertaintyLevel.LOW,
            amountUncertainty = UncertaintyLevel.LOW
        )
    }

    fun updatePendingDraft(transform: (PendingSnapDraft) -> PendingSnapDraft) {
        _pendingDraft.update { current -> current?.let(transform) }
    }

    fun confirmPendingDraft() {
        val draft = _pendingDraft.value ?: return
        if (draft.title.isBlank()) {
            _snackbarMessage.value = "Informe um título antes de confirmar na agenda."
            return
        }
        viewModelScope.launch {
            dao.insertItem(draft.toConfirmedSnapItem())
            _pendingDraft.value = null
            _snackbarMessage.value = "Confirmado na Agenda da família!"
        }
    }

    fun discardPendingDraft() {
        _pendingDraft.value = null
        _snackbarMessage.value = "Rascunho descartado."
    }

    fun toggleItemCompleted(item: SnapItem) {
        viewModelScope.launch {
            dao.updateItem(item.copy(isCompleted = !item.isCompleted))
        }
    }

    fun deleteItem(item: SnapItem) {
        viewModelScope.launch {
            dao.deleteItem(item)
            _snackbarMessage.value = "Item removido."
        }
    }

    fun addFamilyMember(name: String, role: String) {
        val cleanName = name.trim()
        if (cleanName.isEmpty()) return
        val palette = listOf(0xFF2E7D5B, 0xFF5A7D9A, 0xFF8C6D46, 0xFF6B5B95, 0xFFB56576)
        val color = palette[familyMembers.value.size % palette.size]
        viewModelScope.launch {
            dao.insertFamilyMember(
                FamilyMember(
                    name = cleanName,
                    role = role.trim().ifEmpty { "Membro" },
                    colorHex = color
                )
            )
            _snackbarMessage.value = "$cleanName adicionado(a) à família."
        }
    }

    fun removeFamilyMember(member: FamilyMember) {
        viewModelScope.launch {
            dao.deleteFamilyMember(member)
        }
    }

    fun regenerateInviteLink() {
        _inviteLink.value = DocumentExtractor.generateHighEntropyInviteLink()
        _snackbarMessage.value = "Novo link seguro gerado."
    }

    fun setRequireHumanConfirmation(enabled: Boolean) {
        viewModelScope.launch {
            privacyPrefs.setRequireHumanConfirmation(enabled)
        }
    }

    fun setHighlightUncertainty(enabled: Boolean) {
        viewModelScope.launch {
            privacyPrefs.setHighlightUncertainty(enabled)
        }
    }

    fun setLocalOnlyMode(enabled: Boolean) {
        viewModelScope.launch {
            privacyPrefs.setLocalOnlyMode(enabled)
        }
    }

    fun clearAllLocalData() {
        viewModelScope.launch {
            dao.deleteAllItems()
            dao.deleteAllFamilyMembers()
            LifeSnapDatabase.seedDefaultsIfEmpty(dao)
            _pendingDraft.value = null
            _snackbarMessage.value = "Dados locais limpos e restaurados."
        }
    }

    fun consumeSnackbar() {
        _snackbarMessage.value = null
    }
}
