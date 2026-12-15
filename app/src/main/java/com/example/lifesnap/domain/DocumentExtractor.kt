package com.example.lifesnap.domain

import com.example.lifesnap.data.model.EntryMethod
import com.example.lifesnap.data.model.ItemCategory
import com.example.lifesnap.data.model.PendingSnapDraft
import com.example.lifesnap.data.model.UncertaintyLevel
import java.security.SecureRandom
import java.util.concurrent.TimeUnit

enum class DocumentPreset(val label: String, val subtitle: String) {
    ELECTRICITY_BILL("Conta de Luz", "Vencimento + valor extraídos com verificação"),
    MEDICAL_PRESCRIPTION("Receita Médica", "Horário e dosagem com alerta de incerteza"),
    SCHOOL_NOTICE("Recado Escolar", "Data de evento e responsável familiar")
}

object DocumentExtractor {

    private val secureRandom = SecureRandom()
    private val inviteAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"

    fun createDraftFromPhoto(
        photoUri: String?,
        nowMillis: Long = System.currentTimeMillis()
    ): PendingSnapDraft {
        return PendingSnapDraft(
            title = "Documento Fotográfico Capturado",
            category = ItemCategory.BILL,
            dueDateEpochMillis = nowMillis + TimeUnit.DAYS.toMillis(3),
            amountText = "",
            notes = "Confira o título, a data de vencimento e o valor olhando a foto original.",
            assigneeName = "Você",
            entryMethod = EntryMethod.PHOTO,
            photoUri = photoUri,
            titleUncertainty = UncertaintyLevel.HIGH,
            dateUncertainty = UncertaintyLevel.HIGH,
            amountUncertainty = UncertaintyLevel.MISSING
        )
    }

    fun createDraftFromPreset(
        preset: DocumentPreset,
        nowMillis: Long = System.currentTimeMillis()
    ): PendingSnapDraft {
        return when (preset) {
            DocumentPreset.ELECTRICITY_BILL -> PendingSnapDraft(
                title = "Fatura de Energia — Enel",
                category = ItemCategory.BILL,
                dueDateEpochMillis = nowMillis + TimeUnit.DAYS.toMillis(5),
                amountText = "R$ 189,40",
                notes = "Código de barras identificado. Confirme o valor antes de agendar.",
                assigneeName = "Você",
                entryMethod = EntryMethod.PHOTO,
                titleUncertainty = UncertaintyLevel.LOW,
                dateUncertainty = UncertaintyLevel.LOW,
                amountUncertainty = UncertaintyLevel.HIGH
            )

            DocumentPreset.MEDICAL_PRESCRIPTION -> PendingSnapDraft(
                title = "Receita — Amoxicilina 500mg",
                category = ItemCategory.HEALTH,
                dueDateEpochMillis = nowMillis + TimeUnit.DAYS.toMillis(1),
                amountText = "8 em 8 horas (7 dias)",
                notes = "Letra manuscrita parcialmente legível. Valide posologia com a receita física.",
                assigneeName = "Família",
                entryMethod = EntryMethod.PHOTO,
                titleUncertainty = UncertaintyLevel.HIGH,
                dateUncertainty = UncertaintyLevel.HIGH,
                amountUncertainty = UncertaintyLevel.HIGH
            )

            DocumentPreset.SCHOOL_NOTICE -> PendingSnapDraft(
                title = "Passeio Escolar — Museu",
                category = ItemCategory.SCHOOL,
                dueDateEpochMillis = nowMillis + TimeUnit.DAYS.toMillis(6),
                amountText = "R$ 45,00",
                notes = "Autorização assinada deve ser entregue na sexta-feira.",
                assigneeName = "Família",
                entryMethod = EntryMethod.PHOTO,
                titleUncertainty = UncertaintyLevel.LOW,
                dateUncertainty = UncertaintyLevel.HIGH,
                amountUncertainty = UncertaintyLevel.LOW
            )
        }
    }

    fun createDraftFromTranscript(
        transcript: String,
        entryMethod: EntryMethod,
        nowMillis: Long = System.currentTimeMillis()
    ): PendingSnapDraft {
        val normalized = transcript.trim()
        val lower = normalized.lowercase()

        val category = when {
            listOf("conta", "boleto", "pagar", "luz", "água", "agua", "internet", "aluguel")
                .any { it in lower } -> ItemCategory.BILL
            listOf("remédio", "remedio", "médico", "medico", "consulta", "receita", "exame")
                .any { it in lower } -> ItemCategory.HEALTH
            listOf("escola", "colégio", "colegio", "prova", "trabalho", "reunião", "reuniao")
                .any { it in lower } -> ItemCategory.SCHOOL
            listOf("mercado", "casa", "conserto", "limpeza", "compra")
                .any { it in lower } -> ItemCategory.HOME
            else -> ItemCategory.OTHER
        }

        val amountMatch = Regex("""R\$\s*\d+(?:[.,]\d{2})?""").find(normalized)?.value
        val daysOffset = when {
            "hoje" in lower -> 0L
            "amanhã" in lower || "amanha" in lower -> 1L
            "semana" in lower -> 7L
            else -> 2L
        }

        val title = normalized
            .lineSequence()
            .firstOrNull()
            ?.take(60)
            ?.ifBlank { "Anotação rápida" }
            ?: "Anotação rápida"

        return PendingSnapDraft(
            title = title,
            category = category,
            dueDateEpochMillis = nowMillis + TimeUnit.DAYS.toMillis(daysOffset),
            amountText = amountMatch.orEmpty(),
            notes = normalized,
            assigneeName = "Você",
            entryMethod = entryMethod,
            titleUncertainty = if (normalized.length < 4) UncertaintyLevel.MISSING else UncertaintyLevel.LOW,
            dateUncertainty = if ("hoje" in lower || "amanhã" in lower || "amanha" in lower) {
                UncertaintyLevel.LOW
            } else {
                UncertaintyLevel.HIGH
            },
            amountUncertainty = if (category == ItemCategory.BILL && amountMatch == null) {
                UncertaintyLevel.MISSING
            } else {
                UncertaintyLevel.LOW
            }
        )
    }

    fun generateHighEntropyInviteLink(tokenLength: Int = 24): String {
        val token = buildString(tokenLength) {
            repeat(tokenLength) {
                append(inviteAlphabet[secureRandom.nextInt(inviteAlphabet.length)])
            }
        }
        return "https://lifesnap.app/convite/$token"
    }
}
