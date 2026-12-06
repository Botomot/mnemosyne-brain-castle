package com.braincastle.launcher.ai

import com.braincastle.launcher.data.BrainCastleDao
import com.braincastle.launcher.data.entity.MemoryEntity

/**
 * Persistent Context Engine for Android native Room processing.
 * Retrieves ONLY bounded relevant memories, recurring entities, and speaker
 * attributions BEFORE invoking on-device [LocalLlmEngine] or optional Gemini.
 */
object ContextRetrievalEngine {

    private val stopWords = setOf(
        "the", "and", "that", "this", "with", "from", "have", "were", "been",
        "they", "what", "when", "where", "which", "will", "would", "could",
        "should", "about", "there", "their", "then", "than", "into", "just",
        "main", "aur", "hai", "hain", "nahi", "kya", "mein", "par"
    )

    fun extractKeywords(transcript: String, limit: Int = 14): List<String> {
        val counts = LinkedHashMap<String, Int>()
        val rawTokens = transcript.lowercase()
            .replace(Regex("[^\\p{L}\\p{N}\\s-]"), " ")
            .split(Regex("\\s+"))
        for (tok in rawTokens) {
            val clean = tok.trim('-')
            if (clean.length >= 3 && !stopWords.contains(clean)) {
                counts[clean] = (counts[clean] ?: 0) + 1
            }
        }
        return counts.entries
            .sortedByDescending { it.value }
            .take(limit)
            .map { it.key }
    }

    suspend fun buildCompactContextDigest(
        dao: BrainCastleDao,
        speakerTranscript: String,
        maxMemories: Int = 12
    ): String {
        val keywords = extractKeywords(speakerTranscript, limit = 10)
        if (keywords.isEmpty()) return ""

        val candidates = LinkedHashMap<String, MemoryEntity>()
        for (kw in keywords.take(6)) {
            val hits = dao.searchMemories(kw)
            for (mem in hits) {
                candidates.putIfAbsent(mem.id, mem)
                if (candidates.size >= maxMemories) break
            }
            if (candidates.size >= maxMemories) break
        }

        if (candidates.isEmpty()) return ""
        return buildString {
            appendLine("Relevant Existing Memories (check updates, contradictions, or follow-ups):")
            for (mem in candidates.values) {
                val excerpt = mem.content.take(160).replace('\n', ' ')
                appendLine("- [${mem.id}] (${mem.room}, ${mem.captureDate}): ${mem.title} — $excerpt")
            }
        }.take(3000)
    }
}
