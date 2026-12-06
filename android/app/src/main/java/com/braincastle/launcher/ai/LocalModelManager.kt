package com.braincastle.launcher.ai

import android.app.ActivityManager
import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import com.braincastle.launcher.service.CastleRecordingService
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File

/**
 * Coordinates lifecycle, mutual exclusion, and RAM safety for local whisper.cpp and
 * llama.cpp models on mid-range (6 GB RAM) Android hardware.
 *
 * Invariant: Speech and LLM native weights are never loaded simultaneously, and
 * heavy local inference pauses whenever active recording needs priority or OS RAM drops.
 */
class LocalModelManager(private val context: Context) : ComponentCallbacks2 {

    enum class ActiveSlot { NONE, SPEECH, LLM, SPEAKER_ID }

    private val mutex = Mutex()
    @Volatile
    private var activeSlot: ActiveSlot = ActiveSlot.NONE

    private val modelsDir: File
        get() = File(context.filesDir, "local_models").apply { mkdirs() }

    fun getSpeechModelFile(fileName: String = "ggml-small-q5_1.bin"): File =
        File(modelsDir, fileName)

    fun getLlmModelFile(fileName: String = "Qwen2.5-1.5B-Instruct-Q4_K_M.gguf"): File =
        File(modelsDir, fileName)

    fun isSpeechModelDownloaded(fileName: String = "ggml-small-q5_1.bin"): Boolean =
        getSpeechModelFile(fileName).let { it.exists() && it.length() > 10_000_000L }

    fun isLlmModelDownloaded(fileName: String = "Qwen2.5-1.5B-Instruct-Q4_K_M.gguf"): Boolean =
        getLlmModelFile(fileName).let { it.exists() && it.length() > 50_000_000L }

    fun isSafeToRunHeavyInference(intensity: String = "balanced"): Boolean {
        if (CastleRecordingService.isRunning && intensity != "maximum_local") {
            return false
        }
        val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager ?: return true
        val info = ActivityManager.MemoryInfo()
        am.getMemoryInfo(info)
        if (info.lowMemory) return false
        val availMb = info.availMem / (1024L * 1024L)
        return availMb >= 900L
    }

    suspend fun acquireSpeechSlot(
        onUnloadSpeech: () -> Unit,
        onUnloadLlm: () -> Unit,
        intensity: String = "balanced"
    ) = mutex.withLock {
        if (!isSafeToRunHeavyInference(intensity)) {
            throw IllegalStateException("Paused local speech inference: recording active or low available RAM.")
        }
        if (activeSlot == ActiveSlot.LLM) {
            onUnloadLlm()
        } else if (activeSlot == ActiveSlot.SPEAKER_ID) {
            SpeakerIdentityEngine.unloadEmbeddingExtractorNative()
        }
        activeSlot = ActiveSlot.SPEECH
    }

    suspend fun acquireSpeakerIdSlot(
        onUnloadSpeech: () -> Unit,
        onUnloadLlm: () -> Unit,
        intensity: String = "balanced"
    ) = mutex.withLock {
        if (!isSafeToRunHeavyInference(intensity)) {
            throw IllegalStateException("Paused speaker identification: recording active or low available RAM.")
        }
        if (activeSlot == ActiveSlot.SPEECH) {
            onUnloadSpeech()
        } else if (activeSlot == ActiveSlot.LLM) {
            onUnloadLlm()
        }
        activeSlot = ActiveSlot.SPEAKER_ID
    }

    suspend fun acquireLlmSlot(
        onUnloadSpeech: () -> Unit,
        onUnloadLlm: () -> Unit,
        intensity: String = "balanced"
    ) = mutex.withLock {
        if (!isSafeToRunHeavyInference(intensity)) {
            throw IllegalStateException("Paused local LLM inference: recording active or low available RAM.")
        }
        if (activeSlot == ActiveSlot.SPEECH) {
            onUnloadSpeech()
        } else if (activeSlot == ActiveSlot.SPEAKER_ID) {
            SpeakerIdentityEngine.unloadEmbeddingExtractorNative()
        }
        activeSlot = ActiveSlot.LLM
    }

    suspend fun releaseAll(onUnloadSpeech: () -> Unit, onUnloadLlm: () -> Unit) = mutex.withLock {
        onUnloadSpeech()
        onUnloadLlm()
        SpeakerIdentityEngine.unloadEmbeddingExtractorNative()
        activeSlot = ActiveSlot.NONE
    }

    override fun onTrimMemory(level: Int) {
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_LOW) {
            LocalSpeechEngine.unloadNativeContext()
            LocalLlmEngine.unloadNativeContext()
            activeSlot = ActiveSlot.NONE
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) = Unit

    @Deprecated("Deprecated in API 34")
    override fun onLowMemory() {
        LocalSpeechEngine.unloadNativeContext()
        LocalLlmEngine.unloadNativeContext()
        activeSlot = ActiveSlot.NONE
    }
}
