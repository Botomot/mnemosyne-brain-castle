package com.braincastle.launcher.archive

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import com.braincastle.launcher.data.BrainCastleDatabase
import com.braincastle.launcher.data.entity.DailyTranscriptEntity
import com.braincastle.launcher.data.entity.TranscriptWriteQueueEntity
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.util.Locale

data class LocalHourFolderMetadata(
    val localDate: String,
    val dateFolderName: String,
    val hourFolderName: String,
    val hourKey: String,
    val timezone: String,
    val relativePath: String
)

data class NativeArchiveWriteResult(
    val ok: Boolean,
    val verifiedBytes: Int = 0,
    val filePath: String = "",
    val error: String? = null,
    val permissionDenied: Boolean = false
)

/**
 * Manages durable, hourly-split plain-text transcript archiving on native Android
 * using Storage Access Framework (ACTION_OPEN_DOCUMENT_TREE + DocumentFile) backed
 * by Room SQLite (`daily_transcripts` and `transcript_write_queue`).
 */
object HourlyTranscriptArchiveManager {

    private const val PREFS_NAME = "brain_castle_saf_archive"
    private const val KEY_TREE_URI = "saf_tree_uri"
    private const val KEY_TREE_LABEL = "saf_tree_label"
    private const val KEY_LAST_SAVED_AT = "last_saved_at"
    private const val KEY_LAST_VERIFIED_PATH = "last_verified_path"
    private const val KEY_LAST_ERROR = "last_error"
    private const val KEY_ALLOW_RETROACTIVE_SPEAKER_RENAME = "allow_retroactive_speaker_rename"

    private val writeMutex = Mutex()
    private val dateFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd", Locale.US)
    private val timeLineFormatter = DateTimeFormatter.ofPattern("hh:mm:ss a", Locale.US)

    private fun pad2(v: Int): String = v.toString().padStart(2, '0')

    private fun formatHourSlotPart(hour24: Int): String {
        val h = ((hour24 % 24) + 24) % 24
        val period = if (h >= 12) "PM" else "AM"
        val h12 = if (h % 12 == 0) 12 else h % 12
        return "${pad2(h12)}-00 $period"
    }

    fun getLocalFolderMetadata(epochMs: Long): LocalHourFolderMetadata {
        val zone = ZoneId.systemDefault()
        val zdt = ZonedDateTime.ofInstant(Instant.ofEpochMilli(epochMs), zone)
        val localDate = zdt.format(dateFormatter)
        val dayName = zdt.dayOfWeek.getDisplayName(TextStyle.FULL, Locale.ENGLISH)
        val dateFolderName = "$localDate $dayName"
        val hour24 = zdt.hour
        val nextHour24 = (hour24 + 1) % 24
        val hourFolderName = "${formatHourSlotPart(hour24)} - ${formatHourSlotPart(nextHour24)}"
        val hourKey = "$localDate::$hourFolderName"
        val relativePath = "Brain Castle/Daily Transcripts/$dateFolderName/$hourFolderName/transcript.txt"
        return LocalHourFolderMetadata(
            localDate = localDate,
            dateFolderName = dateFolderName,
            hourFolderName = hourFolderName,
            hourKey = hourKey,
            timezone = zone.id,
            relativePath = relativePath
        )
    }

    fun nextLocalHourBoundaryMs(epochMs: Long): Long {
        val zone = ZoneId.systemDefault()
        val zdt = ZonedDateTime.ofInstant(Instant.ofEpochMilli(epochMs), zone)
        return zdt.truncatedTo(ChronoUnit.HOURS).plusHours(1).toInstant().toEpochMilli()
    }

    fun saveAuthorizedTreeUri(context: Context, uri: Uri): String {
        val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        runCatching {
            context.contentResolver.takePersistableUriPermission(uri, flags)
        }
        val doc = DocumentFile.fromTreeUri(context, uri)
        val label = doc?.name ?: uri.lastPathSegment ?: "Android SAF Folder"
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_TREE_URI, uri.toString())
            .putString(KEY_TREE_LABEL, label)
            .remove(KEY_LAST_ERROR)
            .apply()
        return label
    }

    fun getAuthorizedFolderStatus(context: Context): Pair<Boolean, String?> {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val uriStr = prefs.getString(KEY_TREE_URI, null) ?: return false to null
        val uri = runCatching { Uri.parse(uriStr) }.getOrNull() ?: return false to null
        val persisted = context.contentResolver.persistedUriPermissions.any {
            it.uri == uri && it.isWritePermission && it.isReadPermission
        }
        if (!persisted) return false to prefs.getString(KEY_TREE_LABEL, null)
        val root = DocumentFile.fromTreeUri(context, uri)
        if (root == null || !root.canWrite()) {
            return false to prefs.getString(KEY_TREE_LABEL, null)
        }
        return true to (root.name ?: prefs.getString(KEY_TREE_LABEL, "Authorized SAF Folder"))
    }

    fun setAllowRetroactiveRename(context: Context, allowed: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ALLOW_RETROACTIVE_SPEAKER_RENAME, allowed)
            .apply()
    }

    fun isAllowRetroactiveRename(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_ALLOW_RETROACTIVE_SPEAKER_RENAME, true)
    }

    private fun normalizeSpeakerNumberLabel(label: String): String {
        val trimmed = label.trim().lowercase(Locale.US)
        val match = Regex("^(speaker|person)\\s*#?\\s*0*(\\d+)$").matchEntire(trimmed)
        return if (match != null) {
            "${match.groupValues[1]}:${match.groupValues[2]}"
        } else {
            trimmed
        }
    }

    fun splitAcrossHours(
        baseId: String,
        sessionId: String,
        sessionTitle: String,
        startEpochMs: Long,
        endEpochMs: Long,
        text: String,
        speakerLabel: String,
        language: String?
    ): List<DailyTranscriptEntity> {
        val cleanText = text.trim()
        if (cleanText.isEmpty()) return emptyList()

        val safeStart = startEpochMs
        val safeEnd = maxOf(safeStart + 50L, endEpochMs)

        val slices = mutableListOf<Pair<Long, Long>>()
        var cursor = safeStart
        var guard = 0
        while (cursor < safeEnd && guard < 48) {
            guard += 1
            val boundary = nextLocalHourBoundaryMs(cursor)
            if (safeEnd <= boundary) {
                slices.add(cursor to safeEnd)
                break
            }
            slices.add(cursor to maxOf(cursor + 1L, boundary - 1L))
            cursor = boundary
        }
        if (slices.isEmpty()) {
            slices.add(safeStart to safeEnd)
        }

        val words = cleanText.split(Regex("\\s+")).filter { it.isNotEmpty() }
        val totalDuration = maxOf(1L, safeEnd - safeStart).toDouble()
        val nowIso = Instant.now().toString()
        val results = mutableListOf<DailyTranscriptEntity>()
        var wordCursor = 0

        for (i in slices.indices) {
            val (sStart, sEnd) = slices[i]
            val sliceText = when {
                slices.size == 1 -> cleanText
                i == slices.lastIndex -> words.subList(wordCursor, words.size).joinToString(" ")
                else -> {
                    val sliceDuration = maxOf(1L, sEnd - sStart + 1L).toDouble()
                    val targetWords = maxOf(1, Math.round((sliceDuration / totalDuration) * words.size).toInt())
                    val remainingSlices = slices.size - 1 - i
                    val maxEnd = maxOf(wordCursor, words.size - remainingSlices)
                    val nextCursor = minOf(maxEnd, wordCursor + targetWords)
                    val joined = words.subList(wordCursor, nextCursor).joinToString(" ")
                    wordCursor = nextCursor
                    joined
                }
            }.trim()

            if (sliceText.isEmpty()) continue
            val meta = getLocalFolderMetadata(sStart)
            val id = if (slices.size == 1) baseId else "${baseId}_p$i"
            results.add(
                DailyTranscriptEntity(
                    id = id,
                    sessionId = sessionId,
                    sessionTitle = sessionTitle,
                    localDate = meta.localDate,
                    dateFolderName = meta.dateFolderName,
                    hourFolderName = meta.hourFolderName,
                    startedAtEpochMs = sStart,
                    endedAtEpochMs = sEnd,
                    speakerLabel = speakerLabel,
                    language = language,
                    text = sliceText,
                    archiveStatus = "pending_file_write",
                    archiveFilePath = meta.relativePath,
                    archiveError = null,
                    createdAt = nowIso,
                    updatedAt = nowIso
                )
            )
        }
        return results
    }

    suspend fun recordAndQueueEntries(
        context: Context,
        entries: List<DailyTranscriptEntity>
    ) {
        if (entries.isEmpty()) return
        val dao = BrainCastleDatabase.getInstance(context.applicationContext).dao()
        dao.upsertDailyTranscripts(entries)
        val nowIso = Instant.now().toString()
        val queueItems = entries.groupBy { "${it.localDate}::${it.hourFolderName}" }
            .map { (hourKey, list) ->
                val first = list.first()
                TranscriptWriteQueueEntity(
                    id = hourKey,
                    localDate = first.localDate,
                    dateFolderName = first.dateFolderName,
                    hourFolderName = first.hourFolderName,
                    targetRelativePath = first.archiveFilePath,
                    status = "pending",
                    attempts = 0,
                    lastError = null,
                    verifiedBytes = 0,
                    createdAt = nowIso,
                    updatedAt = nowIso
                )
            }
        dao.upsertTranscriptQueueItems(queueItems)
    }

    fun renderHourlyTxt(
        entries: List<DailyTranscriptEntity>,
        dateFolderName: String,
        hourFolderName: String
    ): String {
        val ordered = entries
            .distinctBy { it.id }
            .sortedBy { it.startedAtEpochMs }
        val zone = ZoneId.systemDefault()
        val lines = mutableListOf(
            "================================================================",
            "BRAIN CASTLE DAILY TRANSCRIPT ARCHIVE",
            "Date Folder: $dateFolderName",
            "Hour Slot: $hourFolderName",
            "Path: Brain Castle/Daily Transcripts/$dateFolderName/$hourFolderName/transcript.txt",
            "Timezone: ${zone.id}",
            "================================================================",
            ""
        )
        var currentSession = ""
        for (entry in ordered) {
            if (entry.sessionId != currentSession) {
                currentSession = entry.sessionId
                lines.add("[Session: ${entry.sessionTitle}]")
            }
            val timeStr = ZonedDateTime.ofInstant(
                Instant.ofEpochMilli(entry.startedAtEpochMs),
                zone
            ).format(timeLineFormatter)
            val langTag = entry.language?.takeIf { it.isNotBlank() && it != "auto" }
                ?.let { " [$it]" } ?: ""
            lines.add("[$timeStr] ${entry.speakerLabel}$langTag: ${entry.text}")
        }
        return lines.joinToString("\n") + "\n"
    }

    fun writeAndVerifyDirectSafFile(
        context: Context,
        dateFolderName: String,
        hourFolderName: String,
        content: String
    ): NativeArchiveWriteResult {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val relPath = "Brain Castle/Daily Transcripts/$dateFolderName/$hourFolderName/transcript.txt"
        val (authorized, _) = getAuthorizedFolderStatus(context)
        val uriStr = prefs.getString(KEY_TREE_URI, null)
        val treeUri = uriStr?.let { runCatching { Uri.parse(it) }.getOrNull() }

        if (!authorized || treeUri == null) {
            val err = "Android SAF folder permission not granted. Transcript retained in Room SQLite."
            prefs.edit().putString(KEY_LAST_ERROR, err).apply()
            return NativeArchiveWriteResult(
                ok = false,
                filePath = relPath,
                error = err,
                permissionDenied = true
            )
        }

        return try {
            val root = DocumentFile.fromTreeUri(context, treeUri)
                ?: return NativeArchiveWriteResult(
                    ok = false,
                    filePath = relPath,
                    error = "Authorized SAF root could not be opened.",
                    permissionDenied = true
                )

            val baseDir = if (root.name == "Brain Castle") root else getOrCreateDirectory(root, "Brain Castle")
            val dailyDir = getOrCreateDirectory(baseDir, "Daily Transcripts")
            val dateDir = getOrCreateDirectory(dailyDir, dateFolderName)
            val hourDir = getOrCreateDirectory(dateDir, hourFolderName)

            val existingFile = hourDir.findFile("transcript.txt")
            var targetFile = existingFile ?: hourDir.createFile("text/plain", "transcript.txt")
                ?: return NativeArchiveWriteResult(
                    ok = false,
                    filePath = relPath,
                    error = "Could not create transcript.txt inside $hourFolderName."
                )

            val bytes = content.toByteArray(Charsets.UTF_8)
            context.contentResolver.openOutputStream(targetFile.uri, "wt")?.use { out ->
                out.write(bytes)
                out.flush()
            } ?: return NativeArchiveWriteResult(
                ok = false,
                filePath = relPath,
                error = "Could not open output stream for transcript.txt."
            )

            // Mandatory read-back verification before marking archived
            var readBack = context.contentResolver.openInputStream(targetFile.uri)?.use { input ->
                input.readBytes().toString(Charsets.UTF_8)
            } ?: ""

            // On some Android SAF providers, "wt" when replacing with a shorter string (e.g. Speaker 004 -> Rahul)
            // may leave trailing bytes. Recreate the DocumentFile cleanly before failing.
            if (readBack != content && existingFile != null) {
                runCatching { existingFile.delete() }
                val recreated = hourDir.createFile("text/plain", "transcript.txt")
                if (recreated != null) {
                    targetFile = recreated
                    context.contentResolver.openOutputStream(targetFile.uri, "w")?.use { out ->
                        out.write(bytes)
                        out.flush()
                    }
                    readBack = context.contentResolver.openInputStream(targetFile.uri)?.use { input ->
                        input.readBytes().toString(Charsets.UTF_8)
                    } ?: ""
                }
            }

            if (readBack != content || bytes.isEmpty()) {
                val err = "Read-back verification failed for $relPath."
                prefs.edit().putString(KEY_LAST_ERROR, err).apply()
                return NativeArchiveWriteResult(ok = false, filePath = relPath, error = err)
            }

            prefs.edit()
                .putString(KEY_LAST_SAVED_AT, Instant.now().toString())
                .putString(KEY_LAST_VERIFIED_PATH, relPath)
                .remove(KEY_LAST_ERROR)
                .apply()

            NativeArchiveWriteResult(
                ok = true,
                verifiedBytes = bytes.size,
                filePath = relPath
            )
        } catch (se: SecurityException) {
            val err = se.message ?: "SAF write permission denied."
            prefs.edit().putString(KEY_LAST_ERROR, err).apply()
            NativeArchiveWriteResult(
                ok = false,
                filePath = relPath,
                error = err,
                permissionDenied = true
            )
        } catch (e: Exception) {
            val err = e.message ?: "Failed writing hourly SAF transcript file."
            prefs.edit().putString(KEY_LAST_ERROR, err).apply()
            NativeArchiveWriteResult(
                ok = false,
                filePath = relPath,
                error = err
            )
        }
    }

    private fun getOrCreateDirectory(parent: DocumentFile, name: String): DocumentFile {
        val existing = parent.findFile(name)
        if (existing != null && existing.isDirectory) return existing
        return parent.createDirectory(name)
            ?: throw IllegalStateException("Failed creating SAF directory '$name'")
    }

    suspend fun flushPendingRoomWrites(context: Context): Int = withContext(Dispatchers.IO) {
        writeMutex.withLock {
            val appCtx = context.applicationContext
            val dao = BrainCastleDatabase.getInstance(appCtx).dao()
            val pending = dao.getPendingTranscriptQueueItems()
            var flushed = 0
            for (item in pending) {
                val entries = dao.getTranscriptsForHour(item.localDate, item.hourFolderName)
                if (entries.isEmpty()) {
                    dao.upsertTranscriptQueueItems(
                        listOf(
                            item.copy(
                                status = "completed",
                                updatedAt = Instant.now().toString()
                            )
                        )
                    )
                    continue
                }
                val content = renderHourlyTxt(entries, item.dateFolderName, item.hourFolderName)
                val res = writeAndVerifyDirectSafFile(
                    context = appCtx,
                    dateFolderName = item.dateFolderName,
                    hourFolderName = item.hourFolderName,
                    content = content
                )
                val now = Instant.now().toString()
                if (res.ok) {
                    dao.upsertDailyTranscripts(
                        entries.map {
                            it.copy(
                                archiveStatus = "archived",
                                archiveError = null,
                                updatedAt = now
                            )
                        }
                    )
                    dao.upsertTranscriptQueueItems(
                        listOf(
                            item.copy(
                                status = "completed",
                                attempts = item.attempts + 1,
                                lastError = null,
                                verifiedBytes = res.verifiedBytes,
                                updatedAt = now
                            )
                        )
                    )
                    flushed += 1
                } else {
                    dao.upsertDailyTranscripts(
                        entries.map {
                            it.copy(
                                archiveStatus = "file_write_failed",
                                archiveError = res.error,
                                updatedAt = now
                            )
                        }
                    )
                    dao.upsertTranscriptQueueItems(
                        listOf(
                            item.copy(
                                status = "retry_pending",
                                attempts = item.attempts + 1,
                                lastError = res.error,
                                updatedAt = now
                            )
                        )
                    )
                }
            }
            flushed
        }
    }

    suspend fun updateSpeakerNameInRoomAndFlush(
        context: Context,
        oldLabel: String,
        newName: String
    ): Pair<Int, Int> = withContext(Dispatchers.IO) {
        val cleanOld = oldLabel.trim()
        val cleanNew = newName.trim()
        if (cleanOld.isEmpty() || cleanNew.isEmpty()) return@withContext (0 to 0)

        val appCtx = context.applicationContext
        val allowRetroactive = isAllowRetroactiveRename(appCtx)
        val normOld = normalizeSpeakerNumberLabel(cleanOld)
        val dao = BrainCastleDatabase.getInstance(appCtx).dao()
        val allEntries = dao.getAllDailyTranscripts()
        val nowIso = Instant.now().toString()

        val updated = allEntries.filter { row ->
            val labelMatches = row.speakerLabel.equals(cleanOld, ignoreCase = true) ||
                normalizeSpeakerNumberLabel(row.speakerLabel) == normOld
            labelMatches && (allowRetroactive || row.archiveStatus != "archived")
        }.map { row ->
            row.copy(
                speakerLabel = cleanNew,
                archiveStatus = "pending_file_write",
                archiveError = null,
                updatedAt = nowIso
            )
        }

        if (updated.isEmpty()) return@withContext (0 to 0)

        dao.upsertDailyTranscripts(updated)
        val queueItems = updated.groupBy { "${it.localDate}::${it.hourFolderName}" }
            .map { (hourKey, list) ->
                val first = list.first()
                TranscriptWriteQueueEntity(
                    id = hourKey,
                    localDate = first.localDate,
                    dateFolderName = first.dateFolderName,
                    hourFolderName = first.hourFolderName,
                    targetRelativePath = first.archiveFilePath,
                    status = "pending",
                    attempts = 0,
                    lastError = null,
                    verifiedBytes = 0,
                    createdAt = nowIso,
                    updatedAt = nowIso
                )
            }
        dao.upsertTranscriptQueueItems(queueItems)
        val flushed = flushPendingRoomWrites(appCtx)
        updated.size to flushed
    }

    fun getStatusJson(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val (authorized, folderName) = getAuthorizedFolderStatus(context)
        val currentMeta = getLocalFolderMetadata(System.currentTimeMillis())
        return JSONObject().apply {
            put("authorized", authorized)
            put("folderName", folderName ?: JSONObject.NULL)
            put("currentHourDateFolder", currentMeta.dateFolderName)
            put("currentHourSlot", currentMeta.hourFolderName)
            put("lastSavedAt", prefs.getString(KEY_LAST_SAVED_AT, null) ?: JSONObject.NULL)
            put("lastVerifiedFilePath", prefs.getString(KEY_LAST_VERIFIED_PATH, null) ?: JSONObject.NULL)
            put("lastError", prefs.getString(KEY_LAST_ERROR, null) ?: JSONObject.NULL)
            put("allowRetroactiveSpeakerRename", isAllowRetroactiveRename(context))
        }.toString()
    }
}
