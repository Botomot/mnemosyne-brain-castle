# Contributing to MNEMOSYNE: Brain Castle

Thank you for helping improve MNEMOSYNE: Brain Castle!

## Development Workflow

1. Fork the repository and create a feature branch from `main`.
2. Install dependencies with `npm install`.
3. Never commit API keys, Firebase private service accounts, `.jks` keystores, voice recordings, database exports, or personal transcripts.
4. Keep user data backward-compatible:
   - Never drop or destructively alter `brain_castle_db` (IndexedDB) or `brain_castle_native.db` (Room SQLite) schemas without a tested non-destructive migration.
   - Preserve existing permanent room IDs (`knowledge_library`, `idea_workshop`, `experience_archive`, `identity_chamber`, `unsorted_hall`, `temporary_storage`).
   - Preserve the `Brain Castle/Daily Transcripts/YYYY-MM-DD DayName/HH-00 AM - HH-00 PM/transcript.txt` folder layout.

## Required Checks Before Opening a Pull Request

```bash
npm run lint
npm run build
npx tsx scripts/verify-archive-core.ts
```

If you modify files under `/android`, also run (with Android SDK + Gradle 8.7):

```bash
npm run build:android
gradle -p android testDebugUnitTest assembleDebug
```

## Branding Assets

The master branding source lives at `public/branding/mnemosyne-logo.png` (and simplified app icon `public/branding/mnemosyne-icon.png`). To regenerate scaled Android densities from a master logo, see `scripts/sync-branding-assets.sh`.
