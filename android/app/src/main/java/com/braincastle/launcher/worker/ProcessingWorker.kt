package com.braincastle.launcher.worker

import android.content.Context
import android.util.Base64
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.braincastle.launcher.ai.IntelligentProcessingRouter
import com.braincastle.launcher.archive.HourlyTranscriptArchiveManager
import com.braincastle.launcher.data.BrainCastleDatabase
import com.braincastle.launcher.data.entity.MemoryEntity
import com.braincastle.launcher.data.entity.MemoryLocationEmbedded
import org.json.JSONArray
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import java.util.concurrent.TimeUnit

class ProcessingWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    private val router = IntelligentProcessingRouter(appContext)

    companion object {
        private const val UNIQUE_WORK_NAME = "brain_castle_pending_queue"

        fun enqueue(context: Context, requireNetwork: Boolean = false) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(
                    if (requireNetwork) NetworkType.CONNECTED else NetworkType.NOT_REQUIRED
                )
                .build()

            val request = OneTimeWorkRequestBuilder<ProcessingWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build()

            WorkManager.getInstance(context.applicationContext)
                .enqueueUniqueWork(
                    UNIQUE_WORK_NAME,
                    ExistingWorkPolicy.KEEP,
                    request
                )
        }
    }

    override suspend fun doWork(): Result {
        val db = BrainCastleDatabase.getInstance(applicationContext)
        val dao = db.dao()

        // Recover interrupted jobs from previous runs safely without losing audio
        val jobs = dao.getRetryableJobs()
        if (jobs.isEmpty()) return Result.success()

        var anyTransientFailure = false

        for (job in jobs) {
            val session = dao.getSession(job.sessionId) ?: continue
            val now = Instant.now().toString()
            dao.upsertJob(job.copy(attempts = job.attempts + 1, status = "transcribing", updatedAt = now))

            try {
                var transcript = job.transcript?.takeIf { it.isNotBlank() } ?: ""
                if (transcript.isBlank()) {
                    val chunks = dao.getChunksForSession(session.id)
                    if (chunks.isEmpty()) {
                        throw IllegalStateException("No audio chunks available for session ${session.id}")
                    }
                    val sessionBaseMs = runCatching { Instant.parse(session.createdAt).toEpochMilli() }
                        .getOrElse { System.currentTimeMillis() }
                    val parts = mutableListOf<String>()
                    for (chunk in chunks) {
                        val file = File(chunk.filePath)
                        if (!file.exists()) continue
                        val b64 = Base64.encodeToString(file.readBytes(), Base64.NO_WRAP)
                        val text = router.transcribeChunk(
                            file = file,
                            base64FallbackAudio = b64,
                            mimeType = chunk.mimeType,
                            whisperBoost = session.whisperBoost,
                            allowGeminiFallback = true
                        )
                        if (text.isNotBlank() && text != "[inaudible]") {
                            parts.add(text)
                            val chunkStartMs = if (chunk.startedAtEpochMs > 0L) {
                                chunk.startedAtEpochMs
                            } else {
                                sessionBaseMs + (chunk.chunkIndex * chunk.durationMs)
                            }
                            val chunkEndMs = if (chunk.endedAtEpochMs > chunkStartMs) {
                                chunk.endedAtEpochMs
                            } else {
                                chunkStartMs + chunk.durationMs.coerceAtLeast(1_000L)
                            }
                            val splitEntries = HourlyTranscriptArchiveManager.splitAcrossHours(
                                baseId = "tr_native_${session.id}_${chunk.chunkIndex}",
                                sessionId = session.id,
                                sessionTitle = session.title,
                                startEpochMs = chunkStartMs,
                                endEpochMs = chunkEndMs,
                                text = text,
                                speakerLabel = "Speaker",
                                language = null
                            )
                            HourlyTranscriptArchiveManager.recordAndQueueEntries(
                                applicationContext,
                                splitEntries
                            )
                        }
                    }
                    runCatching {
                        HourlyTranscriptArchiveManager.flushPendingRoomWrites(applicationContext)
                    }
                    transcript = parts.joinToString(" ").trim()
                    if (transcript.isBlank()) {
                        throw IllegalStateException("No intelligible speech transcribed; keeping source audio.")
                    }
                }

                dao.upsertJob(job.copy(status = "extracting", transcript = transcript, updatedAt = Instant.now().toString()))
                val existing = dao.getActiveMemories()
                val existingFingerprints = existing.map { it.fingerprint }.toSet()
                val digest = existing.map { Triple(it.id, it.title, it.room) }

                val extracted = router.extractMemories(
                    transcript = transcript,
                    existingDigest = digest,
                    sessionContext = session.consentContext,
                    allowGeminiFallback = true
                )

                val captureDate = LocalDate.now().toString()
                val saveNow = Instant.now().toString()
                val roomCounters = mutableMapOf<String, Int>()
                val entities = extracted.memories.map { c ->
                    val normalizedTitle = c.title.lowercase().replace(Regex("[^a-z0-9\\s]"), "").trim().replace(Regex("\\s+"), "-")
                    val fp = "${c.room}:$normalizedTitle"
                    val isDup = existingFingerprints.contains(fp)
                    val targetRoom = if (isDup) "unsorted_hall" else c.room
                    val needsReview = targetRoom == "unsorted_hall" || targetRoom == "identity_chamber" || c.epistemicStatus == "uncertain_interpretation" || isDup
                    val idx = roomCounters.getOrDefault(targetRoom, dao.countActiveInRoom(targetRoom))
                    roomCounters[targetRoom] = idx + 1

                    MemoryEntity(
                        id = "mem_${UUID.randomUUID()}",
                        title = c.title.take(140),
                        content = c.content,
                        room = targetRoom,
                        category = c.category,
                        subject = c.subject,
                        tagsJson = JSONArray(c.tags).toString(),
                        captureDate = captureDate,
                        sourceSessionId = session.id,
                        sourceJobId = job.id,
                        confidence = c.confidence.coerceIn(0.0, 1.0),
                        evidence = c.evidence,
                        epistemicStatus = c.epistemicStatus,
                        confirmationStatus = if (needsReview) "pending" else "approved",
                        actualEvent = c.actualEvent,
                        aiInterpretation = c.aiInterpretation,
                        ideaStatus = c.ideaStatus,
                        reviewReason = c.reviewReason ?: if (isDup) "Possible duplicate detected during offline sync." else null,
                        fingerprint = fp,
                        location = MemoryLocationEmbedded(
                            roomId = targetRoom,
                            areaId = "${targetRoom}_bay_0",
                            areaLabel = c.subject ?: "General Bay",
                            shelfId = "shelf_${idx / 6}",
                            shelfLabel = "Shelf ${idx / 6 + 1}",
                            objectType = when (targetRoom) {
                                "knowledge_library" -> "book"
                                "idea_workshop" -> "blueprint"
                                "experience_archive" -> "journal"
                                "identity_chamber" -> "artifact"
                                else -> "review_folio"
                            },
                            placementIndex = idx
                        ),
                        createdAt = saveNow,
                        updatedAt = saveNow
                    )
                }

                dao.upsertJob(job.copy(status = "saving", updatedAt = saveNow))
                dao.upsertMemories(entities)

                // CRITICAL INVARIANT: Verify saved records by reading back before deleting temporary audio
                val savedIds = entities.map { it.id }
                val readBack = if (savedIds.isEmpty()) emptyList() else dao.getMemoriesByIds(savedIds)
                val verified = readBack.size == savedIds.size && readBack.all { it.title.isNotBlank() }

                if (!verified) {
                    throw IllegalStateException("Read-back verification failed. Temporary audio preserved.")
                }

                // Safe to delete temp audio files and chunk metadata
                val chunks = dao.getChunksForSession(session.id)
                chunks.forEach { chunk ->
                    runCatching { File(chunk.filePath).delete() }
                }
                dao.deleteChunksForSession(session.id)
                dao.upsertSession(
                    session.copy(status = "deleted", totalBytes = 0L, updatedAt = Instant.now().toString())
                )
                dao.upsertJob(
                    job.copy(
                        status = "completed",
                        transcript = transcript,
                        summary = extracted.summary,
                        extractedMemoryIdsJson = JSONArray(savedIds).toString(),
                        verifiedSaved = true,
                        tempAudioDeleted = true,
                        updatedAt = Instant.now().toString()
                    )
                )
            } catch (e: Exception) {
                anyTransientFailure = true
                dao.upsertJob(
                    job.copy(
                        status = "failed",
                        lastError = e.message ?: "Processing error",
                        verifiedSaved = false,
                        tempAudioDeleted = false,
                        updatedAt = Instant.now().toString()
                    )
                )
            }
        }

        return if (anyTransientFailure) Result.retry() else Result.success()
    }
}
