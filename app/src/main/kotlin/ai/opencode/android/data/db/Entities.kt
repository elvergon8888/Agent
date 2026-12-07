package ai.opencode.android.data.db

import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "session_cache")
data class SessionEntity(
    @PrimaryKey val id: String,
    val parentId: String?,
    val title: String,
    val agent: String,
    val model: String,
    val createdAt: Long,
    val updatedAt: Long
)

@Entity(
    tableName = "message_cache",
    indices = [Index(value = ["sessionId", "createdAt"])]
)
data class MessageEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val role: String,
    val agent: String,
    val model: String,
    val createdAt: Long
)

@Entity(
    tableName = "part_cache",
    indices = [Index(value = ["sessionId", "createdAt"])]
)
data class PartEntity(
    @PrimaryKey val id: String,
    val messageId: String,
    val sessionId: String,
    val type: String,
    val dataJson: String,
    val createdAt: Long
)

@Entity(
    tableName = "todo_cache",
    indices = [Index(value = ["sessionId", "createdAt"])]
)
data class TodoEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val content: String,
    val status: String,
    val priority: String,
    val createdAt: Long
)

@Entity(
    tableName = "snapshot_cache",
    indices = [Index(value = ["sessionId", "createdAt"])]
)
data class SnapshotEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val seq: Int,
    val ref: String,
    val tool: String,
    val createdAt: Long
)
