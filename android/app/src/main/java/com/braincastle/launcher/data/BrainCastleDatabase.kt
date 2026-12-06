package com.braincastle.launcher.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import com.braincastle.launcher.data.entity.AudioChunkEntity
import com.braincastle.launcher.data.entity.AudioSessionEntity
import com.braincastle.launcher.data.entity.DailyTranscriptEntity
import com.braincastle.launcher.data.entity.MemoryEntity
import com.braincastle.launcher.data.entity.ProcessingJobEntity
import com.braincastle.launcher.data.entity.RelationshipEntity
import com.braincastle.launcher.data.entity.TranscriptWriteQueueEntity

@Dao
interface BrainCastleDao {

    @Query("SELECT * FROM memories WHERE isArchived = 0 ORDER BY updatedAt DESC")
    suspend fun getActiveMemories(): List<MemoryEntity>

    @Query("SELECT * FROM memories WHERE id = :id LIMIT 1")
    suspend fun getMemoryById(id: String): MemoryEntity?

    @Query("SELECT COUNT(*) FROM memories WHERE room = :room AND isArchived = 0")
    suspend fun countActiveInRoom(room: String): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertMemories(items: List<MemoryEntity>)

    @Query("SELECT * FROM memories WHERE id IN (:ids)")
    suspend fun getMemoriesByIds(ids: List<String>): List<MemoryEntity>

    @Query(
        "SELECT * FROM memories WHERE isArchived = 0 AND (" +
            "title LIKE '%' || :q || '%' OR content LIKE '%' || :q || '%' OR tagsJson LIKE '%' || :q || '%'" +
            ") ORDER BY updatedAt DESC LIMIT 50"
    )
    suspend fun searchMemories(q: String): List<MemoryEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertRelationships(items: List<RelationshipEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertSession(session: AudioSessionEntity)

    @Query("SELECT * FROM audio_sessions WHERE id = :sessionId LIMIT 1")
    suspend fun getSession(sessionId: String): AudioSessionEntity?

    @Query("SELECT * FROM audio_sessions WHERE status IN ('recording', 'queued') ORDER BY createdAt DESC")
    suspend fun getPendingOrActiveSessions(): List<AudioSessionEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertChunk(chunk: AudioChunkEntity)

    @Query("SELECT * FROM audio_chunks WHERE sessionId = :sessionId ORDER BY chunkIndex ASC")
    suspend fun getChunksForSession(sessionId: String): List<AudioChunkEntity>

    @Query("DELETE FROM audio_chunks WHERE sessionId = :sessionId")
    suspend fun deleteChunksForSession(sessionId: String)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertJob(job: ProcessingJobEntity)

    @Query("SELECT * FROM processing_jobs WHERE status IN ('pending', 'failed') AND attempts < maxAttempts ORDER BY createdAt ASC")
    suspend fun getRetryableJobs(): List<ProcessingJobEntity>

    @Query("SELECT COUNT(*) FROM processing_jobs WHERE status != 'completed'")
    suspend fun countIncompleteJobs(): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertDailyTranscripts(items: List<DailyTranscriptEntity>)

    @Query("SELECT * FROM daily_transcripts ORDER BY startedAtEpochMs ASC")
    suspend fun getAllDailyTranscripts(): List<DailyTranscriptEntity>

    @Query("SELECT * FROM daily_transcripts WHERE localDate = :localDate AND hourFolderName = :hourFolderName ORDER BY startedAtEpochMs ASC")
    suspend fun getTranscriptsForHour(localDate: String, hourFolderName: String): List<DailyTranscriptEntity>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertTranscriptQueueItems(items: List<TranscriptWriteQueueEntity>)

    @Query("SELECT * FROM transcript_write_queue WHERE status != 'completed' ORDER BY localDate ASC, hourFolderName ASC")
    suspend fun getPendingTranscriptQueueItems(): List<TranscriptWriteQueueEntity>
}

@Database(
    entities = [
        MemoryEntity::class,
        RelationshipEntity::class,
        AudioSessionEntity::class,
        AudioChunkEntity::class,
        ProcessingJobEntity::class,
        DailyTranscriptEntity::class,
        TranscriptWriteQueueEntity::class
    ],
    version = 2,
    exportSchema = false
)
abstract class BrainCastleDatabase : RoomDatabase() {
    abstract fun dao(): BrainCastleDao

    companion object {
        @Volatile
        private var INSTANCE: BrainCastleDatabase? = null

        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    "ALTER TABLE audio_chunks ADD COLUMN startedAtEpochMs INTEGER NOT NULL DEFAULT 0"
                )
                db.execSQL(
                    "ALTER TABLE audio_chunks ADD COLUMN endedAtEpochMs INTEGER NOT NULL DEFAULT 0"
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS daily_transcripts (
                        id TEXT NOT NULL PRIMARY KEY,
                        sessionId TEXT NOT NULL,
                        sessionTitle TEXT NOT NULL,
                        localDate TEXT NOT NULL,
                        dateFolderName TEXT NOT NULL,
                        hourFolderName TEXT NOT NULL,
                        startedAtEpochMs INTEGER NOT NULL,
                        endedAtEpochMs INTEGER NOT NULL,
                        speakerLabel TEXT NOT NULL,
                        language TEXT,
                        text TEXT NOT NULL,
                        archiveStatus TEXT NOT NULL,
                        archiveFilePath TEXT NOT NULL,
                        archiveError TEXT,
                        createdAt TEXT NOT NULL,
                        updatedAt TEXT NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS index_daily_transcripts_localDate ON daily_transcripts(localDate)"
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS index_daily_transcripts_sessionId ON daily_transcripts(sessionId)"
                )
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS transcript_write_queue (
                        id TEXT NOT NULL PRIMARY KEY,
                        localDate TEXT NOT NULL,
                        dateFolderName TEXT NOT NULL,
                        hourFolderName TEXT NOT NULL,
                        targetRelativePath TEXT NOT NULL,
                        status TEXT NOT NULL,
                        attempts INTEGER NOT NULL,
                        lastError TEXT,
                        verifiedBytes INTEGER NOT NULL,
                        createdAt TEXT NOT NULL,
                        updatedAt TEXT NOT NULL
                    )
                    """.trimIndent()
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS index_transcript_write_queue_status ON transcript_write_queue(status)"
                )
            }
        }

        fun getInstance(context: Context): BrainCastleDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    BrainCastleDatabase::class.java,
                    "brain_castle_native.db"
                )
                    .addMigrations(MIGRATION_1_2)
                    // Write-Ahead Logging ensures multi-process safety between :recording service and UI
                    .setJournalMode(JournalMode.WRITE_AHEAD_LOGGING)
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
