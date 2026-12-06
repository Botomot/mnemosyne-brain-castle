import {
  AudioChunk,
  AudioSession,
  CastleExportBundle,
  CastleWorldState,
  ContextEntity,
  ContextEntityType,
  ConversationRecord,
  DailyTranscriptEntry,
  IdentityMergeEvent,
  Memory,
  MemoryLocation,
  MemoryLocationBase,
  MemoryRelationship,
  OwnerProfile,
  OwnerStorageConfig,
  PermanentRoomId,
  ProcessingJob,
  SpeakerProfile,
  SpeakerSampleClip,
  StorageStatus,
  TranscriptFileArchiveStatus,
  TranscriptWriteQueueItem,
  UserAccountState,
  UserSettings,
} from "../types/brainCastle";
import { createStarterMemories } from "../data/seedMemories";
import {
  assignSpatialLocation,
  clusterAllMemoriesSpatially,
} from "../services/spatialPlacement";
import { clearBiometricEncryptionKey } from "../services/voiceCryptoVault";

const DB_NAME = "brain_castle_db";
const DB_VERSION = 6;

const STORES = {
  OWNER_PROFILES: "ownerProfiles",
  MEMORIES: "memories",
  RELATIONSHIPS: "relationships",
  AUDIO_SESSIONS: "audioSessions",
  AUDIO_CHUNKS: "audioChunks",
  PROCESSING_JOBS: "processingJobs",
  SPEAKER_PROFILES: "speakerProfiles",
  SPEAKER_SAMPLES: "speakerSamples",
  CONVERSATIONS: "conversations",
  CONTEXT_ENTITIES: "contextEntities",
  IDENTITY_EVENTS: "identityEvents",
  DAILY_TRANSCRIPTS: "dailyTranscripts",
  TRANSCRIPT_WRITE_QUEUE: "transcriptWriteQueue",
  SETTINGS: "settings",
  CASTLE_STATE: "castleState",
  META: "meta",
} as const;

export const DEFAULT_SETTINGS: UserSettings = {
  id: "default",
  processingMode: "local_first",
  allowGeminiFallback: true,
  processingIntensity: "balanced",
  localSpeechModelId: "whisper-small-q8",
  localLlmModelId: "qwen2.5-0.5b-q4",
  speechLanguageHint: "auto",
  selectedTextModel: "gemini-4-hydrogen",
  selectedTranscribeModel: "gemini-4-hydrogen",
  includeActionItems: true,
  autoDeleteVerifiedAudio: true,
  retentionHours: 0,
  audioQualityKbps: 64,
  chunkDurationSec: 15,
  micSensitivityMode: "standard",
  speakerIdentificationEnabled: true,
  speakerSampleRetentionDays: 30,
  storeUnknownSpeakerSamples: true,
  maxStorageMb: 250,
  semanticSearchEnabled: false,
  reducedMotion: false,
  lowPerformanceMode: false,
  cloudUploadDisclosed: false,
  highContrastReading: false,
  launcherHomeMode: false,
  transcriptArchiveEnabled: true,
  allowRetroactiveSpeakerRenameInSavedTranscripts: true,
};

export function createDefaultStorageConfig(
  mode: OwnerStorageConfig["mode"] = "local_only"
): OwnerStorageConfig {
  return {
    mode,
    cloudSyncEnabled: false,
    audioBackupOptIn: false,
    localArchiveEnabled: true,
    updatedAt: new Date().toISOString(),
  };
}

export function createDefaultAccountState(ownerId = ""): UserAccountState {
  const now = new Date().toISOString();
  return {
    ownerId,
    userId: ownerId || "local_owner",
    mode: "local",
    cloudSyncEnabled: false,
    audioBackupOptIn: false,
    onboardingCompleted: false,
    voiceEnrollmentPrompted: false,
    micExplainedCompleted: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function generatePermanentOwnerId(): string {
  return `owner_${crypto.randomUUID()}`;
}

function accountMetaKeyForOwner(ownerId?: string): string {
  return ownerId ? `account_state_${ownerId}` : "account_state";
}

function settingsKeyForOwner(ownerId?: string): string {
  return ownerId ? `settings_${ownerId}` : "default";
}

function worldKeyForOwner(ownerId?: string): string {
  return ownerId ? `world_${ownerId}` : "default";
}

let dbPromise: Promise<IDBDatabase> | null = null;

export function resetCastleDbConnectionForTests(): void {
  dbPromise = null;
}

export function openCastleDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction;

      if (!db.objectStoreNames.contains(STORES.OWNER_PROFILES)) {
        const ownerStore = db.createObjectStore(STORES.OWNER_PROFILES, {
          keyPath: "id",
        });
        ownerStore.createIndex("linkedGoogleUid", "linkedGoogleUid", {
          unique: false,
        });
      }

      if (!db.objectStoreNames.contains(STORES.MEMORIES)) {
        const store = db.createObjectStore(STORES.MEMORIES, { keyPath: "id" });
        store.createIndex("room", "room", { unique: false });
        store.createIndex("fingerprint", "fingerprint", { unique: false });
        store.createIndex("updatedAt", "updatedAt", { unique: false });
        store.createIndex("ownerId", "ownerId", { unique: false });
      } else if (tx) {
        const store = tx.objectStore(STORES.MEMORIES);
        if (event.oldVersion < 2) {
          if (!store.indexNames.contains("room")) {
            store.createIndex("room", "room", { unique: false });
          }
          if (!store.indexNames.contains("fingerprint")) {
            store.createIndex("fingerprint", "fingerprint", { unique: false });
          }
          if (!store.indexNames.contains("updatedAt")) {
            store.createIndex("updatedAt", "updatedAt", { unique: false });
          }
        }
        if (!store.indexNames.contains("ownerId")) {
          store.createIndex("ownerId", "ownerId", { unique: false });
        }
      }

      if (!db.objectStoreNames.contains(STORES.RELATIONSHIPS)) {
        const relStore = db.createObjectStore(STORES.RELATIONSHIPS, {
          keyPath: "id",
        });
        relStore.createIndex("sourceMemoryId", "sourceMemoryId", {
          unique: false,
        });
        relStore.createIndex("targetMemoryId", "targetMemoryId", {
          unique: false,
        });
      }

      if (!db.objectStoreNames.contains(STORES.AUDIO_SESSIONS)) {
        const sessStore = db.createObjectStore(STORES.AUDIO_SESSIONS, {
          keyPath: "id",
        });
        sessStore.createIndex("ownerId", "ownerId", { unique: false });
      } else if (tx) {
        const sessStore = tx.objectStore(STORES.AUDIO_SESSIONS);
        if (!sessStore.indexNames.contains("ownerId")) {
          sessStore.createIndex("ownerId", "ownerId", { unique: false });
        }
      }

      if (!db.objectStoreNames.contains(STORES.AUDIO_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORES.AUDIO_CHUNKS, {
          keyPath: "id",
        });
        chunkStore.createIndex("sessionId", "sessionId", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.PROCESSING_JOBS)) {
        const jobStore = db.createObjectStore(STORES.PROCESSING_JOBS, {
          keyPath: "id",
        });
        jobStore.createIndex("sessionId", "sessionId", { unique: false });
        jobStore.createIndex("status", "status", { unique: false });
      }

      // v3 Non-destructive additions: Speaker Identity & Persistent Context Engine
      if (!db.objectStoreNames.contains(STORES.SPEAKER_PROFILES)) {
        const spStore = db.createObjectStore(STORES.SPEAKER_PROFILES, {
          keyPath: "id",
        });
        spStore.createIndex("ownerId", "ownerId", { unique: false });
      } else if (tx) {
        const spStore = tx.objectStore(STORES.SPEAKER_PROFILES);
        if (!spStore.indexNames.contains("ownerId")) {
          spStore.createIndex("ownerId", "ownerId", { unique: false });
        }
      }

      if (!db.objectStoreNames.contains(STORES.SPEAKER_SAMPLES)) {
        const sampleStore = db.createObjectStore(STORES.SPEAKER_SAMPLES, {
          keyPath: "id",
        });
        sampleStore.createIndex("speakerId", "speakerId", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.CONVERSATIONS)) {
        const convStore = db.createObjectStore(STORES.CONVERSATIONS, {
          keyPath: "id",
        });
        convStore.createIndex("sessionId", "sessionId", { unique: false });
        convStore.createIndex("capturedAt", "capturedAt", { unique: false });
        convStore.createIndex("ownerId", "ownerId", { unique: false });
      } else if (tx) {
        const convStore = tx.objectStore(STORES.CONVERSATIONS);
        if (!convStore.indexNames.contains("ownerId")) {
          convStore.createIndex("ownerId", "ownerId", { unique: false });
        }
      }

      if (!db.objectStoreNames.contains(STORES.CONTEXT_ENTITIES)) {
        const entStore = db.createObjectStore(STORES.CONTEXT_ENTITIES, {
          keyPath: "id",
        });
        entStore.createIndex("type", "type", { unique: false });
        entStore.createIndex("normalizedKey", "normalizedKey", {
          unique: false,
        });
      }

      if (!db.objectStoreNames.contains(STORES.IDENTITY_EVENTS)) {
        const evStore = db.createObjectStore(STORES.IDENTITY_EVENTS, {
          keyPath: "id",
        });
        evStore.createIndex("timestamp", "timestamp", { unique: false });
      }

      // v5 Non-destructive addition: Owner-scoped Daily Transcript Archive store
      if (!db.objectStoreNames.contains(STORES.DAILY_TRANSCRIPTS)) {
        const trStore = db.createObjectStore(STORES.DAILY_TRANSCRIPTS, {
          keyPath: "id",
        });
        trStore.createIndex("ownerId", "ownerId", { unique: false });
        trStore.createIndex("localDate", "localDate", { unique: false });
        trStore.createIndex("sessionId", "sessionId", { unique: false });
      }

      // v6 Non-destructive addition: Durable pending-write queue for hourly TXT archiving
      if (!db.objectStoreNames.contains(STORES.TRANSCRIPT_WRITE_QUEUE)) {
        const qStore = db.createObjectStore(STORES.TRANSCRIPT_WRITE_QUEUE, {
          keyPath: "id",
        });
        qStore.createIndex("ownerId", "ownerId", { unique: false });
        qStore.createIndex("status", "status", { unique: false });
      }

      if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
        db.createObjectStore(STORES.SETTINGS, { keyPath: "id" });
      }

      // v4 Non-destructive addition: Persistent 3D World Position, Open Doors, Expansions & Preferences
      if (!db.objectStoreNames.contains(STORES.CASTLE_STATE)) {
        db.createObjectStore(STORES.CASTLE_STATE, { keyPath: "id" });
      }

      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: "key" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error("Failed to open Brain Castle IndexedDB."));
    };
  });

  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB request error."));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB transaction error."));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB transaction aborted."));
  });
}

async function resolveActiveOwnerId(explicitOwnerId?: string): Promise<string> {
  if (explicitOwnerId) return explicitOwnerId;
  const db = await openCastleDb();
  const tx = db.transaction(STORES.META, "readonly");
  const activeMeta = await reqToPromise<{ key: string; value: string } | undefined>(
    tx.objectStore(STORES.META).get("active_owner_id")
  );
  if (activeMeta?.value) return activeMeta.value;
  return "";
}

function matchesOwner(
  recordOwnerId: string | undefined,
  activeOwnerId: string
): boolean {
  if (!activeOwnerId) {
    // Before first-time owner creation, only unowned starter records are visible
    return !recordOwnerId;
  }
  return recordOwnerId === activeOwnerId;
}

function assertRecordOwnedBy(
  recordOwnerId: string | undefined,
  activeOwnerId: string,
  entityLabel: string
): void {
  if (!activeOwnerId) return;
  if (recordOwnerId && recordOwnerId !== activeOwnerId) {
    throw new Error(
      `Owner isolation error: ${entityLabel} belongs to another Brain Castle owner.`
    );
  }
}

export function computeMemoryFingerprint(room: string, title: string): string {
  const normalized = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  return `${room}:${normalized}`;
}

export async function getAllOwnerProfiles(): Promise<OwnerProfile[]> {
  const db = await openCastleDb();
  const tx = db.transaction(STORES.OWNER_PROFILES, "readonly");
  const all = await reqToPromise<OwnerProfile[]>(
    tx.objectStore(STORES.OWNER_PROFILES).getAll()
  );
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getActiveOwnerProfile(): Promise<OwnerProfile | null> {
  const db = await openCastleDb();
  const tx = db.transaction([STORES.OWNER_PROFILES, STORES.META], "readonly");
  const activeMeta = await reqToPromise<{ key: string; value: string } | undefined>(
    tx.objectStore(STORES.META).get("active_owner_id")
  );
  if (!activeMeta?.value) return null;
  const profile = await reqToPromise<OwnerProfile | undefined>(
    tx.objectStore(STORES.OWNER_PROFILES).get(activeMeta.value)
  );
  return profile ?? null;
}

export async function getOwnerProfileById(
  ownerId: string
): Promise<OwnerProfile | null> {
  const db = await openCastleDb();
  const tx = db.transaction(STORES.OWNER_PROFILES, "readonly");
  const profile = await reqToPromise<OwnerProfile | undefined>(
    tx.objectStore(STORES.OWNER_PROFILES).get(ownerId)
  );
  return profile ?? null;
}

export async function getOwnerProfileByGoogleUid(
  googleUid: string
): Promise<OwnerProfile | null> {
  const all = await getAllOwnerProfiles();
  return all.find((p) => p.linkedGoogleUid === googleUid) ?? null;
}

/**
 * Establishes or retrieves the single persistent Owner Profile cleanly.
 * Prevents accidental duplicate owner profiles on repeated launches unless
 * `explicitAdditionalOwner` is deliberately requested (e.g. separate Google vault).
 */
export async function createOrEnsureOwnerProfile(options: {
  ownerId?: string;
  displayName: string;
  storageMode?: OwnerStorageConfig["mode"];
  cloudSyncEnabled?: boolean;
  audioBackupOptIn?: boolean;
  linkedGoogleUid?: string;
  linkedEmail?: string;
  photoURL?: string;
  primarySpeakerId?: string;
  onboardingCompleted?: boolean;
  onboardingStepCompleted?: number;
  explicitAdditionalOwner?: boolean;
}): Promise<OwnerProfile> {
  const existingAll = await getAllOwnerProfiles();
  const currentActive = await getActiveOwnerProfile();
  const now = new Date().toISOString();
  const cleanName = options.displayName.trim().slice(0, 80) || "Castle Keeper";

  // Check if a Google UID already owns a distinct profile on this device
  const googleMatched = options.linkedGoogleUid
    ? existingAll.find((p) => p.linkedGoogleUid === options.linkedGoogleUid)
    : undefined;

  let targetExisting: OwnerProfile | null =
    (options.ownerId
      ? existingAll.find((p) => p.id === options.ownerId) ?? null
      : null) ||
    googleMatched ||
    (!options.explicitAdditionalOwner
      ? currentActive ?? existingAll[0] ?? null
      : null);

  if (targetExisting) {
    const updated: OwnerProfile = {
      ...targetExisting,
      displayName: cleanName || targetExisting.displayName,
      linkedGoogleUid:
        options.linkedGoogleUid !== undefined
          ? options.linkedGoogleUid
          : targetExisting.linkedGoogleUid,
      linkedEmail:
        options.linkedEmail !== undefined
          ? options.linkedEmail
          : targetExisting.linkedEmail,
      photoURL:
        options.photoURL !== undefined
          ? options.photoURL
          : targetExisting.photoURL,
      primarySpeakerId:
        options.primarySpeakerId ?? targetExisting.primarySpeakerId,
      onboardingCompleted:
        options.onboardingCompleted ?? targetExisting.onboardingCompleted,
      onboardingStepCompleted: Math.max(
        targetExisting.onboardingStepCompleted,
        options.onboardingStepCompleted ?? targetExisting.onboardingStepCompleted
      ),
      storageConfig: {
        ...targetExisting.storageConfig,
        mode: options.storageMode ?? targetExisting.storageConfig.mode,
        cloudSyncEnabled:
          options.cloudSyncEnabled ?? targetExisting.storageConfig.cloudSyncEnabled,
        audioBackupOptIn:
          options.audioBackupOptIn ?? targetExisting.storageConfig.audioBackupOptIn,
        updatedAt: now,
      },
      updatedAt: now,
    };

    const db = await openCastleDb();
    const tx = db.transaction([STORES.OWNER_PROFILES, STORES.META], "readwrite");
    tx.objectStore(STORES.OWNER_PROFILES).put(updated);
    tx.objectStore(STORES.META).put({
      key: "active_owner_id",
      value: updated.id,
    });
    await txDone(tx);
    return updated;
  }

  const newId = options.ownerId || generatePermanentOwnerId();
  const created: OwnerProfile = {
    id: newId,
    displayName: cleanName,
    linkedGoogleUid: options.linkedGoogleUid,
    linkedEmail: options.linkedEmail,
    photoURL: options.photoURL,
    primarySpeakerId: options.primarySpeakerId,
    onboardingCompleted: options.onboardingCompleted ?? false,
    onboardingStepCompleted: options.onboardingStepCompleted ?? 1,
    storageConfig: {
      ...createDefaultStorageConfig(options.storageMode ?? "local_only"),
      cloudSyncEnabled: options.cloudSyncEnabled ?? false,
      audioBackupOptIn: options.audioBackupOptIn ?? false,
    },
    createdAt: now,
    updatedAt: now,
  };

  const db = await openCastleDb();
  const tx = db.transaction(
    [
      STORES.OWNER_PROFILES,
      STORES.META,
      STORES.MEMORIES,
      STORES.RELATIONSHIPS,
      STORES.SETTINGS,
      STORES.CASTLE_STATE,
    ],
    "readwrite"
  );
  tx.objectStore(STORES.OWNER_PROFILES).put(created);
  tx.objectStore(STORES.META).put({
    key: "active_owner_id",
    value: created.id,
  });

  // If this is the very first owner claiming pre-seeded starter memories, bind those starter records cleanly
  if (existingAll.length === 0) {
    const allMems = await reqToPromise<Memory[]>(
      tx.objectStore(STORES.MEMORIES).getAll()
    );
    for (const mem of allMems) {
      if (!mem.ownerId) {
        tx.objectStore(STORES.MEMORIES).put({ ...mem, ownerId: created.id });
      }
    }
    const allRels = await reqToPromise<MemoryRelationship[]>(
      tx.objectStore(STORES.RELATIONSHIPS).getAll()
    );
    for (const rel of allRels) {
      if (!rel.ownerId) {
        tx.objectStore(STORES.RELATIONSHIPS).put({ ...rel, ownerId: created.id });
      }
    }
  } else {
    // Fresh isolated settings & castle spatial state for an additional isolated owner
    tx.objectStore(STORES.SETTINGS).put({
      ...DEFAULT_SETTINGS,
      id: settingsKeyForOwner(created.id),
      ownerId: created.id,
    });
    tx.objectStore(STORES.CASTLE_STATE).put({
      ...createDefaultCastleWorldState(created.id),
    });
  }

  // Ensure owner-scoped account_state exists
  const accState: UserAccountState = {
    ...createDefaultAccountState(created.id),
    ownerDisplayName: created.displayName,
    googleUid: created.linkedGoogleUid,
    email: created.linkedEmail,
    displayName: created.displayName,
    photoURL: created.photoURL,
    mode: created.storageConfig.mode === "google_linked" ? "account" : "local",
    cloudSyncEnabled: created.storageConfig.cloudSyncEnabled,
    audioBackupOptIn: created.storageConfig.audioBackupOptIn,
    onboardingCompleted: created.onboardingCompleted,
  };
  tx.objectStore(STORES.META).put({
    key: accountMetaKeyForOwner(created.id),
    value: accState,
  });
  if (existingAll.length === 0) {
    tx.objectStore(STORES.META).put({
      key: "account_state",
      value: accState,
    });
  }

  await txDone(tx);
  return created;
}

export async function switchActiveOwnerProfile(
  ownerId: string
): Promise<OwnerProfile> {
  const target = await getOwnerProfileById(ownerId);
  if (!target) {
    throw new Error(`Owner profile "${ownerId}" not found.`);
  }
  const db = await openCastleDb();
  const tx = db.transaction(STORES.META, "readwrite");
  tx.objectStore(STORES.META).put({
    key: "active_owner_id",
    value: target.id,
  });
  await txDone(tx);
  return target;
}

export async function saveOwnerProfile(
  profile: OwnerProfile
): Promise<OwnerProfile> {
  const db = await openCastleDb();
  const next: OwnerProfile = {
    ...profile,
    updatedAt: new Date().toISOString(),
  };
  const tx = db.transaction(STORES.OWNER_PROFILES, "readwrite");
  tx.objectStore(STORES.OWNER_PROFILES).put(next);
  await txDone(tx);
  return next;
}

export async function initializeCastleDatabase(): Promise<{
  seeded: boolean;
  migratedSpatialCount: number;
  recoveredJobs: number;
  migratedOwnerId?: string;
}> {
  const db = await openCastleDb();

  const metaTx = db.transaction(
    [
      STORES.META,
      STORES.MEMORIES,
      STORES.OWNER_PROFILES,
      STORES.SPEAKER_PROFILES,
      STORES.AUDIO_SESSIONS,
      STORES.CONVERSATIONS,
    ],
    "readonly"
  );
  const initMeta = await reqToPromise(
    metaTx.objectStore(STORES.META).get("initialized")
  );
  const accountMeta = await reqToPromise<{ key: string; value: UserAccountState } | undefined>(
    metaTx.objectStore(STORES.META).get("account_state")
  );
  const activeOwnerMeta = await reqToPromise<{ key: string; value: string } | undefined>(
    metaTx.objectStore(STORES.META).get("active_owner_id")
  );
  const existingMemories = await reqToPromise<Memory[]>(
    metaTx.objectStore(STORES.MEMORIES).getAll()
  );
  const existingOwners = await reqToPromise<OwnerProfile[]>(
    metaTx.objectStore(STORES.OWNER_PROFILES).getAll()
  );
  const existingSpeakers = await reqToPromise<SpeakerProfile[]>(
    metaTx.objectStore(STORES.SPEAKER_PROFILES).getAll()
  );
  const existingSessions = await reqToPromise<AudioSession[]>(
    metaTx.objectStore(STORES.AUDIO_SESSIONS).getAll()
  );
  const existingConvs = await reqToPromise<ConversationRecord[]>(
    metaTx.objectStore(STORES.CONVERSATIONS).getAll()
  );

  let seeded = false;
  let migratedSpatialCount = 0;
  let migratedOwnerId: string | undefined;

  if (!initMeta && existingMemories.length === 0) {
    const starter = createStarterMemories();
    const positionedMemories = clusterAllMemoriesSpatially(starter.memories);
    const seedTx = db.transaction(
      [STORES.MEMORIES, STORES.RELATIONSHIPS, STORES.SETTINGS, STORES.META],
      "readwrite"
    );
    for (const mem of positionedMemories) {
      seedTx.objectStore(STORES.MEMORIES).put({
        ...mem,
        isFavorite: false,
        isArchived: false,
      });
    }
    for (const rel of starter.relationships) {
      seedTx.objectStore(STORES.RELATIONSHIPS).put(rel);
    }
    seedTx.objectStore(STORES.SETTINGS).put(DEFAULT_SETTINGS);
    seedTx.objectStore(STORES.META).put({
      key: "initialized",
      value: true,
      timestamp: new Date().toISOString(),
    });
    if (!accountMeta) {
      seedTx.objectStore(STORES.META).put({
        key: "account_state",
        value: createDefaultAccountState(""),
      });
    }
    await txDone(seedTx);
    seeded = true;
  } else {
    // Non-destructive v1 -> v2 backfill: assign spatial coordinates & defaults without erasing user records
    const needsBackfill = existingMemories.some(
      (m) =>
        !m.location ||
        m.isFavorite === undefined ||
        m.isArchived === undefined
    );

    if (needsBackfill || !accountMeta) {
      const acc: Memory[] = [];
      const migrateTx = db.transaction(
        [STORES.MEMORIES, STORES.META],
        "readwrite"
      );
      for (const mem of existingMemories) {
        const location = assignSpatialLocation(mem, acc);
        const upgraded: Memory = {
          ...mem,
          location,
          isFavorite: mem.isFavorite ?? false,
          isArchived: mem.isArchived ?? false,
        };
        acc.push(upgraded);
        if (
          !mem.location ||
          mem.isFavorite === undefined ||
          mem.isArchived === undefined
        ) {
          migrateTx.objectStore(STORES.MEMORIES).put(upgraded);
          migratedSpatialCount += 1;
        }
      }

      if (!accountMeta) {
        migrateTx.objectStore(STORES.META).put({
          key: "account_state",
          value: createDefaultAccountState(""),
        });
      }
      await txDone(migrateTx);
    }
  }

  // Non-destructive v4 -> v5 migration for existing pre-v5 Brain Castle users:
  // If no OwnerProfile exists yet, ONLY synthesize one automatically when prior user state/onboarding exists.
  const hasPriorUserInstallation =
    existingOwners.length === 0 &&
    !activeOwnerMeta?.value &&
    Boolean(
      accountMeta?.value?.onboardingCompleted ||
        existingSpeakers.length > 0 ||
        existingSessions.length > 0 ||
        existingConvs.length > 0
    );

  if (hasPriorUserInstallation) {
    const legacyOwnerId =
      accountMeta?.value?.ownerId && accountMeta.value.ownerId !== "local_owner"
        ? accountMeta.value.ownerId
        : generatePermanentOwnerId();
    migratedOwnerId = legacyOwnerId;
    const primarySpeaker = existingSpeakers.find((p) => p.isPrimaryUser);
    const now = new Date().toISOString();
    const prevAcc = accountMeta?.value;
    const legacyProfile: OwnerProfile = {
      id: legacyOwnerId,
      displayName:
        prevAcc?.ownerDisplayName ||
        prevAcc?.displayName ||
        primarySpeaker?.displayName ||
        "Primary User",
      linkedGoogleUid: prevAcc?.googleUid,
      linkedEmail: prevAcc?.email,
      photoURL: prevAcc?.photoURL,
      primarySpeakerId: primarySpeaker?.id,
      onboardingCompleted: Boolean(prevAcc?.onboardingCompleted ?? true),
      onboardingStepCompleted: prevAcc?.onboardingCompleted ? 4 : 1,
      storageConfig: {
        mode: prevAcc?.mode === "account" ? "google_linked" : "local_only",
        cloudSyncEnabled: Boolean(prevAcc?.cloudSyncEnabled),
        audioBackupOptIn: Boolean(prevAcc?.audioBackupOptIn),
        localArchiveEnabled: true,
        updatedAt: now,
      },
      createdAt: prevAcc?.createdAt ?? now,
      updatedAt: now,
    };

    const ownerMigrateTx = db.transaction(
      [
        STORES.OWNER_PROFILES,
        STORES.META,
        STORES.MEMORIES,
        STORES.RELATIONSHIPS,
        STORES.AUDIO_SESSIONS,
        STORES.AUDIO_CHUNKS,
        STORES.PROCESSING_JOBS,
        STORES.SPEAKER_PROFILES,
        STORES.SPEAKER_SAMPLES,
        STORES.CONVERSATIONS,
        STORES.CONTEXT_ENTITIES,
        STORES.IDENTITY_EVENTS,
        STORES.SETTINGS,
        STORES.CASTLE_STATE,
      ],
      "readwrite"
    );

    ownerMigrateTx.objectStore(STORES.OWNER_PROFILES).put(legacyProfile);
    ownerMigrateTx.objectStore(STORES.META).put({
      key: "active_owner_id",
      value: legacyOwnerId,
    });

    const migratedAcc: UserAccountState = {
      ...createDefaultAccountState(legacyOwnerId),
      ...prevAcc,
      ownerId: legacyOwnerId,
      userId: prevAcc?.googleUid || legacyOwnerId,
      ownerDisplayName: legacyProfile.displayName,
      onboardingCompleted: legacyProfile.onboardingCompleted,
      updatedAt: now,
    };
    ownerMigrateTx.objectStore(STORES.META).put({
      key: accountMetaKeyForOwner(legacyOwnerId),
      value: migratedAcc,
    });
    ownerMigrateTx.objectStore(STORES.META).put({
      key: "account_state",
      value: migratedAcc,
    });

    const tagUnownedStore = async <T extends { ownerId?: string }>(
      storeName: string
    ) => {
      const st = ownerMigrateTx.objectStore(storeName);
      const rows = await reqToPromise<T[]>(st.getAll());
      for (const row of rows) {
        if (!row.ownerId) {
          st.put({ ...row, ownerId: legacyOwnerId });
        }
      }
    };

    await Promise.all([
      tagUnownedStore<Memory>(STORES.MEMORIES),
      tagUnownedStore<MemoryRelationship>(STORES.RELATIONSHIPS),
      tagUnownedStore<AudioSession>(STORES.AUDIO_SESSIONS),
      tagUnownedStore<AudioChunk>(STORES.AUDIO_CHUNKS),
      tagUnownedStore<ProcessingJob>(STORES.PROCESSING_JOBS),
      tagUnownedStore<SpeakerProfile>(STORES.SPEAKER_PROFILES),
      tagUnownedStore<SpeakerSampleClip>(STORES.SPEAKER_SAMPLES),
      tagUnownedStore<ConversationRecord>(STORES.CONVERSATIONS),
      tagUnownedStore<ContextEntity>(STORES.CONTEXT_ENTITIES),
      tagUnownedStore<IdentityMergeEvent>(STORES.IDENTITY_EVENTS),
    ]);

    const legacySettings = await reqToPromise<UserSettings | undefined>(
      ownerMigrateTx.objectStore(STORES.SETTINGS).get("default")
    );
    if (legacySettings) {
      ownerMigrateTx.objectStore(STORES.SETTINGS).put({
        ...DEFAULT_SETTINGS,
        ...legacySettings,
        id: settingsKeyForOwner(legacyOwnerId),
        ownerId: legacyOwnerId,
      });
    }
    const legacyWorld = await reqToPromise<CastleWorldState | undefined>(
      ownerMigrateTx.objectStore(STORES.CASTLE_STATE).get("default")
    );
    if (legacyWorld) {
      ownerMigrateTx.objectStore(STORES.CASTLE_STATE).put({
        ...legacyWorld,
        id: worldKeyForOwner(legacyOwnerId),
        ownerId: legacyOwnerId,
      });
    }

    await txDone(ownerMigrateTx);
  } else if (existingOwners.length > 0 && !activeOwnerMeta?.value) {
    // Recovery guard: ensure active_owner_id points to existing owner rather than leaving orphaned state
    const fixTx = db.transaction(STORES.META, "readwrite");
    fixTx.objectStore(STORES.META).put({
      key: "active_owner_id",
      value: existingOwners[0].id,
    });
    await txDone(fixTx);
  }

  // Recover any interrupted recording sessions or mid-flight processing jobs
  const recTx = db.transaction(
    [STORES.AUDIO_SESSIONS, STORES.PROCESSING_JOBS],
    "readwrite"
  );
  const sessions = await reqToPromise<AudioSession[]>(
    recTx.objectStore(STORES.AUDIO_SESSIONS).getAll()
  );
  const jobs = await reqToPromise<ProcessingJob[]>(
    recTx.objectStore(STORES.PROCESSING_JOBS).getAll()
  );

  let recoveredJobs = 0;
  const now = new Date().toISOString();

  for (const session of sessions) {
    if (session.status === "recording" || session.status === "processing") {
      recTx.objectStore(STORES.AUDIO_SESSIONS).put({
        ...session,
        status:
          session.chunkIds.length > 0 || session.rawTextInput
            ? "queued"
            : "captured",
        updatedAt: now,
      });
    }
  }

  for (const job of jobs) {
    if (
      job.status === "transcribing" ||
      job.status === "extracting" ||
      job.status === "saving" ||
      job.status === "verifying"
    ) {
      recTx.objectStore(STORES.PROCESSING_JOBS).put({
        ...job,
        status: "pending",
        lastError:
          "Recovered after interrupted session. Source data preserved safely for retry.",
        updatedAt: now,
      });
      recoveredJobs += 1;
    }
  }

  await txDone(recTx);
  return { seeded, migratedSpatialCount, recoveredJobs, migratedOwnerId };
}

export async function getUserAccountState(
  explicitOwnerId?: string
): Promise<UserAccountState> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction([STORES.META, STORES.OWNER_PROFILES], "readonly");
  const owner = activeOwnerId
    ? await reqToPromise<OwnerProfile | undefined>(
        tx.objectStore(STORES.OWNER_PROFILES).get(activeOwnerId)
      )
    : undefined;
  const scopedEntry = activeOwnerId
    ? await reqToPromise<{ key: string; value: UserAccountState } | undefined>(
        tx.objectStore(STORES.META).get(accountMetaKeyForOwner(activeOwnerId))
      )
    : undefined;
  const legacyEntry = !activeOwnerId
    ? await reqToPromise<{ key: string; value: UserAccountState } | undefined>(
        tx.objectStore(STORES.META).get("account_state")
      )
    : undefined;

  const base = createDefaultAccountState(activeOwnerId);
  const chosen = scopedEntry?.value ?? legacyEntry?.value;
  const merged: UserAccountState = {
    ...base,
    ...(chosen ?? {}),
    ownerId: activeOwnerId || chosen?.ownerId || "",
    ownerDisplayName: owner?.displayName ?? chosen?.ownerDisplayName,
    userId: owner?.linkedGoogleUid || chosen?.googleUid || activeOwnerId || "local_owner",
    googleUid: owner?.linkedGoogleUid ?? chosen?.googleUid,
    email: owner?.linkedEmail ?? chosen?.email,
    displayName: owner?.displayName ?? chosen?.displayName,
    photoURL: owner?.photoURL ?? chosen?.photoURL,
    mode: owner
      ? owner.storageConfig.mode === "google_linked"
        ? "account"
        : "local"
      : chosen?.mode ?? "local",
    cloudSyncEnabled: owner
      ? owner.storageConfig.cloudSyncEnabled
      : Boolean(chosen?.cloudSyncEnabled),
    audioBackupOptIn: owner
      ? owner.storageConfig.audioBackupOptIn
      : Boolean(chosen?.audioBackupOptIn),
    onboardingCompleted: owner
      ? owner.onboardingCompleted
      : Boolean(chosen?.onboardingCompleted),
  };
  return merged;
}

export async function saveUserAccountState(
  account: UserAccountState,
  explicitOwnerId?: string
): Promise<UserAccountState> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  if (account.ownerId && account.ownerId !== "local_owner") {
    assertRecordOwnedBy(account.ownerId, activeOwnerId, "Account state");
  }
  const db = await openCastleDb();
  const next: UserAccountState = {
    ...account,
    ownerId: activeOwnerId,
    updatedAt: new Date().toISOString(),
  };
  const tx = db.transaction([STORES.META, STORES.OWNER_PROFILES], "readwrite");
  if (activeOwnerId) {
    tx.objectStore(STORES.META).put({
      key: accountMetaKeyForOwner(activeOwnerId),
      value: next,
    });
    const existingOwner = await reqToPromise<OwnerProfile | undefined>(
      tx.objectStore(STORES.OWNER_PROFILES).get(activeOwnerId)
    );
    if (existingOwner) {
      tx.objectStore(STORES.OWNER_PROFILES).put({
        ...existingOwner,
        displayName:
          next.ownerDisplayName || next.displayName || existingOwner.displayName,
        linkedGoogleUid: next.googleUid,
        linkedEmail: next.email,
        photoURL: next.photoURL,
        onboardingCompleted: next.onboardingCompleted,
        storageConfig: {
          ...existingOwner.storageConfig,
          mode: next.mode === "account" ? "google_linked" : "local_only",
          cloudSyncEnabled: next.cloudSyncEnabled,
          audioBackupOptIn: next.audioBackupOptIn,
          updatedAt: next.updatedAt,
        },
        updatedAt: next.updatedAt,
      });
    }
  } else {
    tx.objectStore(STORES.META).put({
      key: "account_state",
      value: next,
    });
  }
  await txDone(tx);
  return next;
}

export async function getAllMemories(explicitOwnerId?: string): Promise<Memory[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.MEMORIES, "readonly");
  const all = await reqToPromise<Memory[]>(tx.objectStore(STORES.MEMORIES).getAll());
  return all
    .filter((m) => matchesOwner(m.ownerId, activeOwnerId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function saveMemory(
  memory: Memory,
  explicitOwnerId?: string
): Promise<Memory> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(memory.ownerId, activeOwnerId, "Memory");
  const existing = await getAllMemories(activeOwnerId);
  const prev = existing.find((m) => m.id === memory.id);
  const location = assignSpatialLocation(memory, existing);
  if (
    prev?.location &&
    location.customMoved &&
    !location.originalLocation &&
    !prev.location.originalLocation
  ) {
    const { originalLocation: _omitted, ...base } = prev.location;
    location.originalLocation = base;
  } else if (prev?.location?.originalLocation && !location.originalLocation) {
    location.originalLocation = prev.location.originalLocation;
  }

  const db = await openCastleDb();
  const tx = db.transaction(STORES.MEMORIES, "readwrite");
  const existingGlobal = await reqToPromise<Memory | undefined>(
    tx.objectStore(STORES.MEMORIES).get(memory.id)
  );
  if (existingGlobal) {
    assertRecordOwnedBy(existingGlobal.ownerId, activeOwnerId, "Memory");
  }

  const record: Memory = {
    ...memory,
    ownerId: activeOwnerId || memory.ownerId,
    location,
    isFavorite: memory.isFavorite ?? false,
    isArchived: memory.isArchived ?? false,
    fingerprint: computeMemoryFingerprint(memory.room, memory.title),
    updatedAt: new Date().toISOString(),
  };
  tx.objectStore(STORES.MEMORIES).put(record);
  await txDone(tx);
  return record;
}

export async function moveMemoryLocation(options: {
  memoryId: string;
  targetRoomId: PermanentRoomId;
  areaId: string;
  areaLabel: string;
  shelfId: string;
  shelfLabel: string;
  drawerId?: string;
  drawerLabel?: string;
  sectionIndex?: number;
}): Promise<Memory> {
  const activeOwnerId = await resolveActiveOwnerId();
  const all = await getAllMemories(activeOwnerId);
  const mem = all.find((m) => m.id === options.memoryId);
  if (!mem) throw new Error("Memory not found for active owner.");

  const baseLocation: MemoryLocationBase | undefined =
    mem.location?.originalLocation ??
    (mem.location
      ? (() => {
          const { originalLocation: _ignored, ...rest } = mem.location;
          return rest;
        })()
      : undefined);

  const occupied = all.filter(
    (other) =>
      other.id !== mem.id &&
      !other.isArchived &&
      other.room === options.targetRoomId &&
      other.location?.drawerId === options.drawerId &&
      other.location?.areaId === options.areaId
  ).length;

  const nextLocation: MemoryLocation = {
    roomId: options.targetRoomId,
    areaId: options.areaId,
    areaLabel: options.areaLabel,
    shelfId: options.shelfId,
    shelfLabel: options.shelfLabel,
    objectType: mem.location?.objectType ?? "book",
    placementIndex: occupied,
    customMoved: true,
    drawerId: options.drawerId,
    drawerLabel: options.drawerLabel,
    sectionIndex: options.sectionIndex ?? Math.floor(occupied / 12),
    originalLocation: baseLocation,
  };

  const updated: Memory = {
    ...mem,
    ownerId: mem.ownerId || activeOwnerId || undefined,
    room: options.targetRoomId,
    location: nextLocation,
    version: mem.version + 1,
    updatedAt: new Date().toISOString(),
  };

  const db = await openCastleDb();
  const tx = db.transaction(STORES.MEMORIES, "readwrite");
  tx.objectStore(STORES.MEMORIES).put({
    ...updated,
    fingerprint: computeMemoryFingerprint(updated.room, updated.title),
  });
  await txDone(tx);
  return updated;
}

export async function restoreMemoryOriginalLocation(
  memoryId: string
): Promise<Memory> {
  const activeOwnerId = await resolveActiveOwnerId();
  const all = await getAllMemories(activeOwnerId);
  const mem = all.find((m) => m.id === memoryId);
  if (!mem) throw new Error("Memory not found for active owner.");
  if (!mem.location?.originalLocation) {
    return mem;
  }

  const orig = mem.location.originalLocation;
  const restored: Memory = {
    ...mem,
    ownerId: mem.ownerId || activeOwnerId || undefined,
    room: orig.roomId,
    location: {
      ...orig,
      customMoved: false,
    },
    version: mem.version + 1,
    updatedAt: new Date().toISOString(),
  };

  const db = await openCastleDb();
  const tx = db.transaction(STORES.MEMORIES, "readwrite");
  tx.objectStore(STORES.MEMORIES).put({
    ...restored,
    fingerprint: computeMemoryFingerprint(restored.room, restored.title),
  });
  await txDone(tx);
  return restored;
}

export async function reclusterAllMemories(): Promise<Memory[]> {
  const activeOwnerId = await resolveActiveOwnerId();
  const existing = await getAllMemories(activeOwnerId);
  const reclustered = clusterAllMemoriesSpatially(existing, true);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.MEMORIES, "readwrite");
  const store = tx.objectStore(STORES.MEMORIES);
  for (const mem of reclustered) {
    store.put({ ...mem, ownerId: mem.ownerId || activeOwnerId || undefined });
  }
  await txDone(tx);
  return reclustered;
}

export async function saveMemoriesBatch(
  memories: Memory[],
  explicitOwnerId?: string
): Promise<Memory[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const existing = await getAllMemories(activeOwnerId);
  const existingFingerprints = new Set(existing.map((m) => m.fingerprint));
  const placementPool = [...existing];
  const saved: Memory[] = [];

  const tx = db.transaction(STORES.MEMORIES, "readwrite");
  const store = tx.objectStore(STORES.MEMORIES);

  for (const mem of memories) {
    assertRecordOwnedBy(mem.ownerId, activeOwnerId, "Memory");
    const fp = computeMemoryFingerprint(mem.room, mem.title);
    const duplicateSameJob = existing.find(
      (e) =>
        (mem.sourceJobId &&
          e.sourceJobId === mem.sourceJobId &&
          e.fingerprint === fp) ||
        e.id === mem.id
    );
    if (duplicateSameJob) {
      saved.push(duplicateSameJob);
      continue;
    }

    const assignedRoom =
      existingFingerprints.has(fp) && mem.room !== "unsorted_hall"
        ? "unsorted_hall"
        : mem.room;

    const prepared: Memory = {
      ...mem,
      ownerId: activeOwnerId || mem.ownerId,
      fingerprint: fp,
      room: assignedRoom,
      isFavorite: mem.isFavorite ?? false,
      isArchived: mem.isArchived ?? false,
      reviewReason:
        existingFingerprints.has(fp) && !mem.reviewReason
          ? "Possible duplicate of an existing memory in the castle. Review and merge or keep both."
          : mem.reviewReason,
      confirmationStatus:
        existingFingerprints.has(fp) ? "pending" : mem.confirmationStatus,
    };

    prepared.location = assignSpatialLocation(prepared, placementPool);
    placementPool.push(prepared);
    store.put(prepared);
    saved.push(prepared);
  }

  await txDone(tx);
  return saved;
}

export async function verifyMemoriesSaved(
  memoryIds: string[],
  explicitOwnerId?: string
): Promise<boolean> {
  if (memoryIds.length === 0) return true;
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.MEMORIES, "readonly");
  const store = tx.objectStore(STORES.MEMORIES);

  for (const id of memoryIds) {
    const found = await reqToPromise<Memory | undefined>(store.get(id));
    if (
      !found ||
      !found.id ||
      !found.title ||
      !found.content ||
      !matchesOwner(found.ownerId, activeOwnerId)
    ) {
      return false;
    }
  }
  return true;
}

export async function deleteMemory(memoryId: string): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId();
  const db = await openCastleDb();
  const tx = db.transaction([STORES.MEMORIES, STORES.RELATIONSHIPS], "readwrite");
  const mem = await reqToPromise<Memory | undefined>(
    tx.objectStore(STORES.MEMORIES).get(memoryId)
  );
  if (mem) {
    assertRecordOwnedBy(mem.ownerId, activeOwnerId, "Memory");
    tx.objectStore(STORES.MEMORIES).delete(memoryId);
  }

  const rels = await reqToPromise<MemoryRelationship[]>(
    tx.objectStore(STORES.RELATIONSHIPS).getAll()
  );
  for (const rel of rels) {
    if (
      matchesOwner(rel.ownerId, activeOwnerId) &&
      (rel.sourceMemoryId === memoryId || rel.targetMemoryId === memoryId)
    ) {
      tx.objectStore(STORES.RELATIONSHIPS).delete(rel.id);
    }
  }
  await txDone(tx);
}

export async function getAllRelationships(
  explicitOwnerId?: string
): Promise<MemoryRelationship[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.RELATIONSHIPS, "readonly");
  const all = await reqToPromise<MemoryRelationship[]>(
    tx.objectStore(STORES.RELATIONSHIPS).getAll()
  );
  return all.filter((r) => matchesOwner(r.ownerId, activeOwnerId));
}

export async function saveRelationship(
  rel: MemoryRelationship,
  explicitOwnerId?: string
): Promise<MemoryRelationship> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(rel.ownerId, activeOwnerId, "Memory relationship");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.RELATIONSHIPS, "readwrite");
  const existing = await reqToPromise<MemoryRelationship | undefined>(
    tx.objectStore(STORES.RELATIONSHIPS).get(rel.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Memory relationship");
  }
  const record: MemoryRelationship = {
    ...rel,
    ownerId: activeOwnerId || rel.ownerId,
  };
  tx.objectStore(STORES.RELATIONSHIPS).put(record);
  await txDone(tx);
  return record;
}

export async function deleteRelationship(id: string): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId();
  const db = await openCastleDb();
  const tx = db.transaction(STORES.RELATIONSHIPS, "readwrite");
  const existing = await reqToPromise<MemoryRelationship | undefined>(
    tx.objectStore(STORES.RELATIONSHIPS).get(id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Memory relationship");
    tx.objectStore(STORES.RELATIONSHIPS).delete(id);
  }
  await txDone(tx);
}

export async function saveAudioSession(
  session: AudioSession,
  explicitOwnerId?: string
): Promise<AudioSession> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(session.ownerId, activeOwnerId, "Audio session");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.AUDIO_SESSIONS, "readwrite");
  const existing = await reqToPromise<AudioSession | undefined>(
    tx.objectStore(STORES.AUDIO_SESSIONS).get(session.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Audio session");
  }
  const record: AudioSession = {
    ...session,
    ownerId: activeOwnerId || session.ownerId,
  };
  tx.objectStore(STORES.AUDIO_SESSIONS).put(record);
  await txDone(tx);
  return record;
}

export async function getAllAudioSessions(
  explicitOwnerId?: string
): Promise<AudioSession[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.AUDIO_SESSIONS, "readonly");
  const list = await reqToPromise<AudioSession[]>(
    tx.objectStore(STORES.AUDIO_SESSIONS).getAll()
  );
  return list
    .filter((s) => matchesOwner(s.ownerId, activeOwnerId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveAudioChunk(
  chunk: AudioChunk,
  explicitOwnerId?: string
): Promise<AudioChunk> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(chunk.ownerId, activeOwnerId, "Audio chunk");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.AUDIO_CHUNKS, "readwrite");
  const existing = await reqToPromise<AudioChunk | undefined>(
    tx.objectStore(STORES.AUDIO_CHUNKS).get(chunk.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Audio chunk");
  }
  const record: AudioChunk = {
    ...chunk,
    ownerId: activeOwnerId || chunk.ownerId,
  };
  tx.objectStore(STORES.AUDIO_CHUNKS).put(record);
  await txDone(tx);
  return record;
}

export async function getChunksForSession(
  sessionId: string,
  explicitOwnerId?: string
): Promise<AudioChunk[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction([STORES.AUDIO_CHUNKS, STORES.AUDIO_SESSIONS], "readonly");
  const session = await reqToPromise<AudioSession | undefined>(
    tx.objectStore(STORES.AUDIO_SESSIONS).get(sessionId)
  );
  if (session && !matchesOwner(session.ownerId, activeOwnerId)) {
    return [];
  }
  const idx = tx.objectStore(STORES.AUDIO_CHUNKS).index("sessionId");
  const chunks = await reqToPromise<AudioChunk[]>(idx.getAll(sessionId));
  return chunks
    .filter((c) => matchesOwner(c.ownerId ?? session?.ownerId, activeOwnerId))
    .sort((a, b) => a.index - b.index);
}

export async function getAllAudioChunksMeta(
  explicitOwnerId?: string
): Promise<Omit<AudioChunk, "blob">[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction([STORES.AUDIO_CHUNKS, STORES.AUDIO_SESSIONS], "readonly");
  const [all, sessions] = await Promise.all([
    reqToPromise<AudioChunk[]>(tx.objectStore(STORES.AUDIO_CHUNKS).getAll()),
    reqToPromise<AudioSession[]>(tx.objectStore(STORES.AUDIO_SESSIONS).getAll()),
  ]);
  const sessionOwnerById = new Map(sessions.map((s) => [s.id, s.ownerId]));
  return all
    .filter((c) =>
      matchesOwner(c.ownerId ?? sessionOwnerById.get(c.sessionId), activeOwnerId)
    )
    .map(({ blob: _b, ...meta }) => meta);
}

export async function deleteAudioDataForSession(sessionId: string): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId();
  const db = await openCastleDb();
  const tx = db.transaction(
    [STORES.AUDIO_CHUNKS, STORES.AUDIO_SESSIONS],
    "readwrite"
  );
  const session = await reqToPromise<AudioSession | undefined>(
    tx.objectStore(STORES.AUDIO_SESSIONS).get(sessionId)
  );
  if (session) {
    assertRecordOwnedBy(session.ownerId, activeOwnerId, "Audio session");
  }
  const idx = tx.objectStore(STORES.AUDIO_CHUNKS).index("sessionId");
  const chunks = await reqToPromise<AudioChunk[]>(idx.getAll(sessionId));
  for (const chunk of chunks) {
    assertRecordOwnedBy(
      chunk.ownerId ?? session?.ownerId,
      activeOwnerId,
      "Audio chunk"
    );
    tx.objectStore(STORES.AUDIO_CHUNKS).delete(chunk.id);
  }
  if (session) {
    tx.objectStore(STORES.AUDIO_SESSIONS).put({
      ...session,
      chunkIds: [],
      totalBytes: 0,
      rawTextInput: undefined,
      status: "deleted",
      updatedAt: new Date().toISOString(),
    });
  }
  await txDone(tx);
}

export async function deleteSessionAndJob(
  sessionId: string,
  jobId?: string
): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId();
  await deleteAudioDataForSession(sessionId);
  const db = await openCastleDb();
  const tx = db.transaction(
    [STORES.AUDIO_SESSIONS, STORES.PROCESSING_JOBS],
    "readwrite"
  );
  const session = await reqToPromise<AudioSession | undefined>(
    tx.objectStore(STORES.AUDIO_SESSIONS).get(sessionId)
  );
  if (session) {
    assertRecordOwnedBy(session.ownerId, activeOwnerId, "Audio session");
    tx.objectStore(STORES.AUDIO_SESSIONS).delete(sessionId);
  }
  if (jobId) {
    const existingJob = await reqToPromise<ProcessingJob | undefined>(
      tx.objectStore(STORES.PROCESSING_JOBS).get(jobId)
    );
    if (existingJob) {
      assertRecordOwnedBy(existingJob.ownerId, activeOwnerId, "Processing job");
      tx.objectStore(STORES.PROCESSING_JOBS).delete(jobId);
    }
  } else {
    const idx = tx.objectStore(STORES.PROCESSING_JOBS).index("sessionId");
    const jobs = await reqToPromise<ProcessingJob[]>(idx.getAll(sessionId));
    for (const j of jobs) {
      assertRecordOwnedBy(j.ownerId, activeOwnerId, "Processing job");
      tx.objectStore(STORES.PROCESSING_JOBS).delete(j.id);
    }
  }
  await txDone(tx);
}

export async function saveProcessingJob(
  job: ProcessingJob,
  explicitOwnerId?: string
): Promise<ProcessingJob> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(job.ownerId, activeOwnerId, "Processing job");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.PROCESSING_JOBS, "readwrite");
  const existing = await reqToPromise<ProcessingJob | undefined>(
    tx.objectStore(STORES.PROCESSING_JOBS).get(job.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Processing job");
  }
  const record: ProcessingJob = {
    ...job,
    ownerId: activeOwnerId || job.ownerId,
  };
  tx.objectStore(STORES.PROCESSING_JOBS).put(record);
  await txDone(tx);
  return record;
}

export async function getAllProcessingJobs(
  explicitOwnerId?: string
): Promise<ProcessingJob[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.PROCESSING_JOBS, "readonly");
  const list = await reqToPromise<ProcessingJob[]>(
    tx.objectStore(STORES.PROCESSING_JOBS).getAll()
  );
  return list
    .filter((j) => matchesOwner(j.ownerId, activeOwnerId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getSettings(
  explicitOwnerId?: string
): Promise<UserSettings> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.SETTINGS, "readonly");
  const key = settingsKeyForOwner(activeOwnerId);
  const scoped = await reqToPromise<UserSettings | undefined>(
    tx.objectStore(STORES.SETTINGS).get(key)
  );
  if (scoped) {
    return {
      ...DEFAULT_SETTINGS,
      ...scoped,
      id: key,
      ownerId: activeOwnerId || scoped.ownerId,
    };
  }
  if (!activeOwnerId) {
    const legacy = await reqToPromise<UserSettings | undefined>(
      tx.objectStore(STORES.SETTINGS).get("default")
    );
    if (legacy) return { ...DEFAULT_SETTINGS, ...legacy };
  }
  return {
    ...DEFAULT_SETTINGS,
    id: key,
    ownerId: activeOwnerId || undefined,
  };
}

export async function saveSettings(
  settings: UserSettings,
  explicitOwnerId?: string
): Promise<UserSettings> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(settings.ownerId, activeOwnerId, "User settings");
  const key = settingsKeyForOwner(activeOwnerId);
  const next: UserSettings = {
    ...DEFAULT_SETTINGS,
    ...settings,
    id: key,
    ownerId: activeOwnerId || undefined,
  };
  const db = await openCastleDb();
  const tx = db.transaction(STORES.SETTINGS, "readwrite");
  tx.objectStore(STORES.SETTINGS).put(next);
  await txDone(tx);
  return next;
}

export function createDefaultCastleWorldState(ownerId?: string): CastleWorldState {
  return {
    id: worldKeyForOwner(ownerId),
    ownerId: ownerId || undefined,
    playerPosition: [0, 1.65, 9.5],
    playerYaw: 0,
    playerPitch: -0.05,
    activeRoomId: "courtyard",
    activeFloor: 0,
    openDoorIds: [],
    roomExpansions: {
      knowledge_library: 1,
      idea_workshop: 1,
      experience_archive: 1,
      identity_chamber: 1,
      unsorted_hall: 1,
      temporary_storage: 1,
    },
    graphicsPreset: "medium",
    ambientAudioMuted: false,
    audioMutedByRoom: {},
    showMinimap: true,
    showRelationships: true,
    updatedAt: new Date().toISOString(),
  };
}

export async function getCastleWorldState(
  explicitOwnerId?: string
): Promise<CastleWorldState> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.CASTLE_STATE, "readonly");
  const key = worldKeyForOwner(activeOwnerId);
  const scoped = await reqToPromise<CastleWorldState | undefined>(
    tx.objectStore(STORES.CASTLE_STATE).get(key)
  );
  const saved =
    scoped ??
    (!activeOwnerId
      ? await reqToPromise<CastleWorldState | undefined>(
          tx.objectStore(STORES.CASTLE_STATE).get("default")
        )
      : undefined);
  const defaults = createDefaultCastleWorldState(activeOwnerId);
  return saved
    ? {
        ...defaults,
        ...saved,
        id: key,
        ownerId: activeOwnerId || saved.ownerId,
        roomExpansions: {
          ...defaults.roomExpansions,
          ...(saved.roomExpansions ?? {}),
        },
        audioMutedByRoom: {
          ...defaults.audioMutedByRoom,
          ...(saved.audioMutedByRoom ?? {}),
        },
      }
    : defaults;
}

export async function saveCastleWorldState(
  state: CastleWorldState,
  explicitOwnerId?: string
): Promise<CastleWorldState> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(state.ownerId, activeOwnerId, "Castle world state");
  const db = await openCastleDb();
  const next: CastleWorldState = {
    ...state,
    id: worldKeyForOwner(activeOwnerId),
    ownerId: activeOwnerId || undefined,
    updatedAt: new Date().toISOString(),
  };
  const tx = db.transaction(STORES.CASTLE_STATE, "readwrite");
  tx.objectStore(STORES.CASTLE_STATE).put(next);
  await txDone(tx);
  return next;
}

export async function getStorageStatus(maxStorageMb: number): Promise<StorageStatus> {
  const chunksMeta = await getAllAudioChunksMeta();
  const tempAudioBytes = chunksMeta.reduce((acc, c) => acc + c.sizeBytes, 0);

  let usageBytes = tempAudioBytes;
  let quotaBytes = maxStorageMb * 1024 * 1024;

  if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      if (typeof est.usage === "number") usageBytes = est.usage;
      if (typeof est.quota === "number" && est.quota > 0) {
        quotaBytes = Math.min(est.quota, maxStorageMb * 1024 * 1024);
      }
    } catch {
      // Fallback to calculated temp audio size
    }
  }

  const percentUsed =
    quotaBytes > 0 ? Math.min(100, Math.round((usageBytes / quotaBytes) * 100)) : 0;
  const isLowStorage =
    percentUsed >= 85 || tempAudioBytes >= maxStorageMb * 1024 * 1024 * 0.85;

  return {
    usageBytes,
    quotaBytes,
    tempAudioBytes,
    percentUsed,
    isLowStorage,
  };
}

// ---------- PERSISTENT CONTEXT ENTITIES ----------

export function normalizeContextKey(type: ContextEntityType, name: string): string {
  const clean = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .replace(/\s+/g, "_");
  return `${type}:${clean}`;
}

export async function getAllContextEntities(
  explicitOwnerId?: string
): Promise<ContextEntity[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.CONTEXT_ENTITIES, "readonly");
  const all = await reqToPromise<ContextEntity[]>(
    tx.objectStore(STORES.CONTEXT_ENTITIES).getAll()
  );
  return all
    .filter((e) => matchesOwner(e.ownerId, activeOwnerId))
    .sort((a, b) => b.lastUpdatedAt.localeCompare(a.lastUpdatedAt));
}

export async function saveContextEntity(
  entity: ContextEntity,
  explicitOwnerId?: string
): Promise<ContextEntity> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(entity.ownerId, activeOwnerId, "Context entity");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.CONTEXT_ENTITIES, "readwrite");
  const existing = await reqToPromise<ContextEntity | undefined>(
    tx.objectStore(STORES.CONTEXT_ENTITIES).get(entity.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Context entity");
  }
  const record: ContextEntity = {
    ...entity,
    ownerId: activeOwnerId || entity.ownerId,
    normalizedKey: normalizeContextKey(entity.type, entity.name),
    lastUpdatedAt: new Date().toISOString(),
  };
  tx.objectStore(STORES.CONTEXT_ENTITIES).put(record);
  await txDone(tx);
  return record;
}

export async function upsertContextEntitiesBatch(
  incoming: Array<{
    type: ContextEntityType;
    name: string;
    summary: string;
    status?: ContextEntity["status"];
    linkedSpeakerId?: string;
    memoryId?: string;
    conversationId?: string;
    confidence: number;
    epistemicStatus: ContextEntity["epistemicStatus"];
    note?: string;
  }>,
  explicitOwnerId?: string
): Promise<ContextEntity[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const existing = await getAllContextEntities(activeOwnerId);
  const byKey = new Map(existing.map((e) => [e.normalizedKey, e]));
  const byAlias = new Map<string, ContextEntity>();
  for (const ent of existing) {
    for (const al of ent.aliases) {
      byAlias.set(`${ent.type}:${al.toLowerCase()}`, ent);
    }
  }

  const now = new Date().toISOString();
  const updatedList: ContextEntity[] = [];
  const db = await openCastleDb();
  const tx = db.transaction(STORES.CONTEXT_ENTITIES, "readwrite");
  const store = tx.objectStore(STORES.CONTEXT_ENTITIES);

  for (const item of incoming) {
    const cleanName = item.name.trim();
    if (!cleanName || cleanName.length < 2) continue;
    const key = normalizeContextKey(item.type, cleanName);
    const match =
      byKey.get(key) ?? byAlias.get(`${item.type}:${cleanName.toLowerCase()}`);

    if (match) {
      const nextMemories = Array.from(
        new Set([
          ...match.relatedMemoryIds,
          ...(item.memoryId ? [item.memoryId] : []),
        ])
      );
      const nextConvs = Array.from(
        new Set([
          ...match.conversationIds,
          ...(item.conversationId ? [item.conversationId] : []),
        ])
      );
      const nextHistory = [
        ...match.history,
        {
          timestamp: now,
          note: item.note || item.summary,
          conversationId: item.conversationId,
          memoryId: item.memoryId,
          status: item.status ?? match.status,
        },
      ].slice(-25);

      const updated: ContextEntity = {
        ...match,
        ownerId: match.ownerId || activeOwnerId || undefined,
        summary:
          item.summary.length > match.summary.length
            ? item.summary
            : match.summary,
        status: item.status ?? match.status,
        linkedSpeakerId: item.linkedSpeakerId ?? match.linkedSpeakerId,
        relatedMemoryIds: nextMemories,
        conversationIds: nextConvs,
        lastUpdatedAt: now,
        confidence: Math.max(match.confidence, item.confidence),
        history: nextHistory,
      };
      byKey.set(updated.normalizedKey, updated);
      store.put(updated);
      updatedList.push(updated);
    } else {
      const created: ContextEntity = {
        id: `ent_${crypto.randomUUID()}`,
        ownerId: activeOwnerId || undefined,
        type: item.type,
        name: cleanName,
        normalizedKey: key,
        aliases: [],
        summary: item.summary,
        status: item.status ?? "active",
        linkedSpeakerId: item.linkedSpeakerId,
        relatedMemoryIds: item.memoryId ? [item.memoryId] : [],
        conversationIds: item.conversationId ? [item.conversationId] : [],
        firstMentionedAt: now,
        lastUpdatedAt: now,
        confidence: item.confidence,
        epistemicStatus: item.epistemicStatus,
        history: [
          {
            timestamp: now,
            note: item.note || item.summary,
            conversationId: item.conversationId,
            memoryId: item.memoryId,
            status: item.status ?? "active",
          },
        ],
      };
      byKey.set(created.normalizedKey, created);
      store.put(created);
      updatedList.push(created);
    }
  }

  await txDone(tx);
  return updatedList;
}

// ---------- CONVERSATIONS ----------

export async function getAllConversations(
  explicitOwnerId?: string
): Promise<ConversationRecord[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.CONVERSATIONS, "readonly");
  const all = await reqToPromise<ConversationRecord[]>(
    tx.objectStore(STORES.CONVERSATIONS).getAll()
  );
  return all
    .filter((c) => matchesOwner(c.ownerId, activeOwnerId))
    .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
}

export async function saveConversationRecord(
  conv: ConversationRecord,
  explicitOwnerId?: string
): Promise<ConversationRecord> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(conv.ownerId, activeOwnerId, "Conversation record");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.CONVERSATIONS, "readwrite");
  const existing = await reqToPromise<ConversationRecord | undefined>(
    tx.objectStore(STORES.CONVERSATIONS).get(conv.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Conversation record");
  }
  const record: ConversationRecord = {
    ...conv,
    ownerId: activeOwnerId || conv.ownerId,
    updatedAt: new Date().toISOString(),
  };
  tx.objectStore(STORES.CONVERSATIONS).put(record);
  await txDone(tx);
  return record;
}

// ---------- DAILY TRANSCRIPT ARCHIVE ----------

export async function saveDailyTranscriptEntry(
  entry: DailyTranscriptEntry,
  explicitOwnerId?: string
): Promise<DailyTranscriptEntry> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(entry.ownerId, activeOwnerId, "Daily transcript entry");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.DAILY_TRANSCRIPTS, "readwrite");
  const existing = await reqToPromise<DailyTranscriptEntry | undefined>(
    tx.objectStore(STORES.DAILY_TRANSCRIPTS).get(entry.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Daily transcript entry");
  }
  const record: DailyTranscriptEntry = {
    ...entry,
    ownerId: activeOwnerId || entry.ownerId || "",
  };
  tx.objectStore(STORES.DAILY_TRANSCRIPTS).put(record);
  await txDone(tx);
  return record;
}

export async function saveDailyTranscriptEntriesBatch(
  entries: DailyTranscriptEntry[],
  explicitOwnerId?: string
): Promise<DailyTranscriptEntry[]> {
  if (entries.length === 0) return [];
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.DAILY_TRANSCRIPTS, "readwrite");
  const store = tx.objectStore(STORES.DAILY_TRANSCRIPTS);
  const saved: DailyTranscriptEntry[] = [];
  for (const entry of entries) {
    assertRecordOwnedBy(entry.ownerId, activeOwnerId, "Daily transcript entry");
    const existing = await reqToPromise<DailyTranscriptEntry | undefined>(
      store.get(entry.id)
    );
    if (existing) {
      assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Daily transcript entry");
    }
    const rec: DailyTranscriptEntry = {
      ...entry,
      segmentId: entry.segmentId || entry.id,
      ownerId: activeOwnerId || entry.ownerId || "",
    };
    store.put(rec);
    saved.push(rec);
  }
  await txDone(tx);
  return saved;
}

export async function getAllDailyTranscripts(
  explicitOwnerId?: string
): Promise<DailyTranscriptEntry[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.DAILY_TRANSCRIPTS, "readonly");
  const all = await reqToPromise<DailyTranscriptEntry[]>(
    tx.objectStore(STORES.DAILY_TRANSCRIPTS).getAll()
  );
  return all
    .filter((t) => matchesOwner(t.ownerId, activeOwnerId))
    .sort((a, b) => a.startedAtIso.localeCompare(b.startedAtIso));
}

export async function markDailyTranscriptsArchiveStatus(options: {
  entryIds: string[];
  archiveStatus: TranscriptFileArchiveStatus;
  archivedAt?: string;
  archiveError?: string;
  archiveFilePath?: string;
  explicitOwnerId?: string;
}): Promise<void> {
  if (options.entryIds.length === 0) return;
  const activeOwnerId = await resolveActiveOwnerId(options.explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.DAILY_TRANSCRIPTS, "readwrite");
  const store = tx.objectStore(STORES.DAILY_TRANSCRIPTS);
  const now = new Date().toISOString();
  for (const id of options.entryIds) {
    const existing = await reqToPromise<DailyTranscriptEntry | undefined>(
      store.get(id)
    );
    if (!existing) continue;
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Daily transcript entry");
    store.put({
      ...existing,
      archiveStatus: options.archiveStatus,
      archivedAt:
        options.archiveStatus === "archived"
          ? options.archivedAt ?? now
          : existing.archivedAt,
      archiveError:
        options.archiveStatus === "archived"
          ? undefined
          : options.archiveError,
      archiveFilePath: options.archiveFilePath ?? existing.archiveFilePath,
      updatedAt: now,
    });
  }
  await txDone(tx);
}

export async function saveTranscriptWriteQueueItem(
  item: TranscriptWriteQueueItem,
  explicitOwnerId?: string
): Promise<TranscriptWriteQueueItem> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(item.ownerId, activeOwnerId, "Transcript write queue item");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.TRANSCRIPT_WRITE_QUEUE, "readwrite");
  const store = tx.objectStore(STORES.TRANSCRIPT_WRITE_QUEUE);
  const existing = await reqToPromise<TranscriptWriteQueueItem | undefined>(
    store.get(item.id)
  );
  if (existing) {
    assertRecordOwnedBy(
      existing.ownerId,
      activeOwnerId,
      "Transcript write queue item"
    );
  }
  const mergedSegmentIds = existing
    ? Array.from(new Set([...existing.segmentIds, ...item.segmentIds]))
    : Array.from(new Set(item.segmentIds));
  const next: TranscriptWriteQueueItem = {
    ...item,
    ownerId: activeOwnerId || item.ownerId || "",
    segmentIds: mergedSegmentIds,
    updatedAt: new Date().toISOString(),
  };
  store.put(next);
  await txDone(tx);
  return next;
}

export async function getAllTranscriptWriteQueueItems(
  explicitOwnerId?: string
): Promise<TranscriptWriteQueueItem[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.TRANSCRIPT_WRITE_QUEUE, "readonly");
  const all = await reqToPromise<TranscriptWriteQueueItem[]>(
    tx.objectStore(STORES.TRANSCRIPT_WRITE_QUEUE).getAll()
  );
  return all
    .filter((q) => matchesOwner(q.ownerId, activeOwnerId))
    .sort((a, b) => a.localDate.localeCompare(b.localDate) || a.hourFolderName.localeCompare(b.hourFolderName));
}

function archiveDirHandleMetaKey(ownerId: string): string {
  return ownerId ? `fs_archive_dir_handle_${ownerId}` : "fs_archive_dir_handle_default";
}

export async function saveArchiveDirectoryHandle(
  handle: unknown,
  explicitOwnerId?: string
): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.META, "readwrite");
  tx.objectStore(STORES.META).put({
    key: archiveDirHandleMetaKey(activeOwnerId),
    value: handle,
    updatedAt: new Date().toISOString(),
  });
  await txDone(tx);
}

export async function getArchiveDirectoryHandle<T = unknown>(
  explicitOwnerId?: string
): Promise<T | null> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.META, "readonly");
  const row = await reqToPromise<{ key: string; value: T } | undefined>(
    tx.objectStore(STORES.META).get(archiveDirHandleMetaKey(activeOwnerId))
  );
  return row?.value ?? null;
}

export async function clearArchiveDirectoryHandle(
  explicitOwnerId?: string
): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.META, "readwrite");
  tx.objectStore(STORES.META).delete(archiveDirHandleMetaKey(activeOwnerId));
  await txDone(tx);
}

// ---------- SPEAKER PROFILES, VOICE SAMPLES & MERGE/UNDO ----------

export async function getAllSpeakerProfiles(
  explicitOwnerId?: string
): Promise<SpeakerProfile[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.SPEAKER_PROFILES, "readonly");
  const list = await reqToPromise<SpeakerProfile[]>(
    tx.objectStore(STORES.SPEAKER_PROFILES).getAll()
  );
  return list
    .filter((p) => !p.mergedIntoSpeakerId && matchesOwner(p.ownerId, activeOwnerId))
    .sort((a, b) => {
      if (a.isPrimaryUser !== b.isPrimaryUser) return a.isPrimaryUser ? -1 : 1;
      return b.lastSeenAt.localeCompare(a.lastSeenAt);
    });
}

export async function getAllSpeakerProfilesRaw(
  explicitOwnerId?: string
): Promise<SpeakerProfile[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.SPEAKER_PROFILES, "readonly");
  const all = await reqToPromise<SpeakerProfile[]>(
    tx.objectStore(STORES.SPEAKER_PROFILES).getAll()
  );
  return all.filter((p) => matchesOwner(p.ownerId, activeOwnerId));
}

export async function getNextUnknownSpeakerNumber(
  explicitOwnerId?: string
): Promise<number> {
  const all = await getAllSpeakerProfilesRaw(explicitOwnerId);
  let maxNum = 3;
  for (const p of all) {
    const match = /\bSpeaker\s+(\d{1,4})\b/i.exec(p.displayName);
    if (match) {
      const n = Number(match[1]);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
    const idMatch = /speaker_(\d{1,4})$/i.exec(p.id);
    if (idMatch) {
      const n = Number(idMatch[1]);
      if (!Number.isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return maxNum + 1;
}

export async function saveSpeakerProfile(
  profile: SpeakerProfile,
  explicitOwnerId?: string
): Promise<SpeakerProfile> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(profile.ownerId, activeOwnerId, "Speaker profile");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.SPEAKER_PROFILES, "readwrite");
  const existing = await reqToPromise<SpeakerProfile | undefined>(
    tx.objectStore(STORES.SPEAKER_PROFILES).get(profile.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Speaker profile");
  }
  const record: SpeakerProfile = {
    ...profile,
    ownerId: activeOwnerId || profile.ownerId,
    updatedAt: new Date().toISOString(),
  };
  tx.objectStore(STORES.SPEAKER_PROFILES).put(record);
  await txDone(tx);
  return record;
}

export async function saveSpeakerSampleClip(
  clip: SpeakerSampleClip,
  explicitOwnerId?: string
): Promise<SpeakerSampleClip> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(clip.ownerId, activeOwnerId, "Speaker sample clip");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.SPEAKER_SAMPLES, "readwrite");
  const existing = await reqToPromise<SpeakerSampleClip | undefined>(
    tx.objectStore(STORES.SPEAKER_SAMPLES).get(clip.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Speaker sample clip");
  }
  const record: SpeakerSampleClip = {
    ...clip,
    ownerId: activeOwnerId || clip.ownerId,
  };
  tx.objectStore(STORES.SPEAKER_SAMPLES).put(record);
  await txDone(tx);
  return record;
}

export async function getSpeakerSamplesForProfile(
  speakerId: string,
  explicitOwnerId?: string
): Promise<SpeakerSampleClip[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(
    [STORES.SPEAKER_SAMPLES, STORES.SPEAKER_PROFILES],
    "readonly"
  );
  const profile = await reqToPromise<SpeakerProfile | undefined>(
    tx.objectStore(STORES.SPEAKER_PROFILES).get(speakerId)
  );
  if (profile && !matchesOwner(profile.ownerId, activeOwnerId)) {
    return [];
  }
  const idx = tx.objectStore(STORES.SPEAKER_SAMPLES).index("speakerId");
  const clips = await reqToPromise<SpeakerSampleClip[]>(idx.getAll(speakerId));
  return clips.filter((c) => matchesOwner(c.ownerId ?? profile?.ownerId, activeOwnerId));
}

export async function getAllSpeakerSamples(
  explicitOwnerId?: string
): Promise<SpeakerSampleClip[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.SPEAKER_SAMPLES, "readonly");
  const all = await reqToPromise<SpeakerSampleClip[]>(
    tx.objectStore(STORES.SPEAKER_SAMPLES).getAll()
  );
  return all.filter((s) => matchesOwner(s.ownerId, activeOwnerId));
}

export async function getIdentityEvents(
  explicitOwnerId?: string
): Promise<IdentityMergeEvent[]> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(STORES.IDENTITY_EVENTS, "readonly");
  const list = await reqToPromise<IdentityMergeEvent[]>(
    tx.objectStore(STORES.IDENTITY_EVENTS).getAll()
  );
  return list
    .filter((ev) => matchesOwner(ev.ownerId, activeOwnerId))
    .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export async function saveIdentityEvent(
  event: IdentityMergeEvent,
  explicitOwnerId?: string
): Promise<IdentityMergeEvent> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  assertRecordOwnedBy(event.ownerId, activeOwnerId, "Identity event");
  const db = await openCastleDb();
  const tx = db.transaction(STORES.IDENTITY_EVENTS, "readwrite");
  const existing = await reqToPromise<IdentityMergeEvent | undefined>(
    tx.objectStore(STORES.IDENTITY_EVENTS).get(event.id)
  );
  if (existing) {
    assertRecordOwnedBy(existing.ownerId, activeOwnerId, "Identity event");
  }
  const record: IdentityMergeEvent = {
    ...event,
    ownerId: activeOwnerId || event.ownerId,
  };
  tx.objectStore(STORES.IDENTITY_EVENTS).put(record);
  await txDone(tx);
  return record;
}

function rebuildSpeakerTranscript(
  segments: ConversationRecord["segments"]
): string {
  return segments
    .map((seg) => {
      const label =
        seg.speakerDisplayName ||
        (seg.matchStatus === "confirmed_primary"
          ? "Primary User"
          : seg.diarizationLabel);
      return `${label}: ${seg.text}`;
    })
    .join("\n");
}

function normalizeSpeakerNumberLabel(label: string): string {
  const clean = label.trim().toLowerCase();
  const numMatch = /^(?:speaker|person)\s*#?\s*0*(\d+)$/i.exec(clean);
  if (numMatch) return `speaker_num_${numMatch[1]}`;
  return clean;
}

function enqueueHoursInTx(options: {
  qStore: IDBObjectStore;
  existingQueue: TranscriptWriteQueueItem[];
  entries: DailyTranscriptEntry[];
  ownerId: string;
  now: string;
}): void {
  const dirtyHours = new Map<
    string,
    {
      ownerId: string;
      localDate: string;
      dateFolderName: string;
      hourFolderName: string;
      targetRelativePath: string;
      segmentIds: string[];
    }
  >();

  for (const tr of options.entries) {
    const resolvedOwner = tr.ownerId || options.ownerId;
    const hourKey = `${resolvedOwner}::${tr.localDate}::${tr.hourFolderName}`;
    const bucket = dirtyHours.get(hourKey) ?? {
      ownerId: resolvedOwner,
      localDate: tr.localDate,
      dateFolderName: tr.dateFolderName,
      hourFolderName: tr.hourFolderName,
      targetRelativePath:
        tr.archiveFilePath ||
        `Brain Castle/Daily Transcripts/${tr.dateFolderName}/${tr.hourFolderName}/transcript.txt`,
      segmentIds: [],
    };
    bucket.segmentIds.push(tr.id);
    dirtyHours.set(hourKey, bucket);
  }

  for (const [id, bucket] of dirtyHours.entries()) {
    const existingQ = options.existingQueue.find((q) => q.id === id);
    const mergedIds = Array.from(
      new Set([...(existingQ?.segmentIds ?? []), ...bucket.segmentIds])
    );
    options.qStore.put({
      id,
      ownerId: bucket.ownerId,
      localDate: bucket.localDate,
      dateFolderName: bucket.dateFolderName,
      hourFolderName: bucket.hourFolderName,
      targetRelativePath: bucket.targetRelativePath,
      segmentIds: mergedIds,
      attempts: existingQ?.attempts ?? 0,
      status: "pending",
      createdAt: existingQ?.createdAt ?? options.now,
      updatedAt: options.now,
    } satisfies TranscriptWriteQueueItem);
  }
}

async function propagateSpeakerChange(options: {
  ownerId: string;
  sourceSpeakerId: string;
  targetSpeakerId: string;
  newDisplayName: string;
  previousDisplayName?: string;
  newMatchStatus?: "confirmed_primary" | "confirmed" | "unknown";
  allowRetroactiveArchiveUpdate?: boolean;
}): Promise<number> {
  const db = await openCastleDb();
  const tx = db.transaction(
    [
      STORES.CONVERSATIONS,
      STORES.MEMORIES,
      STORES.CONTEXT_ENTITIES,
      STORES.DAILY_TRANSCRIPTS,
      STORES.TRANSCRIPT_WRITE_QUEUE,
      STORES.SETTINGS,
    ],
    "readwrite"
  );

  const convStore = tx.objectStore(STORES.CONVERSATIONS);
  const memStore = tx.objectStore(STORES.MEMORIES);
  const entStore = tx.objectStore(STORES.CONTEXT_ENTITIES);
  const trStore = tx.objectStore(STORES.DAILY_TRANSCRIPTS);
  const qStore = tx.objectStore(STORES.TRANSCRIPT_WRITE_QUEUE);
  const settingsStore = tx.objectStore(STORES.SETTINGS);

  const [convs, mems, ents, transcripts, queueItems, ownerSettings] =
    await Promise.all([
      reqToPromise<ConversationRecord[]>(convStore.getAll()),
      reqToPromise<Memory[]>(memStore.getAll()),
      reqToPromise<ContextEntity[]>(entStore.getAll()),
      reqToPromise<DailyTranscriptEntry[]>(trStore.getAll()),
      reqToPromise<TranscriptWriteQueueItem[]>(qStore.getAll()),
      reqToPromise<UserSettings | undefined>(
        settingsStore.get(settingsKeyForOwner(options.ownerId))
      ),
    ]);

  const allowRetroactive =
    options.allowRetroactiveArchiveUpdate ??
    (ownerSettings?.allowRetroactiveSpeakerRenameInSavedTranscripts !== false);

  const now = new Date().toISOString();
  const affectedSessionIds = new Set<string>();

  for (const conv of convs) {
    if (!matchesOwner(conv.ownerId, options.ownerId)) continue;
    let changed = false;
    const nextSegments = conv.segments.map((seg) => {
      if (seg.speakerId === options.sourceSpeakerId) {
        changed = true;
        return {
          ...seg,
          speakerId: options.targetSpeakerId,
          speakerDisplayName: options.newDisplayName,
          matchStatus: options.newMatchStatus ?? seg.matchStatus,
          needsConfirmation: false,
        };
      }
      return seg;
    });
    if (changed) {
      affectedSessionIds.add(conv.sessionId);
      const nextSpeakerIds = Array.from(
        new Set(
          conv.speakerIds.map((id) =>
            id === options.sourceSpeakerId ? options.targetSpeakerId : id
          )
        )
      );
      convStore.put({
        ...conv,
        segments: nextSegments,
        speakerIds: nextSpeakerIds,
        speakerTranscript: rebuildSpeakerTranscript(nextSegments),
        updatedAt: now,
      });
    }
  }

  for (const mem of mems) {
    if (
      matchesOwner(mem.ownerId, options.ownerId) &&
      mem.speakerIds?.includes(options.sourceSpeakerId)
    ) {
      const nextIds = Array.from(
        new Set(
          mem.speakerIds.map((id) =>
            id === options.sourceSpeakerId ? options.targetSpeakerId : id
          )
        )
      );
      memStore.put({
        ...mem,
        speakerIds: nextIds,
        primarySpeakerName: options.newDisplayName,
        updatedAt: now,
      });
    }
  }

  for (const ent of ents) {
    if (
      matchesOwner(ent.ownerId, options.ownerId) &&
      ent.type === "person" &&
      ent.linkedSpeakerId === options.sourceSpeakerId
    ) {
      entStore.put({
        ...ent,
        name: options.newDisplayName,
        normalizedKey: normalizeContextKey("person", options.newDisplayName),
        linkedSpeakerId: options.targetSpeakerId,
        lastUpdatedAt: now,
      });
    }
  }

  const prevNorm = options.previousDisplayName
    ? normalizeSpeakerNumberLabel(options.previousDisplayName)
    : "";
  const isSpecificNumberedPlaceholder =
    Boolean(options.previousDisplayName) &&
    /^(?:speaker|person)\s*#?\s*\d+$/i.test(options.previousDisplayName!.trim());

  const updatedTranscripts: DailyTranscriptEntry[] = [];
  for (const tr of transcripts) {
    if (!matchesOwner(tr.ownerId, options.ownerId)) continue;
    const directIdMatch = tr.speakerId === options.sourceSpeakerId;
    const labelFallbackMatch =
      !tr.speakerId &&
      Boolean(prevNorm) &&
      normalizeSpeakerNumberLabel(tr.speakerLabel) === prevNorm &&
      (affectedSessionIds.has(tr.sessionId) || isSpecificNumberedPlaceholder);

    if (!directIdMatch && !labelFallbackMatch) continue;
    if (tr.archiveStatus === "archived" && !allowRetroactive) continue;

    const updatedTr: DailyTranscriptEntry = {
      ...tr,
      speakerId: options.targetSpeakerId,
      speakerLabel: options.newDisplayName,
      archiveStatus: "pending_file_write",
      archiveError: undefined,
      updatedAt: now,
    };
    trStore.put(updatedTr);
    updatedTranscripts.push(updatedTr);
  }

  if (updatedTranscripts.length > 0) {
    enqueueHoursInTx({
      qStore,
      existingQueue: queueItems,
      entries: updatedTranscripts,
      ownerId: options.ownerId,
      now,
    });
  }

  await txDone(tx);
  return updatedTranscripts.length;
}

export async function assignSpeakerName(
  speakerId: string,
  newName: string,
  markConfirmed = true
): Promise<SpeakerProfile> {
  const activeOwnerId = await resolveActiveOwnerId();
  const cleanName = newName.trim().slice(0, 80);
  if (!cleanName) throw new Error("Speaker name cannot be empty.");

  const all = await getAllSpeakerProfilesRaw(activeOwnerId);
  const profile = all.find((p) => p.id === speakerId);
  if (!profile) throw new Error("Speaker profile not found for active owner.");

  const [convs, ents, allTranscripts] = await Promise.all([
    getAllConversations(activeOwnerId),
    getAllContextEntities(activeOwnerId),
    getAllDailyTranscripts(activeOwnerId),
  ]);
  const snapshotBefore = JSON.stringify({
    profiles: [profile],
    conversations: convs.filter((c) => c.speakerIds.includes(speakerId)),
    entities: ents.filter((e) => e.linkedSpeakerId === speakerId),
    dailyTranscripts: allTranscripts.filter((t) => t.speakerId === speakerId),
  });

  // Ensure a Person ContextEntity exists & links cleanly
  const [personEnt] = await upsertContextEntitiesBatch(
    [
      {
        type: "person",
        name: cleanName,
        summary: `Confirmed speaker identity (${cleanName})${
          profile.sampleSnippetWords
            ? ` — heard saying "${profile.sampleSnippetWords}"`
            : ""
        }.`,
        linkedSpeakerId: speakerId,
        confidence: 0.92,
        epistemicStatus: "directly_stated",
        note: `Speaker ${profile.displayName} identified as ${cleanName}`,
      },
    ],
    activeOwnerId
  );

  const updated: SpeakerProfile = {
    ...profile,
    ownerId: activeOwnerId || profile.ownerId,
    displayName: cleanName,
    profileStatus: profile.isPrimaryUser
      ? "confirmed_primary"
      : markConfirmed
      ? "confirmed"
      : profile.profileStatus,
    consentStatus: "consented_local_only",
    linkedPersonEntityId: personEnt?.id ?? profile.linkedPersonEntityId,
    updatedAt: new Date().toISOString(),
  };

  await saveSpeakerProfile(updated, activeOwnerId);
  await propagateSpeakerChange({
    ownerId: activeOwnerId,
    sourceSpeakerId: speakerId,
    targetSpeakerId: speakerId,
    newDisplayName: cleanName,
    previousDisplayName: profile.displayName,
    newMatchStatus: profile.isPrimaryUser ? "confirmed_primary" : "confirmed",
  });

  await saveIdentityEvent(
    {
      id: `idev_${crypto.randomUUID()}`,
      ownerId: activeOwnerId || undefined,
      action: "rename",
      timestamp: new Date().toISOString(),
      sourceSpeakerId: speakerId,
      description: `Assigned name "${cleanName}" to ${profile.displayName}`,
      snapshotBefore,
      undone: false,
    },
    activeOwnerId
  );

  return updated;
}

export async function mergeSpeakerProfiles(
  sourceSpeakerId: string,
  targetSpeakerId: string
): Promise<{ target: SpeakerProfile; eventId: string }> {
  const activeOwnerId = await resolveActiveOwnerId();
  if (sourceSpeakerId === targetSpeakerId) {
    throw new Error("Cannot merge a speaker profile into itself.");
  }
  const [allProfiles, convs, mems, ents, allTranscripts] = await Promise.all([
    getAllSpeakerProfilesRaw(activeOwnerId),
    getAllConversations(activeOwnerId),
    getAllMemories(activeOwnerId),
    getAllContextEntities(activeOwnerId),
    getAllDailyTranscripts(activeOwnerId),
  ]);

  const source = allProfiles.find((p) => p.id === sourceSpeakerId);
  const target = allProfiles.find((p) => p.id === targetSpeakerId);
  if (!source || !target) {
    throw new Error(
      "Both source and target speaker profiles are required for the active owner."
    );
  }

  const snapshotBefore = JSON.stringify({
    profiles: [source, target],
    conversations: convs.filter(
      (c) =>
        c.speakerIds.includes(sourceSpeakerId) ||
        c.speakerIds.includes(targetSpeakerId)
    ),
    memories: mems.filter((m) => m.speakerIds?.includes(sourceSpeakerId)),
    entities: ents.filter(
      (e) =>
        e.linkedSpeakerId === sourceSpeakerId ||
        e.linkedSpeakerId === targetSpeakerId
    ),
    dailyTranscripts: allTranscripts.filter(
      (t) => t.speakerId === sourceSpeakerId || t.speakerId === targetSpeakerId
    ),
  });

  const now = new Date().toISOString();
  const updatedSource: SpeakerProfile = {
    ...source,
    ownerId: activeOwnerId || source.ownerId,
    mergedIntoSpeakerId: target.id,
    updatedAt: now,
  };
  const updatedTarget: SpeakerProfile = {
    ...target,
    ownerId: activeOwnerId || target.ownerId,
    sampleCount: target.sampleCount + source.sampleCount,
    lastSeenAt:
      source.lastSeenAt > target.lastSeenAt
        ? source.lastSeenAt
        : target.lastSeenAt,
    updatedAt: now,
  };

  await saveSpeakerProfile(updatedSource, activeOwnerId);
  await saveSpeakerProfile(updatedTarget, activeOwnerId);
  await propagateSpeakerChange({
    ownerId: activeOwnerId,
    sourceSpeakerId,
    targetSpeakerId,
    newDisplayName: updatedTarget.displayName,
    previousDisplayName: source.displayName,
    newMatchStatus: updatedTarget.isPrimaryUser
      ? "confirmed_primary"
      : "confirmed",
  });

  // Re-point sample clips
  const clips = await getSpeakerSamplesForProfile(sourceSpeakerId, activeOwnerId);
  if (clips.length > 0) {
    const db = await openCastleDb();
    const tx = db.transaction(STORES.SPEAKER_SAMPLES, "readwrite");
    for (const c of clips) {
      tx.objectStore(STORES.SPEAKER_SAMPLES).put({
        ...c,
        ownerId: activeOwnerId || c.ownerId,
        speakerId: targetSpeakerId,
      });
    }
    await txDone(tx);
  }

  const eventId = `idev_${crypto.randomUUID()}`;
  await saveIdentityEvent(
    {
      id: eventId,
      ownerId: activeOwnerId || undefined,
      action: "merge",
      timestamp: now,
      sourceSpeakerId,
      targetSpeakerId,
      description: `Merged "${source.displayName}" into "${target.displayName}"`,
      snapshotBefore,
      undone: false,
    },
    activeOwnerId
  );

  return { target: updatedTarget, eventId };
}

export async function markSpeakerSegmentDifferentPerson(options: {
  conversationId: string;
  segmentId: string;
}): Promise<SpeakerProfile> {
  const activeOwnerId = await resolveActiveOwnerId();
  const convs = await getAllConversations(activeOwnerId);
  const conv = convs.find((c) => c.id === options.conversationId);
  if (!conv) throw new Error("Conversation not found for active owner.");
  const seg = conv.segments.find((s) => s.id === options.segmentId);
  if (!seg) throw new Error("Segment not found.");

  const nextNum = await getNextUnknownSpeakerNumber(activeOwnerId);
  const newLabel = `Speaker ${String(nextNum).padStart(3, "0")}`;
  const now = new Date().toISOString();

  const newProfile: SpeakerProfile = {
    id: `speaker_${String(nextNum).padStart(3, "0")}_${crypto
      .randomUUID()
      .slice(0, 6)}`,
    ownerId: activeOwnerId || undefined,
    displayName: newLabel,
    isPrimaryUser: false,
    profileStatus: "unidentified",
    consentStatus: "unidentified_pending",
    firstEncounteredAt: conv.capturedAt,
    lastSeenAt: conv.capturedAt,
    firstConversationId: conv.id,
    firstConversationTitle: conv.title,
    sampleSnippetWords: seg.text.slice(0, 140),
    sampleCount: 1,
    embeddingDims: 0,
    extractionMethod: "manual-split",
    createdAt: now,
    updatedAt: now,
  };

  await saveSpeakerProfile(newProfile, activeOwnerId);

  const nextSegments = conv.segments.map((s) =>
    s.id === seg.id
      ? {
          ...s,
          speakerId: newProfile.id,
          speakerDisplayName: newLabel,
          matchStatus: "unknown" as const,
          needsConfirmation: false,
        }
      : s
  );

  await saveConversationRecord(
    {
      ...conv,
      segments: nextSegments,
      speakerIds: Array.from(new Set([...conv.speakerIds, newProfile.id])),
      speakerTranscript: rebuildSpeakerTranscript(nextSegments),
    },
    activeOwnerId
  );

  await updateSessionSegmentTranscriptLabel({
    ownerId: activeOwnerId,
    sessionId: conv.sessionId,
    capturedAtIso: conv.capturedAt,
    segStartSec: seg.startSec,
    segEndSec: seg.endSec,
    segText: seg.text,
    nextSpeakerId: newProfile.id,
    nextSpeakerLabel: newLabel,
  });

  return newProfile;
}

async function updateSessionSegmentTranscriptLabel(options: {
  ownerId: string;
  sessionId: string;
  capturedAtIso: string;
  segStartSec: number;
  segEndSec: number;
  segText: string;
  nextSpeakerId: string;
  nextSpeakerLabel: string;
}): Promise<void> {
  const db = await openCastleDb();
  const tx = db.transaction(
    [
      STORES.DAILY_TRANSCRIPTS,
      STORES.TRANSCRIPT_WRITE_QUEUE,
      STORES.SETTINGS,
    ],
    "readwrite"
  );
  const trStore = tx.objectStore(STORES.DAILY_TRANSCRIPTS);
  const qStore = tx.objectStore(STORES.TRANSCRIPT_WRITE_QUEUE);
  const settingsStore = tx.objectStore(STORES.SETTINGS);

  const [transcripts, queueItems, ownerSettings] = await Promise.all([
    reqToPromise<DailyTranscriptEntry[]>(trStore.getAll()),
    reqToPromise<TranscriptWriteQueueItem[]>(qStore.getAll()),
    reqToPromise<UserSettings | undefined>(
      settingsStore.get(settingsKeyForOwner(options.ownerId))
    ),
  ]);
  const allowRetroactive =
    ownerSettings?.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;
  const baseMs = new Date(options.capturedAtIso).getTime();
  const segStartMs = Number.isNaN(baseMs) ? 0 : baseMs + options.segStartSec * 1000;
  const segEndMs = Number.isNaN(baseMs) ? 0 : baseMs + options.segEndSec * 1000;
  const cleanSegText = options.segText.trim().toLowerCase();
  const now = new Date().toISOString();
  const updated: DailyTranscriptEntry[] = [];

  for (const tr of transcripts) {
    if (!matchesOwner(tr.ownerId, options.ownerId)) continue;
    if (tr.sessionId !== options.sessionId) continue;
    if (tr.archiveStatus === "archived" && !allowRetroactive) continue;

    const trStart = new Date(tr.startedAtIso).getTime();
    const trEnd = new Date(tr.endedAtIso).getTime();
    const overlapsTime =
      segStartMs > 0 && trEnd >= segStartMs - 1500 && trStart <= segEndMs + 1500;
    const textMatches =
      cleanSegText.length >= 6 &&
      (tr.text.toLowerCase().includes(cleanSegText.slice(0, 24)) ||
        cleanSegText.includes(tr.text.toLowerCase().slice(0, 24)));

    if (!overlapsTime && !textMatches) continue;
    const nextTr: DailyTranscriptEntry = {
      ...tr,
      speakerId: options.nextSpeakerId,
      speakerLabel: options.nextSpeakerLabel,
      archiveStatus: "pending_file_write",
      archiveError: undefined,
      updatedAt: now,
    };
    trStore.put(nextTr);
    updated.push(nextTr);
  }

  if (updated.length > 0) {
    enqueueHoursInTx({
      qStore,
      existingQueue: queueItems,
      entries: updated,
      ownerId: options.ownerId,
      now,
    });
  }
  await txDone(tx);
}

export async function confirmSpeakerSegmentMatch(options: {
  conversationId: string;
  segmentId: string;
}): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId();
  const [convs, profiles, allTranscripts] = await Promise.all([
    getAllConversations(activeOwnerId),
    getAllSpeakerProfilesRaw(activeOwnerId),
    getAllDailyTranscripts(activeOwnerId),
  ]);
  const conv = convs.find((c) => c.id === options.conversationId);
  if (!conv) throw new Error("Conversation not found for active owner.");
  const seg = conv.segments.find((s) => s.id === options.segmentId);
  if (!seg || !seg.speakerId) return;

  const targetProfile = profiles.find((p) => p.id === seg.speakerId);
  if (!targetProfile) return;

  const snapshotBefore = JSON.stringify({
    conversations: [conv],
    dailyTranscripts: allTranscripts.filter((t) => t.sessionId === conv.sessionId),
  });
  const confirmedStatus = targetProfile.isPrimaryUser
    ? ("confirmed_primary" as const)
    : ("confirmed" as const);

  const nextSegments = conv.segments.map((s) =>
    s.id === seg.id
      ? {
          ...s,
          speakerDisplayName: targetProfile.displayName,
          matchStatus: confirmedStatus,
          needsConfirmation: false,
        }
      : s
  );

  await saveConversationRecord(
    {
      ...conv,
      segments: nextSegments,
      speakerIds: Array.from(new Set([...conv.speakerIds, targetProfile.id])),
      speakerTranscript: rebuildSpeakerTranscript(nextSegments),
    },
    activeOwnerId
  );

  await updateSessionSegmentTranscriptLabel({
    ownerId: activeOwnerId,
    sessionId: conv.sessionId,
    capturedAtIso: conv.capturedAt,
    segStartSec: seg.startSec,
    segEndSec: seg.endSec,
    segText: seg.text,
    nextSpeakerId: targetProfile.id,
    nextSpeakerLabel: targetProfile.displayName,
  });

  await saveIdentityEvent(
    {
      id: `idev_${crypto.randomUUID()}`,
      ownerId: activeOwnerId || undefined,
      action: "confirm_probable",
      timestamp: new Date().toISOString(),
      sourceSpeakerId: targetProfile.id,
      description: `Confirmed speaker turn as "${targetProfile.displayName}"`,
      snapshotBefore,
      undone: false,
    },
    activeOwnerId
  );
}

export async function markSpeakerProfileAsDistinct(
  speakerId: string
): Promise<SpeakerProfile> {
  const activeOwnerId = await resolveActiveOwnerId();
  const all = await getAllSpeakerProfilesRaw(activeOwnerId);
  const profile = all.find((p) => p.id === speakerId);
  if (!profile) throw new Error("Speaker profile not found for active owner.");
  if (profile.isPrimaryUser) {
    throw new Error(
      "Use Delete or Re-enroll Voice to replace the primary device owner voiceprint."
    );
  }

  const nextNum = await getNextUnknownSpeakerNumber(activeOwnerId);
  const distinctLabel = /^Speaker\s+\d+$/i.test(profile.displayName)
    ? profile.displayName
    : `Speaker ${String(nextNum).padStart(3, "0")}`;

  const [convs, ents, allTranscripts] = await Promise.all([
    getAllConversations(activeOwnerId),
    getAllContextEntities(activeOwnerId),
    getAllDailyTranscripts(activeOwnerId),
  ]);
  const snapshotBefore = JSON.stringify({
    profiles: [profile],
    conversations: convs.filter((c) => c.speakerIds.includes(speakerId)),
    entities: ents.filter((e) => e.linkedSpeakerId === speakerId),
    dailyTranscripts: allTranscripts.filter((t) => t.speakerId === speakerId),
  });

  const updated: SpeakerProfile = {
    ...profile,
    ownerId: activeOwnerId || profile.ownerId,
    displayName: distinctLabel,
    profileStatus: "unidentified",
    consentStatus: "unidentified_pending",
    linkedPersonEntityId: undefined,
    updatedAt: new Date().toISOString(),
  };
  await saveSpeakerProfile(updated, activeOwnerId);
  await propagateSpeakerChange({
    ownerId: activeOwnerId,
    sourceSpeakerId: speakerId,
    targetSpeakerId: speakerId,
    newDisplayName: distinctLabel,
    previousDisplayName: profile.displayName,
    newMatchStatus: "unknown",
  });

  await saveIdentityEvent(
    {
      id: `idev_${crypto.randomUUID()}`,
      ownerId: activeOwnerId || undefined,
      action: "split_mark_different",
      timestamp: new Date().toISOString(),
      sourceSpeakerId: speakerId,
      description: `Marked "${profile.displayName}" as a distinct unidentified person (${distinctLabel})`,
      snapshotBefore,
      undone: false,
    },
    activeOwnerId
  );

  return updated;
}

export async function undoIdentityEvent(eventId: string): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId();
  const events = await getIdentityEvents(activeOwnerId);
  const ev = events.find((e) => e.id === eventId);
  if (!ev || ev.undone) {
    throw new Error("Identity change cannot be undone or was already reverted.");
  }

  const snap = JSON.parse(ev.snapshotBefore) as {
    profiles?: SpeakerProfile[];
    conversations?: ConversationRecord[];
    memories?: Memory[];
    entities?: ContextEntity[];
    dailyTranscripts?: DailyTranscriptEntry[];
  };

  const db = await openCastleDb();
  const tx = db.transaction(
    [
      STORES.SPEAKER_PROFILES,
      STORES.CONVERSATIONS,
      STORES.MEMORIES,
      STORES.CONTEXT_ENTITIES,
      STORES.DAILY_TRANSCRIPTS,
      STORES.TRANSCRIPT_WRITE_QUEUE,
      STORES.SETTINGS,
      STORES.IDENTITY_EVENTS,
    ],
    "readwrite"
  );

  const qStore = tx.objectStore(STORES.TRANSCRIPT_WRITE_QUEUE);
  const [queueItems, ownerSettings] = await Promise.all([
    reqToPromise<TranscriptWriteQueueItem[]>(qStore.getAll()),
    reqToPromise<UserSettings | undefined>(
      tx.objectStore(STORES.SETTINGS).get(settingsKeyForOwner(activeOwnerId))
    ),
  ]);
  const allowRetroactive =
    ownerSettings?.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;

  for (const p of snap.profiles ?? []) {
    if (matchesOwner(p.ownerId, activeOwnerId)) {
      tx.objectStore(STORES.SPEAKER_PROFILES).put(p);
    }
  }
  for (const c of snap.conversations ?? []) {
    if (matchesOwner(c.ownerId, activeOwnerId)) {
      tx.objectStore(STORES.CONVERSATIONS).put(c);
    }
  }
  for (const m of snap.memories ?? []) {
    if (matchesOwner(m.ownerId, activeOwnerId)) {
      tx.objectStore(STORES.MEMORIES).put(m);
    }
  }
  for (const e of snap.entities ?? []) {
    if (matchesOwner(e.ownerId, activeOwnerId)) {
      tx.objectStore(STORES.CONTEXT_ENTITIES).put(e);
    }
  }

  const now = new Date().toISOString();
  const restoredTranscripts: DailyTranscriptEntry[] = [];
  for (const tr of snap.dailyTranscripts ?? []) {
    if (!matchesOwner(tr.ownerId, activeOwnerId)) continue;
    if (tr.archiveStatus === "archived" && !allowRetroactive) continue;
    const restored: DailyTranscriptEntry = {
      ...tr,
      archiveStatus: "pending_file_write",
      archiveError: undefined,
      updatedAt: now,
    };
    tx.objectStore(STORES.DAILY_TRANSCRIPTS).put(restored);
    restoredTranscripts.push(restored);
  }
  if (restoredTranscripts.length > 0) {
    enqueueHoursInTx({
      qStore,
      existingQueue: queueItems,
      entries: restoredTranscripts,
      ownerId: activeOwnerId,
      now,
    });
  }

  tx.objectStore(STORES.IDENTITY_EVENTS).put({ ...ev, undone: true });
  await txDone(tx);
}

export async function deleteSpeakerProfileAndBiometrics(
  speakerId: string
): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId();
  const allProfiles = await getAllSpeakerProfilesRaw(activeOwnerId);
  const profile = allProfiles.find((p) => p.id === speakerId);
  if (!profile) {
    throw new Error("Speaker profile not found for active owner.");
  }

  const [samples, convs, mems, transcripts] = await Promise.all([
    getSpeakerSamplesForProfile(speakerId, activeOwnerId),
    getAllConversations(activeOwnerId),
    getAllMemories(activeOwnerId),
    getAllDailyTranscripts(activeOwnerId),
  ]);

  const db = await openCastleDb();
  const tx = db.transaction(
    [
      STORES.SPEAKER_PROFILES,
      STORES.SPEAKER_SAMPLES,
      STORES.CONVERSATIONS,
      STORES.MEMORIES,
      STORES.DAILY_TRANSCRIPTS,
      STORES.TRANSCRIPT_WRITE_QUEUE,
      STORES.SETTINGS,
      STORES.OWNER_PROFILES,
    ],
    "readwrite"
  );

  const qStore = tx.objectStore(STORES.TRANSCRIPT_WRITE_QUEUE);
  const [queueItems, ownerSettings] = await Promise.all([
    reqToPromise<TranscriptWriteQueueItem[]>(qStore.getAll()),
    reqToPromise<UserSettings | undefined>(
      tx.objectStore(STORES.SETTINGS).get(settingsKeyForOwner(activeOwnerId))
    ),
  ]);
  const allowRetroactive =
    ownerSettings?.allowRetroactiveSpeakerRenameInSavedTranscripts !== false;

  tx.objectStore(STORES.SPEAKER_PROFILES).delete(speakerId);
  for (const s of samples) {
    tx.objectStore(STORES.SPEAKER_SAMPLES).delete(s.id);
  }

  const now = new Date().toISOString();
  for (const conv of convs) {
    if (conv.speakerIds.includes(speakerId)) {
      const nextSegments = conv.segments.map((seg) =>
        seg.speakerId === speakerId
          ? {
              ...seg,
              speakerId: undefined,
              speakerDisplayName: seg.diarizationLabel,
              matchStatus: "unknown" as const,
            }
          : seg
      );
      tx.objectStore(STORES.CONVERSATIONS).put({
        ...conv,
        speakerIds: conv.speakerIds.filter((id) => id !== speakerId),
        segments: nextSegments,
        speakerTranscript: rebuildSpeakerTranscript(nextSegments),
        updatedAt: now,
      });
    }
  }

  for (const mem of mems) {
    if (mem.speakerIds?.includes(speakerId)) {
      tx.objectStore(STORES.MEMORIES).put({
        ...mem,
        speakerIds: mem.speakerIds.filter((id) => id !== speakerId),
        primarySpeakerName: undefined,
        updatedAt: now,
      });
    }
  }

  const updatedTranscripts: DailyTranscriptEntry[] = [];
  for (const tr of transcripts) {
    if (tr.speakerId === speakerId) {
      if (tr.archiveStatus === "archived" && !allowRetroactive) continue;
      const nextTr: DailyTranscriptEntry = {
        ...tr,
        speakerId: undefined,
        speakerLabel: "Unidentified Speaker",
        archiveStatus: "pending_file_write",
        archiveError: undefined,
        updatedAt: now,
      };
      tx.objectStore(STORES.DAILY_TRANSCRIPTS).put(nextTr);
      updatedTranscripts.push(nextTr);
    }
  }
  if (updatedTranscripts.length > 0) {
    enqueueHoursInTx({
      qStore,
      existingQueue: queueItems,
      entries: updatedTranscripts,
      ownerId: activeOwnerId,
      now,
    });
  }

  if (activeOwnerId) {
    const owner = await reqToPromise<OwnerProfile | undefined>(
      tx.objectStore(STORES.OWNER_PROFILES).get(activeOwnerId)
    );
    if (owner && owner.primarySpeakerId === speakerId) {
      tx.objectStore(STORES.OWNER_PROFILES).put({
        ...owner,
        primarySpeakerId: undefined,
        updatedAt: now,
      });
    }
  }

  await txDone(tx);
}

/**
 * Reconciles all saved hourly transcript entries against current SpeakerProfiles
 * so any person numbers updated while retroactive permission was disabled (or
 * from older records) get updated & queued for .txt re-write once permitted.
 */
export async function reconcileAllSpeakerNamesInDailyTranscripts(
  explicitOwnerId?: string
): Promise<{ updatedSegments: number; queuedHours: number }> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(
    [
      STORES.SPEAKER_PROFILES,
      STORES.DAILY_TRANSCRIPTS,
      STORES.TRANSCRIPT_WRITE_QUEUE,
      STORES.SETTINGS,
    ],
    "readwrite"
  );

  const profileStore = tx.objectStore(STORES.SPEAKER_PROFILES);
  const trStore = tx.objectStore(STORES.DAILY_TRANSCRIPTS);
  const qStore = tx.objectStore(STORES.TRANSCRIPT_WRITE_QUEUE);
  const settingsStore = tx.objectStore(STORES.SETTINGS);

  const [profiles, transcripts, queueItems, ownerSettings] = await Promise.all([
    reqToPromise<SpeakerProfile[]>(profileStore.getAll()),
    reqToPromise<DailyTranscriptEntry[]>(trStore.getAll()),
    reqToPromise<TranscriptWriteQueueItem[]>(qStore.getAll()),
    reqToPromise<UserSettings | undefined>(
      settingsStore.get(settingsKeyForOwner(activeOwnerId))
    ),
  ]);

  if (ownerSettings?.allowRetroactiveSpeakerRenameInSavedTranscripts === false) {
    await txDone(tx);
    return { updatedSegments: 0, queuedHours: 0 };
  }

  const profileMap = new Map<string, SpeakerProfile>();
  for (const p of profiles) {
    if (matchesOwner(p.ownerId, activeOwnerId)) {
      profileMap.set(p.id, p);
    }
  }

  const resolveEffectiveProfile = (id: string): SpeakerProfile | undefined => {
    let cur = profileMap.get(id);
    const seen = new Set<string>();
    while (cur?.mergedIntoSpeakerId && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = profileMap.get(cur.mergedIntoSpeakerId) ?? cur;
    }
    return cur;
  };

  const now = new Date().toISOString();
  const changedEntries: DailyTranscriptEntry[] = [];
  for (const tr of transcripts) {
    if (!matchesOwner(tr.ownerId, activeOwnerId) || !tr.speakerId) continue;
    const effective = resolveEffectiveProfile(tr.speakerId);
    if (!effective) continue;
    if (
      tr.speakerId !== effective.id ||
      tr.speakerLabel !== effective.displayName
    ) {
      const nextTr: DailyTranscriptEntry = {
        ...tr,
        speakerId: effective.id,
        speakerLabel: effective.displayName,
        archiveStatus: "pending_file_write",
        archiveError: undefined,
        updatedAt: now,
      };
      trStore.put(nextTr);
      changedEntries.push(nextTr);
    }
  }

  if (changedEntries.length > 0) {
    enqueueHoursInTx({
      qStore,
      existingQueue: queueItems,
      entries: changedEntries,
      ownerId: activeOwnerId,
      now,
    });
  }

  await txDone(tx);
  const queuedHours = new Set(
    changedEntries.map((e) => `${e.localDate}::${e.hourFolderName}`)
  ).size;
  return { updatedSegments: changedEntries.length, queuedHours };
}

export async function wipeAllVoiceBiometrics(
  explicitOwnerId?: string
): Promise<void> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const db = await openCastleDb();
  const tx = db.transaction(
    [STORES.SPEAKER_PROFILES, STORES.SPEAKER_SAMPLES, STORES.OWNER_PROFILES],
    "readwrite"
  );

  const [profiles, samples] = await Promise.all([
    reqToPromise<SpeakerProfile[]>(tx.objectStore(STORES.SPEAKER_PROFILES).getAll()),
    reqToPromise<SpeakerSampleClip[]>(tx.objectStore(STORES.SPEAKER_SAMPLES).getAll()),
  ]);

  let remainingProfiles = 0;
  for (const p of profiles) {
    if (matchesOwner(p.ownerId, activeOwnerId)) {
      tx.objectStore(STORES.SPEAKER_PROFILES).delete(p.id);
    } else {
      remainingProfiles += 1;
    }
  }
  for (const s of samples) {
    if (matchesOwner(s.ownerId, activeOwnerId)) {
      tx.objectStore(STORES.SPEAKER_SAMPLES).delete(s.id);
    }
  }

  if (activeOwnerId) {
    const owner = await reqToPromise<OwnerProfile | undefined>(
      tx.objectStore(STORES.OWNER_PROFILES).get(activeOwnerId)
    );
    if (owner) {
      tx.objectStore(STORES.OWNER_PROFILES).put({
        ...owner,
        primarySpeakerId: undefined,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  await txDone(tx);
  if (remainingProfiles === 0) {
    await clearBiometricEncryptionKey();
  }
}

export async function runSpeakerSampleRetentionSweep(): Promise<number> {
  const activeOwnerId = await resolveActiveOwnerId();
  const [samples, profiles] = await Promise.all([
    getAllSpeakerSamples(activeOwnerId),
    getAllSpeakerProfilesRaw(activeOwnerId),
  ]);
  const primaryIds = new Set(
    profiles.filter((p) => p.isPrimaryUser).map((p) => p.id)
  );
  const nowMs = Date.now();
  const expired = samples.filter(
    (s) =>
      !primaryIds.has(s.speakerId) &&
      s.expiresAt &&
      nowMs >= new Date(s.expiresAt).getTime()
  );
  if (expired.length === 0) return 0;

  const db = await openCastleDb();
  const tx = db.transaction(STORES.SPEAKER_SAMPLES, "readwrite");
  for (const s of expired) {
    tx.objectStore(STORES.SPEAKER_SAMPLES).delete(s.id);
  }
  await txDone(tx);
  return expired.length;
}

export async function exportCastleBundle(
  explicitOwnerId?: string
): Promise<CastleExportBundle> {
  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const [
    owner,
    memories,
    relationships,
    conversations,
    contextEntities,
    dailyTranscripts,
    settings,
    account,
  ] = await Promise.all([
    activeOwnerId ? getOwnerProfileById(activeOwnerId) : Promise.resolve(null),
    getAllMemories(activeOwnerId),
    getAllRelationships(activeOwnerId),
    getAllConversations(activeOwnerId),
    getAllContextEntities(activeOwnerId),
    getAllDailyTranscripts(activeOwnerId),
    getSettings(activeOwnerId),
    getUserAccountState(activeOwnerId),
  ]);

  // Note: Encrypted speaker voice embeddings and biometric reference audio clips
  // are intentionally excluded from plain JSON exports for strict biometric privacy.
  return {
    schemaVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    app: "Brain Castle",
    ownerId: activeOwnerId || undefined,
    ownerDisplayName: owner?.displayName ?? account.ownerDisplayName,
    memories,
    relationships,
    conversations,
    contextEntities,
    dailyTranscripts,
    settings,
    account: {
      mode: account.mode,
      cloudSyncEnabled: account.cloudSyncEnabled,
      audioBackupOptIn: account.audioBackupOptIn,
    },
  };
}

export async function importCastleBundle(
  bundle: CastleExportBundle,
  explicitOwnerId?: string
): Promise<{
  importedMemories: number;
  importedRelationships: number;
}> {
  if (
    !bundle ||
    bundle.app !== "Brain Castle" ||
    !Array.isArray(bundle.memories)
  ) {
    throw new Error("Invalid Brain Castle backup bundle.");
  }

  const activeOwnerId = await resolveActiveOwnerId(explicitOwnerId);
  const existing = await getAllMemories(activeOwnerId);
  const pool = [...existing];
  const db = await openCastleDb();
  const tx = db.transaction(
    [
      STORES.MEMORIES,
      STORES.RELATIONSHIPS,
      STORES.CONVERSATIONS,
      STORES.CONTEXT_ENTITIES,
      STORES.DAILY_TRANSCRIPTS,
      STORES.SETTINGS,
    ],
    "readwrite"
  );

  let importedMemories = 0;
  for (const mem of bundle.memories) {
    if (mem && mem.id && mem.title && mem.content && mem.room) {
      const location = assignSpatialLocation(mem, pool);
      const normalized: Memory = {
        ...mem,
        ownerId: activeOwnerId || mem.ownerId,
        location,
        isFavorite: mem.isFavorite ?? false,
        isArchived: mem.isArchived ?? false,
        fingerprint: computeMemoryFingerprint(mem.room, mem.title),
      };
      pool.push(normalized);
      tx.objectStore(STORES.MEMORIES).put(normalized);
      importedMemories += 1;
    }
  }

  let importedRelationships = 0;
  if (Array.isArray(bundle.relationships)) {
    for (const rel of bundle.relationships) {
      if (rel && rel.id && rel.sourceMemoryId && rel.targetMemoryId) {
        tx.objectStore(STORES.RELATIONSHIPS).put({
          ...rel,
          ownerId: activeOwnerId || rel.ownerId,
        });
        importedRelationships += 1;
      }
    }
  }

  if (Array.isArray(bundle.conversations)) {
    for (const conv of bundle.conversations) {
      if (conv && conv.id && conv.rawTranscript) {
        tx.objectStore(STORES.CONVERSATIONS).put({
          ...conv,
          ownerId: activeOwnerId || conv.ownerId,
        });
      }
    }
  }

  if (Array.isArray(bundle.contextEntities)) {
    for (const ent of bundle.contextEntities) {
      if (ent && ent.id && ent.name && ent.type) {
        tx.objectStore(STORES.CONTEXT_ENTITIES).put({
          ...ent,
          ownerId: activeOwnerId || ent.ownerId,
        });
      }
    }
  }

  if (Array.isArray(bundle.dailyTranscripts)) {
    for (const tr of bundle.dailyTranscripts) {
      if (tr && tr.id && tr.text) {
        tx.objectStore(STORES.DAILY_TRANSCRIPTS).put({
          ...tr,
          ownerId: activeOwnerId || tr.ownerId || "",
        });
      }
    }
  }

  if (bundle.settings) {
    tx.objectStore(STORES.SETTINGS).put({
      ...DEFAULT_SETTINGS,
      ...bundle.settings,
      id: settingsKeyForOwner(activeOwnerId),
      ownerId: activeOwnerId || undefined,
    });
  }

  await txDone(tx);
  return { importedMemories, importedRelationships };
}

/**
 * Deletes ONLY the specified owner's local vault across all 8 domains while leaving
 * every other owner profile and vault untouched on the device.
 */
export async function deleteOwnerVaultData(ownerId: string): Promise<{
  nextActiveOwnerId: string | null;
}> {
  if (!ownerId) throw new Error("Owner ID is required for vault deletion.");
  const db = await openCastleDb();
  const storeNames = [
    STORES.OWNER_PROFILES,
    STORES.META,
    STORES.MEMORIES,
    STORES.RELATIONSHIPS,
    STORES.AUDIO_SESSIONS,
    STORES.AUDIO_CHUNKS,
    STORES.PROCESSING_JOBS,
    STORES.SPEAKER_PROFILES,
    STORES.SPEAKER_SAMPLES,
    STORES.CONVERSATIONS,
    STORES.CONTEXT_ENTITIES,
    STORES.IDENTITY_EVENTS,
    STORES.DAILY_TRANSCRIPTS,
    STORES.TRANSCRIPT_WRITE_QUEUE,
    STORES.SETTINGS,
    STORES.CASTLE_STATE,
  ];
  const tx = db.transaction(storeNames, "readwrite");

  const deleteByOwner = async (storeName: string, keyProp = "id") => {
    const st = tx.objectStore(storeName);
    const rows = await reqToPromise<Array<Record<string, unknown>>>(st.getAll());
    let remaining = 0;
    for (const row of rows) {
      if (row.ownerId === ownerId) {
        st.delete(row[keyProp] as IDBValidKey);
      } else {
        remaining += 1;
      }
    }
    return remaining;
  };

  await deleteByOwner(STORES.MEMORIES);
  await deleteByOwner(STORES.RELATIONSHIPS);
  await deleteByOwner(STORES.AUDIO_SESSIONS);
  await deleteByOwner(STORES.AUDIO_CHUNKS);
  await deleteByOwner(STORES.PROCESSING_JOBS);
  const remainingSpeakers = await deleteByOwner(STORES.SPEAKER_PROFILES);
  await deleteByOwner(STORES.SPEAKER_SAMPLES);
  await deleteByOwner(STORES.CONVERSATIONS);
  await deleteByOwner(STORES.CONTEXT_ENTITIES);
  await deleteByOwner(STORES.IDENTITY_EVENTS);
  await deleteByOwner(STORES.DAILY_TRANSCRIPTS);
  await deleteByOwner(STORES.TRANSCRIPT_WRITE_QUEUE);

  tx.objectStore(STORES.SETTINGS).delete(settingsKeyForOwner(ownerId));
  tx.objectStore(STORES.CASTLE_STATE).delete(worldKeyForOwner(ownerId));
  tx.objectStore(STORES.META).delete(accountMetaKeyForOwner(ownerId));
  tx.objectStore(STORES.META).delete(archiveDirHandleMetaKey(ownerId));
  tx.objectStore(STORES.OWNER_PROFILES).delete(ownerId);

  const allOwners = await reqToPromise<OwnerProfile[]>(
    tx.objectStore(STORES.OWNER_PROFILES).getAll()
  );
  const otherOwners = allOwners
    .filter((o) => o.id !== ownerId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const activeMeta = await reqToPromise<{ key: string; value: string } | undefined>(
    tx.objectStore(STORES.META).get("active_owner_id")
  );
  let nextActiveOwnerId: string | null = activeMeta?.value ?? null;
  if (!nextActiveOwnerId || nextActiveOwnerId === ownerId) {
    if (otherOwners.length > 0) {
      nextActiveOwnerId = otherOwners[0].id;
      tx.objectStore(STORES.META).put({
        key: "active_owner_id",
        value: nextActiveOwnerId,
      });
    } else {
      nextActiveOwnerId = null;
      tx.objectStore(STORES.META).delete("active_owner_id");
      tx.objectStore(STORES.META).delete("account_state");
    }
  }

  await txDone(tx);

  if (remainingSpeakers === 0) {
    await clearBiometricEncryptionKey();
  }

  return { nextActiveOwnerId };
}

