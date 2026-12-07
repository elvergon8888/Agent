package ai.opencode.android.state

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import ai.opencode.android.data.prefs.SecurePrefs
import ai.opencode.android.data.sdk.AttachmentDto
import ai.opencode.android.data.sdk.EventDto
import ai.opencode.android.data.sdk.ModelDto
import ai.opencode.android.data.sdk.OpenCodeSdkBridge
import ai.opencode.android.data.sdk.PromptRequestDto
import ai.opencode.android.data.sdk.ProviderDto
import ai.opencode.android.data.sdk.SessionDto
import ai.opencode.android.data.sdk.ToolDto
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.launch

class MainViewModel(app: Application) : AndroidViewModel(app) {
    val prefs = SecurePrefs(app.applicationContext)

    private val _serverPort = MutableStateFlow<Int?>(null)
    val serverPort: StateFlow<Int?> = _serverPort.asStateFlow()

    val sdk = OpenCodeSdkBridge {
        val port = _serverPort.value ?: 4096
        "http://127.0.0.1:$port"
    }

    private val _sessions = MutableStateFlow<List<SessionDto>>(emptyList())
    val sessions: StateFlow<List<SessionDto>> = _sessions.asStateFlow()

    private val _uiState = MutableStateFlow(SessionUiState())
    val uiState: StateFlow<SessionUiState> = _uiState.asStateFlow()

    private val _models = MutableStateFlow<List<ModelDto>>(emptyList())
    val models: StateFlow<List<ModelDto>> = _models.asStateFlow()

    private val _providers = MutableStateFlow<List<ProviderDto>>(emptyList())
    val providers: StateFlow<List<ProviderDto>> = _providers.asStateFlow()

    private val _tools = MutableStateFlow<List<ToolDto>>(emptyList())
    val tools: StateFlow<List<ToolDto>> = _tools.asStateFlow()

    private val _configText = MutableStateFlow("{}")
    val configText: StateFlow<String> = _configText.asStateFlow()

    private val _rawLogs = MutableStateFlow<List<EventDto>>(emptyList())
    val rawLogs: StateFlow<List<EventDto>> = _rawLogs.asStateFlow()

    private val _promptHistory = MutableStateFlow<List<String>>(emptyList())
    val promptHistory: StateFlow<List<String>> = _promptHistory.asStateFlow()

    private val _attachments = MutableStateFlow<List<AttachmentDto>>(emptyList())
    val attachments: StateFlow<List<AttachmentDto>> = _attachments.asStateFlow()

    private val outbox = mutableListOf<OutboxAction>()
    private var sseJob: Job? = null
    private var logsJob: Job? = null

    fun onServerBound(port: Int) {
        if (_serverPort.value == port) return
        _serverPort.value = port
        viewModelScope.launch {
            runCatching { sdk.pushApiKeys(prefs.getAllApiKeys()) }
            refreshAll()
            startGlobalLogs()
            if (_sessions.value.isEmpty()) {
                val created = runCatching { sdk.createSession("Default Session") }.getOrNull()
                if (created != null) {
                    _sessions.value = listOf(created)
                    selectSession(created.id)
                }
            } else {
                selectSession(_sessions.value.first().id)
            }
        }
    }

    suspend fun refreshAll() {
        runCatching { _sessions.value = sdk.listSessions() }
        runCatching { _providers.value = sdk.getProviders() }
        runCatching { _models.value = sdk.getModels() }
        runCatching { _tools.value = sdk.listTools() }
        runCatching { _configText.value = sdk.getConfigRaw() }
    }

    fun selectSession(sessionId: String) {
        sseJob?.cancel()
        _uiState.value = SessionUiState(sessionId = sessionId)
        sseJob = viewModelScope.launch {
            while (true) {
                val since = _uiState.value.lastSeq
                sdk.subscribeSessionEvents(sessionId, since)
                    .catch {
                        delay(1500)
                    }
                    .collect { ev ->
                        _uiState.value = EventFolder.foldEvent(_uiState.value, ev)
                        flushOutbox()
                    }
                delay(1500)
            }
        }
    }

    private fun startGlobalLogs() {
        logsJob?.cancel()
        logsJob = viewModelScope.launch {
            while (true) {
                sdk.subscribeGlobalEvents()
                    .catch { delay(2000) }
                    .collect { ev ->
                        _rawLogs.value = (_rawLogs.value + ev).takeLast(300)
                    }
                delay(2000)
            }
        }
    }

    fun addAttachment(att: AttachmentDto) {
        _attachments.value = _attachments.value + att
    }

    fun clearAttachments() {
        _attachments.value = emptyList()
    }

    fun sendPrompt(text: String, agent: String? = null, model: String? = null) {
        val sid = _uiState.value.sessionId
        if (sid.isBlank() || text.isBlank()) return
        _promptHistory.value = (listOf(text) + _promptHistory.value).take(50)
        val attached = _attachments.value
        _attachments.value = emptyList()

        viewModelScope.launch {
            val result = runCatching {
                sdk.prompt(sid, PromptRequestDto(text = text, agent = agent, model = model, attachments = attached))
            }
            if (result.isFailure) {
                outbox.add(OutboxAction.SendPrompt(sid, text, agent, model))
            }
        }
    }

    private suspend fun flushOutbox() {
        if (outbox.isEmpty()) return
        val pending = outbox.toList()
        outbox.clear()
        for (action in pending) {
            val ok = runCatching {
                when (action) {
                    is OutboxAction.SendPrompt -> sdk.prompt(
                        action.sessionId,
                        PromptRequestDto(action.text, action.agent, action.model)
                    )
                    is OutboxAction.ResolvePermission -> sdk.respondPermission(
                        action.sessionId,
                        action.permissionId,
                        action.decision,
                        action.remember
                    )
                }
            }.isSuccess
            if (!ok) outbox.add(action)
        }
    }

    fun abortCurrent() {
        val sid = _uiState.value.sessionId
        if (sid.isBlank()) return
        viewModelScope.launch { runCatching { sdk.abort(sid) } }
    }

    fun createNewSession(title: String = "New Session", agent: String = "build") {
        viewModelScope.launch {
            runCatching { sdk.createSession(title = title, agent = agent) }.onSuccess {
                _sessions.value = sdk.listSessions()
                selectSession(it.id)
            }
        }
    }

    fun forkCurrentSession() {
        val sid = _uiState.value.sessionId
        if (sid.isBlank()) return
        viewModelScope.launch {
            runCatching { sdk.fork(sid, _uiState.value.lastSeq) }.onSuccess {
                _sessions.value = sdk.listSessions()
                selectSession(it.id)
            }
        }
    }

    fun renameSession(id: String, newTitle: String) {
        viewModelScope.launch {
            runCatching { sdk.renameSession(id, newTitle) }.onSuccess {
                _sessions.value = sdk.listSessions()
            }
        }
    }

    fun deleteSession(id: String) {
        viewModelScope.launch {
            runCatching { sdk.deleteSession(id) }.onSuccess {
                val list = sdk.listSessions()
                _sessions.value = list
                if (_uiState.value.sessionId == id && list.isNotEmpty()) {
                    selectSession(list.first().id)
                }
            }
        }
    }

    fun revertToSnapshot(seq: Int) {
        val sid = _uiState.value.sessionId
        if (sid.isBlank()) return
        viewModelScope.launch {
            runCatching { sdk.revertSnapshot(sid, seq) }
        }
    }

    fun respondPermission(permissionId: String, allow: Boolean, rememberForSession: Boolean) {
        val sid = _uiState.value.sessionId
        val decision = if (allow) "allow" else "deny"
        viewModelScope.launch {
            val res = runCatching {
                sdk.respondPermission(sid, permissionId, decision, rememberForSession)
            }
            if (res.isFailure) {
                outbox.add(OutboxAction.ResolvePermission(sid, permissionId, decision, rememberForSession))
            }
        }
    }

    fun saveApiKey(envKey: String, value: String) {
        prefs.setApiKey(envKey, value)
        viewModelScope.launch {
            runCatching {
                sdk.pushApiKeys(prefs.getAllApiKeys())
                _providers.value = sdk.getProviders()
            }
        }
    }

    fun saveConfig(rawJson: String, onResult: (Result<String>) -> Unit) {
        viewModelScope.launch {
            val res = runCatching { sdk.updateConfigRaw(rawJson) }
            res.onSuccess { _configText.value = it }
            onResult(res)
        }
    }
}
