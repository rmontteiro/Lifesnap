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
import com.example.lifesnap.domain.GoogleCalendarSync
import com.example.lifesnap.domain.HybridAiProcessor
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

    private val _processingMessage = MutableStateFlow<String?>(null)
    val processingMessage: StateFlow<String?> = _processingMessage.asStateFlow()

    init {
        viewModelScope.launch {
            LifeSnapDatabase.seedDefaultsIfEmpty(dao)
        }
    }

    fun startDraftFromPhoto(photoUri: String?) {
        val local = DocumentExtractor.createDraftFromPhoto(photoUri)
        processWithHybridAi(local, "Documento fotográfico capturado")
    }

    fun startDraftFromDocument(documentName: String, extractedPreview: String) {
        val local = HybridAiProcessor.createDraftFromImportedDocument(documentName, extractedPreview)
        processWithHybridAi(local, extractedPreview.ifBlank { documentName })
    }

    fun startDraftFromPreset(preset: DocumentPreset) {
        val local = DocumentExtractor.createDraftFromPreset(preset)
        processWithHybridAi(local, "${local.title} ${local.amountText} ${local.notes}")
    }

    fun startDraftFromTranscript(transcript: String, method: EntryMethod, audioUri: String? = null) {
        if (transcript.isBlank() && audioUri == null) {
            _snackbarMessage.value = "Digite, dite ou grave um áudio antes de continuar."
            return
        }
        val text = transcript.ifBlank { "Nota de áudio gravada" }
        val local = DocumentExtractor.createDraftFromTranscript(text, method).copy(audioUri = audioUri)
        processWithHybridAi(local, text)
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
            aiProcessingSource = "Preenchimento Manual",
            titleUncertainty = UncertaintyLevel.LOW,
            dateUncertainty = UncertaintyLevel.LOW,
            amountUncertainty = UncertaintyLevel.LOW
        )
    }

    private fun processWithHybridAi(localDraft: PendingSnapDraft, rawText: String) {
        val settings = privacySettings.value
        if (!settings.useCloudAiAgents || settings.cloudAiApiKey.isBlank()) {
            _pendingDraft.value = localDraft.copy(aiProcessingSource = "Celular (On-Device)")
            return
        }
        viewModelScope.launch {
            _processingMessage.value = "Processando no celular e consultando agente de IA em nuvem..."
            val enhanced = HybridAiProcessor.enhanceDraftWithCloudAgent(
                localDraft = localDraft,
                rawText = rawText,
                useCloudAi = settings.useCloudAiAgents,
                apiKey = settings.cloudAiApiKey,
                model = settings.cloudAiModel
            )
            _processingMessage.value = null
            _pendingDraft.value = enhanced
        }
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
            var item = draft.toConfirmedSnapItem()
            val settings = privacySettings.value
            if (settings.gcalConnected && settings.gcalAutoSync) {
                val synced = GoogleCalendarSync.syncItemsToDeviceCalendar(getApplication(), listOf(item))
                if (synced > 0) {
                    item = item.copy(syncedToGcal = true)
                }
            }
            dao.insertItem(item)
            _pendingDraft.value = null
            _snackbarMessage.value = if (item.syncedToGcal) {
                "Confirmado na Agenda e sincronizado com Google Agenda!"
            } else {
                "Confirmado na Agenda da família!"
            }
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
        viewModelScope.launch { privacyPrefs.setRequireHumanConfirmation(enabled) }
    }

    fun setHighlightUncertainty(enabled: Boolean) {
        viewModelScope.launch { privacyPrefs.setHighlightUncertainty(enabled) }
    }

    fun setUseCloudAiAgents(enabled: Boolean) {
        viewModelScope.launch { privacyPrefs.setUseCloudAiAgents(enabled) }
    }

    fun saveCloudAiConfig(apiKey: String, model: String) {
        viewModelScope.launch {
            privacyPrefs.setCloudAiConfig(apiKey, model)
            _snackbarMessage.value = "Configuração do Agente de IA em nuvem salva."
        }
    }

    fun connectGoogleCalendar(email: String) {
        viewModelScope.launch {
            privacyPrefs.setGcalConnection(true, email.ifBlank { "Conta Google conectada" })
            _snackbarMessage.value = "Google Agenda conectado!"
        }
    }

    fun disconnectGoogleCalendar() {
        viewModelScope.launch {
            privacyPrefs.setGcalConnection(false, "")
            _snackbarMessage.value = "Google Agenda desconectado."
        }
    }

    fun setGcalAutoSync(enabled: Boolean) {
        viewModelScope.launch { privacyPrefs.setGcalAutoSync(enabled) }
    }

    fun setGcalConfirmedOnly(enabled: Boolean) {
        viewModelScope.launch { privacyPrefs.setGcalConfirmedOnly(enabled) }
    }

    fun syncAllToGoogleCalendar() {
        viewModelScope.launch {
            val unsynced = items.value.filter { !it.syncedToGcal }
            if (unsynced.isEmpty()) {
                _snackbarMessage.value = "Todos os eventos já estão sincronizados."
                return@launch
            }
            val count = GoogleCalendarSync.syncItemsToDeviceCalendar(getApplication(), unsynced)
            if (count > 0) {
                unsynced.forEach { dao.updateItem(it.copy(syncedToGcal = true)) }
                _snackbarMessage.value = "$count evento(s) sincronizado(s) com o Google Agenda!"
            } else {
                _snackbarMessage.value = "Nenhum calendário gravável encontrado ou permissão negada."
            }
        }
    }

    fun buildDriveBackupJson(): String {
        return HybridAiProcessor.exportBackupJson(items.value, familyMembers.value)
    }

    fun markDriveBackupCompleted() {
        viewModelScope.launch {
            privacyPrefs.setGdriveBackupState(true, System.currentTimeMillis())
            _snackbarMessage.value = "Backup salvo no Google Drive!"
        }
    }

    fun restoreFromDriveBackupJson(jsonText: String) {
        viewModelScope.launch {
            runCatching {
                val restored = HybridAiProcessor.importBackupJson(jsonText)
                restored.items.forEach { dao.insertItem(it) }
                if (restored.members.isNotEmpty()) {
                    restored.members.forEach { dao.insertFamilyMember(it) }
                }
                privacyPrefs.setGdriveBackupState(true, System.currentTimeMillis())
                _snackbarMessage.value = "${restored.items.size} compromisso(s) restaurado(s) do Google Drive!"
            }.onFailure {
                _snackbarMessage.value = "Arquivo de backup inválido."
            }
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
