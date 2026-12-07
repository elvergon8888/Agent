package ai.opencode.android

import ai.opencode.android.data.sdk.EventDto
import ai.opencode.android.state.EventFolder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EventFolderTest {
    private val json = Json { ignoreUnknownKeys = true }

    @Test
    fun `foldEvents reconstructs streaming message, tool call, and permission ask`() {
        val events = listOf(
            EventDto(
                id = "e1",
                aggregateId = "s1",
                seq = 1,
                type = "session.created",
                data = json.parseToJsonElement("""{"title":"Demo","agent":"build"}""").jsonObject,
                createdAt = 100L
            ),
            EventDto(
                id = "e2",
                aggregateId = "s1",
                seq = 2,
                type = "message.created",
                data = json.parseToJsonElement("""{"messageId":"m1","role":"assistant"}""").jsonObject,
                createdAt = 101L
            ),
            EventDto(
                id = "e3",
                aggregateId = "s1",
                seq = 3,
                type = "message.part.updated",
                data = json.parseToJsonElement("""{"messageId":"m1","partId":"p1","type":"text","delta":"Hello "}""").jsonObject,
                createdAt = 102L
            ),
            EventDto(
                id = "e4",
                aggregateId = "s1",
                seq = 4,
                type = "message.part.updated",
                data = json.parseToJsonElement("""{"messageId":"m1","partId":"p1","type":"text","delta":"World"}""").jsonObject,
                createdAt = 103L
            ),
            EventDto(
                id = "e5",
                aggregateId = "s1",
                seq = 5,
                type = "permission.ask",
                data = json.parseToJsonElement("""{"permissionId":"perm1","tool":"bash","args":{"command":"ls"}}""").jsonObject,
                createdAt = 104L
            )
        )

        val state = EventFolder.foldEvents("s1", events)
        assertEquals("Demo", state.title)
        assertEquals(5, state.lastSeq)
        assertEquals(1, state.messages.size)
        assertEquals("Hello World", state.messages[0].parts[0].text)
        assertEquals(1, state.pendingPermissions.size)
        assertTrue(state.pendingPermissions[0].tool == "bash")
    }
}
