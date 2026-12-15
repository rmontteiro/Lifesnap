package com.example.lifesnap.domain

import com.example.lifesnap.data.model.EntryMethod
import com.example.lifesnap.data.model.FamilyMember
import com.example.lifesnap.data.model.ItemCategory
import com.example.lifesnap.data.model.PendingSnapDraft
import com.example.lifesnap.data.model.SnapItem
import com.example.lifesnap.data.model.UncertaintyLevel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class BackupRestoreResult(
    val items: List<SnapItem>,
    val members: List<FamilyMember>
)

object HybridAiProcessor {

    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .build()

    suspend fun enhanceDraftWithCloudAgent(
        localDraft: PendingSnapDraft,
        rawText: String,
        useCloudAi: Boolean,
        apiKey: String,
        model: String
    ): PendingSnapDraft {
        if (!useCloudAi || apiKey.isBlank() || rawText.isBlank()) {
            return localDraft.copy(aiProcessingSource = "Celular (On-Device)")
        }

        return withContext(Dispatchers.IO) {
            runCatching {
                val prompt = """
                    Extraia dados estruturados deste conteúdo doméstico brasileiro e responda APENAS JSON válido:
                    {"title": "...", "category": "BILL|HEALTH|SCHOOL|HOME|OTHER", "amountText": "...", "notes": "...", "titleUncertainty": "LOW|HIGH|MISSING", "amountUncertainty": "LOW|HIGH|MISSING"}
                    Conteúdo: $rawText
                """.trimIndent()

                val bodyJson = JSONObject().apply {
                    put("contents", JSONArray().put(JSONObject().apply {
                        put("parts", JSONArray().put(JSONObject().apply {
                            put("text", prompt)
                        }))
                    }))
                }

                val url = "https://generativelanguage.googleapis.com/v1beta/models/$model:generateContent?key=$apiKey"
                val request = Request.Builder()
                    .url(url)
                    .post(bodyJson.toString().toRequestBody("application/json".toMediaType()))
                    .build()

                client.newCall(request).execute().use { response ->
                    if (!response.isSuccessful) {
                        return@withContext localDraft.copy(
                            aiProcessingSource = "Celular (Fallback — Nuvem HTTP ${response.code})"
                        )
                    }
                    val respText = response.body.string()
                    val candidateText = JSONObject(respText)
                        .getJSONArray("candidates")
                        .getJSONObject(0)
                        .getJSONObject("content")
                        .getJSONArray("parts")
                        .getJSONObject(0)
                        .getString("text")
                        .replace("```json", "")
                        .replace("```", "")
                        .trim()

                    val parsed = JSONObject(candidateText)
                    val category = runCatching {
                        ItemCategory.valueOf(parsed.optString("category", localDraft.category.name))
                    }.getOrDefault(localDraft.category)

                    localDraft.copy(
                        title = parsed.optString("title", localDraft.title).ifBlank { localDraft.title },
                        category = category,
                        amountText = parsed.optString("amountText", localDraft.amountText),
                        notes = parsed.optString("notes", localDraft.notes),
                        titleUncertainty = runCatching {
                            UncertaintyLevel.valueOf(parsed.optString("titleUncertainty", "LOW"))
                        }.getOrDefault(localDraft.titleUncertainty),
                        amountUncertainty = runCatching {
                            UncertaintyLevel.valueOf(parsed.optString("amountUncertainty", "LOW"))
                        }.getOrDefault(localDraft.amountUncertainty),
                        aiProcessingSource = "Híbrido (Celular + Agente IA $model)"
                    )
                }
            }.getOrElse {
                localDraft.copy(aiProcessingSource = "Celular (Fallback Offline)")
            }
        }
    }

    fun createDraftFromImportedDocument(
        documentName: String,
        extractedPreview: String
    ): PendingSnapDraft {
        val base = if (extractedPreview.isNotBlank()) {
            DocumentExtractor.createDraftFromTranscript(extractedPreview, EntryMethod.DOCUMENT)
        } else {
            PendingSnapDraft(
                title = documentName.substringBeforeLast('.').ifBlank { "Documento Importado" },
                category = ItemCategory.BILL,
                dueDateEpochMillis = System.currentTimeMillis() + TimeUnit.DAYS.toMillis(3),
                amountText = "",
                notes = "Arquivo importado: $documentName",
                assigneeName = "Você",
                entryMethod = EntryMethod.DOCUMENT,
                titleUncertainty = UncertaintyLevel.HIGH,
                dateUncertainty = UncertaintyLevel.HIGH,
                amountUncertainty = UncertaintyLevel.MISSING
            )
        }
        return base.copy(
            entryMethod = EntryMethod.DOCUMENT,
            documentName = documentName
        )
    }

    fun exportBackupJson(items: List<SnapItem>, members: List<FamilyMember>): String {
        val root = JSONObject()
        root.put("app", "LifeSnap")
        root.put("version", "0.5.0-mvp")
        root.put("exportedAtMillis", System.currentTimeMillis())

        val itemsArray = JSONArray()
        items.forEach { item ->
            itemsArray.put(JSONObject().apply {
                put("title", item.title)
                put("category", item.category.name)
                put("dueDateEpochMillis", item.dueDateEpochMillis)
                put("amountText", item.amountText)
                put("notes", item.notes)
                put("assigneeName", item.assigneeName)
                put("entryMethod", item.entryMethod.name)
                put("documentName", item.documentName ?: "")
                put("aiProcessingSource", item.aiProcessingSource)
                put("isCompleted", item.isCompleted)
            })
        }
        root.put("items", itemsArray)

        val membersArray = JSONArray()
        members.forEach { m ->
            membersArray.put(JSONObject().apply {
                put("name", m.name)
                put("role", m.role)
                put("colorHex", m.colorHex)
            })
        }
        root.put("familyMembers", membersArray)

        return root.toString(2)
    }

    fun importBackupJson(jsonText: String): BackupRestoreResult {
        val root = JSONObject(jsonText)
        val itemsArray = root.optJSONArray("items") ?: JSONArray()
        val items = buildList {
            for (i in 0 until itemsArray.length()) {
                val obj = itemsArray.getJSONObject(i)
                add(
                    SnapItem(
                        title = obj.optString("title", "Compromisso"),
                        category = runCatching {
                            ItemCategory.valueOf(obj.optString("category", "OTHER"))
                        }.getOrDefault(ItemCategory.OTHER),
                        dueDateEpochMillis = obj.optLong("dueDateEpochMillis", System.currentTimeMillis()),
                        amountText = obj.optString("amountText", ""),
                        notes = obj.optString("notes", ""),
                        assigneeName = obj.optString("assigneeName", "Você"),
                        entryMethod = runCatching {
                            EntryMethod.valueOf(obj.optString("entryMethod", "MANUAL"))
                        }.getOrDefault(EntryMethod.MANUAL),
                        documentName = obj.optString("documentName").ifBlank { null },
                        aiProcessingSource = obj.optString("aiProcessingSource", "Google Drive Restore"),
                        isCompleted = obj.optBoolean("isCompleted", false)
                    )
                )
            }
        }

        val membersArray = root.optJSONArray("familyMembers") ?: JSONArray()
        val members = buildList {
            for (i in 0 until membersArray.length()) {
                val obj = membersArray.getJSONObject(i)
                add(
                    FamilyMember(
                        name = obj.optString("name", "Membro"),
                        role = obj.optString("role", "Família"),
                        colorHex = obj.optLong("colorHex", 0xFF2E7D5B)
                    )
                )
            }
        }
        return BackupRestoreResult(items = items, members = members)
    }
}
