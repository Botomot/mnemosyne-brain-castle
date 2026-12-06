package com.braincastle.launcher.data.entity

import androidx.room.Embedded
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

data class MemoryLocationEmbedded(
    val roomId: String,
    val areaId: String,
    val areaLabel: String,
    val shelfId: String,
    val shelfLabel: String,
    val objectType: String,
    val placementIndex: Int,
    val customMoved: Boolean = false
)

@Entity(
    tableName = "memories",
    indices = [Index("room"), Index("fingerprint"), Index("updatedAt")]
)
data class MemoryEntity(
    @PrimaryKey val id: String,
    val title: String,
    val content: String,
    val room: String,
    val category: String,
    val subject: String? = null,
    val project: String? = null,
    val tagsJson: String = "[]",
    val captureDate: String,
    val sourceSessionId: String? = null,
    val sourceJobId: String? = null,
    val confidence: Double,
    val evidence: String,
    val epistemicStatus: String,
    val confirmationStatus: String,
    val actualEvent: String? = null,
    val aiInterpretation: String? = null,
    val ideaStatus: String? = null,
    val reviewReason: String? = null,
    val possibleDuplicateOfId: String? = null,
    val fingerprint: String,
    @Embedded(prefix = "loc_") val location: MemoryLocationEmbedded? = null,
    val isFavorite: Boolean = false,
    val isArchived: Boolean = false,
    val version: Int = 1,
    val createdAt: String,
    val updatedAt: String
)

@Entity(
    tableName = "relationships",
    indices = [Index("sourceMemoryId"), Index("targetMemoryId")]
)
data class RelationshipEntity(
    @PrimaryKey val id: String,
    val sourceMemoryId: String,
    val targetMemoryId: String,
    val type: String,
    val status: String,
    val rationale: String,
    val createdAt: String,
    val updatedAt: String
)

@Entity(tableName = "audio_sessions")
data class AudioSessionEntity(
    @PrimaryKey val id: String,
    val title: String,
    val sourceType: String,
    val consentConfirmed: Boolean,
    val consentContext: String,
    val whisperBoost: Boolean,
    val createdAt: String,
    val updatedAt: String,
    val durationMs: Long,
    val totalBytes: Long,
    val status: String // recording, queued, processing, verified_complete, failed, deleted
)

@Entity(
    tableName = "audio_chunks",
    indices = [Index("sessionId")]
)
data class AudioChunkEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val chunkIndex: Int,
    val filePath: String,
    val mimeType: String,
    val sizeBytes: Long,
    val durationMs: Long,
    val startedAtEpochMs: Long = 0L,
    val endedAtEpochMs: Long = 0L,
    val createdAt: String
)

@Entity(
    tableName = "processing_jobs",
    indices = [Index("sessionId"), Index("status")]
)
data class ProcessingJobEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val status: String, // pending, transcribing, extracting, saving, verifying, completed, failed
    val attempts: Int = 0,
    val maxAttempts: Int = 5,
    val lastError: String? = null,
    val transcript: String? = null,
    val summary: String? = null,
    val extractedMemoryIdsJson: String = "[]",
    val verifiedSaved: Boolean = false,
    val tempAudioDeleted: Boolean = false,
    val createdAt: String,
    val updatedAt: String
)

@Entity(
    tableName = "daily_transcripts",
    indices = [Index("localDate"), Index("sessionId")]
)
data class DailyTranscriptEntity(
    @PrimaryKey val id: String,
    val sessionId: String,
    val sessionTitle: String,
    val localDate: String,
    val dateFolderName: String,
    val hourFolderName: String,
    val startedAtEpochMs: Long,
    val endedAtEpochMs: Long,
    val speakerLabel: String,
    val language: String? = null,
    val text: String,
    val archiveStatus: String,
    val archiveFilePath: String,
    val archiveError: String? = null,
    val createdAt: String,
    val updatedAt: String
)

@Entity(
    tableName = "transcript_write_queue",
    indices = [Index("status")]
)
data class TranscriptWriteQueueEntity(
    @PrimaryKey val id: String, // localDate::hourFolderName
    val localDate: String,
    val dateFolderName: String,
    val hourFolderName: String,
    val targetRelativePath: String,
    val status: String, // pending, retry_pending, completed
    val attempts: Int = 0,
    val lastError: String? = null,
    val verifiedBytes: Int = 0,
    val createdAt: String,
    val updatedAt: String
)

