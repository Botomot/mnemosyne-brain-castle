# Privacy Policy & Android Permissions Summary

**MNEMOSYNE: Brain Castle** is designed as an **offline-first personal sanctuary**. You do not need an account, cloud server, or internet connection to use the application.

## Data Storage & Ownership

- **Local-Only Mode (Default):** Memories, relationships, hourly daily transcripts, owner profiles, and encrypted speaker voiceprints stay strictly on your device (`IndexedDB`, Android Room SQLite, and user-authorized `Brain Castle/Daily Transcripts` storage).
- **No Built-In Telemetry:** MNEMOSYNE does not include advertising SDKs, analytics trackers, or hidden background telemetry uploads.
- **Optional Google Sign-In & Cloud Sync:** Signing in with Google only links your identity; cloud synchronization of structured text memories remains **off by default** until you explicitly enable it. Raw audio chunks and encrypted voiceprints are never synced automatically.
- **Optional Gemini Server Proxy:** Audio or text is sent to Gemini only if you configure a backend proxy (`GEMINI_API_KEY` server-side) and enable cloud/fallback processing.

## Android Permissions Explained

| Permission | Why It Is Requested | When Used |
|---|---|---|
| `RECORD_AUDIO` | Voice capture, continuous meeting/note transcription, and optional owner voiceprint enrollment | Only when you explicitly start a recording (`Capture`) or sample enrollment |
| `FOREGROUND_SERVICE` & `FOREGROUND_SERVICE_MICROPHONE` | Keeps user-initiated continuous capture and hourly transcript saving alive cleanly during screen-off or multitasking | Active strictly while you are recording, accompanied by an interactive Pause/Resume/Stop notification |
| `POST_NOTIFICATIONS` | Displays the required foreground microphone recording status & pause/stop controls on Android 13+ | While recording is active |
| `INTERNET` & `ACCESS_NETWORK_STATE` | Optional Google Sign-In, optional Firestore memory sync, optional on-device model downloads initiated by you, or optional server-proxy AI processing | Only on user action or opted-in cloud sync |
| `RECEIVE_BOOT_COMPLETED` | Reschedules interrupted background transcription/processing queue items after reboot | Never starts microphone recording automatically on boot |
| `MANAGE_EXTERNAL_STORAGE` / Scoped Folder Access | Optional user-authorized folder write access for `Brain Castle/Daily Transcripts/.../transcript.txt` on Android 11+ | Only when saving plain-text transcripts locally |

## Biometric Voice Data

Owner and speaker voice samples remain strictly on your device, stored as encrypted AES-GCM voiceprint vectors for speaker attribution (labeling who spoke in transcripts). They can be wiped completely at any time from **Settings -> Speaker Identity**.
