package com.example.lifesnap

import com.example.lifesnap.data.model.EntryMethod
import com.example.lifesnap.data.model.ItemCategory
import com.example.lifesnap.data.model.UncertaintyLevel
import com.example.lifesnap.domain.DocumentExtractor
import com.example.lifesnap.domain.DocumentPreset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class DocumentExtractorTest {

    @Test
    fun transcriptWithBillKeywordsExtractsCategoryAndAmount() {
        val draft = DocumentExtractor.createDraftFromTranscript(
            transcript = "Pagar conta de internet R$ 119,90 amanhã",
            entryMethod = EntryMethod.AUDIO,
            nowMillis = 1_000_000L
        )
        assertEquals(ItemCategory.BILL, draft.category)
        assertEquals("R$ 119,90", draft.amountText)
        assertEquals(UncertaintyLevel.LOW, draft.dateUncertainty)
        assertEquals(UncertaintyLevel.LOW, draft.amountUncertainty)
    }

    @Test
    fun billTranscriptWithoutAmountFlagsMissingUncertainty() {
        val draft = DocumentExtractor.createDraftFromTranscript(
            transcript = "Pagar boleto de água",
            entryMethod = EntryMethod.MANUAL,
            nowMillis = 1_000_000L
        )
        assertEquals(ItemCategory.BILL, draft.category)
        assertEquals(UncertaintyLevel.MISSING, draft.amountUncertainty)
    }

    @Test
    fun presetPrescriptionHasHighUncertaintyMarkers() {
        val draft = DocumentExtractor.createDraftFromPreset(DocumentPreset.MEDICAL_PRESCRIPTION)
        assertEquals(ItemCategory.HEALTH, draft.category)
        assertEquals(UncertaintyLevel.HIGH, draft.titleUncertainty)
        assertEquals(UncertaintyLevel.HIGH, draft.amountUncertainty)
    }

    @Test
    fun highEntropyInviteLinksAreUniqueAndFormatted() {
        val link1 = DocumentExtractor.generateHighEntropyInviteLink()
        val link2 = DocumentExtractor.generateHighEntropyInviteLink()
        assertTrue(link1.startsWith("https://lifesnap.app/convite/"))
        assertTrue(link1.length > 40)
        assertNotEquals(link1, link2)
    }

    @Test
    fun importedDocumentCreatesDocumentDraft() {
        val draft = com.example.lifesnap.domain.HybridAiProcessor.createDraftFromImportedDocument(
            documentName = "boleto_condominio.pdf",
            extractedPreview = "Pagar conta de condomínio R$ 450,00 amanhã"
        )
        assertEquals(EntryMethod.DOCUMENT, draft.entryMethod)
        assertEquals("boleto_condominio.pdf", draft.documentName)
        assertEquals(ItemCategory.BILL, draft.category)
        assertEquals("R$ 450,00", draft.amountText)
    }
}
