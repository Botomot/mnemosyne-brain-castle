package com.braincastle.launcher.ai

import com.braincastle.launcher.BuildConfig
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class ExtractedMemoryCandidate(
    val title: String,
    val content: String,
    val room: String,
    val category: String,
    val subject: String?,
    val tags: List<String>,
    val epistemicStatus: String,
    val confidence: Double,
    val evidence: String,
    val actualEvent: String?,
    val aiInterpretation: String?,
    val ideaStatus: String?,
    val reviewReason: String?
)

data class ExtractionOutcome(
    val summary: String,
    val discardedLowValueCount: Int,
    val memories: List<ExtractedMemoryCandidate>
)

/**
 * Pluggable AI provider interface so Gemini can be swapped for a local
 * whisper.cpp / llama.cpp or self-hosted model without touching storage or UI.
 */
interface AiMemoryProvider {
    val providerId: String
    suspend fun transcribeAudioChunk(
        base64Audio: String,
        mimeType: String,
        whisperMode: Boolean
    ): String

    suspend fun extractMemories(
        transcript: String,
        existingDigest: List<Triple<String, String, String>>,
        sessionContext: String
    ): ExtractionOutcome
}

class GeminiProxyAiProvider(
    private val baseUrl: String = BuildConfig.AI_PROXY_BASE_URL
) : AiMemoryProvider {

    override val providerId: String = "gemini_server_proxy"

    private val client = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .build()

    private val jsonMedia = "application/json; charset=utf-8".toMediaType()

    override suspend fun transcribeAudioChunk(
        base64Audio: String,
        mimeType: String,
        whisperMode: Boolean
    ): String {
        val payload = JSONObject().apply {
            put("base64Audio", base64Audio)
            put("mimeType", mimeType)
            put("model", "gemini-3.5-transcribe")
            put("whisperMode", whisperMode)
        }
        val req = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/ai/transcribe")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()

        client.newCall(req).execute().use { resp ->
            val bodyStr = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                throw IllegalStateException("Transcribe HTTP ${resp.code}: $bodyStr")
            }
            return JSONObject(bodyStr).optString("transcript", "")
        }
    }

    override suspend fun extractMemories(
        transcript: String,
        existingDigest: List<Triple<String, String, String>>,
        sessionContext: String
    ): ExtractionOutcome {
        val existingArr = JSONArray().apply {
            existingDigest.take(60).forEach { (id, title, room) ->
                put(JSONObject().apply {
                    put("id", id)
                    put("title", title)
                    put("room", room)
                })
            }
        }
        val payload = JSONObject().apply {
            put("transcript", transcript)
            put("existingMemories", existingArr)
            put("model", "gemini-4-hydrogen")
            put("includeActionItems", true)
            put("sessionContext", sessionContext)
        }
        val req = Request.Builder()
            .url("${baseUrl.trimEnd('/')}/api/ai/extract")
            .post(payload.toString().toRequestBody(jsonMedia))
            .build()

        client.newCall(req).execute().use { resp ->
            val bodyStr = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) {
                throw IllegalStateException("Extract HTTP ${resp.code}: $bodyStr")
            }
            val json = JSONObject(bodyStr)
            val memArr = json.optJSONArray("memories") ?: JSONArray()
            val list = buildList {
                for (i in 0 until memArr.length()) {
                    val m = memArr.getJSONObject(i)
                    val tagsJson = m.optJSONArray("tags") ?: JSONArray()
                    val tags = (0 until tagsJson.length()).mapNotNull { idx ->
                        tagsJson.optString(idx).takeIf { it.isNotBlank() }
                    }
                    add(
                        ExtractedMemoryCandidate(
                            title = m.optString("title", "Untitled Memory"),
                            content = m.optString("content", ""),
                            room = m.optString("room", "unsorted_hall"),
                            category = m.optString("category", "note"),
                            subject = m.optString("subject").takeIf { it.isNotBlank() },
                            tags = tags,
                            epistemicStatus = m.optString(
                                "epistemicStatus",
                                "uncertain_interpretation"
                            ),
                            confidence = m.optDouble("confidence", 0.75),
                            evidence = m.optString("evidence", ""),
                            actualEvent = m.optString("actualEvent").takeIf { it.isNotBlank() },
                            aiInterpretation = m.optString("aiInterpretation").takeIf { it.isNotBlank() },
                            ideaStatus = m.optString("ideaStatus").takeIf { it.isNotBlank() },
                            reviewReason = m.optString("reviewReason").takeIf { it.isNotBlank() }
                        )
                    )
                }
            }
            return ExtractionOutcome(
                summary = json.optString("summary", ""),
                discardedLowValueCount = json.optInt("discardedLowValueCount", 0),
                memories = list
            )
        }
    }
}
