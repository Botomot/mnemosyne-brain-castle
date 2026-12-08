<p align="center">
  <img src="public/branding/mnemosyne-logo.png" alt="MNEMOSYNE: Brain Castle" width="220" />
</p>

<h1 align="center">MNEMOSYNE: Brain Castle 1.1</h1>

<p align="center">
  An offline-first personal AI memory palace for Android and the web — with continuous speech capture, automatic hourly plain-text transcript archiving, encrypted on-device speaker recognition, and an explorable 3D architectural castle.
</p>

<p align="center">
  <strong>Android Package ID:</strong> <code>com.mnemosyne.braincastle</code> &nbsp;·&nbsp;
  <strong>Min SDK:</strong> Android 10 (API 29) &nbsp;·&nbsp;
  <strong>Target SDK:</strong> Android 14 (API 34) &nbsp;·&nbsp;
  <strong>License:</strong> Apache-2.0
</p>

---

## Core Capabilities

- **Explorable 3D & 2D Memory Castle (`Three.js` + Physical Capsule Collision):** Six distinct architectural wings connected to a central hall (`Knowledge Library`, `Idea Workshop`, `Experience Archive`, `Identity Chamber`, `Unsorted Hall`, and `Temporary Vault`), complete with interactive bookshelves, desks, vaults, and stairs.
- **Automatic Hourly Plain-Text Transcript Archive:** Continuously captures conversations across midnight and hourly boundaries without stopping the microphone, saving clean chronological logs to:
  ```text
  Brain Castle/Daily Transcripts/YYYY-MM-DD DayName/HH-00 AM - HH-00 PM/transcript.txt
  ```
- **Multi-Speaker Identity & Retroactive Rename:** Local AES-GCM encrypted owner voiceprints (`IndexedDB` & Android Keystore) plus speaker clustering and optional permission to retroactively update generic speaker numbers (e.g., `Speaker 004`) inside completed 1-hour `transcript.txt` files whenever named in the app.
- **Local-First & Privacy-Focused:** Runs in **100% Local-Only Mode** without requiring an account. Optional Google Sign-In stays strictly decoupled from Cloud Sync, and temporary audio is deleted only after database write verification.
- **Native Android Host (`/android`):** Dedicated Android Kotlin host using `WebViewAssetLoader`, animated splash screen, multi-process `:recording` foreground service (`foregroundServiceType="microphone"`), Room WAL database, and WorkManager queue.

---

## Download & Install on Android

### 1. Download from GitHub Releases
1. Open this repository's **Releases** page on GitHub.
2. Under the latest `v1.1.0` (or newer) release, download:
   - `MNEMOSYNE-Brain-Castle-v1.1.0.apk` (signed release APK)
   - `SHA256SUMS.txt` (checksum file for verification)

### 2. Verify APK Integrity (Recommended)
Compare the SHA-256 hash of your downloaded APK against `SHA256SUMS.txt`:
```bash
sha256sum -c SHA256SUMS.txt
```
On Windows PowerShell:
```powershell
Get-FileHash .\MNEMOSYNE-Brain-Castle-v1.1.0.apk -Algorithm SHA256
```

### 3. Install & Enable Permissions
1. Transfer or download the APK onto your Android phone (**Android 10 / API 29 or higher**).
2. Tap the `.apk` file and grant **Install unknown apps** permission for your browser or file manager if prompted.
3. On first launch, complete the **Brain Castle** owner profile setup.
4. When prompted, select **While using the app** for **Microphone**, allow **Notifications**, and tap **Allow Background Always (Battery Unrestricted)** so the foreground microphone service stays active even when the screen turns off.

### 4. Upgrading Without Losing Data
- Stable releases share the permanent application ID `com.mnemosyne.braincastle` and are signed by the same release signing certificate.
- Always install newer signed releases directly **over** the existing app (do **not** uninstall first).
- Your IndexedDB vault (`brain_castle_db`), Room database (`brain_castle_native.db`), enrolled voiceprints, and `Brain Castle/Daily Transcripts` files are preserved across updates. Export a backup JSON file (`Settings -> Chapter 5 -> Export Backup (.json)`) before major upgrades as an extra safety copy.
- *(Note: Debug builds from pull/push workflow artifacts use `com.mnemosyne.braincastle.debug` so they can sit side-by-side without overwriting your stable data.)*

---

## Optional On-Device AI Models & Storage Notice

MNEMOSYNE works immediately using deterministic schema organization and browser/Android speech recognition without downloading heavy weights. Optional local models are **never downloaded automatically** — you choose if and when to download them inside Settings:

| Model / Engine | Runtime | Approx. Download Size | RAM Requirement | License |
|---|---|---|---|---|
| Whisper Base (`onnx-community/whisper-base`) | Web / WebView ONNX | ~105 MB | 2 GB+ | MIT |
| Whisper Small (`onnx-community/whisper-small` / `ggml-small-q5_1`) | Web / Native whisper.cpp | ~240 MB – 320 MB | 4 GB+ | MIT |
| Qwen 2.5 0.5B Instruct (`Q4_K_M.gguf`) | Web `@wllama/wllama` | ~405 MB | 4 GB+ | Apache-2.0 |
| Qwen 2.5 1.5B Instruct (`Q4_K_M.gguf`) | Native Android `llama.cpp` | ~1.12 GB | 6 GB+ | Apache-2.0 |
| Gemini Multimodal Fallback | Optional Server Proxy | 0 MB (Cloud) | Minimal | Requires `GEMINI_API_KEY` on backend server |

---

## Building From Source

### Prerequisites
- **Node.js 20+** and `npm`
- **JDK 17** (for Android Gradle builds)
- **Android SDK** (`compileSdk 34`, `build-tools 34.0.0`) and **Gradle 8.7** (note: this repository builds `/android` with `gradle -p android` rather than a committed `gradlew` binary)

### 1. Run Web / Express Preview Locally
```bash
npm install
npm run lint
npm run build
npm run dev
```
Open `http://localhost:3000`. Environment variables are documented in `.env.example`.

If you want optional Firebase Auth/Firestore sync locally, copy `firebase-applet-config.example.json` to `firebase-applet-config.json` with your Firebase project values (optional — Local-Only Mode works completely offline).

### 2. Sync Web Bundle into Android & Compile APK
```bash
npm run build:android
gradle -p android testDebugUnitTest assembleDebug
```
For a signed release APK:
```bash
export MNEMOSYNE_KEYSTORE_PATH="/path/to/release.jks"
export MNEMOSYNE_KEYSTORE_PASSWORD="..."
export MNEMOSYNE_KEY_ALIAS="..."
export MNEMOSYNE_KEY_PASSWORD="..."
gradle -p android assembleRelease
```

---

## GitHub Actions Automated Releases

Workflow: `.github/workflows/android-apk.yml`

- **Every push to `main` / manual dispatch:** Runs `npm run lint`, `npm run build`, core archive TypeScript tests (`scripts/verify-archive-core.ts`), Android JVM unit tests (`testDebugUnitTest`), builds a clearly labeled testing APK (`MNEMOSYNE-Brain-Castle-...-testing-debug.apk`), computes `SHA256SUMS.txt`, and uploads build artifacts.
- **Git tags `v*` (e.g., `git tag v1.0.0 && git push origin v1.0.0`):** Decodes your release keystore from GitHub Secrets (`MNEMOSYNE_KEYSTORE_BASE64`, `MNEMOSYNE_KEYSTORE_PASSWORD`, `MNEMOSYNE_KEY_ALIAS`, `MNEMOSYNE_KEY_PASSWORD`), compiles the signed `MNEMOSYNE-Brain-Castle-v1.0.0.apk`, generates `SHA256SUMS.txt`, and publishes a GitHub Release automatically.

---

## Troubleshooting

- **Google Sign-In inside standalone APK:** Google Sign-In requires a Firebase-authorized web domain; inside offline/standalone APK builds, use **Local-Only Mode** or configure authorized domains in Firebase Console.
- **Android 12+ battery killers (Realme UI / ColorOS / MIUI):** Exclude `MNEMOSYNE: Brain Castle` from battery optimization and enable background activity in **Settings -> Android Launcher & System Architecture** if screen-off capture pauses.
- **Safe 2D Fallback:** If WebGL memory runs low on older GPUs, switch seamlessly between **Castle (3D)** and **Castle Atlas (2D)** without affecting recording or data.

See [`PRIVACY.md`](PRIVACY.md), [`SECURITY.md`](SECURITY.md), [`CHANGELOG.md`](CHANGELOG.md), and [`CONTRIBUTING.md`](CONTRIBUTING.md) for full details.
