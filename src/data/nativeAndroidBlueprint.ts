export interface RoadmapPhase {
  phase: string;
  title: string;
  status: "implemented" | "native_source_generated" | "documented_next";
  summary: string;
  details: string[];
}

export interface GeneratedAndroidFileSpec {
  path: string;
  role: string;
}

export const GENERATED_ANDROID_FILES: GeneratedAndroidFileSpec[] = [
  {
    path: "/android/app/src/main/AndroidManifest.xml",
    role: "HOME + DEFAULT Launcher intent filters, BOOT_COMPLETED receiver, and independent :recording process service declaration",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/MainCastleActivity.kt",
    role: "Full-screen Home Launcher activity hosting WebGL 3D Castle via WebViewAssetLoader + animated splash + onRenderProcessGone native 2D Safe Home fallback",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/service/CastleRecordingService.kt",
    role: "Independent Foreground Audio Service (foregroundServiceType='microphone') with Pause/Resume/Stop notification controls & 30s AAC chunking",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/data/BrainCastleDatabase.kt",
    role: "Room SQLite WAL-mode multi-process database mirroring IndexedDB schema v2 and spatial locations",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/worker/ProcessingWorker.kt",
    role: "WorkManager queue runner with read-back DB verification before temporary .m4a audio cleanup",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/ai/AiMemoryProvider.kt",
    role: "Pluggable Kotlin AI provider interface + GeminiProxyAiProvider (zero embedded API keys)",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/ai/LocalSpeechEngine.kt",
    role: "whisper.cpp JNI interface targeting ggml-small-q5_1.bin for offline Hindi, English, and Hinglish speech recognition",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/ai/LocalLlmEngine.kt",
    role: "llama.cpp JNI interface (Qwen2.5-1.5B-Instruct-Q4_K_M.gguf) + deterministic Kotlin JSON schema fallback",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/ai/LocalModelManager.kt",
    role: "Mutual exclusion slot guard (never holds STT & LLM in RAM simultaneously), ComponentCallbacks2 trim, and recording priority protection",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/ai/IntelligentProcessingRouter.kt",
    role: "Local-first router invoking optional Gemini fallback only for complex/uncertain transcripts when enabled",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/bridge/CastleJsBridge.kt",
    role: "@JavascriptInterface connecting Web UI recording, local model readiness, and settings triggers to native Android services",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/BootCompletedReceiver.kt",
    role: "Reschedules pending offline transcription jobs after device reboot without auto-starting unconsented mic recording",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/ai/SpeakerIdentityEngine.kt",
    role: "sherpa-onnx 3D-Speaker voiceprint extractor, Android Keystore AES-256-GCM biometric encryption, and strict confidence/margin speaker matching",
  },
  {
    path: "/android/app/src/main/java/com/braincastle/launcher/ai/ContextRetrievalEngine.kt",
    role: "Bounded Room SQLite entity/keyword context retrieval executed before on-device LLM extraction or Gemini fallback",
  },
  {
    path: "/android/app/src/test/java/com/braincastle/launcher/MemoryVerificationSafetyTest.kt",
    role: "Unit tests verifying read-back confirmation invariant before temporary audio deletion",
  },
];

export const DEVICE_LIMITATIONS_AND_PRIVACY = [
  {
    title: "APK Compilation & AI Studio Container Limits",
    body: "Google AI Studio runs in a Linux Node/Vite environment without Android SDK or Gradle installed, so an installable .apk binary cannot be compiled inside this browser sandbox. Complete native Android source files (applicationId com.mnemosyne.braincastle) live under /android/ and are packaged into signed APKs by GitHub Actions or Android Studio via 'npm run build:android && gradle -p android assembleRelease'.",
  },
  {
    title: "Process Separation: Launcher UI vs. Recording Service",
    body: "In the native Android project, MainCastleActivity hosts the 3D WebGL Castle while CastleRecordingService runs inside an isolated android:process=':recording' foreground service. Even if the 3D WebView crashes, reloads, or changes orientation, active recording continues uninterrupted until you tap Stop.",
  },
  {
    title: "Browser Preview vs. Native Android 12 Screen-Off Capture",
    body: "When testing in Chrome or standard web preview, Android pauses browser Web Audio tabs when the screen locks. Full screen-off capture works only once compiled natively in /android/ with RECORD_AUDIO, FOREGROUND_SERVICE_MICROPHONE, and Realme UI background battery exemption enabled.",
  },
];

export const ARCHITECTURE_ROADMAP: RoadmapPhase[] = [
  {
    phase: "Stage 1",
    title: "Local-First Memory Palace, 3D Spatial World & Auth",
    status: "implemented",
    summary:
      "Three.js 3D castle with 6 rooms, IndexedDB v2 persistence, Whisper Boost mic gain, Gemini server proxy, search ('Take me there'), and optional Google Sign-In/Sync/Sharing.",
    details: [
      "Server-side Gemini API proxy (/api/ai/transcribe, /extract, /embed)",
      "Read-back DB verification before deleting temporary audio chunks",
      "Full JSON castle export and non-destructive restore",
    ],
  },
  {
    phase: "Stage 2",
    title: "Launcher Home Mode UI, Pluggable AI & Native Bridge",
    status: "implemented",
    summary:
      "Full-viewport distraction-free Castle Launcher interface with emergency pause/stop, room entrances, pluggable AiMemoryProvider interface, and window.BrainCastleNative bridge.",
    details: [
      "Full-screen Launcher Home Mode toggle without dashboard clutter",
      "Swappable AiMemoryProvider interface decoupling Gemini from core logic",
      "Automatic detection and delegation when hosted in Android Launcher WebView",
    ],
  },
  {
    phase: "Stage 3",
    title: "Native Android Launcher & Foreground Service Source (/android)",
    status: "native_source_generated",
    summary:
      "Complete Android Gradle project with CATEGORY_HOME launcher manifest, :recording process Foreground Service, Room WAL SQLite, WorkManager queue, and crash fallback.",
    details: [
      "Build & sign APK via Android Studio (JDK 17, compileSdk 34)",
      "Verify on Realme Narzo 20 Pro (Android 12) Default Home App & Battery settings",
      "Bundle npm run build output into android/app/src/main/assets/www/",
    ],
  },
  {
    phase: "Stage 4",
    title: "Local-First On-Device Speech & LLM + Optional Gemini Fallback",
    status: "implemented",
    summary:
      "Implemented browser/WebView offline Whisper ONNX speech worker, llama.cpp GGUF extractor (@wllama/wllama), zero-RAM deterministic schema guard, mutual-exclusion Model Manager, and intelligent Gemini escalation—plus native Android Kotlin router/JNI scaffolds under /android/.",
    details: [
      "Offline Hindi/English/Hinglish speech recognition & JSON schema extraction",
      "Strict mutual exclusion so STT & LLM weights never occupy RAM simultaneously",
      "Native C++/NDK whisper.cpp & llama.cpp libraries compile in Android Studio",
    ],
  },
  {
    phase: "Stage 5",
    title: "Persistent Context Engine & Local Speaker Identity System",
    status: "implemented",
    summary:
      "Multi-day conversation context retrieval (projects, people, decisions, open questions, contradictions), encrypted AES-GCM voiceprints, multi-speaker diarization, and Android Keystore + sherpa-onnx speaker modules.",
    details: [
      "Encrypted local voiceprint storage & 5s speaker clip vault (never auto-uploaded)",
      "Bounded pre-extraction context retrieval + non-destructive decision evolution history",
      "Native Android APK build still requires Android Studio workstation",
    ],
  },
];
