import {
  clearArchiveDirectoryHandle,
  getActiveOwnerProfile,
  getAllDailyTranscripts,
  getAllTranscriptWriteQueueItems,
  getArchiveDirectoryHandle,
  markDailyTranscriptsArchiveStatus,
  reconcileAllSpeakerNamesInDailyTranscripts,
  saveArchiveDirectoryHandle,
  saveDailyTranscriptEntriesBatch,
  saveTranscriptWriteQueueItem,
} from "../db/indexedDb";
import {
  DailyTranscriptEntry,
  TranscriptArchiveRuntimeStatus,
  TranscriptStorageBackend,
  TranscriptWriteQueueItem,
} from "../types/brainCastle";
import { mergeTranscriptWithOverlap } from "./audioDiagnostics";
import {
  getNativeHostEnvironment,
  hasNativeArchiveDirectoryPermission,
  requestNativeArchiveDirectoryPermission,
  writeAndVerifyNativeHourlyTranscript,
} from "./nativeAndroidBridge";
import {
  enqueueEntriesForHourlyWrite,
  getLocalFolderMetadata,
  nextLocalHourBoundaryMs,
  renderDailyTranscriptTxt,
  splitSegmentAcrossHourlyBoundaries,
} from "./transcriptArchive";

export interface DirectoryHandleLike {
  name: string;
  queryPermission?: (desc?: { mode?: "read" | "readwrite" }) => Promise<string>;
  requestPermission?: (desc?: { mode?: "read" | "readwrite" }) => Promise<string>;
  getDirectoryHandle: (
    name: string,
    opts?: { create?: boolean }
  ) => Promise<DirectoryHandleLike>;
  getFileHandle: (
    name: string,
    opts?: { create?: boolean }
  ) => Promise<FileHandleLike>;
  removeEntry?: (name: string) => Promise<void>;
}

export interface FileHandleLike {
  name: string;
  createWritable: (opts?: { keepExistingData?: boolean }) => Promise<{
    write: (data: string) => Promise<void>;
    close: () => Promise<void>;
  }>;
  getFile: () => Promise<{ size: number; text: () => Promise<string> }>;
}

export interface FilesystemArchiveAdapter {
  isSupported: () => boolean;
  authorizeDirectory: () => Promise<{
    granted: boolean;
    folderName?: string;
    backend: TranscriptStorageBackend;
    error?: string;
  }>;
  hasAuthorizedTarget: () => Promise<{
    authorized: boolean;
    folderName?: string;
    backend: TranscriptStorageBackend;
  }>;
  ensureWritePermissionFromUserGesture?: () => Promise<{
    granted: boolean;
    folderName?: string;
    backend: TranscriptStorageBackend;
    error?: string;
  }>;
  writeAndVerifyHourlyTxt: (options: {
    ownerId: string;
    dateFolderName: string;
    hourFolderName: string;
    content: string;
  }) => Promise<{
    ok: boolean;
    verifiedBytes?: number;
    filePath?: string;
    error?: string;
    permissionDenied?: boolean;
  }>;
}

class BrowserAndNativeArchiveAdapter implements FilesystemArchiveAdapter {
  private memoryRootHandle: DirectoryHandleLike | null = null;

  private isNativeAndroid(): boolean {
    return getNativeHostEnvironment().isNativeAndroidLauncher;
  }

  isSupported(): boolean {
    if (this.isNativeAndroid()) return true;
    return (
      typeof window !== "undefined" &&
      typeof (window as unknown as { showDirectoryPicker?: unknown })
        .showDirectoryPicker === "function"
    );
  }

  private async getStoredFsaHandle(): Promise<DirectoryHandleLike | null> {
    if (this.memoryRootHandle) return this.memoryRootHandle;
    try {
      const handle = await getArchiveDirectoryHandle<DirectoryHandleLike>();
      if (handle) {
        this.memoryRootHandle = handle;
      }
      return handle;
    } catch {
      return null;
    }
  }

  resetMemoryCache(): void {
    this.memoryRootHandle = null;
  }

  async authorizeDirectory(): Promise<{
    granted: boolean;
    folderName?: string;
    backend: TranscriptStorageBackend;
    error?: string;
  }> {
    if (this.isNativeAndroid()) {
      const res = requestNativeArchiveDirectoryPermission();
      return {
        granted: res.granted,
        folderName: res.folderName || "Android SAF Folder",
        backend: "native_android_saf",
        error: res.error,
      };
    }

    const picker =
      typeof window !== "undefined"
        ? (
            window as unknown as {
              showDirectoryPicker?: (opts?: {
                id?: string;
                mode?: "read" | "readwrite";
              }) => Promise<DirectoryHandleLike>;
            }
          ).showDirectoryPicker
        : undefined;

    if (!picker) {
      return {
        granted: false,
        backend: "indexeddb_only",
        error:
          "Direct folder access is unavailable in this browser. Transcripts remain safely stored in IndexedDB with one-tap .txt download.",
      };
    }

    try {
      const handle = await picker({
        id: "brain_castle_daily_transcripts",
        mode: "readwrite",
      });
      if (handle.requestPermission) {
        const perm = await handle.requestPermission({ mode: "readwrite" });
        if (perm !== "granted") {
          return {
            granted: false,
            backend: "indexeddb_only",
            error:
              "Folder write permission was not granted. Transcripts remain safe in IndexedDB.",
          };
        }
      }
      this.memoryRootHandle = handle;
      await saveArchiveDirectoryHandle(handle);
      return {
        granted: true,
        folderName: handle.name || "Authorized Folder",
        backend: "file_system_access",
      };
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : "Folder selection cancelled or denied.";
      return {
        granted: false,
        backend: "indexeddb_only",
        error: msg,
      };
    }
  }

  async hasAuthorizedTarget(): Promise<{
    authorized: boolean;
    folderName?: string;
    backend: TranscriptStorageBackend;
  }> {
    if (this.isNativeAndroid()) {
      const nativeStatus = hasNativeArchiveDirectoryPermission();
      return {
        authorized: nativeStatus.granted,
        folderName: nativeStatus.folderName,
        backend: nativeStatus.granted ? "native_android_saf" : "indexeddb_only",
      };
    }

    const handle = await this.getStoredFsaHandle();
    if (!handle) {
      return { authorized: false, backend: "indexeddb_only" };
    }

    try {
      const perm = handle.queryPermission
        ? await handle.queryPermission({ mode: "readwrite" })
        : "granted";
      if (perm === "granted") {
        return {
          authorized: true,
          folderName: handle.name,
          backend: "file_system_access",
        };
      }
    } catch {
      // Fall through cleanly
    }

    return {
      authorized: false,
      folderName: handle.name,
      backend: "indexeddb_only",
    };
  }

  async ensureWritePermissionFromUserGesture(): Promise<{
    granted: boolean;
    folderName?: string;
    backend: TranscriptStorageBackend;
    error?: string;
  }> {
    if (this.isNativeAndroid()) {
      const status = hasNativeArchiveDirectoryPermission();
      return {
        granted: status.granted,
        folderName: status.folderName,
        backend: status.granted ? "native_android_saf" : "indexeddb_only",
      };
    }

    const handle = await this.getStoredFsaHandle();
    if (!handle) {
      return { granted: false, backend: "indexeddb_only" };
    }

    try {
      let perm = handle.queryPermission
        ? await handle.queryPermission({ mode: "readwrite" })
        : "granted";
      if (perm !== "granted" && handle.requestPermission) {
        perm = await handle.requestPermission({ mode: "readwrite" });
      }
      if (perm === "granted") {
        return {
          granted: true,
          folderName: handle.name,
          backend: "file_system_access",
        };
      }
      return {
        granted: false,
        folderName: handle.name,
        backend: "indexeddb_only",
        error:
          "Folder write permission is needed to update saved hourly .txt files on disk.",
      };
    } catch (err: unknown) {
      return {
        granted: false,
        folderName: handle.name,
        backend: "indexeddb_only",
        error:
          err instanceof Error
            ? err.message
            : "Could not obtain folder write permission.",
      };
    }
  }

  async revokeAuthorization(): Promise<void> {
    this.memoryRootHandle = null;
    await clearArchiveDirectoryHandle();
  }

  async writeAndVerifyHourlyTxt(options: {
    ownerId: string;
    dateFolderName: string;
    hourFolderName: string;
    content: string;
  }): Promise<{
    ok: boolean;
    verifiedBytes?: number;
    filePath?: string;
    error?: string;
    permissionDenied?: boolean;
  }> {
    const relPath = `Brain Castle/Daily Transcripts/${options.dateFolderName}/${options.hourFolderName}/transcript.txt`;

    if (this.isNativeAndroid()) {
      const res = writeAndVerifyNativeHourlyTranscript(options);
      return {
        ok: res.ok,
        verifiedBytes: res.verifiedBytes,
        filePath: res.filePath || relPath,
        error: res.error,
        permissionDenied: res.permissionDenied,
      };
    }

    const rootHandle = await this.getStoredFsaHandle();
    if (!rootHandle) {
      return {
        ok: false,
        permissionDenied: true,
        filePath: relPath,
        error:
          "No authorized device folder selected yet. Pending segments remain queued safely in IndexedDB.",
      };
    }

    try {
      if (rootHandle.queryPermission) {
        let perm = await rootHandle.queryPermission({ mode: "readwrite" });
        if (perm !== "granted" && rootHandle.requestPermission) {
          perm = await rootHandle.requestPermission({ mode: "readwrite" });
        }
        if (perm !== "granted") {
          return {
            ok: false,
            permissionDenied: true,
            filePath: relPath,
            error:
              "Filesystem write permission was denied. Transcript segments remain preserved in IndexedDB.",
          };
        }
      }

      // Preserve "Brain Castle/Daily Transcripts/YYYY-MM-DD DayName/HH-00 AM - HH-00 PM/transcript.txt"
      let baseDir = rootHandle;
      if (rootHandle.name !== "Brain Castle") {
        baseDir = await rootHandle.getDirectoryHandle("Brain Castle", {
          create: true,
        });
      }
      const dailyDir = await baseDir.getDirectoryHandle("Daily Transcripts", {
        create: true,
      });
      const dateDir = await dailyDir.getDirectoryHandle(options.dateFolderName, {
        create: true,
      });
      const hourDir = await dateDir.getDirectoryHandle(options.hourFolderName, {
        create: true,
      });
      let fileHandle = await hourDir.getFileHandle("transcript.txt", {
        create: true,
      });

      const writable = await fileHandle.createWritable({ keepExistingData: false });
      await writable.write(options.content);
      await writable.close();

      // Mandatory read-back verification before marking IndexedDB segments archived
      let writtenFile = await fileHandle.getFile();
      let readBack = await writtenFile.text();
      if (
        (readBack !== options.content || writtenFile.size <= 0) &&
        typeof hourDir.removeEntry === "function"
      ) {
        // Fallback when overwriting with a shorter transcript (e.g. "Speaker 004" -> "Rahul")
        await hourDir.removeEntry("transcript.txt").catch(() => undefined);
        fileHandle = await hourDir.getFileHandle("transcript.txt", {
          create: true,
        });
        const retryWritable = await fileHandle.createWritable({
          keepExistingData: false,
        });
        await retryWritable.write(options.content);
        await retryWritable.close();
        writtenFile = await fileHandle.getFile();
        readBack = await writtenFile.text();
      }

      if (readBack !== options.content || writtenFile.size <= 0) {
        return {
          ok: false,
          filePath: relPath,
          error:
            "File write verification mismatch: read-back contents did not match expected hourly transcript.",
        };
      }

      return {
        ok: true,
        verifiedBytes: writtenFile.size,
        filePath: relPath,
      };
    } catch (err: unknown) {
      const domName = (err as { name?: string })?.name;
      const isPerm =
        domName === "NotAllowedError" || domName === "SecurityError";
      return {
        ok: false,
        permissionDenied: isPerm,
        filePath: relPath,
        error:
          err instanceof Error
            ? err.message
            : "Failed to write transcript.txt to authorized folder.",
      };
    }
  }
}

interface ActiveLiveBufferState {
  sessionId: string;
  sessionTitle: string;
  ownerId: string;
  segmentSeq: number;
  activeHourKey: string;
  activeHourStartMs: number;
  partialHypothesis: string;
  partialStartMs: number;
  partialEndMs: number;
  partialLanguage?: string;
  partialConfidence?: number;
  lastCommittedText: string;
}

export class HourlyTranscriptArchiver {
  private adapter: FilesystemArchiveAdapter = new BrowserAndNativeArchiveAdapter();
  private listeners = new Set<(status: TranscriptArchiveRuntimeStatus) => void>();
  private activeSession: ActiveLiveBufferState | null = null;
  private isPaused = false;
  private flushChain: Promise<void> = Promise.resolve();
  private boundaryIntervalId: ReturnType<typeof setInterval> | null = null;
  private periodicFlushIntervalId: ReturnType<typeof setInterval> | null = null;
  private nowFn: () => number = () => Date.now();
  private lastSavedAt: string | undefined;
  private lastVerifiedFilePath: string | undefined;
  private lastError: string | undefined;
  private recoveryNotice: string | undefined;
  private pausedAutoFlush = false;

  setAdapterForTests(customAdapter: FilesystemArchiveAdapter): void {
    this.adapter = customAdapter;
  }

  resetDefaultAdapter(): void {
    this.adapter = new BrowserAndNativeArchiveAdapter();
    this.nowFn = () => Date.now();
    this.activeSession = null;
    this.isPaused = false;
    this.pausedAutoFlush = false;
    this.lastSavedAt = undefined;
    this.lastVerifiedFilePath = undefined;
    this.lastError = undefined;
    this.recoveryNotice = undefined;
  }

  setClockForTests(clockFn: () => number): void {
    this.nowFn = clockFn;
  }

  /**
   * Used by crash-simulation tests to inspect pending IndexedDB queue state
   * before file flush marks entries archived.
   */
  setAutoFlushPausedForTests(paused: boolean): void {
    this.pausedAutoFlush = paused;
  }

  isFilesystemApiSupported(): boolean {
    return this.adapter.isSupported();
  }

  subscribe(
    listener: (status: TranscriptArchiveRuntimeStatus) => void
  ): () => void {
    this.listeners.add(listener);
    void this.getStatus().then((s) => listener(s));
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitStatus(): void {
    void this.getStatus().then((status) => {
      for (const listener of this.listeners) {
        try {
          listener(status);
        } catch {
          // Ignore UI listener exceptions
        }
      }
    });
  }

  async getStatus(explicitOwnerId?: string): Promise<TranscriptArchiveRuntimeStatus> {
    const nowMs = this.nowFn();
    const hourMeta = getLocalFolderMetadata(nowMs);
    const [entries, queue, target] = await Promise.all([
      getAllDailyTranscripts(explicitOwnerId).catch(() => []),
      getAllTranscriptWriteQueueItems(explicitOwnerId).catch(() => []),
      this.adapter.hasAuthorizedTarget().catch(() => ({
        authorized: false,
        backend: "indexeddb_only" as const,
        folderName: undefined,
      })),
    ]);

    const pendingItems = queue.filter((q) => q.status !== "completed");
    const failedItems = queue.filter(
      (q) => q.status === "retry_pending" && Boolean(q.lastError)
    );
    const archivedEntries = entries.filter((e) => e.archiveStatus === "archived");
    const lastArchived = archivedEntries
      .map((e) => e.archivedAt)
      .filter((x): x is string => Boolean(x))
      .sort()
      .pop();

    return {
      backend: target.backend,
      folderAuthorized: target.authorized,
      authorizedFolderName: target.folderName,
      currentRecordingActive: Boolean(this.activeSession),
      currentRecordingPaused: this.isPaused,
      currentHourDateFolder: hourMeta.dateFolderName,
      currentHourSlot: hourMeta.hourFolderName,
      lastSavedAt: this.lastSavedAt || lastArchived,
      lastVerifiedFilePath: this.lastVerifiedFilePath,
      savedSegmentsCount: entries.length,
      archivedSegmentsCount: archivedEntries.length,
      pendingWritesCount: pendingItems.length,
      failedWritesCount: failedItems.length,
      lastError: this.lastError || failedItems[failedItems.length - 1]?.lastError,
      recoveryNotice: this.recoveryNotice,
    };
  }

  async authorizeFolder(): Promise<{
    granted: boolean;
    folderName?: string;
    error?: string;
  }> {
    const res = await this.adapter.authorizeDirectory();
    if (res.granted) {
      this.lastError = undefined;
      await this.flushPendingWrites();
    } else if (res.error) {
      this.lastError = res.error;
    }
    this.emitStatus();
    return res;
  }

  async revokeFolder(): Promise<void> {
    if (this.adapter instanceof BrowserAndNativeArchiveAdapter) {
      await this.adapter.revokeAuthorization();
    }
    this.emitStatus();
  }

  /**
   * Call inside a user click handler (Save/Merge/Confirm) so browsers can
   * re-grant readwrite permission on a previously authorized folder handle
   * after page reload before rewriting saved hourly transcript files.
   */
  async ensureWritePermissionFromUserGesture(): Promise<{
    granted: boolean;
    folderName?: string;
    backend: TranscriptStorageBackend;
    error?: string;
  }> {
    if (!this.adapter.ensureWritePermissionFromUserGesture) {
      const target = await this.adapter.hasAuthorizedTarget();
      return {
        granted: target.authorized,
        folderName: target.folderName,
        backend: target.backend,
      };
    }
    const res = await this.adapter.ensureWritePermissionFromUserGesture();
    if (res.granted) {
      this.lastError = undefined;
    }
    this.emitStatus();
    return res;
  }

  /**
   * Reconciles all saved hourly transcript records against updated SpeakerProfiles
   * and immediately rewrites & verifies affected hourly transcript.txt files.
   */
  async syncRenamedSpeakersToSavedArchives(explicitOwnerId?: string): Promise<{
    updatedSegments: number;
    queuedHours: number;
    flushedHours: number;
    failedHours: number;
    errors: string[];
  }> {
    const reconciled = await reconcileAllSpeakerNamesInDailyTranscripts(
      explicitOwnerId
    );
    const flushed = await this.flushPendingWrites(explicitOwnerId);
    this.emitStatus();
    return {
      ...reconciled,
      ...flushed,
    };
  }

  /**
   * Begins tracking an active continuous recording session independently of
   * 3D/2D UI views. Never stops or recreates MediaRecorder.
   */
  async beginContinuousSession(options: {
    sessionId: string;
    sessionTitle: string;
    startedAtMs?: number;
    ownerId?: string;
  }): Promise<void> {
    const startMs = options.startedAtMs ?? this.nowFn();
    const activeOwner = await getActiveOwnerProfile().catch(() => null);
    const ownerId = options.ownerId || activeOwner?.id || "";
    const meta = getLocalFolderMetadata(startMs);

    this.activeSession = {
      sessionId: options.sessionId,
      sessionTitle: options.sessionTitle,
      ownerId,
      segmentSeq: 0,
      activeHourKey: meta.hourKey,
      activeHourStartMs: startMs,
      partialHypothesis: "",
      partialStartMs: startMs,
      partialEndMs: startMs,
      lastCommittedText: "",
    };
    this.isPaused = false;
    this.startBackgroundTimers();
    this.emitStatus();
  }

  setRecordingPaused(paused: boolean): void {
    this.isPaused = paused;
    this.emitStatus();
  }

  private startBackgroundTimers(): void {
    if (!this.boundaryIntervalId) {
      this.boundaryIntervalId = setInterval(() => {
        void this.checkHourlyBoundary();
      }, 4000);
    }
    if (!this.periodicFlushIntervalId) {
      this.periodicFlushIntervalId = setInterval(() => {
        if (!this.pausedAutoFlush) {
          void this.flushPendingWrites();
        }
      }, 10000);
    }
  }

  private stopBackgroundTimers(): void {
    if (this.boundaryIntervalId) {
      clearInterval(this.boundaryIntervalId);
      this.boundaryIntervalId = null;
    }
    if (this.periodicFlushIntervalId) {
      clearInterval(this.periodicFlushIntervalId);
      this.periodicFlushIntervalId = null;
    }
  }

  /**
   * Updates the active partial (unfinalized) transcription hypothesis without
   * writing it to the permanent archive until finalized or flushed at a boundary.
   */
  setPartialHypothesis(options: {
    sessionId: string;
    text: string;
    startMs: number;
    endMs: number;
    language?: string;
    confidence?: number;
  }): void {
    if (!this.activeSession || this.activeSession.sessionId !== options.sessionId) {
      return;
    }
    this.activeSession.partialHypothesis = options.text.trim();
    this.activeSession.partialStartMs = options.startMs;
    this.activeSession.partialEndMs = options.endMs;
    this.activeSession.partialLanguage = options.language;
    this.activeSession.partialConfidence = options.confidence;
  }

  /**
   * Finalizes a speech delta immediately using exact recording timestamps [startMs, endMs],
   * splits across hourly/midnight boundaries if needed, saves durably to IndexedDB,
   * and triggers non-blocking file archive writes.
   */
  async appendFinalizedLiveSegment(options: {
    sessionId: string;
    sessionTitle?: string;
    startMs: number;
    endMs: number;
    text: string;
    speakerId?: string;
    speakerLabel?: string;
    language?: string;
    confidence?: number;
    ownerId?: string;
  }): Promise<DailyTranscriptEntry[]> {
    const clean = options.text.trim();
    if (!clean || clean === "[inaudible]") return [];

    // Ensure session tracker exists even if caller started mid-stream
    if (!this.activeSession || this.activeSession.sessionId !== options.sessionId) {
      await this.beginContinuousSession({
        sessionId: options.sessionId,
        sessionTitle: options.sessionTitle || "Continuous Capture",
        startedAtMs: options.startMs,
        ownerId: options.ownerId,
      });
    }

    const active = this.activeSession!;
    const activeOwner = await getActiveOwnerProfile().catch(() => null);
    const ownerId = options.ownerId || active.ownerId || activeOwner?.id || "";

    // Check if our recording crossed into a newer hour before this segment
    const endMeta = getLocalFolderMetadata(options.endMs);
    if (active.activeHourKey !== endMeta.hourKey) {
      await this.finalizePartialBufferIntoHour(active.activeHourKey, options.startMs);
      active.activeHourKey = endMeta.hourKey;
      active.activeHourStartMs = options.startMs;
    }

    // Reconcile against lastCommittedText to prevent overlapping tail word duplication
    let novelText = clean;
    if (active.lastCommittedText) {
      const merged = mergeTranscriptWithOverlap(active.lastCommittedText, clean);
      if (merged.startsWith(active.lastCommittedText)) {
        novelText = merged.slice(active.lastCommittedText.length).trim();
      }
      if (!novelText) {
        return [];
      }
    }

    active.segmentSeq += 1;
    active.lastCommittedText = mergeTranscriptWithOverlap(
      active.lastCommittedText,
      novelText
    );
    active.partialHypothesis = "";

    const baseId = `tr_live_${options.sessionId}_${active.segmentSeq}`;
    const entries = splitSegmentAcrossHourlyBoundaries({
      baseId,
      ownerId,
      sessionId: options.sessionId,
      sessionTitle: options.sessionTitle || active.sessionTitle,
      startMs: options.startMs,
      endMs: options.endMs,
      text: novelText,
      speakerId: options.speakerId,
      speakerLabel:
        options.speakerLabel || activeOwner?.displayName || "Primary User",
      language: options.language,
      confidence: options.confidence,
      status: "partially_transcribed",
    });

    if (entries.length === 0) return [];

    const saved = await saveDailyTranscriptEntriesBatch(entries, ownerId);
    await enqueueEntriesForHourlyWrite(saved, ownerId);

    if (!this.pausedAutoFlush) {
      void this.flushPendingWrites(ownerId);
    } else {
      this.emitStatus();
    }
    return saved;
  }

  private async finalizePartialBufferIntoHour(
    _closingHourKey: string,
    cutoffBoundaryMs: number
  ): Promise<void> {
    const active = this.activeSession;
    if (!active || !active.partialHypothesis.trim()) return;

    const text = active.partialHypothesis.trim();
    const endMs = Math.min(active.partialEndMs, cutoffBoundaryMs - 1);
    const startMs = Math.min(active.partialStartMs, endMs - 100);
    active.partialHypothesis = "";

    active.segmentSeq += 1;
    const baseId = `tr_live_${active.sessionId}_${active.segmentSeq}`;
    const entries = splitSegmentAcrossHourlyBoundaries({
      baseId,
      ownerId: active.ownerId,
      sessionId: active.sessionId,
      sessionTitle: active.sessionTitle,
      startMs,
      endMs,
      text,
      speakerLabel: "Primary User",
      language: active.partialLanguage,
      confidence: active.partialConfidence,
      status: "partially_transcribed",
    });

    if (entries.length > 0) {
      active.lastCommittedText = mergeTranscriptWithOverlap(
        active.lastCommittedText,
        text
      );
      const saved = await saveDailyTranscriptEntriesBatch(entries, active.ownerId);
      await enqueueEntriesForHourlyWrite(saved, active.ownerId);
    }
  }

  /**
   * Checks if local wall-clock time has crossed into a new hour while recording
   * continues uninterrupted. Finalizes & flushes the completed hour immediately.
   */
  async checkHourlyBoundary(): Promise<{
    crossedBoundary: boolean;
    completedHourKey?: string;
    newHourKey?: string;
  }> {
    const nowMs = this.nowFn();
    const currentMeta = getLocalFolderMetadata(nowMs);
    if (!this.activeSession) {
      return { crossedBoundary: false };
    }

    if (this.activeSession.activeHourKey === currentMeta.hourKey) {
      return { crossedBoundary: false };
    }

    const completedHourKey = this.activeSession.activeHourKey;
    const boundaryMs = nextLocalHourBoundaryMs(this.activeSession.activeHourStartMs);

    // Commit any pending partial hypothesis belonging to the completed hour
    await this.finalizePartialBufferIntoHour(completedHourKey, boundaryMs);

    // Advance active window to the new hour cleanly without touching MediaRecorder
    this.activeSession.activeHourKey = currentMeta.hourKey;
    this.activeSession.activeHourStartMs = nowMs;

    if (!this.pausedAutoFlush) {
      await this.flushPendingWrites(this.activeSession.ownerId || undefined);
    }
    this.emitStatus();

    return {
      crossedBoundary: true,
      completedHourKey,
      newHourKey: currentMeta.hourKey,
    };
  }

  /**
   * Reconciles the final audio tail after live recording stops so the last words
   * are neither lost nor duplicated, then closes active timers cleanly.
   */
  async reconcileAndEndSession(options: {
    sessionId: string;
    finalFullTranscript: string;
    endedAtMs: number;
    language?: string;
    speakerLabel?: string;
    ownerId?: string;
  }): Promise<void> {
    const active =
      this.activeSession?.sessionId === options.sessionId ? this.activeSession : null;
    if (active) {
      const cleanFinal = options.finalFullTranscript.trim();
      if (cleanFinal && cleanFinal !== "[inaudible]") {
        let novelTail = "";
        if (!active.lastCommittedText) {
          novelTail = cleanFinal;
        } else {
          const merged = mergeTranscriptWithOverlap(
            active.lastCommittedText,
            cleanFinal
          );
          if (merged.length > active.lastCommittedText.length) {
            novelTail = merged.slice(active.lastCommittedText.length).trim();
          }
        }
        if (novelTail) {
          const startMs = Math.max(
            active.activeHourStartMs,
            options.endedAtMs - 4000
          );
          await this.appendFinalizedLiveSegment({
            sessionId: options.sessionId,
            sessionTitle: active.sessionTitle,
            startMs,
            endMs: options.endedAtMs,
            text: novelTail,
            speakerLabel: options.speakerLabel,
            language: options.language,
            ownerId: options.ownerId || active.ownerId,
          });
        }
      }
      this.activeSession = null;
    }

    this.isPaused = false;
    this.stopBackgroundTimers();
    if (!this.pausedAutoFlush) {
      await this.flushPendingWrites(options.ownerId);
    }
    this.emitStatus();
  }

  /**
   * Recovers any pending or failed hourly writes left over in IndexedDB after
   * an app restart, background kill, or crash, and retries writing safely.
   */
  async recoverPendingWrites(explicitOwnerId?: string): Promise<{
    recoveredQueueCount: number;
    flushedCount: number;
    remainingPendingCount: number;
  }> {
    const [entries, existingQueue] = await Promise.all([
      getAllDailyTranscripts(explicitOwnerId),
      getAllTranscriptWriteQueueItems(explicitOwnerId),
    ]);

    const unarchived = entries.filter(
      (e) => e.archiveStatus !== "archived"
    );

    if (unarchived.length > 0) {
      await enqueueEntriesForHourlyWrite(unarchived, explicitOwnerId);
    }

    const updatedQueue = await getAllTranscriptWriteQueueItems(explicitOwnerId);
    const pendingBefore = updatedQueue.filter((q) => q.status !== "completed");

    if (pendingBefore.length > 0) {
      this.recoveryNotice = `Recovered ${pendingBefore.length} pending hourly transcript write(s) from local storage.`;
    }

    const flushRes = this.pausedAutoFlush
      ? { flushedHours: 0, failedHours: pendingBefore.length }
      : await this.flushPendingWrites(explicitOwnerId);

    const afterQueue = await getAllTranscriptWriteQueueItems(explicitOwnerId);
    const remainingPending = afterQueue.filter((q) => q.status !== "completed");

    if (remainingPending.length === 0 && pendingBefore.length > 0) {
      this.recoveryNotice = `Recovered and verified ${flushRes.flushedHours} pending hourly transcript file(s).`;
    }
    this.emitStatus();

    return {
      recoveredQueueCount: Math.max(existingQueue.length, pendingBefore.length),
      flushedCount: flushRes.flushedHours,
      remainingPendingCount: remainingPending.length,
    };
  }

  /**
   * Flushes all pending hourly buckets sequentially through a serialized write chain
   * so concurrent live updates never race or corrupt hourly files.
   */
  async flushPendingWrites(explicitOwnerId?: string): Promise<{
    flushedHours: number;
    failedHours: number;
    errors: string[];
  }> {
    let result = { flushedHours: 0, failedHours: 0, errors: [] as string[] };
    this.flushChain = this.flushChain
      .then(async () => {
        result = await this.performFlushPendingWrites(explicitOwnerId);
      })
      .catch((err) => {
        this.lastError =
          err instanceof Error ? err.message : "Hourly transcript flush failed.";
      });
    await this.flushChain;
    return result;
  }

  private async performFlushPendingWrites(explicitOwnerId?: string): Promise<{
    flushedHours: number;
    failedHours: number;
    errors: string[];
  }> {
    const activeOwner = await getActiveOwnerProfile().catch(() => null);
    const ownerId = explicitOwnerId || activeOwner?.id || "";
    const [allEntries, queueItems] = await Promise.all([
      getAllDailyTranscripts(ownerId || undefined),
      getAllTranscriptWriteQueueItems(ownerId || undefined),
    ]);

    const pendingItems = queueItems.filter((q) => q.status !== "completed");
    if (pendingItems.length === 0) {
      return { flushedHours: 0, failedHours: 0, errors: [] };
    }

    let flushedHours = 0;
    let failedHours = 0;
    const errors: string[] = [];
    let needsAnotherPass = false;

    for (const item of pendingItems) {
      const hourEntries = allEntries.filter(
        (e) =>
          e.localDate === item.localDate &&
          e.hourFolderName === item.hourFolderName
      );
      if (hourEntries.length === 0) {
        await saveTranscriptWriteQueueItem(
          {
            ...item,
            status: "completed",
            completedAt: new Date().toISOString(),
          },
          ownerId || undefined
        );
        continue;
      }

      const txt = renderDailyTranscriptTxt(hourEntries, {
        ownerDisplayName: activeOwner?.displayName,
        dateFolderName: item.dateFolderName,
        hourFolderName: item.hourFolderName,
      });

      await saveTranscriptWriteQueueItem(
        {
          ...item,
          status: "writing",
          attempts: item.attempts + 1,
          lastAttemptAt: new Date().toISOString(),
        },
        ownerId || undefined
      );

      const writeRes = await this.adapter.writeAndVerifyHourlyTxt({
        ownerId: ownerId || item.ownerId,
        dateFolderName: item.dateFolderName,
        hourFolderName: item.hourFolderName,
        content: txt,
      });

      if (writeRes.ok) {
        const now = new Date().toISOString();
        await markDailyTranscriptsArchiveStatus({
          entryIds: hourEntries.map((e) => e.id),
          archiveStatus: "archived",
          archivedAt: now,
          archiveFilePath: writeRes.filePath || item.targetRelativePath,
          explicitOwnerId: ownerId || undefined,
        });

        // Re-check whether new segments arrived in this hour while the async write was in flight
        const refreshedEntries = (
          await getAllDailyTranscripts(ownerId || undefined)
        ).filter(
          (e) =>
            e.localDate === item.localDate &&
            e.hourFolderName === item.hourFolderName
        );
        const hasNewUnarchived = refreshedEntries.some(
          (e) => e.archiveStatus !== "archived"
        );

        await saveTranscriptWriteQueueItem(
          {
            ...item,
            status: hasNewUnarchived ? "pending" : "completed",
            attempts: item.attempts + 1,
            lastError: undefined,
            verifiedBytes: writeRes.verifiedBytes ?? txt.length,
            completedAt: hasNewUnarchived ? undefined : now,
            lastAttemptAt: now,
          },
          ownerId || undefined
        );
        if (hasNewUnarchived) {
          needsAnotherPass = true;
        }
        this.lastSavedAt = now;
        this.lastVerifiedFilePath = writeRes.filePath || item.targetRelativePath;
        this.lastError = undefined;
        flushedHours += 1;
      } else {
        const errMsg =
          writeRes.error ||
          "Could not write hourly transcript file; safely retained in IndexedDB.";
        await markDailyTranscriptsArchiveStatus({
          entryIds: hourEntries.map((e) => e.id),
          archiveStatus: "file_write_failed",
          archiveError: errMsg,
          explicitOwnerId: ownerId || undefined,
        });
        await saveTranscriptWriteQueueItem(
          {
            ...item,
            status: "retry_pending",
            attempts: item.attempts + 1,
            lastError: errMsg,
            lastAttemptAt: new Date().toISOString(),
          },
          ownerId || undefined
        );
        this.lastError = errMsg;
        failedHours += 1;
        errors.push(errMsg);
      }
    }

    if (needsAnotherPass) {
      const followUp = await this.performFlushPendingWrites(explicitOwnerId);
      flushedHours += followUp.flushedHours;
      failedHours += followUp.failedHours;
      errors.push(...followUp.errors);
    }

    this.emitStatus();
    return { flushedHours, failedHours, errors };
  }
}

export const hourlyTranscriptArchiver = new HourlyTranscriptArchiver();
