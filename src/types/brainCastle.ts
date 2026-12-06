export type PermanentRoomId =
  | "knowledge_library"
  | "idea_workshop"
  | "experience_archive"
  | "identity_chamber"
  | "unsorted_hall";

export type RoomId = PermanentRoomId | "temporary_storage";

export type IdeaStatus =
  | "new"
  | "exploring"
  | "active"
  | "paused"
  | "completed"
  | "abandoned";

export type EpistemicStatus =
  | "directly_stated"
  | "reasonable_inference"
  | "uncertain_interpretation";

export type ConfirmationStatus = "pending" | "approved" | "rejected";

export type RelationshipType =
  | "related_to"
  | "supports"
  | "contradicts"
  | "updates"
  | "derived_from"
  | "part_of"
  | "follow_up_to"
  | "discussed_by"
  | "mentioned_in";

export type MemoryObjectType =
  | "book"
  | "manual"
  | "blueprint"
  | "prototype"
  | "journal"
  | "framed_memory"
  | "artifact"
  | "review_folio";

export interface MemoryLocationBase {
  roomId: PermanentRoomId;
  areaId: string;
  areaLabel: string;
  shelfId: string;
  shelfLabel: string;
  objectType: MemoryObjectType;
  placementIndex: number;
  customMoved?: boolean;
  drawerId?: string;
  drawerLabel?: string;
  sectionIndex?: number;
}

export interface MemoryLocation extends MemoryLocationBase {
  originalLocation?: MemoryLocationBase;
}

export interface IdeaRevision {
  version: number;
  timestamp: string;
  content: string;
  status: IdeaStatus;
  note?: string;
}

export interface DecisionHistoryEntry {
  timestamp: string;
  summary: string;
  conversationId?: string;
  status: "active" | "updated" | "contradicted";
}

export interface EncryptedVaultBlob {
  alg: "AES-GCM";
  ivBase64: string;
  cipherBase64: string;
}

export type SpeakerProfileStatus =
  | "confirmed_primary"
  | "confirmed"
  | "probable_match"
  | "unidentified"
  | "uncertain";

export type SpeakerMatchStatus =
  | "confirmed_primary"
  | "confirmed"
  | "probable_match"
  | "unknown"
  | "uncertain_overlapping";

export type SpeakerConsentStatus =
  | "consented_local_only"
  | "unidentified_pending"
  | "revoked";

export interface SpeakerProfile {
  id: string;
  ownerId?: string;
  displayName: string;
  isPrimaryUser: boolean;
  profileStatus: SpeakerProfileStatus;
  consentStatus: SpeakerConsentStatus;
  enrollmentDate?: string;
  firstEncounteredAt: string;
  lastSeenAt: string;
  firstConversationId?: string;
  firstConversationTitle?: string;
  sampleSnippetWords?: string;
  linkedPersonEntityId?: string;
  sampleCount: number;
  voiceEmbeddingEncrypted?: EncryptedVaultBlob;
  embeddingDims: number;
  extractionMethod: string;
  sampleClipId?: string;
  sampleQuality?: "good" | "unsuitable";
  sampleQualityReason?: string;
  mergedIntoSpeakerId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SpeakerSampleClip {
  id: string;
  ownerId?: string;
  speakerId: string;
  conversationId?: string;
  durationSec: number;
  voicedDurationSec: number;
  snrEstimateDb: number;
  qualityStatus: "good" | "unsuitable";
  qualityReason?: string;
  recognizedWords: string;
  mimeType: string;
  encryptedAudioBlob?: EncryptedVaultBlob;
  createdAt: string;
  expiresAt?: string;
}

export interface SpeakerSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  diarizationLabel: string;
  speakerId?: string;
  speakerDisplayName?: string;
  matchStatus: SpeakerMatchStatus;
  similarityScore?: number;
  confidence: number;
  needsConfirmation?: boolean;
}

export type ContextEntityType =
  | "person"
  | "project"
  | "topic"
  | "idea"
  | "decision"
  | "event"
  | "fact"
  | "question";

export interface ContextEntityHistoryEntry {
  timestamp: string;
  note: string;
  conversationId?: string;
  memoryId?: string;
  status?: string;
}

export interface ContextEntity {
  id: string;
  ownerId?: string;
  type: ContextEntityType;
  name: string;
  normalizedKey: string;
  aliases: string[];
  summary: string;
  status?: "active" | "open" | "resolved" | "superseded" | "decided";
  linkedSpeakerId?: string;
  relatedMemoryIds: string[];
  conversationIds: string[];
  firstMentionedAt: string;
  lastUpdatedAt: string;
  confidence: number;
  epistemicStatus: EpistemicStatus;
  history: ContextEntityHistoryEntry[];
}

export interface ConversationRecord {
  id: string;
  ownerId?: string;
  sessionId: string;
  jobId?: string;
  title: string;
  capturedAt: string;
  durationMs: number;
  detectedLanguage: string;
  summary: string;
  rawTranscript: string;
  speakerTranscript: string;
  segments: SpeakerSegment[];
  speakerIds: string[];
  extractedMemoryIds: string[];
  contextEntityIds: string[];
  retrievedContextSummary?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IdentityMergeEvent {
  id: string;
  ownerId?: string;
  action:
    | "rename"
    | "merge"
    | "split_mark_different"
    | "confirm_probable"
    | "delete"
    | "enroll_primary"
    | "re_enroll_primary";
  timestamp: string;
  sourceSpeakerId: string;
  targetSpeakerId?: string;
  description: string;
  snapshotBefore: string;
  undone?: boolean;
}

export interface Memory {
  id: string;
  ownerId?: string;
  title: string;
  content: string;
  room: PermanentRoomId;
  category: string;
  subject?: string;
  project?: string;
  tags: string[];
  captureDate: string;
  sourceSessionId?: string;
  sourceJobId?: string;
  conversationId?: string;
  speakerIds?: string[];
  primarySpeakerName?: string;
  contextEntityIds?: string[];
  supersedesMemoryId?: string;
  supersededByMemoryId?: string;
  decisionHistory?: DecisionHistoryEntry[];
  confidence: number;
  evidence: string;
  epistemicStatus: EpistemicStatus;
  confirmationStatus: ConfirmationStatus;
  actualEvent?: string;
  aiInterpretation?: string;
  ideaStatus?: IdeaStatus;
  revisions?: IdeaRevision[];
  reviewReason?: string;
  possibleDuplicateOfId?: string;
  relatedMemoryIds: string[];
  fingerprint: string;
  embedding?: number[];
  location?: MemoryLocation;
  isFavorite?: boolean;
  isArchived?: boolean;
  shareId?: string;
  cloudSyncedAt?: string;
  sourceTranscriptLanguage?: string;
  processingOrigin?:
    | "local"
    | "local_llm"
    | "local_heuristic"
    | "gemini_fallback"
    | "manual"
    | "demo";
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface MemoryRelationship {
  id: string;
  ownerId?: string;
  sourceMemoryId: string;
  targetMemoryId: string;
  type: RelationshipType;
  status: "suggested" | "accepted" | "rejected";
  rationale: string;
  createdAt: string;
  updatedAt: string;
}

export interface AudioSession {
  id: string;
  ownerId?: string;
  title: string;
  sourceType: "mic_session" | "imported_file" | "text_note" | "demo_sample";
  consentConfirmed: boolean;
  consentContext: string;
  createdAt: string;
  updatedAt: string;
  durationMs: number;
  totalBytes: number;
  chunkIds: string[];
  rawTextInput?: string;
  validationError?: string;
  status:
    | "recording"
    | "captured"
    | "queued"
    | "processing"
    | "verified_complete"
    | "failed"
    | "deleted";
}

export interface AudioChunk {
  id: string;
  ownerId?: string;
  sessionId: string;
  index: number;
  mimeType: string;
  sizeBytes: number;
  durationMs: number;
  createdAt: string;
  blob: Blob;
}

export type JobStatus =
  | "pending"
  | "transcribing"
  | "extracting"
  | "saving"
  | "verifying"
  | "completed"
  | "failed";

export type ProcessingRouteId =
  | "local_speech_local_llm"
  | "local_speech_heuristic"
  | "local_llm_only"
  | "local_heuristic_only"
  | "local_plus_gemini_fallback"
  | "gemini_full"
  | "gemini_only"
  | "demo_preview"
  | "demo_sample";

export interface TranscriptSegment {
  startSec: number;
  endSec: number;
  text: string;
}

export interface ProcessingJob {
  id: string;
  ownerId?: string;
  sessionId: string;
  status: JobStatus;
  attempts: number;
  maxAttempts: number;
  lastError?: string;
  transcript?: string;
  transcriptLanguage?: string;
  transcriptSegments?: TranscriptSegment[];
  liveTranscript?: string;
  liveCoveredSampleCursor?: number;
  conversationId?: string;
  speakerTranscript?: string;
  summary?: string;
  discardedLowValueCount?: number;
  extractedMemoryIds: string[];
  verifiedSaved: boolean;
  tempAudioDeleted: boolean;
  modelUsed?: string;
  routedBy?: ProcessingRouteId;
  escalationReason?: string;
  pendingCloudEscalation?: boolean;
  usedDemoFallback?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type LocalSpeechModelId = "whisper-base-q8" | "whisper-small-q8";
export type LocalLlmModelId = "heuristic-fast" | "qwen2.5-0.5b-q4";
export type ProcessingIntensity = "battery_saver" | "balanced" | "maximum_local";
export type ProcessingMode = "local_first" | "local_only" | "gemini_preferred";
export type SpeechLanguageHint = "auto" | "en" | "hi" | "hi-en";

export interface UserSettings {
  id: string;
  ownerId?: string;
  processingMode?: ProcessingMode;
  allowGeminiFallback?: boolean;
  processingIntensity?: ProcessingIntensity;
  localSpeechModelId?: LocalSpeechModelId;
  localLlmModelId?: LocalLlmModelId;
  speechLanguageHint?: SpeechLanguageHint;
  selectedTextModel: "gemini-4-hydrogen" | "gemini-3.1-flash-lite";
  selectedTranscribeModel: "gemini-3.5-transcribe" | "gemini-4-hydrogen";
  includeActionItems: boolean;
  autoDeleteVerifiedAudio: boolean;
  retentionHours: number;
  audioQualityKbps: 32 | 64 | 96;
  chunkDurationSec: 15 | 30 | 60;
  micSensitivityMode?: "standard" | "high" | "whisper_boost";
  speakerIdentificationEnabled?: boolean;
  speakerSampleRetentionDays?: number;
  storeUnknownSpeakerSamples?: boolean;
  maxStorageMb: number;
  semanticSearchEnabled: boolean;
  reducedMotion: boolean;
  lowPerformanceMode: boolean;
  cloudUploadDisclosed: boolean;
  highContrastReading: boolean;
  launcherHomeMode?: boolean;
  transcriptArchiveEnabled?: boolean;
  allowRetroactiveSpeakerRenameInSavedTranscripts?: boolean;
}

export type OwnerStorageMode = "local_only" | "google_linked";

export interface OwnerStorageConfig {
  mode: OwnerStorageMode;
  cloudSyncEnabled: boolean;
  audioBackupOptIn: boolean;
  localArchiveEnabled: boolean;
  archiveFolderLabel?: string;
  updatedAt: string;
}

export interface OwnerProfile {
  id: string;
  displayName: string;
  linkedGoogleUid?: string;
  linkedEmail?: string;
  photoURL?: string;
  primarySpeakerId?: string;
  onboardingCompleted: boolean;
  onboardingStepCompleted: number;
  storageConfig: OwnerStorageConfig;
  createdAt: string;
  updatedAt: string;
}

export type TranscriptFileArchiveStatus =
  | "pending_file_write"
  | "archived"
  | "file_write_failed";

export interface DailyTranscriptEntry {
  id: string;
  segmentId?: string;
  ownerId: string;
  sessionId: string;
  sessionTitle: string;
  localDate: string;
  dateFolderName: string;
  hourFolderName: string;
  timezone: string;
  startedAtIso: string;
  endedAtIso: string;
  speakerId?: string;
  speakerLabel: string;
  text: string;
  language?: string;
  confidence?: number;
  isUncertain?: boolean;
  status:
    | "complete"
    | "partially_transcribed"
    | "processing_pending"
    | "failed_or_interrupted";
  archiveStatus?: TranscriptFileArchiveStatus;
  archivedAt?: string;
  archiveError?: string;
  archiveFilePath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TranscriptWriteQueueItem {
  id: string; // `${ownerId}::${localDate}::${hourFolderName}`
  ownerId: string;
  localDate: string;
  dateFolderName: string;
  hourFolderName: string;
  targetRelativePath: string;
  segmentIds: string[];
  attempts: number;
  status: "pending" | "writing" | "completed" | "retry_pending";
  lastError?: string;
  verifiedBytes?: number;
  lastAttemptAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type TranscriptStorageBackend =
  | "file_system_access"
  | "native_android_saf"
  | "indexeddb_only";

export interface TranscriptArchiveRuntimeStatus {
  backend: TranscriptStorageBackend;
  folderAuthorized: boolean;
  authorizedFolderName?: string;
  currentRecordingActive: boolean;
  currentRecordingPaused: boolean;
  currentHourDateFolder: string;
  currentHourSlot: string;
  lastSavedAt?: string;
  lastVerifiedFilePath?: string;
  savedSegmentsCount: number;
  archivedSegmentsCount: number;
  pendingWritesCount: number;
  failedWritesCount: number;
  lastError?: string;
  recoveryNotice?: string;
}

export interface UserAccountState {
  ownerId: string;
  userId: string;
  ownerDisplayName?: string;
  googleUid?: string;
  email?: string;
  displayName?: string;
  photoURL?: string;
  mode: "local" | "account";
  cloudSyncEnabled: boolean;
  audioBackupOptIn: boolean;
  onboardingCompleted: boolean;
  voiceEnrollmentPrompted?: boolean;
  micExplainedCompleted: boolean;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SharedMemoryInfo {
  id: string;
  title: string;
  room: PermanentRoomId;
  category: string;
  updatedAt: string;
}

export interface StorageStatus {
  usageBytes: number;
  quotaBytes: number;
  tempAudioBytes: number;
  percentUsed: number;
  isLowStorage: boolean;
}

export interface CastleExportBundle {
  schemaVersion: number;
  exportedAt: string;
  app: "Brain Castle";
  ownerId?: string;
  ownerDisplayName?: string;
  memories: Memory[];
  relationships: MemoryRelationship[];
  conversations?: ConversationRecord[];
  contextEntities?: ContextEntity[];
  dailyTranscripts?: DailyTranscriptEntry[];
  settings: UserSettings;
  account?: Partial<UserAccountState>;
}

export interface RoomDefinition {
  id: RoomId;
  name: string;
  shortName: string;
  subtitle: string;
  architecturalLore: string;
  storesDescription: string;
  objectMetaphor: string;
  imagePath: string | null;
  accentHex: string;
  hotspot: {
    xPercent: number;
    yPercent: number;
  };
  isPermanent: boolean;
}

export type GraphicsPreset = "low" | "medium" | "high";

export type CastleZoneId = RoomId | "courtyard";

export interface CastleWorldState {
  id: string;
  ownerId?: string;
  playerPosition: [number, number, number];
  playerYaw: number;
  playerPitch: number;
  activeRoomId: CastleZoneId;
  activeFloor: number;
  openDoorIds: string[];
  roomExpansions: Record<RoomId, number>;
  graphicsPreset: GraphicsPreset;
  ambientAudioMuted: boolean;
  audioMutedByRoom: Record<string, boolean>;
  showMinimap: boolean;
  showRelationships: boolean;
  updatedAt: string;
}
