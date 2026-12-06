import { openCastleDb } from "../db/indexedDb";
import {
  LOCAL_LLM_MODELS,
  LOCAL_SPEECH_MODELS,
} from "./localAiModels";
import {
  isLocalLlmCached,
  isLocalLlmLoaded,
  downloadLocalLlmModel,
  removeCachedLocalLlmModel,
  unloadLlmModel,
} from "./localLlmEngine";
import {
  getLoadedSpeechModelId,
  isLocalSpeechLoaded,
  preloadSpeechModel,
  SttProgressEvent,
  unloadSpeechModel,
} from "./localSpeechEngine";
import {
  LocalLlmModelId,
  LocalSpeechModelId,
  ProcessingIntensity,
} from "../types/brainCastle";

export type LocalModelKey = LocalSpeechModelId | "qwen2.5-0.5b-q4";

export interface LocalModelStatus {
  id: LocalModelKey;
  kind: "speech" | "llm";
  name: string;
  downloadSizeMb: number;
  estimatedPeakRamMb: number;
  downloaded: boolean;
  loadedInMemory: boolean;
  downloading: boolean;
  progressPercent: number;
  progressDetail?: string;
  downloadedAt?: string;
  lastError?: string;
}

export interface MemoryPressureSnapshot {
  deviceMemoryGb: number | null;
  jsHeapUsedMb: number | null;
  jsHeapLimitMb: number | null;
  heapUsageRatio: number | null;
  recordingPriorityActive: boolean;
  heavyLocalInferenceAllowed: boolean;
  reason?: string;
}

const META_STORE = "meta";
const DOWNLOADED_MODELS_KEY = "local_ai_downloaded_models";
const IDLE_UNLOAD_DELAY_MS = 60_000;

interface DownloadRegistryEntry {
  downloaded: boolean;
  downloadedAt: string;
  sizeMb: number;
}

class LocalModelManagerService {
  private activeSlot: "none" | "speech" | "llm" = "none";
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private recordingPriorityActive = false;
  private downloadingMap = new Map<
    LocalModelKey,
    { percent: number; detail: string }
  >();
  private errorMap = new Map<LocalModelKey, string>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const cb of this.listeners) {
      try {
        cb();
      } catch {
        // Ignore subscriber error
      }
    }
  }

  setRecordingPriorityActive(active: boolean): void {
    this.recordingPriorityActive = active;
    if (active) {
      // Protect real-time mic audio capture from memory contention
      void this.unloadAllHeavyModels();
    }
    this.emit();
  }

  isRecordingPriorityActive(): boolean {
    return this.recordingPriorityActive;
  }

  getMemoryPressureSnapshot(
    intensity: ProcessingIntensity = "balanced"
  ): MemoryPressureSnapshot {
    const nav = typeof navigator !== "undefined" ? (navigator as unknown as { deviceMemory?: number }) : undefined;
    const deviceMemoryGb =
      typeof nav?.deviceMemory === "number" ? nav.deviceMemory : null;

    const perf =
      typeof performance !== "undefined"
        ? (performance as unknown as {
            memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
          })
        : undefined;
    const jsHeapUsedMb = perf?.memory
      ? Math.round(perf.memory.usedJSHeapSize / (1024 * 1024))
      : null;
    const jsHeapLimitMb = perf?.memory
      ? Math.round(perf.memory.jsHeapSizeLimit / (1024 * 1024))
      : null;
    const heapUsageRatio =
      perf?.memory && perf.memory.jsHeapSizeLimit > 0
        ? perf.memory.usedJSHeapSize / perf.memory.jsHeapSizeLimit
        : null;

    if (this.recordingPriorityActive && intensity !== "maximum_local") {
      return {
        deviceMemoryGb,
        jsHeapUsedMb,
        jsHeapLimitMb,
        heapUsageRatio,
        recordingPriorityActive: true,
        heavyLocalInferenceAllowed: false,
        reason:
          "Live microphone recording is active; heavy local AI inference is paused to keep recording buffer safe.",
      };
    }

    if (heapUsageRatio !== null && heapUsageRatio > 0.78) {
      return {
        deviceMemoryGb,
        jsHeapUsedMb,
        jsHeapLimitMb,
        heapUsageRatio,
        recordingPriorityActive: this.recordingPriorityActive,
        heavyLocalInferenceAllowed: false,
        reason: `Browser heap is at ${Math.round(heapUsageRatio * 100)}% capacity; using zero-RAM local fallback to prevent OOM crash.`,
      };
    }

    if (
      deviceMemoryGb !== null &&
      deviceMemoryGb < 3 &&
      intensity === "battery_saver"
    ) {
      return {
        deviceMemoryGb,
        jsHeapUsedMb,
        jsHeapLimitMb,
        heapUsageRatio,
        recordingPriorityActive: this.recordingPriorityActive,
        heavyLocalInferenceAllowed: false,
        reason: `Device reports ${deviceMemoryGb} GB RAM with Battery Saver enabled; heavy GGUF LLM skipped to protect responsiveness.`,
      };
    }

    return {
      deviceMemoryGb,
      jsHeapUsedMb,
      jsHeapLimitMb,
      heapUsageRatio,
      recordingPriorityActive: this.recordingPriorityActive,
      heavyLocalInferenceAllowed: true,
    };
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    this.idleTimer = setTimeout(() => {
      void this.unloadAllHeavyModels();
    }, IDLE_UNLOAD_DELAY_MS);
  }

  /**
   * Enforces strict mutual exclusion: speech recognition and local LLM weights
   * are NEVER held in RAM simultaneously.
   */
  async acquireSpeechSlot(intensity: ProcessingIntensity): Promise<void> {
    const pressure = this.getMemoryPressureSnapshot(intensity);
    if (!pressure.heavyLocalInferenceAllowed) {
      throw new Error(
        pressure.reason || "Local inference paused due to memory or recording priority."
      );
    }
    if (isLocalLlmLoaded() || this.activeSlot === "llm") {
      await unloadLlmModel();
    }
    this.activeSlot = "speech";
    this.resetIdleTimer();
    this.emit();
  }

  async acquireLlmSlot(intensity: ProcessingIntensity): Promise<void> {
    const pressure = this.getMemoryPressureSnapshot(intensity);
    if (!pressure.heavyLocalInferenceAllowed) {
      throw new Error(
        pressure.reason || "Local LLM paused due to memory or recording priority."
      );
    }
    if (isLocalSpeechLoaded() || this.activeSlot === "speech") {
      await unloadSpeechModel();
    }
    this.activeSlot = "llm";
    this.resetIdleTimer();
    this.emit();
  }

  touchIdleTimer(): void {
    this.resetIdleTimer();
  }

  async unloadAllHeavyModels(): Promise<void> {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    await Promise.all([unloadSpeechModel(), unloadLlmModel()]);
    this.activeSlot = "none";
    this.emit();
  }

  private async readRegistry(): Promise<
    Partial<Record<LocalModelKey, DownloadRegistryEntry>>
  > {
    try {
      const db = await openCastleDb();
      const tx = db.transaction(META_STORE, "readonly");
      const req = tx.objectStore(META_STORE).get(DOWNLOADED_MODELS_KEY);
      return await new Promise((resolve) => {
        req.onsuccess = () =>
          resolve(
            (req.result?.value as Partial<
              Record<LocalModelKey, DownloadRegistryEntry>
            >) || {}
          );
        req.onerror = () => resolve({});
      });
    } catch {
      return {};
    }
  }

  private async writeRegistry(
    next: Partial<Record<LocalModelKey, DownloadRegistryEntry>>
  ): Promise<void> {
    const db = await openCastleDb();
    const tx = db.transaction(META_STORE, "readwrite");
    tx.objectStore(META_STORE).put({
      key: DOWNLOADED_MODELS_KEY,
      value: next,
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  private async checkSpeechCacheMatches(
    specId: LocalSpeechModelId
  ): Promise<boolean> {
    const reg = await this.readRegistry();
    if (reg[specId]?.downloaded) return true;
    if (typeof caches === "undefined") return false;
    try {
      const cache = await caches.open("transformers-cache");
      const keys = await cache.keys();
      const repoFragment = LOCAL_SPEECH_MODELS[specId].browserHfRepo;
      return keys.some((req) => req.url.includes(repoFragment));
    } catch {
      return false;
    }
  }

  async isModelDownloaded(id: LocalModelKey): Promise<boolean> {
    if (id === "qwen2.5-0.5b-q4") {
      const inWllama = await isLocalLlmCached("qwen2.5-0.5b-q4");
      if (inWllama) return true;
      const reg = await this.readRegistry();
      return Boolean(reg[id]?.downloaded);
    }
    return this.checkSpeechCacheMatches(id);
  }

  async listModelStatuses(): Promise<LocalModelStatus[]> {
    const reg = await this.readRegistry();
    const [smallCached, baseCached, qwenCached] = await Promise.all([
      this.checkSpeechCacheMatches("whisper-small-q8"),
      this.checkSpeechCacheMatches("whisper-base-q8"),
      isLocalLlmCached("qwen2.5-0.5b-q4"),
    ]);

    const speechIds: LocalSpeechModelId[] = ["whisper-small-q8", "whisper-base-q8"];
    const speechEntries: LocalModelStatus[] = speechIds.map((id) => {
      const spec = LOCAL_SPEECH_MODELS[id];
      const dl = this.downloadingMap.get(id);
      const cached = id === "whisper-small-q8" ? smallCached : baseCached;
      return {
        id,
        kind: "speech",
        name: spec.name,
        downloadSizeMb: spec.downloadSizeMb,
        estimatedPeakRamMb: spec.estimatedPeakRamMb,
        downloaded: cached || Boolean(reg[id]?.downloaded),
        loadedInMemory: getLoadedSpeechModelId() === id,
        downloading: Boolean(dl),
        progressPercent: dl?.percent ?? (cached ? 100 : 0),
        progressDetail: dl?.detail,
        downloadedAt: reg[id]?.downloadedAt,
        lastError: this.errorMap.get(id),
      };
    });

    const llmSpec = LOCAL_LLM_MODELS["qwen2.5-0.5b-q4"];
    const qwenDl = this.downloadingMap.get("qwen2.5-0.5b-q4");
    const qwenEntry: LocalModelStatus = {
      id: "qwen2.5-0.5b-q4",
      kind: "llm",
      name: llmSpec.name,
      downloadSizeMb: llmSpec.downloadSizeMb,
      estimatedPeakRamMb: llmSpec.estimatedPeakRamMb,
      downloaded: qwenCached || Boolean(reg["qwen2.5-0.5b-q4"]?.downloaded),
      loadedInMemory: isLocalLlmLoaded(),
      downloading: Boolean(qwenDl),
      progressPercent: qwenDl?.percent ?? (qwenCached ? 100 : 0),
      progressDetail: qwenDl?.detail,
      downloadedAt: reg["qwen2.5-0.5b-q4"]?.downloadedAt,
      lastError: this.errorMap.get("qwen2.5-0.5b-q4"),
    };

    return [...speechEntries, qwenEntry];
  }

  async downloadModel(id: LocalModelKey): Promise<void> {
    this.errorMap.delete(id);
    this.downloadingMap.set(id, { percent: 1, detail: "Preparing download..." });
    this.emit();

    try {
      if (id === "qwen2.5-0.5b-q4") {
        await unloadSpeechModel();
        await downloadLocalLlmModel("qwen2.5-0.5b-q4", (percent, detail) => {
          this.downloadingMap.set(id, { percent, detail });
          this.emit();
        });
      } else {
        await unloadLlmModel();
        await preloadSpeechModel(id, (ev: SttProgressEvent) => {
          const percent =
            typeof ev.progress === "number"
              ? Math.min(100, Math.round(ev.progress))
              : ev.total && ev.loaded
              ? Math.min(100, Math.round((ev.loaded / ev.total) * 100))
              : 15;
          const detail = ev.file
            ? `${ev.status}: ${ev.file.split("/").pop()}`
            : ev.status;
          this.downloadingMap.set(id, { percent, detail });
          this.emit();
        });
        // Free RAM immediately after caching weights so device stays snappy
        await unloadSpeechModel();
      }

      const reg = await this.readRegistry();
      const sizeMb =
        id === "qwen2.5-0.5b-q4"
          ? LOCAL_LLM_MODELS["qwen2.5-0.5b-q4"].downloadSizeMb
          : LOCAL_SPEECH_MODELS[id].downloadSizeMb;

      reg[id] = {
        downloaded: true,
        downloadedAt: new Date().toISOString(),
        sizeMb,
      };
      await this.writeRegistry(reg);
      this.downloadingMap.delete(id);
      this.emit();
    } catch (err: unknown) {
      this.downloadingMap.delete(id);
      this.errorMap.set(
        id,
        err instanceof Error ? err.message : "Model download failed."
      );
      this.emit();
      throw err;
    }
  }

  async deleteModel(id: LocalModelKey): Promise<void> {
    this.errorMap.delete(id);
    if (id === "qwen2.5-0.5b-q4") {
      await removeCachedLocalLlmModel("qwen2.5-0.5b-q4");
    } else {
      await unloadSpeechModel();
      if (typeof caches !== "undefined") {
        try {
          const cache = await caches.open("transformers-cache");
          const keys = await cache.keys();
          const frag = LOCAL_SPEECH_MODELS[id].browserHfRepo;
          for (const req of keys) {
            if (req.url.includes(frag)) {
              await cache.delete(req);
            }
          }
        } catch {
          // Best-effort cache cleanup
        }
      }
    }
    const reg = await this.readRegistry();
    delete reg[id];
    await this.writeRegistry(reg);
    this.emit();
  }

  isUsingHeavyLlm(llmId: LocalLlmModelId): boolean {
    return llmId === "qwen2.5-0.5b-q4";
  }
}

export const localModelManager = new LocalModelManagerService();
