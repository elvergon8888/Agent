package ai.opencode.android.state

import ai.opencode.android.data.sdk.EventDto
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

data class UiPart(
    val id: String,
    val messageId: String,
    val type: String, // "text", "reasoning", "tool_call"
    val text: String = "",
    val tool: String? = null,
    val callId: String? = null,
    val argsJson: String? = null,
    val resultJson: String? = null,
    val status: String? = null,
    val filePath: String? = null,
    val diff: String? = null
)

data class UiMessage(
    val id: String,
    val role: String,
    val agent: String,
    val model: String,
    val parts: List<UiPart>,
    val createdAt: Long
)

data class UiTodo(
    val id: String,
    val content: String,
    val status: String,
    val priority: String
)

data class UiPermissionRequest(
    val permissionId: String,
    val tool: String,
    val argsJson: String
)

data class UiSnapshot(
    val id: String,
    val seq: Int,
    val ref: String,
    val tool: String
)

data class SessionUiState(
    val sessionId: String = "",
    val title: String = "New Session",
    val agent: String = "build",
    val model: String = "",
    val lastSeq: Int = 0,
    val busy: Boolean = false,
    val messages: List<UiMessage> = emptyList(),
    val todos: List<UiTodo> = emptyList(),
    val snapshots: List<UiSnapshot> = emptyList(),
    val pendingPermissions: List<UiPermissionRequest> = emptyList(),
    val lastError: String? = null
)

object EventFolder {
    private fun JsonObject.str(key: String): String? = this[key]?.jsonPrimitive?.contentOrNull
    private fun JsonObject.bool(key: String): Boolean? = this[key]?.jsonPrimitive?.booleanOrNull

    fun foldEvent(state: SessionUiState, ev: EventDto): SessionUiState {
        val d = ev.data
        val nextSeq = maxOf(state.lastSeq, ev.seq)

        return when (ev.type) {
            "session.created", "session.updated" -> state.copy(
                sessionId = ev.aggregateId,
                title = d.str("title") ?: state.title,
                agent = d.str("agent") ?: state.agent,
                model = d.str("model") ?: state.model,
                busy = d.bool("busy") ?: state.busy,
                lastSeq = nextSeq
            )

            "user.message", "message.created" -> {
                val msgId = d.str("messageId") ?: ev.id
                if (state.messages.any { it.id == msgId }) {
                    state.copy(lastSeq = nextSeq)
                } else {
                    val text = d.str("text").orEmpty()
                    val parts = if (text.isNotEmpty()) {
                        listOf(UiPart(id = "$msgId:text", messageId = msgId, type = "text", text = text))
                    } else emptyList()
                    val msg = UiMessage(
                        id = msgId,
                        role = d.str("role") ?: if (ev.type == "user.message") "user" else "assistant",
                        agent = d.str("agent") ?: state.agent,
                        model = d.str("model") ?: state.model,
                        parts = parts,
                        createdAt = ev.createdAt
                    )
                    state.copy(messages = state.messages + msg, lastSeq = nextSeq)
                }
            }

            "message.part.updated" -> {
                val msgId = d.str("messageId") ?: return state.copy(lastSeq = nextSeq)
                val partId = d.str("partId") ?: ev.id
                val delta = d.str("delta")
                val fullText = d.str("text")
                val partType = d.str("type") ?: "text"

                val updatedMsgs = state.messages.map { msg ->
                    if (msg.id != msgId) msg
                    else {
                        val existing = msg.parts.find { it.id == partId }
                        val newParts = if (existing != null) {
                            msg.parts.map { p ->
                                if (p.id != partId) p
                                else p.copy(
                                    text = if (delta != null) p.text + delta else (fullText ?: p.text),
                                    status = d.str("status") ?: p.status,
                                    diff = d.str("diff") ?: p.diff,
                                    filePath = d.str("filePath") ?: p.filePath
                                )
                            }
                        } else {
                            msg.parts + UiPart(
                                id = partId,
                                messageId = msgId,
                                type = partType,
                                text = delta ?: fullText.orEmpty(),
                                status = d.str("status"),
                                diff = d.str("diff"),
                                filePath = d.str("filePath")
                            )
                        }
                        msg.copy(parts = newParts)
                    }
                }
                state.copy(messages = updatedMsgs, lastSeq = nextSeq)
            }

            "tool.call.started" -> {
                val msgId = d.str("messageId") ?: return state.copy(lastSeq = nextSeq)
                val callId = d.str("callId") ?: ev.id
                val partId = "tool:$callId"
                val updatedMsgs = state.messages.map { msg ->
                    if (msg.id != msgId || msg.parts.any { it.id == partId }) msg
                    else msg.copy(
                        parts = msg.parts + UiPart(
                            id = partId,
                            messageId = msgId,
                            type = "tool_call",
                            tool = d.str("tool") ?: "tool",
                            callId = callId,
                            argsJson = d["args"]?.toString() ?: "{}",
                            status = "running"
                        )
                    )
                }
                state.copy(messages = updatedMsgs, lastSeq = nextSeq)
            }

            "tool.call.finished" -> {
                val msgId = d.str("messageId") ?: return state.copy(lastSeq = nextSeq)
                val callId = d.str("callId") ?: ""
                val partId = "tool:$callId"
                val isError = d.bool("isError") == true
                val denied = d.bool("denied") == true
                val status = when {
                    denied -> "denied"
                    isError -> "error"
                    else -> "completed"
                }
                val updatedMsgs = state.messages.map { msg ->
                    if (msg.id != msgId) msg
                    else msg.copy(
                        parts = msg.parts.map { p ->
                            if (p.id != partId) p
                            else p.copy(
                                status = status,
                                resultJson = d["result"]?.toString(),
                                diff = d.str("diff") ?: p.diff,
                                filePath = d.str("filePath") ?: p.filePath
                            )
                        }
                    )
                }
                state.copy(messages = updatedMsgs, lastSeq = nextSeq)
            }

            "permission.ask" -> {
                val pid = d.str("permissionId") ?: ev.id
                if (state.pendingPermissions.any { it.permissionId == pid }) {
                    state.copy(lastSeq = nextSeq)
                } else {
                    val req = UiPermissionRequest(
                        permissionId = pid,
                        tool = d.str("tool") ?: "unknown",
                        argsJson = d["args"]?.toString() ?: "{}"
                    )
                    state.copy(pendingPermissions = state.pendingPermissions + req, lastSeq = nextSeq)
                }
            }

            "permission.decided" -> {
                val pid = d.str("permissionId") ?: ""
                state.copy(
                    pendingPermissions = state.pendingPermissions.filterNot { it.permissionId == pid },
                    lastSeq = nextSeq
                )
            }

            "todo.updated" -> {
                val arr = d["todos"] as? JsonArray
                val list = arr?.mapNotNull { el: JsonElement ->
                    runCatching {
                        val o = el.jsonObject
                        UiTodo(
                            id = o.str("id") ?: "",
                            content = o.str("content") ?: "",
                            status = o.str("status") ?: "pending",
                            priority = o.str("priority") ?: "medium"
                        )
                    }.getOrNull()
                } ?: emptyList()
                state.copy(todos = list, lastSeq = nextSeq)
            }

            "snapshot.created" -> {
                val snap = UiSnapshot(
                    id = d.str("snapshotId") ?: ev.id,
                    seq = ev.seq,
                    ref = d.str("ref") ?: "",
                    tool = d.str("tool") ?: ""
                )
                state.copy(snapshots = state.snapshots + snap, lastSeq = nextSeq)
            }

            "error" -> state.copy(
                busy = false,
                lastError = d.str("error") ?: "Unknown error",
                lastSeq = nextSeq
            )

            else -> state.copy(lastSeq = nextSeq)
        }
    }

    fun foldEvents(sessionId: String, events: List<EventDto>): SessionUiState {
        return events.fold(SessionUiState(sessionId = sessionId), ::foldEvent)
    }
}

sealed interface OutboxAction {
    data class SendPrompt(val sessionId: String, val text: String, val agent: String?, val model: String?) : OutboxAction
    data class ResolvePermission(val sessionId: String, val permissionId: String, val decision: String, val remember: Boolean) : OutboxAction
}
