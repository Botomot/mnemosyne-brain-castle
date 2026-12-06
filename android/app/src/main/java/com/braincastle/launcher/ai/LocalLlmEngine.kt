package com.braincastle.launcher.ai

import org.json.JSONObject
import java.io.File

/**
 * Layer C On-Device Structured Memory Extraction:
 * 1) Uses quantized llama.cpp GGUF (Qwen2.5-1.5B-Instruct-Q4_K_M.gguf via libbraincastle_llama.so)
 *    when compiled with NDK & downloaded locally.
 * 2) Falls back cleanly to a zero-RAM Kotlin deterministic schema extractor for offline resilience.
 */
object LocalLlmEngine {

    private var nativeLibLoaded = false

    init {
        nativeLibLoaded = runCatching {
            System.loadLibrary("braincastle_llama")
            true
        }.getOrDefault(false)
    }

    fun isJniAvailable(): Boolean = nativeLibLoaded

    external fun nativeLoadGguf(modelPath: String, contextLength: Int, threads: Int): Boolean
    external fun nativeGenerateJson(systemPrompt: String, userPrompt: String): String
    external fun unloadNativeContext()

    fun extractOffline(
        transcript: String,
        existingDigest: List<Triple<String, String, String>>,
        modelFile: File,
        threads: Int = 4
    ): Pair<ExtractionOutcome, Boolean> {
        if (nativeLibLoaded && modelFile.exists() && nativeLoadGguf(modelFile.absolutePath, 2048, threads)) {
            val raw = runCatching {
                nativeGenerateJson(
                    "Return strict Brain Castle JSON memories with exact transcript evidence.",
                    transcript.take(3000)
                )
            }.getOrNull()
            if (!raw.isNullOrBlank()) {
                val parsed = parseOutcomeJson(raw)
                if (parsed != null) return parsed to true
            }
        }
        return extractDeterministicKotlin(transcript, existingDigest) to false
    }

    private fun parseOutcomeJson(raw: String): ExtractionOutcome? = runCatching {
        val start = raw.indexOf('{')
        val end = raw.lastIndexOf('}')
        if (start == -1 || end <= start) return null
        val json = JSONObject(raw.substring(start, end + 1))
        val arr = json.optJSONArray("memories") ?: return null
        val list = buildList {
            for (i in 0 until arr.length()) {
                val m = arr.getJSONObject(i)
                add(
                    ExtractedMemoryCandidate(
                        title = m.optString("title", "Untitled Memory"),
                        content = m.optString("content", ""),
                        room = m.optString("room", "unsorted_hall"),
                        category = m.optString("category", "note"),
                        subject = m.optString("subject").takeIf { it.isNotBlank() },
                        tags = emptyList(),
                        epistemicStatus = m.optString("epistemicStatus", "uncertain_interpretation"),
                        confidence = m.optDouble("confidence", 0.7),
                        evidence = m.optString("evidence", ""),
                        actualEvent = m.optString("actualEvent").takeIf { it.isNotBlank() },
                        aiInterpretation = m.optString("aiInterpretation").takeIf { it.isNotBlank() },
                        ideaStatus = m.optString("ideaStatus").takeIf { it.isNotBlank() },
                        reviewReason = m.optString("reviewReason").takeIf { it.isNotBlank() }
                    )
                )
            }
        }
        ExtractionOutcome(
            summary = json.optString("summary", "Extracted via on-device llama.cpp"),
            discardedLowValueCount = json.optInt("discardedLowValueCount", 0),
            memories = list
        )
    }.getOrNull()

    fun extractDeterministicKotlin(
        transcript: String,
        existingDigest: List<Triple<String, String, String>>
    ): ExtractionOutcome {
        val sentences = transcript.split(Regex("(?<=[.!?।])\\s+|\\n+"))
            .map { it.trim() }
            .filter { it.split(Regex("\\s+")).size >= 4 }
            .take(5)

        val candidates = sentences.map { unit ->
            val lower = unit.lowercase()
            val uncertain = lower.contains("maybe") || lower.contains("not sure") || lower.contains("shayad")
            val room = when {
                uncertain -> "unsorted_hall"
                lower.contains("idea") || lower.contains("project") || lower.contains("build") -> "idea_workshop"
                lower.contains("i prefer") || lower.contains("my goal") -> "identity_chamber"
                lower.contains("today") || lower.contains("yesterday") || lower.contains("learned") -> "experience_archive"
                lower.contains("because") || lower.contains("formula") || lower.contains("protocol") -> "knowledge_library"
                else -> "unsorted_hall"
            }
            val title = unit.split(Regex("\\s+")).take(7).joinToString(" ").take(90)
            ExtractedMemoryCandidate(
                title = title,
                content = unit,
                room = room,
                category = if (uncertain) "uncertain" else "note",
                subject = null,
                tags = emptyList(),
                epistemicStatus = if (uncertain) "uncertain_interpretation" else "directly_stated",
                confidence = if (room == "unsorted_hall") 0.6 else 0.82,
                evidence = unit.take(200),
                actualEvent = if (room == "experience_archive") unit else null,
                aiInterpretation = null,
                ideaStatus = if (room == "idea_workshop") "new" else null,
                reviewReason = if (room == "unsorted_hall" || room == "identity_chamber") {
                    "Flagged for review by offline deterministic extractor."
                } else null
            )
        }
        return ExtractionOutcome(
            summary = "Extracted ${candidates.size} local memory draft(s) offline.",
            discardedLowValueCount = 0,
            memories = candidates
        )
    }
}
