# Changelog

All notable changes to **MNEMOSYNE: Brain Castle** are documented in this file.

## [1.1.0] — Android Microphone, Voice Enrollment & Expandable Login Fixes

### Fixed
- **Owner Voice Enrollment & WebView Microphone Capture:** Updated `MainCastleActivity.onPermissionRequest` to request Android `RECORD_AUDIO` + `POST_NOTIFICATIONS` at runtime and grant `RESOURCE_AUDIO_CAPTURE` once allowed, fixing `"Permission denied"` during Voice Enrollment on Android phones.
- **Native Foreground Recording Launch:** `CastleJsBridge` and `App.tsx` now cleanly handle the system runtime permission dialog and immediately update recording status on `onResume` / grant without false start failures.
- **Standalone APK Google Login Protection:** Added `isStandaloneAndroidAppOrigin()` guard in `firebaseClient.ts` and `shouldOverrideUrlLoading` / `onCreateWindow` URL containment in `MainCastleActivity.kt` so tapping Google Sign-In in standalone APK builds never traps the WebView on `"The requested action is invalid."`.
- **Always-On Background Microphone Controls:** Added 1-tap **"Allow Mic & Notifications"** and **"Allow Background Always (Battery Unrestricted)"** buttons inside Onboarding, Capture, and Settings along with guidance explaining Android 11+ foreground service + battery exemption behavior.

### Changed
- **Decluttered Expandable Onboarding & Login Window:** Redesigned the setup and Google login step with collapsible accordions so mobile screens stay clean and spacious.
- **Version Bump:** Updated `versionName` to `1.1.0` and `versionCode` to `2`.

## [1.0.0] — Initial Public Release

### Added
- **Official MNEMOSYNE: Brain Castle 1.0 Identity:** Official emblem branding, simplified adaptive Android launcher icon (`mipmap-*` and vector `anydpi-v26`), native animated splash screen, and Release About panel inside Settings.
- **Installable Android Packaging (`com.mnemosyne.braincastle`):** Native Android host configured with `WebViewAssetLoader` (`https://appassets.androidplatform.net/assets/www/`), edge-to-edge system bars, isolated `:recording` foreground microphone service, Room WAL storage, and release signing configuration via Gradle environment/properties.
- **Automatic Hourly Plain-Text Transcript Archive:** Continuous recording across hourly and midnight boundaries saving chronological transcripts under `Brain Castle/Daily Transcripts/YYYY-MM-DD DayName/HH-00 AM - HH-00 PM/transcript.txt`.
- **Retroactive Speaker Rename Support:** Configurable permission toggle allowing speaker assignments and merges inside the app to update saved person numbers in completed 1-hour transcript files cleanly.
- **First-Launch Owner Sanctuary Onboarding:** Permanent Owner ID creation, strictly decoupled Local-Only vs. optional Google Sign-In modes, and optional AES-GCM encrypted primary voiceprint enrollment.
- **GitHub Actions CI/CD:** Automated web type-check, bundle hygiene check, unit tests, SHA-256 checksums, testing debug APK artifacts, and signed release APK publishing on `v*` tags.
