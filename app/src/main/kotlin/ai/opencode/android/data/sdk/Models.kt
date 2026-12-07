package ai.opencode.android.data.sdk

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

@Serializable
data class SessionDto(
    val id: String,
    val parentId: String? = null,
    val title: String = "New Session",
    val agent: String = "build",
    val model: String = "",
    val workspaceDir: String = "",
    val createdAt: Long = 0L,
    val updatedAt: Long = 0L
)

@Serializable
data class EventDto(
    val id: String,
    val aggregateId: String,
    val seq: Int,
    val type: String,
    val data: JsonObject,
    val createdAt: Long
)

@Serializable
data class AttachmentDto(
    val name: String,
    val path: String,
    val mimeType: String? = null
)

@Serializable
data class PromptRequestDto(
    val text: String,
    val agent: String? = null,
    val model: String? = null,
    val attachments: List<AttachmentDto> = emptyList()
)

@Serializable
data class ProviderDto(
    val id: String,
    val name: String,
    val envKey: String,
    val configured: Boolean,
    val baseUrl: String? = null
)

@Serializable
data class ModelDto(
    val id: String,
    val providerId: String,
    val name: String,
    val contextLimit: Int = 128000,
    val outputLimit: Int = 8192,
    val reasoning: Boolean = false,
    val toolCall: Boolean = true
)

@Serializable
data class ToolDto(
    val name: String,
    val namespace: String,
    val description: String,
    val source: String
)
