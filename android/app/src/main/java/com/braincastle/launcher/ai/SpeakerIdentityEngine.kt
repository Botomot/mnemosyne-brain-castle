package com.braincastle.launcher.ai

import android.content.Context
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlin.math.sqrt

/**
 * Local-first speaker diarization and voiceprint identification engine targeting
 * Realme Narzo 20 Pro (6 GB RAM, Android 12).
 *
 * Design decisions:
 * - Whisper (whisper.cpp) handles transcription only; speaker identity uses
 *   `sherpa-onnx` SpeakerEmbeddingExtractor (e.g., 3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx
 *   or wespeaker_en_voxceleb_resnet34_LM.onnx, ~6-22 MB quantized ONNX).
 * - Mutual exclusion via [LocalModelManager]: speaker embedding weights never sit in RAM
 *   simultaneously alongside Whisper or Qwen GGUF models.
 * - All speaker vectors & 5-second sample clips are encrypted locally via Android Keystore
 *   AES-256-GCM before persisting inside `filesDir/biometric_vault/`. Raw voice biometrics are
 *   never uploaded to Firestore, Google Drive, or Gemini.
 */
object SpeakerIdentityEngine {

    const val MODEL_FILENAME = "3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx"
    const val CONFIRMED_THRESHOLD = 0.88f
    const val PROBABLE_THRESHOLD = 0.79f
    const val MARGIN_AMBIGUITY_MIN = 0.04f
    private const val KEY_ALIAS = "brain_castle_voice_aes_key_v1"

    enum class MatchStatus {
        CONFIRMED_PRIMARY,
        CONFIRMED,
        PROBABLE_MATCH,
        UNKNOWN,
        UNCERTAIN_OVERLAPPING
    }

    data class StoredSpeakerProfile(
        val id: String,
        val displayName: String,
        val isPrimaryUser: Boolean,
        val consentGranted: Boolean,
        val embedding: FloatArray,
        val sampleCount: Int,
        val firstEncounteredAt: String,
        val sampleSnippetWords: String
    )

    data class SpeakerMatchOutcome(
        val speakerId: String?,
        val displayName: String,
        val matchStatus: MatchStatus,
        val similarityScore: Float,
        val needsConfirmation: Boolean
    )

    /**
     * JNI / sherpa-onnx hook implemented in C++ or sherpa-onnx AAR when compiling in Android Studio.
     */
    @JvmStatic
    external fun extractOnnxEmbeddingNative(
        modelPath: String,
        pcmFloat16k: FloatArray,
        sampleCount: Int
    ): FloatArray?

    @JvmStatic
    external fun unloadEmbeddingExtractorNative()

    private fun getOrCreateKeystoreSecretKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        val existing = ks.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey

        val keyGen = KeyGenerator.getInstance("AES", "AndroidKeyStore")
        val spec = android.security.keystore.KeyGenParameterSpec.Builder(
            KEY_ALIAS,
            android.security.keystore.KeyProperties.PURPOSE_ENCRYPT or
                android.security.keystore.KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(android.security.keystore.KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(android.security.keystore.KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGen.init(spec)
        return keyGen.generateKey()
    }

    fun encryptBytesWithKeystore(plain: ByteArray): JSONObject {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKeystoreSecretKey())
        val cipherBytes = cipher.doFinal(plain)
        return JSONObject()
            .put("iv", Base64.encodeToString(cipher.iv, Base64.NO_WRAP))
            .put("cipher", Base64.encodeToString(cipherBytes, Base64.NO_WRAP))
    }

    fun decryptBytesWithKeystore(obj: JSONObject): ByteArray {
        val iv = Base64.decode(obj.getString("iv"), Base64.NO_WRAP)
        val encrypted = Base64.decode(obj.getString("cipher"), Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKeystoreSecretKey(), GCMParameterSpec(128, iv))
        return cipher.doFinal(encrypted)
    }

    fun encodeFloatArray(arr: FloatArray): ByteArray {
        val buf = ByteBuffer.allocate(arr.size * 4).order(ByteOrder.LITTLE_ENDIAN)
        for (v in arr) buf.putFloat(v)
        return buf.array()
    }

    fun cosineSimilarity(a: FloatArray, b: FloatArray): Float {
        if (a.isEmpty() || a.size != b.size) return 0f
        var dot = 0.0
        var na = 0.0
        var nb = 0.0
        for (i in a.indices) {
            dot += a[i] * b[i]
            na += a[i] * a[i]
            nb += b[i] * b[i]
        }
        val denom = sqrt(na) * sqrt(nb)
        return if (denom < 1e-8) 0f else (dot / denom).toFloat()
    }

    fun matchClusterAgainstProfiles(
        embedding: FloatArray,
        voicedDurationSec: Float,
        snrDb: Float,
        enrolledProfiles: List<StoredSpeakerProfile>,
        nextUnknownNumber: Int
    ): SpeakerMatchOutcome {
        if (voicedDurationSec < 1.8f || snrDb < 6.5f || embedding.isEmpty()) {
            return SpeakerMatchOutcome(
                speakerId = null,
                displayName = "Uncertain Speaker",
                matchStatus = MatchStatus.UNCERTAIN_OVERLAPPING,
                similarityScore = 0f,
                needsConfirmation = true
            )
        }

        val scored = enrolledProfiles
            .filter { it.consentGranted && it.embedding.size == embedding.size }
            .map { it to cosineSimilarity(embedding, it.embedding) }
            .sortedByDescending { it.second }

        val best = scored.firstOrNull()
        val second = scored.getOrNull(1)
        val margin = if (best != null && second != null) best.second - second.second else 1.0f

        if (best != null && best.second >= CONFIRMED_THRESHOLD && margin >= MARGIN_AMBIGUITY_MIN) {
            return SpeakerMatchOutcome(
                speakerId = best.first.id,
                displayName = best.first.displayName,
                matchStatus = if (best.first.isPrimaryUser) {
                    MatchStatus.CONFIRMED_PRIMARY
                } else {
                    MatchStatus.CONFIRMED
                },
                similarityScore = best.second,
                needsConfirmation = false
            )
        }

        if (best != null && best.second >= PROBABLE_THRESHOLD) {
            return SpeakerMatchOutcome(
                speakerId = best.first.id,
                displayName = "Probably ${best.first.displayName}?",
                matchStatus = MatchStatus.PROBABLE_MATCH,
                similarityScore = best.second,
                needsConfirmation = true
            )
        }

        val unknownLabel = "Speaker ${nextUnknownNumber.toString().padStart(3, '0')}"
        return SpeakerMatchOutcome(
            speakerId = "speaker_${nextUnknownNumber.toString().padStart(3, '0')}",
            displayName = unknownLabel,
            matchStatus = MatchStatus.UNKNOWN,
            similarityScore = best?.second ?: 0f,
            needsConfirmation = false
        )
    }

    fun wipeBiometricVault(context: Context) {
        val vaultDir = File(context.filesDir, "biometric_vault")
        vaultDir.deleteRecursively()
        runCatching {
            val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            if (ks.containsAlias(KEY_ALIAS)) ks.deleteEntry(KEY_ALIAS)
        }
    }
}
