package com.example.lifesnap

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.WbSunny
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.lifesnap.ui.LifeSnapViewModel
import com.example.lifesnap.ui.screens.AgendaScreen
import com.example.lifesnap.ui.screens.CaptureScreen
import com.example.lifesnap.ui.screens.DataPrivacyScreen
import com.example.lifesnap.ui.screens.FamilyScreen
import com.example.lifesnap.ui.screens.ReviewScreen
import com.example.lifesnap.ui.screens.SummaryScreen
import com.example.lifesnap.ui.theme.LifesnapTheme

private enum class LifeSnapTab(val label: String, val icon: ImageVector) {
    HOME("Início", Icons.Default.AddAPhoto),
    SUMMARY("Resumo", Icons.Default.WbSunny),
    AGENDA("Agenda", Icons.Default.CalendarMonth),
    FAMILY("Família", Icons.Default.Groups),
    DATA("Dados", Icons.Default.Shield)
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            LifesnapTheme {
                LifeSnapApp()
            }
        }
    }
}

@Composable
fun LifeSnapApp(viewModel: LifeSnapViewModel = viewModel()) {
    val items by viewModel.items.collectAsStateWithLifecycle()
    val familyMembers by viewModel.familyMembers.collectAsStateWithLifecycle()
    val privacySettings by viewModel.privacySettings.collectAsStateWithLifecycle()
    val pendingDraft by viewModel.pendingDraft.collectAsStateWithLifecycle()
    val inviteLink by viewModel.inviteLink.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val processingMessage by viewModel.processingMessage.collectAsStateWithLifecycle()

    var currentTab by rememberSaveable { mutableStateOf(LifeSnapTab.HOME) }
    val snackbarHostState = remember { SnackbarHostState() }

    LaunchedEffect(snackbarMessage) {
        val message = snackbarMessage ?: return@LaunchedEffect
        snackbarHostState.showSnackbar(message)
        viewModel.consumeSnackbar()
    }

    if (pendingDraft != null) {
        BackHandler {
            viewModel.discardPendingDraft()
        }
    }

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        snackbarHost = { SnackbarHost(hostState = snackbarHostState) },
        bottomBar = {
            if (pendingDraft == null) {
                NavigationBar {
                    LifeSnapTab.entries.forEach { tab ->
                        NavigationBarItem(
                            selected = currentTab == tab,
                            onClick = { currentTab = tab },
                            icon = { Icon(tab.icon, contentDescription = tab.label) },
                            label = { Text(tab.label) }
                        )
                    }
                }
            }
        }
    ) { innerPadding ->
        val draft = pendingDraft
        if (draft != null) {
            ReviewScreen(
                draft = draft,
                familyMembers = familyMembers,
                highlightUncertainty = privacySettings.highlightUncertainty,
                onDraftChange = viewModel::updatePendingDraft,
                onConfirm = {
                    viewModel.confirmPendingDraft()
                    currentTab = LifeSnapTab.AGENDA
                },
                onDiscard = viewModel::discardPendingDraft,
                modifier = Modifier.padding(innerPadding)
            )
        } else {
            when (currentTab) {
                LifeSnapTab.HOME -> CaptureScreen(
                    recentItems = items,
                    onPhotoCaptured = viewModel::startDraftFromPhoto,
                    onDocumentImported = viewModel::startDraftFromDocument,
                    onPresetSelected = viewModel::startDraftFromPreset,
                    onTranscriptSubmitted = viewModel::startDraftFromTranscript,
                    onManualEntry = viewModel::startManualDraft,
                    onNavigateToTab = { idx ->
                        currentTab = LifeSnapTab.entries.getOrElse(idx) { LifeSnapTab.HOME }
                    },
                    modifier = Modifier.padding(innerPadding)
                )

                LifeSnapTab.SUMMARY -> SummaryScreen(
                    items = items,
                    onToggleCompleted = viewModel::toggleItemCompleted,
                    onNavigateToCapture = { currentTab = LifeSnapTab.HOME },
                    onNavigateToAgenda = { currentTab = LifeSnapTab.AGENDA },
                    modifier = Modifier.padding(innerPadding)
                )

                LifeSnapTab.AGENDA -> AgendaScreen(
                    items = items,
                    onToggleCompleted = viewModel::toggleItemCompleted,
                    onDeleteItem = viewModel::deleteItem,
                    modifier = Modifier.padding(innerPadding)
                )

                LifeSnapTab.FAMILY -> FamilyScreen(
                    familyMembers = familyMembers,
                    inviteLink = inviteLink,
                    onAddMember = viewModel::addFamilyMember,
                    onRemoveMember = viewModel::removeFamilyMember,
                    onRegenerateInviteLink = viewModel::regenerateInviteLink,
                    modifier = Modifier.padding(innerPadding)
                )

                LifeSnapTab.DATA -> DataPrivacyScreen(
                    privacySettings = privacySettings,
                    syncedCount = items.count { it.syncedToGcal },
                    onConnectGoogleCalendar = viewModel::connectGoogleCalendar,
                    onDisconnectGoogleCalendar = viewModel::disconnectGoogleCalendar,
                    onSyncGoogleCalendarNow = viewModel::syncAllToGoogleCalendar,
                    onToggleGcalAutoSync = viewModel::setGcalAutoSync,
                    onToggleGcalConfirmedOnly = viewModel::setGcalConfirmedOnly,
                    onBuildDriveBackupJson = viewModel::buildDriveBackupJson,
                    onMarkDriveBackupCompleted = viewModel::markDriveBackupCompleted,
                    onRestoreDriveBackupJson = viewModel::restoreFromDriveBackupJson,
                    onToggleUseCloudAiAgents = viewModel::setUseCloudAiAgents,
                    onSaveCloudAiConfig = viewModel::saveCloudAiConfig,
                    onToggleHumanConfirmation = viewModel::setRequireHumanConfirmation,
                    onToggleHighlightUncertainty = viewModel::setHighlightUncertainty,
                    onClearAllData = viewModel::clearAllLocalData,
                    modifier = Modifier.padding(innerPadding)
                )
            }
        }
    }

    if (processingMessage != null) {
        AlertDialog(
            onDismissRequest = {},
            confirmButton = {},
            text = {
                Column(
                    modifier = Modifier.padding(vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    CircularProgressIndicator()
                    Spacer(modifier = Modifier.height(12.dp))
                    Text(processingMessage.orEmpty())
                }
            }
        )
    }
}

@Preview(showBackground = true)
@Composable
fun SummaryPreview() {
    LifesnapTheme {
        SummaryScreen(
            items = emptyList(),
            onToggleCompleted = {},
            onNavigateToCapture = {},
            onNavigateToAgenda = {}
        )
    }
}
