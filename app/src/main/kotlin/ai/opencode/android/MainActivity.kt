package ai.opencode.android

import android.Manifest
import android.app.Activity
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Chat
import androidx.compose.material.icons.filled.Checklist
import androidx.compose.material.icons.filled.Code
import androidx.compose.material.icons.filled.Difference
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Key
import androidx.compose.material.icons.filled.Menu
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Terminal
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import ai.opencode.android.data.sdk.AttachmentDto
import ai.opencode.android.service.ServerService
import ai.opencode.android.state.MainViewModel
import ai.opencode.android.ui.components.PermissionDialog
import ai.opencode.android.ui.screens.ChatScreen
import ai.opencode.android.ui.screens.ConfigScreen
import ai.opencode.android.ui.screens.DiffsScreen
import ai.opencode.android.ui.screens.LogsScreen
import ai.opencode.android.ui.screens.ModelsScreen
import ai.opencode.android.ui.screens.ProvidersScreen
import ai.opencode.android.ui.screens.SessionsScreen
import ai.opencode.android.ui.screens.TerminalScreen
import ai.opencode.android.ui.screens.TodosScreen
import ai.opencode.android.ui.theme.OpenCodeTheme
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch

enum class AppScreen(val label: String, val icon: ImageVector) {
    Chat("Chat", Icons.Default.Chat),
    Diffs("Diffs", Icons.Default.Difference),
    Todos("Todos", Icons.Default.Checklist),
    Sessions("Sessions", Icons.Default.History),
    Models("Models", Icons.Default.Memory),
    Providers("Providers", Icons.Default.Key),
    Config("Config", Icons.Default.Settings),
    Terminal("Terminal", Icons.Default.Terminal),
    Logs("Logs", Icons.Default.Code)
}

class MainActivity : ComponentActivity() {
    private val viewModel: MainViewModel by viewModels()
    private var serverService: ServerService? = null
    private var serverStatusText by mutableStateOf("Connecting to ServerService...")

    private val filePickerLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val name = result.data?.getStringExtra(FilePickerActivity.EXTRA_FILE_NAME) ?: return@registerForActivityResult
            val path = result.data?.getStringExtra(FilePickerActivity.EXTRA_FILE_PATH) ?: return@registerForActivityResult
            val mime = result.data?.getStringExtra(FilePickerActivity.EXTRA_MIME_TYPE)
            viewModel.addAttachment(AttachmentDto(name, path, mime))
        }
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { _ -> }

    private val serviceConnection = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
            val binder = service as? ServerService.LocalBinder ?: return
            val srv = binder.getService()
            serverService = srv
            lifecycleScope.launch {
                srv.serverPort.filterNotNull().collect { port ->
                    viewModel.onServerBound(port)
                }
            }
            lifecycleScope.launch {
                srv.serverStatus.collect { status ->
                    serverStatusText = status
                }
            }
        }

        override fun onServiceDisconnected(name: ComponentName?) {
            serverService = null
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestRuntimePermissions()

        val intent = Intent(this, ServerService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(intent)
        } else {
            startService(intent)
        }
        bindService(intent, serviceConnection, Context.BIND_AUTO_CREATE)

        setContent {
            OpenCodeTheme {
                OpenCodeRootUi(
                    viewModel = viewModel,
                    serverStatus = serverStatusText,
                    onAttachFile = {
                        filePickerLauncher.launch(Intent(this, FilePickerActivity::class.java))
                    }
                )
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        runCatching { unbindService(serviceConnection) }
    }

    private fun requestRuntimePermissions() {
        val needed = mutableListOf(
            Manifest.permission.READ_EXTERNAL_STORAGE,
            Manifest.permission.WRITE_EXTERNAL_STORAGE
        )
        if (Build.VERSION.SDK_INT >= 33) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isNotEmpty()) {
            permissionLauncher.launch(missing.toTypedArray())
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun OpenCodeRootUi(
    viewModel: MainViewModel,
    serverStatus: String,
    onAttachFile: () -> Unit
) {
    val uiState by viewModel.uiState.collectAsState()
    val sessions by viewModel.sessions.collectAsState()
    val models by viewModel.models.collectAsState()
    val providers by viewModel.providers.collectAsState()
    val configText by viewModel.configText.collectAsState()
    val rawLogs by viewModel.rawLogs.collectAsState()
    val promptHistory by viewModel.promptHistory.collectAsState()
    val attachments by viewModel.attachments.collectAsState()
    val serverPort by viewModel.serverPort.collectAsState()

    var currentScreen by remember { mutableStateOf(AppScreen.Chat) }
    val drawerState = rememberDrawerState(DrawerValue.Closed)
    val scope = rememberCoroutineScope()

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            ModalDrawerSheet {
                Text(
                    text = "OpenCode v2.0",
                    modifier = Modifier.padding(16.dp)
                )
                AppScreen.entries.forEach { screen ->
                    NavigationDrawerItem(
                        icon = { Icon(screen.icon, contentDescription = screen.label) },
                        label = { Text(screen.label) },
                        selected = currentScreen == screen,
                        onClick = {
                            currentScreen = screen
                            scope.launch { drawerState.close() }
                        }
                    )
                }
            }
        }
    ) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = {
                        Text(
                            if (currentScreen == AppScreen.Chat) uiState.title
                            else currentScreen.label
                        )
                    },
                    navigationIcon = {
                        IconButton(onClick = { scope.launch { drawerState.open() } }) {
                            Icon(Icons.Default.Menu, contentDescription = "Menu")
                        }
                    },
                    actions = {
                        IconButton(onClick = { currentScreen = AppScreen.Terminal }) {
                            Icon(Icons.Default.Terminal, contentDescription = "TUI Terminal")
                        }
                    }
                )
            }
        ) { padding ->
            androidx.compose.foundation.layout.Box(modifier = Modifier.padding(padding)) {
                when (currentScreen) {
                    AppScreen.Chat -> ChatScreen(
                        state = uiState,
                        promptHistory = promptHistory,
                        attachments = attachments,
                        onSendPrompt = { txt, ag -> viewModel.sendPrompt(txt, ag) },
                        onAbort = { viewModel.abortCurrent() },
                        onAttachFile = onAttachFile,
                        onClearAttachments = { viewModel.clearAttachments() }
                    )
                    AppScreen.Diffs -> DiffsScreen(
                        state = uiState,
                        onRevertToSeq = { seq -> viewModel.revertToSnapshot(seq) }
                    )
                    AppScreen.Todos -> TodosScreen(state = uiState)
                    AppScreen.Sessions -> SessionsScreen(
                        sessions = sessions,
                        activeSessionId = uiState.sessionId,
                        onSelect = {
                            viewModel.selectSession(it)
                            currentScreen = AppScreen.Chat
                        },
                        onCreate = { viewModel.createNewSession() },
                        onFork = { viewModel.forkCurrentSession() },
                        onRename = { id, t -> viewModel.renameSession(id, t) },
                        onDelete = { id -> viewModel.deleteSession(id) }
                    )
                    AppScreen.Models -> ModelsScreen(
                        models = models,
                        currentModel = uiState.model,
                        onSelectModel = { modelId ->
                            viewModel.sendPrompt("/model $modelId", uiState.agent, modelId)
                        },
                        onSelectSmallModel = { smallId ->
                            val updated = configText.replace(
                                Regex("\"small_model\"\\s*:\\s*\"[^\"]*\""),
                                "\"small_model\": \"$smallId\""
                            )
                            viewModel.saveConfig(updated) {}
                        }
                    )
                    AppScreen.Providers -> ProvidersScreen(
                        providers = providers,
                        getStoredKey = { viewModel.prefs.getApiKey(it) },
                        onSaveKey = { envKey, v -> viewModel.saveApiKey(envKey, v) }
                    )
                    AppScreen.Config -> ConfigScreen(
                        configText = configText,
                        bootAutoStart = viewModel.prefs.bootAutoStart,
                        onToggleBootAutoStart = { viewModel.prefs.bootAutoStart = it },
                        onSaveConfig = { raw, cb -> viewModel.saveConfig(raw, cb) }
                    )
                    AppScreen.Terminal -> TerminalScreen(serverPort = serverPort)
                    AppScreen.Logs -> LogsScreen(events = rawLogs, serverStatus = serverStatus)
                }
            }
        }
    }

    // Native Permission Dialog on permission.ask
    uiState.pendingPermissions.firstOrNull()?.let { pending ->
        PermissionDialog(
            request = pending,
            onDecision = { allow, remember ->
                viewModel.respondPermission(pending.permissionId, allow, remember)
            }
        )
    }
}
