package com.braincastle.launcher.bridge

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.webkit.JavascriptInterface
import androidx.core.content.ContextCompat
import com.braincastle.launcher.ai.LocalLlmEngine
import com.braincastle.launcher.ai.LocalModelManager
import com.braincastle.launcher.ai.LocalSpeechEngine
import com.braincastle.launcher.archive.HourlyTranscriptArchiveManager
import com.braincastle.launcher.service.CastleRecordingService
import com.braincastle.launcher.worker.ProcessingWorker
import kotlinx.coroutines.runBlocking
import org.json.JSONObject

class CastleJsBridge(
    private val activity: Activity,
    private val onRequestPermissionsAndStart: (title: String, consent: String, whisperBoost: Boolean) -> Unit,
    private val onRequestMicPermissionsOnly: () -> Unit = {},
    private val onRequestArchiveDirectoryTree: () -> Unit = {}
) {

    @JavascriptInterface
    fun getHostInfo(): String {
        return JSONObject().apply {
            put("isNativeAndroidLauncher", true)
            put("platformVersion", "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})")
            put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}")
            put("packageName", activity.packageName)
        }.toString()
    }

    @JavascriptInterface
    fun getRecordingStatus(): String {
        val elapsed = if (CastleRecordingService.isRunning) {
            (System.currentTimeMillis() - CastleRecordingService.startTimeMs).coerceAtLeast(0L)
        } else {
            0L
        }
        return JSONObject().apply {
            put("isRunning", CastleRecordingService.isRunning)
            put("isPaused", CastleRecordingService.isPaused)
            put("sessionId", CastleRecordingService.activeSessionId ?: JSONObject.NULL)
            put("elapsedMs", elapsed)
            put("chunkCount", CastleRecordingService.chunkCount)
            put("queuedJobs", 0)
            put("isDefaultLauncher", isDefaultHomeLauncher())
            put("batteryOptimizationExempt", isBatteryOptimizationExempt())
            put("micPermissionGranted", hasMicPermission())
            put("notificationPermissionGranted", hasNotificationPermission())
            put("whisperBoostEnabled", false)
        }.toString()
    }

    @JavascriptInterface
    fun requestMicAndNotificationPermissions(): String {
        val micGranted = hasMicPermission()
        val notifGranted = hasNotificationPermission()
        if (!micGranted || !notifGranted) {
            activity.runOnUiThread {
                onRequestMicPermissionsOnly()
            }
        }
        return JSONObject().apply {
            put("micGranted", micGranted)
            put("notificationGranted", notifGranted)
            put("batteryOptimizationExempt", isBatteryOptimizationExempt())
            put("isDefaultLauncher", isDefaultHomeLauncher())
            put("requesting", !micGranted || !notifGranted)
        }.toString()
    }

    @JavascriptInterface
    fun openExternalUrl(url: String): Boolean {
        if (!url.startsWith("https://") && !url.startsWith("http://")) {
            return false
        }
        activity.runOnUiThread {
            runCatching {
                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                activity.startActivity(intent)
            }
        }
        return true
    }

    @JavascriptInterface
    fun startForegroundRecording(
        title: String,
        consentContext: String,
        whisperBoost: Boolean
    ): String {
        if (!hasMicPermission()) {
            activity.runOnUiThread {
                onRequestPermissionsAndStart(title, consentContext, whisperBoost)
            }
            return JSONObject().apply {
                put("ok", false)
                put("permissionRequested", true)
                put("message", "Requesting Android Microphone permission...")
            }.toString()
        }

        val intent = Intent(activity, CastleRecordingService::class.java).apply {
            action = CastleRecordingService.ACTION_START
            putExtra(CastleRecordingService.EXTRA_TITLE, title)
            putExtra(CastleRecordingService.EXTRA_CONSENT_CONTEXT, consentContext)
            putExtra(CastleRecordingService.EXTRA_WHISPER_BOOST, whisperBoost)
        }
        ContextCompat.startForegroundService(activity, intent)
        return JSONObject().apply { put("ok", true) }.toString()
    }

    @JavascriptInterface
    fun pauseForegroundRecording(): Boolean {
        val intent = Intent(activity, CastleRecordingService::class.java).apply {
            action = CastleRecordingService.ACTION_PAUSE
        }
        activity.startService(intent)
        return true
    }

    @JavascriptInterface
    fun resumeForegroundRecording(): Boolean {
        val intent = Intent(activity, CastleRecordingService::class.java).apply {
            action = CastleRecordingService.ACTION_RESUME
        }
        activity.startService(intent)
        return true
    }

    @JavascriptInterface
    fun stopForegroundRecording(): String {
        val sessionId = CastleRecordingService.activeSessionId
        val intent = Intent(activity, CastleRecordingService::class.java).apply {
            action = CastleRecordingService.ACTION_STOP
        }
        activity.startService(intent)
        return JSONObject().apply {
            put("ok", true)
            put("sessionId", sessionId ?: JSONObject.NULL)
        }.toString()
    }

    @JavascriptInterface
    fun triggerPendingQueueProcessing(): Boolean {
        ProcessingWorker.enqueue(activity.applicationContext, requireNetwork = false)
        return true
    }

    @JavascriptInterface
    fun getLocalModelReadiness(): String {
        val mm = LocalModelManager(activity.applicationContext)
        return JSONObject().apply {
            put("whisperJniAvailable", LocalSpeechEngine.isJniAvailable())
            put("llamaJniAvailable", LocalLlmEngine.isJniAvailable())
            put("whisperSmallDownloaded", mm.isSpeechModelDownloaded("ggml-small-q5_1.bin"))
            put("qwenGgufDownloaded", mm.isLlmModelDownloaded())
            put("heavyInferenceAllowed", mm.isSafeToRunHeavyInference())
        }.toString()
    }

    @JavascriptInterface
    fun openAndroidDefaultLauncherSettings() {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_HOME_SETTINGS)
            activity.startActivity(intent)
        }
    }

    @JavascriptInterface
    fun openAndroidBatterySettings() {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:${activity.packageName}")
            }
            runCatching {
                activity.startActivity(intent)
            }.onFailure {
                activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        }
    }

    @JavascriptInterface
    fun openAndroidAppPermissions() {
        activity.runOnUiThread {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${activity.packageName}")
            }
            activity.startActivity(intent)
        }
    }

    @JavascriptInterface
    fun authorizeTranscriptArchiveFolder(): String {
        val (alreadyGranted, existingName) = HourlyTranscriptArchiveManager.getAuthorizedFolderStatus(
            activity.applicationContext
        )
        if (alreadyGranted) {
            return JSONObject().apply {
                put("granted", true)
                put("folderName", existingName ?: "Android SAF Folder")
            }.toString()
        }
        activity.runOnUiThread {
            onRequestArchiveDirectoryTree()
        }
        return JSONObject().apply {
            put("granted", false)
            put("error", "Opening Android system folder picker. Select or create your Brain Castle folder.")
        }.toString()
    }

    @JavascriptInterface
    fun hasTranscriptArchiveFolderPermission(): String {
        val (granted, folderName) = HourlyTranscriptArchiveManager.getAuthorizedFolderStatus(
            activity.applicationContext
        )
        return JSONObject().apply {
            put("granted", granted)
            put("folderName", folderName ?: JSONObject.NULL)
        }.toString()
    }

    @JavascriptInterface
    fun writeAndVerifyHourlyTranscriptTxt(
        @Suppress("UNUSED_PARAMETER") ownerId: String,
        dateFolderName: String,
        hourFolderName: String,
        content: String
    ): String {
        val res = HourlyTranscriptArchiveManager.writeAndVerifyDirectSafFile(
            context = activity.applicationContext,
            dateFolderName = dateFolderName,
            hourFolderName = hourFolderName,
            content = content
        )
        return JSONObject().apply {
            put("ok", res.ok)
            put("verifiedBytes", res.verifiedBytes)
            put("filePath", res.filePath)
            put("error", res.error ?: JSONObject.NULL)
            put("permissionDenied", res.permissionDenied)
        }.toString()
    }

    @JavascriptInterface
    fun getNativeTranscriptArchiveStatus(): String {
        return HourlyTranscriptArchiveManager.getStatusJson(activity.applicationContext)
    }

    @JavascriptInterface
    fun setAllowRetroactiveTranscriptRename(allowed: Boolean): Boolean {
        HourlyTranscriptArchiveManager.setAllowRetroactiveRename(
            activity.applicationContext,
            allowed
        )
        return true
    }

    @JavascriptInterface
    fun getAllowRetroactiveTranscriptRename(): Boolean {
        return HourlyTranscriptArchiveManager.isAllowRetroactiveRename(
            activity.applicationContext
        )
    }

    @JavascriptInterface
    fun syncSpeakerNameInNativeTranscripts(
        oldLabel: String,
        newName: String
    ): String {
        val (updatedCount, flushedCount) = runBlocking {
            HourlyTranscriptArchiveManager.updateSpeakerNameInRoomAndFlush(
                context = activity.applicationContext,
                oldLabel = oldLabel,
                newName = newName
            )
        }
        return JSONObject().apply {
            put("ok", true)
            put("updatedCount", updatedCount)
            put("flushedCount", flushedCount)
        }.toString()
    }

    private fun hasMicPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            activity,
            android.Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                activity,
                android.Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun isBatteryOptimizationExempt(): Boolean {
        val pm = activity.getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(activity.packageName)
    }

    private fun isDefaultHomeLauncher(): Boolean {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val res = activity.packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
        return res?.activityInfo?.packageName == activity.packageName
    }
}
