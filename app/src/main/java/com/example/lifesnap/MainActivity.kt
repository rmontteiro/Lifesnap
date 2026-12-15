package com.example.lifesnap

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AddAPhoto
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.WbSunny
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.tooling.preview.Preview
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import com.example.lifesnap.ui.LifeSnapViewModel
import com.example.lifesnap.ui.screens.AgendaScreen
import com.example.lifesnap.ui.screens.CaptureScreen
import com.example.lifesnap.ui.screens.FamilyPrivacyScreen
import com.example.lifesnap.ui.screens.ReviewScreen
import com.example.lifesnap.ui.screens.SummaryScreen
import com.example.lifesnap.ui.theme.LifesnapTheme

private enum class LifeSnapTab(val label: String, val icon: ImageVector) {
    SUMMARY("Início", Icons.Default.WbSunny),
    CAPTURE("Capturar", Icons.Default.AddAPhoto),
    AGENDA("Agenda", Icons.Default.CalendarMonth),
    FAMILY("Família", Icons.Default.Groups)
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

    var currentTab by rememberSaveable { mutableStateOf(LifeSnapTab.SUMMARY) }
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
                LifeSnapTab.SUMMARY -> SummaryScreen(
                    items = items,
                    onToggleCompleted = viewModel::toggleItemCompleted,
                    onNavigateToCapture = { currentTab = LifeSnapTab.CAPTURE },
                    onNavigateToAgenda = { currentTab = LifeSnapTab.AGENDA },
                    modifier = Modifier.padding(innerPadding)
                )

                LifeSnapTab.CAPTURE -> CaptureScreen(
                    onPhotoCaptured = viewModel::startDraftFromPhoto,
                    onPresetSelected = viewModel::startDraftFromPreset,
                    onTranscriptSubmitted = viewModel::startDraftFromTranscript,
                    onManualEntry = viewModel::startManualDraft,
                    modifier = Modifier.padding(innerPadding)
                )

                LifeSnapTab.AGENDA -> AgendaScreen(
                    items = items,
                    onToggleCompleted = viewModel::toggleItemCompleted,
                    onDeleteItem = viewModel::deleteItem,
                    modifier = Modifier.padding(innerPadding)
                )

                LifeSnapTab.FAMILY -> FamilyPrivacyScreen(
                    familyMembers = familyMembers,
                    inviteLink = inviteLink,
                    privacySettings = privacySettings,
                    onAddMember = viewModel::addFamilyMember,
                    onRemoveMember = viewModel::removeFamilyMember,
                    onRegenerateInviteLink = viewModel::regenerateInviteLink,
                    onToggleHumanConfirmation = viewModel::setRequireHumanConfirmation,
                    onToggleHighlightUncertainty = viewModel::setHighlightUncertainty,
                    onToggleLocalOnlyMode = viewModel::setLocalOnlyMode,
                    onClearAllData = viewModel::clearAllLocalData,
                    modifier = Modifier.padding(innerPadding)
                )
            }
        }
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
