package com.braincastle.launcher

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.os.PowerManager
import android.view.Gravity
import android.view.View
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.webkit.WebViewAssetLoader
import com.braincastle.launcher.archive.HourlyTranscriptArchiveManager
import com.braincastle.launcher.bridge.CastleJsBridge
import com.braincastle.launcher.data.BrainCastleDatabase
import com.braincastle.launcher.service.CastleRecordingService
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Primary Home Launcher Activity for Brain Castle.
 * Hosts the full-viewport 3D Memory Castle WebView and provides an immediate
 * native Android 2D Room Directory + Emergency Recording Control fallback if
 * the WebView/WebGL renderer crashes or stops.
 */
class MainCastleActivity : AppCompatActivity() {

    private lateinit var rootContainer: FrameLayout
    private lateinit var webView: WebView
    private lateinit var splashOverlay: LinearLayout
    private lateinit var fallbackLayout: LinearLayout
    private var pendingRecordingParams: Triple<String, String, Boolean>? = null
    private var pendingWebPermissionRequest: PermissionRequest? = null
    private lateinit var assetLoader: WebViewAssetLoader

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { grants ->
        val micGranted = grants[Manifest.permission.RECORD_AUDIO] == true || hasMicPermission()

        val webRequest = pendingWebPermissionRequest
        pendingWebPermissionRequest = null
        if (webRequest != null) {
            if (micGranted) {
                val audioResources = webRequest.resources
                    .filter { it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }
                    .toTypedArray()
                if (audioResources.isNotEmpty()) {
                    webRequest.grant(audioResources)
                } else {
                    webRequest.deny()
                }
            } else {
                webRequest.deny()
            }
        }

        val params = pendingRecordingParams
        pendingRecordingParams = null
        val startingServiceNow = micGranted && params != null
        if (startingServiceNow && params != null) {
            val intent = Intent(this, CastleRecordingService::class.java).apply {
                action = CastleRecordingService.ACTION_START
                putExtra(CastleRecordingService.EXTRA_TITLE, params.first)
                putExtra(CastleRecordingService.EXTRA_CONSENT_CONTEXT, params.second)
                putExtra(CastleRecordingService.EXTRA_WHISPER_BOOST, params.third)
            }
            ContextCompat.startForegroundService(this, intent)
        }
        pushRecordingStatusToWeb(optimisticRunning = if (startingServiceNow) true else null)
    }

    private val safFolderPickerLauncher = registerForActivityResult(
        ActivityResultContracts.OpenDocumentTree()
    ) { treeUri ->
        if (treeUri != null) {
            val label = HourlyTranscriptArchiveManager.saveAuthorizedTreeUri(this, treeUri)
            lifecycleScope.launch {
                HourlyTranscriptArchiveManager.flushPendingRoomWrites(applicationContext)
                pushArchiveAuthorizedToWeb(true, label)
            }
        } else {
            pushArchiveAuthorizedToWeb(false, null)
        }
    }

    private val serviceReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            pushRecordingStatusToWeb()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        window.statusBarColor = Color.parseColor("#0D0F17")
        window.navigationBarColor = Color.parseColor("#0D0F17")
        WindowInsetsControllerCompat(window, window.decorView).apply {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        rootContainer = FrameLayout(this).apply {
            setBackgroundColor(Color.parseColor("#0D0F17"))
        }

        webView = createConfiguredWebView()
        splashOverlay = buildSplashOverlay()
        fallbackLayout = buildNativeFallbackView()
        fallbackLayout.visibility = View.GONE

        rootContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        rootContainer.addView(
            fallbackLayout,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        rootContainer.addView(
            splashOverlay,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        setContentView(rootContainer)

        // Safety timeout ensures splash never stalls on slower devices
        lifecycleScope.launch {
            delay(2500L)
            hideSplashOverlay()
        }

        // Prevent hardware Back button from exiting the Home Launcher unexpectedly
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                }
                // Intentionally remain on Home Launcher root
            }
        })

        webView.loadUrl(BuildConfig.BRAIN_CASTLE_WEB_URL)
    }

    private fun launchMicAndNotificationPermissionPrompt() {
        val perms = buildList {
            add(Manifest.permission.RECORD_AUDIO)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }.toTypedArray()
        permissionLauncher.launch(perms)
    }

    private fun openExternalBrowserUrl(url: String) {
        if (!url.startsWith("https://") && !url.startsWith("http://")) return
        runCatching {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createConfiguredWebView(): WebView {
        return WebView(this).apply {
            setBackgroundColor(Color.parseColor("#0D0F17"))
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                cacheMode = WebSettings.LOAD_DEFAULT
                allowFileAccess = true
                setSupportMultipleWindows(true)
                javaScriptCanOpenWindowsAutomatically = false
            }

            addJavascriptInterface(
                CastleJsBridge(
                    activity = this@MainCastleActivity,
                    onRequestPermissionsAndStart = { title, consent, whisper ->
                        pendingRecordingParams = Triple(title, consent, whisper)
                        launchMicAndNotificationPermissionPrompt()
                    },
                    onRequestMicPermissionsOnly = {
                        launchMicAndNotificationPermissionPrompt()
                    },
                    onRequestArchiveDirectoryTree = {
                        safFolderPickerLauncher.launch(null)
                    }
                ),
                "BrainCastleNative"
            )

            webChromeClient = object : WebChromeClient() {
                override fun onPermissionRequest(request: PermissionRequest) {
                    val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                    if (!wantsAudio) {
                        request.deny()
                        return
                    }
                    if (hasMicPermission()) {
                        runOnUiThread {
                            request.grant(arrayOf(PermissionRequest.RESOURCE_AUDIO_CAPTURE))
                        }
                    } else {
                        runOnUiThread {
                            pendingWebPermissionRequest?.deny()
                            pendingWebPermissionRequest = request
                            launchMicAndNotificationPermissionPrompt()
                        }
                    }
                }

                override fun onPermissionRequestCanceled(request: PermissionRequest) {
                    if (pendingWebPermissionRequest == request) {
                        pendingWebPermissionRequest = null
                    }
                }

                override fun onCreateWindow(
                    view: WebView?,
                    isDialog: Boolean,
                    isUserGesture: Boolean,
                    resultMsg: Message?
                ): Boolean {
                    // Never allow third-party OAuth popups to trap the standalone app WebView on an error page
                    if (isUserGesture) {
                        val extra = view?.hitTestResult?.extra
                        if (!extra.isNullOrBlank() &&
                            (extra.startsWith("https://") || extra.startsWith("http://")) &&
                            !extra.startsWith("https://appassets.androidplatform.net/")
                        ) {
                            openExternalBrowserUrl(extra)
                        }
                    }
                    return false
                }
            }

            webViewClient = object : WebViewClient() {
                override fun shouldInterceptRequest(
                    view: WebView?,
                    request: WebResourceRequest?
                ): WebResourceResponse? {
                    val uri = request?.url ?: return null
                    return assetLoader.shouldInterceptRequest(uri)
                }

                override fun shouldOverrideUrlLoading(
                    view: WebView?,
                    request: WebResourceRequest?
                ): Boolean {
                    val uri = request?.url ?: return false
                    if (uri.host == "appassets.androidplatform.net") {
                        return false
                    }
                    if (uri.scheme == "http" || uri.scheme == "https") {
                        openExternalBrowserUrl(uri.toString())
                        return true
                    }
                    return false
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    hideSplashOverlay()
                    pushRecordingStatusToWeb()
                }

                override fun onReceivedError(
                    view: WebView?,
                    request: WebResourceRequest?,
                    error: WebResourceError?
                ) {
                    if (request?.isForMainFrame == true) {
                        hideSplashOverlay()
                        showNativeFallback("Castle WebView could not load. Native 2D Castle active.")
                    }
                }

                override fun onRenderProcessGone(
                    view: WebView?,
                    detail: RenderProcessGoneDetail?
                ): Boolean {
                    // Critical Launcher guarantee: 3D crash never takes down active recording service
                    hideSplashOverlay()
                    showNativeFallback("3D renderer restarted safely. Any active recording continues uninterrupted.")
                    return true
                }
            }
        }
    }

    private fun buildSplashOverlay(): LinearLayout {
        val density = resources.displayMetrics.density
        val logoSize = (180 * density).toInt()
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor("#0D0F17"))
            setPadding(48, 48, 48, 48)

            val logo = ImageView(context).apply {
                setImageResource(R.drawable.mnemosyne_logo)
                scaleType = ImageView.ScaleType.FIT_CENTER
                contentDescription = "MNEMOSYNE: Brain Castle logo"
                layoutParams = LinearLayout.LayoutParams(logoSize, logoSize)
            }
            val title = TextView(context).apply {
                text = "MNEMOSYNE"
                textSize = 24f
                setPadding(0, (18 * density).toInt(), 0, 0)
                setTextColor(Color.parseColor("#F5EFE2"))
            }
            val subtitle = TextView(context).apply {
                text = "Brain Castle · v${BuildConfig.VERSION_NAME}"
                textSize = 13f
                setPadding(0, (4 * density).toInt(), 0, 0)
                setTextColor(Color.parseColor("#D4A353"))
            }

            addView(logo)
            addView(title)
            addView(subtitle)
        }
    }

    private fun hideSplashOverlay() {
        if (!::splashOverlay.isInitialized || splashOverlay.visibility != View.VISIBLE) return
        splashOverlay.animate()
            .alpha(0f)
            .setDuration(260L)
            .withEndAction {
                splashOverlay.visibility = View.GONE
            }
            .start()
    }

    private fun buildNativeFallbackView(): LinearLayout {
        return LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(48, 84, 48, 48)
            setBackgroundColor(Color.parseColor("#0D0F17"))

            val title = TextView(context).apply {
                text = "MNEMOSYNE: Brain Castle — Safe Native Home Fallback"
                textSize = 22f
                setTextColor(Color.parseColor("#F5EFE2"))
            }
            val subtitle = TextView(context).apply {
                text = "Your local SQLite memories and independent audio service remain safe."
                textSize = 14f
                setPadding(0, 12, 0, 32)
                setTextColor(Color.parseColor("#B4B9C9"))
            }

            val statsView = TextView(context).apply {
                text = "Checking local castle rooms..."
                textSize = 14f
                setPadding(0, 0, 0, 32)
                setTextColor(Color.parseColor("#D4A353"))
                tag = "fallback_stats"
            }

            val stopBtn = Button(context).apply {
                text = "Emergency Stop Recording Service"
                setOnClickListener {
                    startService(
                        Intent(context, CastleRecordingService::class.java).apply {
                            action = CastleRecordingService.ACTION_STOP
                        }
                    )
                }
            }

            val reloadBtn = Button(context).apply {
                text = "Reload 3D Castle Home"
                setOnClickListener {
                    fallbackLayout.visibility = View.GONE
                    webView.visibility = View.VISIBLE
                    webView.loadUrl(BuildConfig.BRAIN_CASTLE_WEB_URL)
                }
            }

            addView(title)
            addView(subtitle)
            addView(statsView)
            addView(stopBtn)
            addView(reloadBtn)
        }
    }

    private fun showNativeFallback(reason: String) {
        webView.visibility = View.GONE
        fallbackLayout.visibility = View.VISIBLE
        lifecycleScope.launch {
            val dao = BrainCastleDatabase.getInstance(applicationContext).dao()
            val total = dao.getActiveMemories().size
            val pending = dao.countIncompleteJobs()
            val tv = fallbackLayout.findViewWithTag<TextView>("fallback_stats")
            tv?.text = "$reason\nStored Memories: $total · Pending Queue Jobs: $pending"
        }
    }

    private fun hasMicPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun isBatteryOptimizationExempt(): Boolean {
        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        return pm.isIgnoringBatteryOptimizations(packageName)
    }

    private fun isDefaultHomeLauncher(): Boolean {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)
        val res = packageManager.resolveActivity(intent, PackageManager.MATCH_DEFAULT_ONLY)
        return res?.activityInfo?.packageName == packageName
    }

    private fun pushRecordingStatusToWeb(optimisticRunning: Boolean? = null) {
        val running = optimisticRunning ?: CastleRecordingService.isRunning
        val elapsed = if (running && CastleRecordingService.startTimeMs > 0L) {
            (System.currentTimeMillis() - CastleRecordingService.startTimeMs).coerceAtLeast(0L)
        } else {
            0L
        }
        val json = JSONObject().apply {
            put("isRunning", running)
            put("isPaused", if (optimisticRunning == true) false else CastleRecordingService.isPaused)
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

        webView.post {
            webView.evaluateJavascript(
                "window.onBrainCastleNativeStateChanged && window.onBrainCastleNativeStateChanged(${JSONObject.quote(json)});",
                null
            )
        }
    }

    private fun pushArchiveAuthorizedToWeb(granted: Boolean, folderName: String?) {
        val json = JSONObject().apply {
            put("granted", granted)
            put("folderName", folderName ?: JSONObject.NULL)
        }.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.onBrainCastleNativeArchiveAuthorized && window.onBrainCastleNativeArchiveAuthorized(${JSONObject.quote(json)});",
                null
            )
        }
    }

    override fun onStart() {
        super.onStart()
        ContextCompat.registerReceiver(
            this,
            serviceReceiver,
            IntentFilter(CastleRecordingService.ACTION_STATE_BROADCAST),
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
        pushRecordingStatusToWeb()
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            pushRecordingStatusToWeb()
        }
    }

    override fun onStop() {
        runCatching { unregisterReceiver(serviceReceiver) }
        super.onStop()
    }
}
