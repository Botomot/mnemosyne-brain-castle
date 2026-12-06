# MNEMOSYNE: Brain Castle Native Android Host (`/android`)

This directory contains the native Android Gradle project (`applicationId: com.mnemosyne.braincastle`) for **MNEMOSYNE: Brain Castle 1.0**.

> **Important Build Note:** There is no `./gradlew` wrapper script committed in `/android/`. Build using Android Studio or system **Gradle 8.7+** (`gradle -p android ...`) with **JDK 17** and **Android SDK 34**.

## Architecture Highlights

1. **Application Identity & Asset Loading (`MainCastleActivity.kt` + `AndroidManifest.xml`):**
   - Permanent release Application ID: `com.mnemosyne.braincastle` (`debug` uses `.debug` suffix).
   - Minimum SDK: `29` (Android 10) · Target/Compile SDK: `34` (Android 14).
   - Uses `androidx.webkit.WebViewAssetLoader` serving `assets/www/` over `https://appassets.androidplatform.net/assets/www/index.html` so ES modules, `crypto.subtle` AES-GCM voiceprints, and Web Audio run cleanly offline.
   - Displays a themed native splash screen (`mnemosyne_logo.png`) on launch and fades smoothly once the WebView finishes loading.
   - Intercepts `onRenderProcessGone` to drop safely into a native 2D Safe Home screen without terminating an active recording.
2. **Independent `:recording` Process Service (`CastleRecordingService.kt`):**
   - Runs in an isolated process (`android:process=":recording"`) with `foregroundServiceType="microphone"`.
   - Survives screen lock, orientation changes, and UI reloads until you tap Stop.
   - Displays a persistent notification (`MNEMOSYNE Listening` / `MNEMOSYNE Paused`) with **Pause/Resume** and **Stop** actions.
3. **Room WAL SQLite, Hourly Archive & WorkManager Queue (`BrainCastleDatabase.kt`, `HourlyTranscriptArchiveManager.kt`, `ProcessingWorker.kt`):**
   - Preserves continuous hourly `transcript.txt` archives (`Brain Castle/Daily Transcripts/YYYY-MM-DD DayName/HH-00 AM - HH-00 PM/transcript.txt`) across midnight and hourly rollovers, including optional retroactive speaker renames.
   - Uses read-back verification before deleting temporary `.m4a` chunks.

## Local Build & Install Steps

1. Sync web production assets into Android `assets/www/`:
   ```bash
   npm install
   npm run build:android
   ```
2. Run Android unit tests and build a testing debug APK:
   ```bash
   gradle -p android testDebugUnitTest assembleDebug
   ```
3. Build a signed release APK (with keystore environment variables or `keystore.properties`):
   ```bash
   gradle -p android assembleRelease
   ```
4. For continuous screen-off recording on aggressive OEM Android skins (Realme UI, ColorOS, MIUI):
   - Disable battery optimization for **MNEMOSYNE: Brain Castle** under **Settings -> Battery** (shortcut available inside **Settings -> Chapter 6**).
