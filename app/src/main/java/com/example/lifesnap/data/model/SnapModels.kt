package com.example.lifesnap.data.model

import androidx.room.Entity
import androidx.room.PrimaryKey

enum class EntryMethod(val label: String) {
    PHOTO("Fotografia"),
    DOCUMENT("Documento"),
    AUDIO("Áudio"),
    MANUAL("Digitação")
}

enum class ItemCategory(val label: String) {
    BILL("Conta"),
    HEALTH("Saúde"),
    SCHOOL("Escola"),
    HOME("Casa"),
    OTHER("Outro")
}

enum class UncertaintyLevel {
    LOW,
    HIGH,
    MISSING
}

@Entity(tableName = "snap_items")
data class SnapItem(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val title: String,
    val category: ItemCategory,
    val dueDateEpochMillis: Long,
    val amountText: String = "",
    val notes: String = "",
    val assigneeName: String = "Você",
    val entryMethod: EntryMethod,
    val photoUri: String? = null,
    val audioUri: String? = null,
    val documentName: String? = null,
    val aiProcessingSource: String = "Celular (On-Device)",
    val syncedToGcal: Boolean = false,
    val isConfirmed: Boolean = true,
    val isCompleted: Boolean = false,
    val titleUncertainty: UncertaintyLevel = UncertaintyLevel.LOW,
    val dateUncertainty: UncertaintyLevel = UncertaintyLevel.LOW,
    val amountUncertainty: UncertaintyLevel = UncertaintyLevel.LOW,
    val createdAtMillis: Long = System.currentTimeMillis()
)

@Entity(tableName = "family_members")
data class FamilyMember(
    @PrimaryKey(autoGenerate = true) val id: Long = 0,
    val name: String,
    val role: String,
    val colorHex: Long
)

data class PendingSnapDraft(
    val title: String,
    val category: ItemCategory,
    val dueDateEpochMillis: Long,
    val amountText: String,
    val notes: String,
    val assigneeName: String,
    val entryMethod: EntryMethod,
    val photoUri: String? = null,
    val audioUri: String? = null,
    val documentName: String? = null,
    val aiProcessingSource: String = "Celular (On-Device)",
    val titleUncertainty: UncertaintyLevel = UncertaintyLevel.LOW,
    val dateUncertainty: UncertaintyLevel = UncertaintyLevel.LOW,
    val amountUncertainty: UncertaintyLevel = UncertaintyLevel.LOW
) {
    fun toConfirmedSnapItem(): SnapItem = SnapItem(
        title = title.trim().ifEmpty { "Compromisso sem título" },
        category = category,
        dueDateEpochMillis = dueDateEpochMillis,
        amountText = amountText.trim(),
        notes = notes.trim(),
        assigneeName = assigneeName.ifBlank { "Você" },
        entryMethod = entryMethod,
        photoUri = photoUri,
        audioUri = audioUri,
        documentName = documentName,
        aiProcessingSource = aiProcessingSource,
        isConfirmed = true,
        isCompleted = false,
        titleUncertainty = UncertaintyLevel.LOW,
        dateUncertainty = UncertaintyLevel.LOW,
        amountUncertainty = UncertaintyLevel.LOW
    )
}
