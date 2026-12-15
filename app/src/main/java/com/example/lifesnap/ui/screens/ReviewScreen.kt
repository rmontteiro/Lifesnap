package com.example.lifesnap.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import coil.compose.AsyncImage
import com.example.lifesnap.data.model.FamilyMember
import com.example.lifesnap.data.model.ItemCategory
import com.example.lifesnap.data.model.PendingSnapDraft
import com.example.lifesnap.data.model.UncertaintyLevel
import com.example.lifesnap.ui.theme.AmberBadgeBg
import com.example.lifesnap.ui.theme.AmberBadgeBorder
import com.example.lifesnap.ui.theme.AmberBadgeText
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.TimeUnit

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ReviewScreen(
    draft: PendingSnapDraft,
    familyMembers: List<FamilyMember>,
    highlightUncertainty: Boolean,
    onDraftChange: ((PendingSnapDraft) -> PendingSnapDraft) -> Unit,
    onConfirm: () -> Unit,
    onDiscard: () -> Unit,
    modifier: Modifier = Modifier
) {
    val dateFormat = SimpleDateFormat("dd/MM/yyyy", Locale.forLanguageTag("pt-BR"))
    val dateChoices = listOf(
        "Hoje" to 0L,
        "Amanhã" to 1L,
        "+3 dias" to 3L,
        "+7 dias" to 7L
    )

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Column {
                Text(
                    text = "Encontrei isto. Confere?",
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold
                )
                Spacer(modifier = Modifier.height(4.dp))
                Text(
                    text = "Origem: ${draft.entryMethod.label} • ${draft.aiProcessingSource}",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
                if (!draft.documentName.isNullOrBlank()) {
                    Text(
                        text = "Arquivo: ${draft.documentName}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
            }
        }

        if (!draft.photoUri.isNullOrBlank()) {
            item {
                AsyncImage(
                    model = draft.photoUri,
                    contentDescription = "Foto do documento capturado",
                    contentScale = ContentScale.Crop,
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(180.dp)
                        .clip(RoundedCornerShape(16.dp))
                )
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (highlightUncertainty) {
                    UncertaintyBadge(draft.titleUncertainty)
                }
                OutlinedTextField(
                    value = draft.title,
                    onValueChange = { newValue ->
                        onDraftChange {
                            it.copy(title = newValue, titleUncertainty = UncertaintyLevel.LOW)
                        }
                    },
                    label = { Text("Título da ação ou compromisso") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Categoria",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold
                )
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    ItemCategory.entries.forEach { category ->
                        FilterChip(
                            selected = draft.category == category,
                            onClick = { onDraftChange { it.copy(category = category) } },
                            label = { Text(category.label) }
                        )
                    }
                }
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (highlightUncertainty) {
                    UncertaintyBadge(draft.dateUncertainty)
                }
                Text(
                    text = "Data prevista: ${dateFormat.format(Date(draft.dueDateEpochMillis))}",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val baseNow = System.currentTimeMillis()
                    dateChoices.forEach { (label, days) ->
                        FilterChip(
                            selected = false,
                            onClick = {
                                onDraftChange {
                                    it.copy(
                                        dueDateEpochMillis = baseNow + TimeUnit.DAYS.toMillis(days),
                                        dateUncertainty = UncertaintyLevel.LOW
                                    )
                                }
                            },
                            label = { Text(label) }
                        )
                    }
                }
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (highlightUncertainty) {
                    UncertaintyBadge(draft.amountUncertainty)
                }
                OutlinedTextField(
                    value = draft.amountText,
                    onValueChange = { newValue ->
                        onDraftChange {
                            it.copy(amountText = newValue, amountUncertainty = UncertaintyLevel.LOW)
                        }
                    },
                    label = { Text("Valor / Dosagem / Detalhe-chave") },
                    placeholder = { Text("Ex.: R$ 189,40 ou 8 em 8h") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    text = "Responsável",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.SemiBold
                )
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val names = familyMembers.map { it.name }.ifEmpty { listOf("Você", "Família") }
                    names.forEach { name ->
                        FilterChip(
                            selected = draft.assigneeName == name,
                            onClick = { onDraftChange { it.copy(assigneeName = name) } },
                            label = { Text(name) }
                        )
                    }
                }
            }
        }

        item {
            OutlinedTextField(
                value = draft.notes,
                onValueChange = { newValue -> onDraftChange { it.copy(notes = newValue) } },
                label = { Text("Observações") },
                minLines = 2,
                maxLines = 4,
                modifier = Modifier.fillMaxWidth()
            )
        }

        item {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                OutlinedButton(
                    onClick = onDiscard,
                    modifier = Modifier
                        .weight(1f)
                        .height(50.dp)
                ) {
                    Text("Descartar")
                }
                Button(
                    onClick = onConfirm,
                    modifier = Modifier
                        .weight(1.4f)
                        .height(50.dp)
                ) {
                    Icon(Icons.Default.Check, contentDescription = null)
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Confirmar na Agenda")
                }
            }
        }
    }
}

@Composable
private fun UncertaintyBadge(level: UncertaintyLevel) {
    if (level == UncertaintyLevel.LOW) return
    val text = when (level) {
        UncertaintyLevel.HIGH -> "Incerteza alta — confira este campo"
        UncertaintyLevel.MISSING -> "Informação ausente — preencha se necessário"
        UncertaintyLevel.LOW -> ""
    }
    Surface(
        color = AmberBadgeBg,
        border = BorderStroke(1.dp, AmberBadgeBorder),
        shape = RoundedCornerShape(10.dp)
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Icon(
                imageVector = Icons.Default.Warning,
                contentDescription = null,
                tint = AmberBadgeText,
                modifier = Modifier.size(16.dp)
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = text,
                style = MaterialTheme.typography.labelMedium,
                fontWeight = FontWeight.Medium,
                color = AmberBadgeText
            )
        }
    }
}
