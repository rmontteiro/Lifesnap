package com.example.lifesnap.ui.screens

import android.Manifest
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.CloudUpload
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.SmartToy
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.example.lifesnap.data.local.PrivacySettings
import com.google.accompanist.permissions.ExperimentalPermissionsApi
import com.google.accompanist.permissions.rememberMultiplePermissionsState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@OptIn(ExperimentalPermissionsApi::class)
@Composable
fun DataPrivacyScreen(
    privacySettings: PrivacySettings,
    syncedCount: Int,
    onConnectGoogleCalendar: (String) -> Unit,
    onDisconnectGoogleCalendar: () -> Unit,
    onSyncGoogleCalendarNow: () -> Unit,
    onToggleGcalAutoSync: (Boolean) -> Unit,
    onToggleGcalConfirmedOnly: (Boolean) -> Unit,
    onBuildDriveBackupJson: () -> String,
    onMarkDriveBackupCompleted: () -> Unit,
    onRestoreDriveBackupJson: (String) -> Unit,
    onToggleUseCloudAiAgents: (Boolean) -> Unit,
    onSaveCloudAiConfig: (String, String) -> Unit,
    onToggleHumanConfirmation: (Boolean) -> Unit,
    onToggleHighlightUncertainty: (Boolean) -> Unit,
    onClearAllData: () -> Unit,
    modifier: Modifier = Modifier
) {
    val context = LocalContext.current
    var showGcalDialog by remember { mutableStateOf(false) }
    var showClearDialog by remember { mutableStateOf(false) }
    var apiKeyInput by remember(privacySettings.cloudAiApiKey) {
        mutableStateOf(privacySettings.cloudAiApiKey)
    }
    var modelInput by remember(privacySettings.cloudAiModel) {
        mutableStateOf(privacySettings.cloudAiModel)
    }

    val calendarPermissions = rememberMultiplePermissionsState(
        listOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR)
    ) { perms ->
        if (perms.values.all { it }) {
            onSyncGoogleCalendarNow()
        }
    }

    val createDriveBackupLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.CreateDocument("application/json")
    ) { uri ->
        if (uri != null) {
            runCatching {
                val json = onBuildDriveBackupJson()
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    out.write(json.toByteArray())
                }
                onMarkDriveBackupCompleted()
            }
        }
    }

    val restoreDriveBackupLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.OpenDocument()
    ) { uri ->
        if (uri != null) {
            runCatching {
                val text = context.contentResolver.openInputStream(uri)?.bufferedReader()?.use {
                    it.readText()
                }.orEmpty()
                if (text.isNotBlank()) {
                    onRestoreDriveBackupJson(text)
                }
            }
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        item {
            Text(
                text = "Dados e Integrações",
                style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold
            )
        }

        // 1. Integração com Google Agenda
        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.CalendarMonth, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Google Agenda", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            Text(
                                text = if (privacySettings.gcalConnected) {
                                    "Conectado (${privacySettings.gcalEmail}) • $syncedCount sincronizado(s)"
                                } else {
                                    "Não conectado"
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }

                    if (!privacySettings.gcalConnected) {
                        Button(
                            onClick = { showGcalDialog = true },
                            modifier = Modifier.fillMaxWidth().height(46.dp)
                        ) {
                            Text("Conectar com Google Agenda")
                        }
                    } else {
                        DataToggleRow(
                            title = "Sincronizar automaticamente",
                            subtitle = "Envia novos itens confirmados para o calendário do aparelho.",
                            checked = privacySettings.gcalAutoSync,
                            onCheckedChange = onToggleGcalAutoSync
                        )
                        DataToggleRow(
                            title = "Apenas compromissos confirmados",
                            subtitle = "Respeita a Soberania Humana (RF03).",
                            checked = privacySettings.gcalConfirmedOnly,
                            onCheckedChange = onToggleGcalConfirmedOnly
                        )
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    if (calendarPermissions.allPermissionsGranted) {
                                        onSyncGoogleCalendarNow()
                                    } else {
                                        calendarPermissions.launchMultiplePermissionRequest()
                                    }
                                },
                                modifier = Modifier.weight(1f).height(46.dp)
                            ) {
                                Text("Sincronizar agora")
                            }
                            OutlinedButton(
                                onClick = onDisconnectGoogleCalendar,
                                modifier = Modifier.weight(1f).height(46.dp)
                            ) {
                                Text("Desconectar")
                            }
                        }
                    }
                }
            }
        }

        // 2. Google Drive como servidor de armazenamento
        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.CloudUpload, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(8.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Google Drive (Armazenamento)", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            val lastBackupLabel = if (privacySettings.gdriveLastBackupMillis > 0L) {
                                val fmt = SimpleDateFormat("dd/MM HH:mm", Locale.forLanguageTag("pt-BR"))
                                "Último backup: ${fmt.format(Date(privacySettings.gdriveLastBackupMillis))}"
                            } else {
                                "Salve e restaure seus documentos direto no Google Drive"
                            }
                            Text(
                                text = lastBackupLabel,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(
                            onClick = {
                                val stamp = SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(Date())
                                createDriveBackupLauncher.launch("lifesnap_backup_$stamp.json")
                            },
                            modifier = Modifier.weight(1f).height(46.dp)
                        ) {
                            Text("Salvar no Drive")
                        }
                        OutlinedButton(
                            onClick = { restoreDriveBackupLauncher.launch(arrayOf("application/json")) },
                            modifier = Modifier.weight(1f).height(46.dp)
                        ) {
                            Text("Restaurar")
                        }
                    }
                }
            }
        }

        // 3. Processamento no celular + Agentes de IA em nuvem
        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.SmartToy, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "IA Híbrida (Celular + Nuvem)",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold
                        )
                    }
                    DataToggleRow(
                        title = "Usar agentes de IA em nuvem",
                        subtitle = "Pré-processa no celular e refina com agente Gemini na nuvem quando houver chave configurada.",
                        checked = privacySettings.useCloudAiAgents,
                        onCheckedChange = onToggleUseCloudAiAgents
                    )
                    OutlinedTextField(
                        value = apiKeyInput,
                        onValueChange = { apiKeyInput = it },
                        label = { Text("Chave API Gemini (opcional)") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = modelInput,
                        onValueChange = { modelInput = it },
                        label = { Text("Modelo do agente em nuvem") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedButton(
                        onClick = { onSaveCloudAiConfig(apiKeyInput, modelInput) },
                        modifier = Modifier.fillMaxWidth().height(46.dp)
                    ) {
                        Text("Salvar configuração de IA")
                    }
                }
            }
        }

        // 4. Soberania e Privacidade
        item {
            Card(
                modifier = Modifier.fillMaxWidth(),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                shape = RoundedCornerShape(16.dp)
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Icon(Icons.Default.Lock, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Soberania e Privacidade", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    }
                    DataToggleRow(
                        title = "Exigir confirmação humana (RF03)",
                        subtitle = "Nenhum item vira compromisso sem revisão.",
                        checked = privacySettings.requireHumanConfirmation,
                        onCheckedChange = onToggleHumanConfirmation
                    )
                    DataToggleRow(
                        title = "Destacar incertezas em amarelo (RF02)",
                        subtitle = "Exibe selo de alerta em campos incertos ou ausentes.",
                        checked = privacySettings.highlightUncertainty,
                        onCheckedChange = onToggleHighlightUncertainty
                    )
                    OutlinedButton(
                        onClick = { showClearDialog = true },
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error),
                        modifier = Modifier.fillMaxWidth().height(46.dp)
                    ) {
                        Text("Limpar dados locais")
                    }
                }
            }
        }
    }

    if (showGcalDialog) {
        var email by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showGcalDialog = false },
            title = { Text("Conectar Google Agenda") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Informe o e-mail da conta Google sincronizada neste aparelho:")
                    OutlinedTextField(
                        value = email,
                        onValueChange = { email = it },
                        label = { Text("E-mail Google") },
                        placeholder = { Text("exemplo@gmail.com") },
                        singleLine = true
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    onConnectGoogleCalendar(email)
                    showGcalDialog = false
                }) {
                    Text("Autorizar")
                }
            },
            dismissButton = {
                TextButton(onClick = { showGcalDialog = false }) { Text("Cancelar") }
            }
        )
    }

    if (showClearDialog) {
        AlertDialog(
            onDismissRequest = { showClearDialog = false },
            title = { Text("Limpar dados locais?") },
            text = { Text("Isso apagará os compromissos salvos neste dispositivo.") },
            confirmButton = {
                Button(
                    onClick = {
                        onClearAllData()
                        showClearDialog = false
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                ) { Text("Limpar") }
            },
            dismissButton = {
                TextButton(onClick = { showClearDialog = false }) { Text("Cancelar") }
            }
        )
    }
}

@Composable
private fun DataToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Column(modifier = Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(modifier = Modifier.width(8.dp))
        Switch(checked = checked, onCheckedChange = onCheckedChange)
    }
}
