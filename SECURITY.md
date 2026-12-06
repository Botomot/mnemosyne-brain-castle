# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in **MNEMOSYNE: Brain Castle**, please report it privately via GitHub Security Advisories or contact the repository maintainers directly rather than opening a public issue with exploit details.

## Security Architecture & Secret Handling

1. **No Embedded Private API Keys:** `GEMINI_API_KEY` must exist **only** in the backend Express proxy environment (`server.ts`) and is never bundled into the frontend `dist/` output or Android APK.
2. **Release Signing Keystores:**
   - Release `.jks` keystores and passwords must never be committed to source control (`.gitignore` excludes `*.jks`, `*.keystore`, and `keystore.properties`).
   - GitHub Actions release signing uses encrypted repository secrets (`MNEMOSYNE_KEYSTORE_BASE64`, `MNEMOSYNE_KEYSTORE_PASSWORD`, `MNEMOSYNE_KEY_ALIAS`, `MNEMOSYNE_KEY_PASSWORD`) decoded temporarily to `$RUNNER_TEMP` and deleted immediately after build completion.
3. **Biometric Voiceprint Isolation:**
   - Speaker voiceprints are encrypted locally using AES-GCM (`IndexedDB` Web Crypto on web / Android Keystore AES-256-GCM on native Android).
   - Voiceprints are used solely for local speaker attribution in transcripts and **never** for authentication or account unlock.
4. **Database & Audio Integrity:**
   - Temporary audio buffers are deleted only after verified read-back confirmation of saved records in IndexedDB or Room SQLite.
