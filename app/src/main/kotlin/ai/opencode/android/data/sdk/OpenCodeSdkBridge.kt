package ai.opencode.android.data.sdk

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.withContext
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import java.util.concurrent.TimeUnit

class OpenCodeSdkBridge(
    private val baseUrlProvider: () -> String
) {
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }
    private val mediaJson = "application/json; charset=utf-8".toMediaType()

    private val client = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.SECONDS) // Required for long-lived SSE
        .writeTimeout(30, TimeUnit.SECONDS)
        .build()

    private fun url(path: String): String = "${baseUrlProvider().trimEnd('/')}$path"

    private suspend fun getText(path: String): String = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(url(path)).get().build()
        client.newCall(req).execute().use { res ->
            val body = res.body?.string() ?: ""
            if (!res.isSuccessful) error("HTTP ${res.code} $path: $body")
            body
        }
    }

    private suspend fun sendJson(method: String, path: String, payload: String): String =
        withContext(Dispatchers.IO) {
            val req = Request.Builder()
                .url(url(path))
                .method(method, payload.toRequestBody(mediaJson))
                .build()
            client.newCall(req).execute().use { res ->
                val body = res.body?.string() ?: ""
                if (!res.isSuccessful) error("HTTP ${res.code} $path: $body")
                body
            }
        }

    suspend fun listSessions(): List<SessionDto> =
        json.decodeFromString(getText("/session"))

    suspend fun createSession(title: String = "New Session", agent: String? = null, model: String? = null): SessionDto {
        val body = buildJsonObject {
            put("title", title)
            agent?.let { put("agent", it) }
            model?.let { put("model", it) }
        }
        return json.decodeFromString(sendJson("POST", "/session", body.toString()))
    }

    suspend fun renameSession(id: String, title: String): SessionDto {
        val body = buildJsonObject { put("title", title) }
        return json.decodeFromString(sendJson("PATCH", "/session/$id", body.toString()))
    }

    suspend fun deleteSession(id: String) {
        withContext(Dispatchers.IO) {
            val req = Request.Builder().url(url("/session/$id")).delete().build()
            client.newCall(req).execute().close()
        }
    }

    suspend fun prompt(sessionId: String, req: PromptRequestDto) {
        sendJson("POST", "/session/$sessionId/prompt", json.encodeToString(req))
    }

    suspend fun abort(sessionId: String) {
        sendJson("POST", "/session/$sessionId/abort", "{}")
    }

    suspend fun fork(sessionId: String, atSeq: Int? = null): SessionDto {
        val body = buildJsonObject { atSeq?.let { put("atSeq", it) } }
        return json.decodeFromString(sendJson("POST", "/session/$sessionId/fork", body.toString()))
    }

    suspend fun revertSnapshot(sessionId: String, seq: Int) {
        val body = buildJsonObject { put("seq", seq) }
        sendJson("POST", "/session/$sessionId/revert", body.toString())
    }

    suspend fun respondPermission(
        sessionId: String,
        permissionId: String,
        decision: String,
        rememberForSession: Boolean
    ) {
        val body = buildJsonObject {
            put("decision", decision)
            put("rememberForSession", rememberForSession)
        }
        sendJson("POST", "/session/$sessionId/permission/$permissionId", body.toString())
    }

    suspend fun getConfigRaw(): String = getText("/config")

    suspend fun updateConfigRaw(rawJson: String): String = sendJson("PUT", "/config", rawJson)

    suspend fun getProviders(): List<ProviderDto> =
        json.decodeFromString(getText("/providers"))

    suspend fun pushApiKeys(keys: Map<String, String>) {
        val obj = JsonObject(keys.mapValues { kotlinx.serialization.json.JsonPrimitive(it.value) })
        sendJson("POST", "/providers/keys", obj.toString())
    }

    suspend fun getModels(): List<ModelDto> =
        json.decodeFromString(getText("/models"))

    suspend fun listTools(): List<ToolDto> =
        json.decodeFromString(getText("/tools"))

    suspend fun connectMcp(server: String): String =
        sendJson("POST", "/mcp/$server/connect", "{}")

    suspend fun getLspStatus(lang: String): String = getText("/lsp/$lang/status")

    fun subscribeSessionEvents(sessionId: String, sinceSeq: Int = 0): Flow<EventDto> =
        streamSse("/session/$sessionId/events?since=$sinceSeq")

    fun subscribeGlobalEvents(): Flow<EventDto> = streamSse("/events")

    private fun streamSse(path: String): Flow<EventDto> = callbackFlow {
        val req = Request.Builder()
            .url(url(path))
            .header("Accept", "text/event-stream")
            .build()

        val factory = EventSources.createFactory(client)
        val listener = object : EventSourceListener() {
            override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                if (data.isBlank() || type == "heartbeat") return
                runCatching {
                    json.decodeFromString<EventDto>(data)
                }.onSuccess { trySend(it) }
            }

            override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                close(t)
            }

            override fun onClosed(eventSource: EventSource) {
                close()
            }
        }

        val source = factory.newEventSource(req, listener)
        awaitClose { source.cancel() }
    }
}
