package com.braincastle.launcher.ai

import android.content.Context
import java.io.File

/**
 * Local-First Intelligent Router for Android Worker execution:
 * Prefers whisper.cpp & llama.cpp locally and escalates to GeminiProxyAiProvider ONLY
 * for complex/uncertain transcripts when allowGeminiFallback is enabled.
 */
class IntelligentProcessingRouter(
    private val context: Context,
    private val geminiFallback: AiMemoryProvider = GeminiProxyAiProvider()
) {
    private val modelManager = LocalModelManager(context)

    suspend fun transcribeChunk(
        file: File,
        base64FallbackAudio: String,
        mimeType: String,
        whisperBoost: Boolean,
        allowGeminiFallback: Boolean,
        languageHint: String = "auto"
    ): String {
        val sttModel = modelManager.getSpeechModelFile("ggml-small-q5_1.bin")
        if (sttModel.exists() && LocalSpeechEngine.isJniAvailable()) {
            val localAttempt = runCatching {
                modelManager.acquireSpeechSlot(
                    onUnloadSpeech = { LocalSpeechEngine.unloadNativeContext() },
                    onUnloadLlm = { LocalLlmEngine.unloadNativeContext() }
                )
                LocalSpeechEngine.transcribeAudioFileOffline(
                    audioFile = file,
                    modelFile = sttModel,
                    languageHint = languageHint
                )
            }
            if (localAttempt.isSuccess && !localAttempt.getOrNull().isNullOrBlank()) {
                return localAttempt.getOrThrow()
            }
        }
        if (!allowGeminiFallback) {
            throw IllegalStateException("Local speech model unavailable and cloud fallback disabled.")
        }
        return geminiFallback.transcribeAudioChunk(base64FallbackAudio, mimeType, whisperBoost)
    }

    suspend fun extractMemories(
        transcript: String,
        existingDigest: List<Triple<String, String, String>>,
        sessionContext: String,
        allowGeminiFallback: Boolean
    ): ExtractionOutcome {
        val llmModel = modelManager.getLlmModelFile()
        val (localOutcome, usedGguf) = if (llmModel.exists() && LocalLlmEngine.isJniAvailable()) {
            runCatching {
                modelManager.acquireLlmSlot(
                    onUnloadSpeech = { LocalSpeechEngine.unloadNativeContext() },
                    onUnloadLlm = { LocalLlmEngine.unloadNativeContext() }
                )
                LocalLlmEngine.extractOffline(transcript, existingDigest, llmModel)
            }.getOrElse {
                LocalLlmEngine.extractDeterministicKotlin(transcript, existingDigest) to false
            }
        } else {
            LocalLlmEngine.extractDeterministicKotlin(transcript, existingDigest) to false
        }

        val needsEscalation = localOutcome.memories.isEmpty() ||
            localOutcome.memories.count { it.room == "unsorted_hall" || it.confidence < 0.7 } > localOutcome.memories.size / 2 ||
            (!usedGguf && transcript.length > 700)

        if (needsEscalation && allowGeminiFallback) {
            val cloudAttempt = runCatching {
                geminiFallback.extractMemories(transcript, existingDigest, sessionContext)
            }
            if (cloudAttempt.isSuccess) return cloudAttempt.getOrThrow()
        }
        return localOutcome
    }
}
