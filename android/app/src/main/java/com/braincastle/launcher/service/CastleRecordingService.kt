package com.braincastle.launcher.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.StatFs
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.braincastle.launcher.MainCastleActivity
import com.braincastle.launcher.R
import com.braincastle.launcher.archive.HourlyTranscriptArchiveManager
import com.braincastle.launcher.data.BrainCastleDatabase
import com.braincastle.launcher.data.entity.AudioChunkEntity
import com.braincastle.launcher.data.entity.AudioSessionEntity
import com.braincastle.launcher.data.entity.ProcessingJobEntity
import com.braincastle.launcher.worker.ProcessingWorker
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.File
import java.time.Instant
import java.util.UUID

/**
 * Independent Foreground Audio Recording Service running in `:recording` process.
 * Completely decoupled from the 3D Launcher UI lifecycle so crashes, rotations,
 * screen-off states, or Activity recreations do NOT interrupt active audio capture.
 */
class CastleRecordingService : Service() {

    companion object {
        const val ACTION_START = "com.braincastle.launcher.action.START_RECORDING"
        const val ACTION_PAUSE = "com.braincastle.launcher.action.PAUSE_RECORDING"
        const val ACTION_RESUME = "com.braincastle.launcher.action.RESUME_RECORDING"
        const val ACTION_STOP = "com.braincastle.launcher.action.STOP_RECORDING"
        const val ACTION_STATE_BROADCAST = "com.braincastle.launcher.RECORDING_STATE"

        const val EXTRA_TITLE = "extra_title"
        const val EXTRA_CONSENT_CONTEXT = "extra_consent_context"
        const val EXTRA_WHISPER_BOOST = "extra_whisper_boost"

        const val CHANNEL_ID = "brain_castle_recording_channel"
        const val NOTIFICATION_ID = 4101
        private const val CHUNK_ROTATE_MS = 30_000L
        private const val MIN_FREE_STORAGE_BYTES = 120L * 1024L * 1024L // 120 MB safety floor

        @Volatile
        var isRunning: Boolean = false
            private set

        @Volatile
        var isPaused: Boolean = false
            private set

        @Volatile
        var activeSessionId: String? = null
            private set

        @Volatile
        var chunkCount: Int = 0
            private set

        @Volatile
        var startTimeMs: Long = 0L
            private set
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var chunkLoopJob: Job? = null
    private var mediaRecorder: MediaRecorder? = null
    private var currentChunkFile: File? = null
    private var currentChunkStartMs: Long = 0L
    private var activeHourKey: String = ""
    private var wakeLock: PowerManager.WakeLock? = null
    private var whisperBoost: Boolean = false
    private var totalBytesWritten: Long = 0L

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        ensureNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                if (!isRunning) {
                    val title = intent.getStringExtra(EXTRA_TITLE).orEmpty()
                        .ifBlank { "Voice Capture ${Instant.now()}" }
                    val consent = intent.getStringExtra(EXTRA_CONSENT_CONTEXT)
                        ?: "Consented solo capture"
                    whisperBoost = intent.getBooleanExtra(EXTRA_WHISPER_BOOST, false)
                    startConsentedCapture(title, consent)
                }
            }
            ACTION_PAUSE -> pauseCapture()
            ACTION_RESUME -> resumeCapture()
            ACTION_STOP -> stopAndQueueCapture()
        }
        return START_NOT_STICKY
    }

    private fun startConsentedCapture(title: String, consentContext: String) {
        if (!hasSafeFreeStorage()) {
            broadcastState(errorNotice = "Low device storage. Recording blocked to protect OS stability.")
            stopSelf()
            return
        }

        val notification = buildNotification(paused = false, elapsedSec = 0)
        ServiceCompat.startForeground(
            this,
            NOTIFICATION_ID,
            notification,
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            } else {
                0
            }
        )

        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        wakeLock = pm.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "BrainCastle::RecordingWakeLock"
        ).apply {
            acquire(12 * 60 * 60 * 1000L) // Safety 12-hour multi-hour capture cap
        }

        val sessionId = "sess_${UUID.randomUUID()}"
        activeSessionId = sessionId
        isRunning = true
        isPaused = false
        chunkCount = 0
        totalBytesWritten = 0L
        startTimeMs = System.currentTimeMillis()
        activeHourKey = HourlyTranscriptArchiveManager.getLocalFolderMetadata(startTimeMs).hourKey

        val nowIso = Instant.now().toString()
        scope.launch {
            val db = BrainCastleDatabase.getInstance(applicationContext)
            db.dao().upsertSession(
                AudioSessionEntity(
                    id = sessionId,
                    title = title,
                    sourceType = "mic_session",
                    consentConfirmed = true,
                    consentContext = consentContext,
                    whisperBoost = whisperBoost,
                    createdAt = nowIso,
                    updatedAt = nowIso,
                    durationMs = 0L,
                    totalBytes = 0L,
                    status = "recording"
                )
            )
        }

        beginChunkRecording(sessionId)
        startChunkRotationTicker(sessionId)
        broadcastState()
    }

    private fun beginChunkRecording(sessionId: String) {
        val dir = File(filesDir, "audio_temp/$sessionId").apply { mkdirs() }
        val nowMs = System.currentTimeMillis()
        currentChunkStartMs = nowMs
        val file = File(dir, "chunk_${chunkCount}_${nowMs}.m4a")
        currentChunkFile = file

        val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(this)
        } else {
            @Suppress("DEPRECATION")
            MediaRecorder()
        }

        recorder.apply {
            // Use UNPROCESSED / VOICE_RECOGNITION when Whisper Boost is enabled so hardware AGC/noise-gate stays open
            setAudioSource(
                if (whisperBoost) MediaRecorder.AudioSource.UNPROCESSED
                else MediaRecorder.AudioSource.VOICE_RECOGNITION
            )
            setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
            setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
            setAudioSamplingRate(44_100)
            setAudioEncodingBitRate(64_000)
            setOutputFile(file.absolutePath)
            prepare()
            start()
        }
        mediaRecorder = recorder
    }

    private fun startChunkRotationTicker(sessionId: String) {
        chunkLoopJob?.cancel()
        chunkLoopJob = scope.launch {
            var ticks = 0L
            while (isActive && isRunning) {
                delay(1_000L)
                if (!isPaused) {
                    ticks += 1
                    val nowMeta = HourlyTranscriptArchiveManager.getLocalFolderMetadata(System.currentTimeMillis())
                    if (activeHourKey.isNotBlank() && nowMeta.hourKey != activeHourKey) {
                        activeHourKey = nowMeta.hourKey
                        // Flush any completed hourly transcript files safely in the background without stopping recording
                        scope.launch {
                            runCatching {
                                HourlyTranscriptArchiveManager.flushPendingRoomWrites(applicationContext)
                            }
                        }
                    }
                    if (ticks % (CHUNK_ROTATE_MS / 1_000L) == 0L) {
                        if (!hasSafeFreeStorage()) {
                            stopAndQueueCapture()
                            break
                        }
                        rotateChunk(sessionId)
                    }
                    val elapsedSec = (System.currentTimeMillis() - startTimeMs) / 1000L
                    val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    nm.notify(NOTIFICATION_ID, buildNotification(isPaused, elapsedSec))
                    broadcastState()
                }
            }
        }
    }

    private suspend fun rotateChunk(sessionId: String) {
        finalizeCurrentChunk(sessionId)
        if (isRunning && !isPaused) {
            beginChunkRecording(sessionId)
        }
    }

    private suspend fun finalizeCurrentChunk(sessionId: String) {
        val recorder = mediaRecorder ?: return
        mediaRecorder = null
        val chunkEndMs = System.currentTimeMillis()
        val chunkStartMs = if (currentChunkStartMs > 0L) currentChunkStartMs else (chunkEndMs - CHUNK_ROTATE_MS)
        runCatching {
            recorder.stop()
        }
        recorder.release()

        val file = currentChunkFile ?: return
        currentChunkFile = null
        if (file.exists() && file.length() > 0L) {
            val idx = chunkCount++
            val size = file.length()
            totalBytesWritten += size
            val chunk = AudioChunkEntity(
                id = "chunk_${UUID.randomUUID()}",
                sessionId = sessionId,
                chunkIndex = idx,
                filePath = file.absolutePath,
                mimeType = "audio/mp4",
                sizeBytes = size,
                durationMs = (chunkEndMs - chunkStartMs).coerceAtLeast(1_000L),
                startedAtEpochMs = chunkStartMs,
                endedAtEpochMs = chunkEndMs,
                createdAt = Instant.now().toString()
            )
            val db = BrainCastleDatabase.getInstance(applicationContext)
            db.dao().insertChunk(chunk)
        }
    }

    private fun pauseCapture() {
        if (!isRunning || isPaused) return
        runCatching {
            mediaRecorder?.pause()
            isPaused = true
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(
                NOTIFICATION_ID,
                buildNotification(true, (System.currentTimeMillis() - startTimeMs) / 1000L)
            )
            broadcastState()
        }
    }

    private fun resumeCapture() {
        if (!isRunning || !isPaused) return
        runCatching {
            mediaRecorder?.resume()
            isPaused = false
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.notify(
                NOTIFICATION_ID,
                buildNotification(false, (System.currentTimeMillis() - startTimeMs) / 1000L)
            )
            broadcastState()
        }
    }

    private fun stopAndQueueCapture() {
        val sessionId = activeSessionId
        isRunning = false
        isPaused = false
        chunkLoopJob?.cancel()

        scope.launch {
            if (sessionId != null) {
                finalizeCurrentChunk(sessionId)
                val db = BrainCastleDatabase.getInstance(applicationContext)
                val existing = db.dao().getSession(sessionId)
                val now = Instant.now().toString()
                if (existing != null) {
                    db.dao().upsertSession(
                        existing.copy(
                            status = "queued",
                            durationMs = System.currentTimeMillis() - startTimeMs,
                            totalBytes = totalBytesWritten,
                            updatedAt = now
                        )
                    )
                }
                db.dao().upsertJob(
                    ProcessingJobEntity(
                        id = "job_${UUID.randomUUID()}",
                        sessionId = sessionId,
                        status = "pending",
                        createdAt = now,
                        updatedAt = now
                    )
                )
                ProcessingWorker.enqueue(applicationContext)
            }
            activeSessionId = null
            releaseWakeLock()
            broadcastState()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
        }
    }

    private fun hasSafeFreeStorage(): Boolean {
        val stat = StatFs(filesDir.absolutePath)
        return stat.availableBytes > MIN_FREE_STORAGE_BYTES
    }

    private fun releaseWakeLock() {
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        }
        wakeLock = null
    }

    private fun buildNotification(paused: Boolean, elapsedSec: Long): Notification {
        val openLauncher = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainCastleActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE
        )

        val toggleIntent = PendingIntent.getService(
            this, 1,
            Intent(this, CastleRecordingService::class.java).apply {
                action = if (paused) ACTION_RESUME else ACTION_PAUSE
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val stopIntent = PendingIntent.getService(
            this, 2,
            Intent(this, CastleRecordingService::class.java).apply {
                action = ACTION_STOP
            },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        val mins = elapsedSec / 60
        val secs = elapsedSec % 60
        val timeLabel = "%02d:%02d".format(mins, secs)

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(
                if (paused) "MNEMOSYNE Paused ($timeLabel)"
                else "MNEMOSYNE Listening ($timeLabel)"
            )
            .setContentText("Consented local capture ($chunkCount chunks saved). Tap Stop to finish.")
            .setSmallIcon(R.drawable.ic_castle_mic)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(openLauncher)
            .addAction(0, if (paused) "Resume" else "Pause", toggleIntent)
            .addAction(0, "Stop", stopIntent)
            .build()
    }

    private fun ensureNotificationChannel() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (nm.getNotificationChannel(CHANNEL_ID) == null) {
            nm.createNotificationChannel(
                NotificationChannel(
                    CHANNEL_ID,
                    getString(R.string.notification_channel_recording),
                    NotificationManager.IMPORTANCE_LOW
                )
            )
        }
    }

    private fun broadcastState(errorNotice: String? = null) {
        sendBroadcast(
            Intent(ACTION_STATE_BROADCAST).apply {
                setPackage(packageName)
                putExtra("isRunning", isRunning)
                putExtra("isPaused", isPaused)
                putExtra("sessionId", activeSessionId)
                putExtra("chunkCount", chunkCount)
                putExtra(
                    "elapsedMs",
                    if (isRunning) System.currentTimeMillis() - startTimeMs else 0L
                )
                putExtra("errorNotice", errorNotice)
            }
        )
    }

    override fun onDestroy() {
        releaseWakeLock()
        scope.cancel()
        super.onDestroy()
    }
}
