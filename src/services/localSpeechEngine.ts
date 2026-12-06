import {
  LocalSpeechModelId,
  SpeechLanguageHint,
  TranscriptSegment,
} from "../types/brainCastle";
import { LOCAL_SPEECH_MODELS } from "./localAiModels";

export interface LocalTranscriptionResult {
  transcript: string;
  detectedLanguage: string;
  segments: TranscriptSegment[];
  modelId: LocalSpeechModelId;
  processingMs: number;
}

export interface SttProgressEvent {
  status: string;
  file?: string;
  progress?: number;
  loaded?: number;
  total?: number;
}

let sttWorker: Worker | null = null;
let loadedSpeechModelId: LocalSpeechModelId | null = null;

function getOrCreateWorker(): Worker {
  if (!sttWorker) {
    sttWorker = new Worker(
      new URL("../workers/sttWorker.ts", import.meta.url),
      { type: "module" }
    );
  }
  return sttWorker;
}

export function isLocalSpeechLoaded(): boolean {
  return sttWorker !== null && loadedSpeechModelId !== null;
}

export function getLoadedSpeechModelId(): LocalSpeechModelId | null {
  return loadedSpeechModelId;
}

export async function decodeAudioBlobTo16kPcm(
  blob: Blob
): Promise<Float32Array> {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("Web AudioContext is unavailable for PCM decoding.");
  }

  const decodeCtx = new AudioCtx();
  try {
    const decoded = await decodeCtx.decodeAudioData(arrayBuffer.slice(0));
    const targetSampleRate = 16000;
    const totalSamples = Math.max(
      1,
      Math.ceil(decoded.duration * targetSampleRate)
    );
    const offlineCtx = new OfflineAudioContext(1, totalSamples, targetSampleRate);
    const source = offlineCtx.createBufferSource();
    source.buffer = decoded;
    source.connect(offlineCtx.destination);
    source.start(0);
    const rendered = await offlineCtx.startRendering();
    return rendered.getChannelData(0);
  } finally {
    await decodeCtx.close().catch(() => {});
  }
}

function detectLanguageTag(
  text: string,
  hint: SpeechLanguageHint
): string {
  const hasDevanagari = /[\u0900-\u097F]/.test(text);
  const hasLatin = /[a-zA-Z]{2,}/.test(text);
  if (hasDevanagari && hasLatin) return "hi-en (mixed)";
  if (hasDevanagari) return "hi";
  if (hint === "hi-en") return "hi-en";
  if (hint === "hi") return "hi";
  return "en";
}

function runWorkerRequest<T>(
  payload: Record<string, unknown>,
  transferables: Transferable[] = [],
  onProgress?: (ev: SttProgressEvent) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = getOrCreateWorker();
    const id = `stt_${crypto.randomUUID()}`;

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.id !== id) return;
      if (data.type === "progress") {
        onProgress?.(data.progressInfo as SttProgressEvent);
        return;
      }
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
      if (data.type === "error") {
        reject(new Error(String(data.error || "Speech worker failed.")));
      } else {
        resolve(data as T);
      }
    };

    const handleError = (err: ErrorEvent) => {
      worker.removeEventListener("message", handleMessage);
      worker.removeEventListener("error", handleError);
      reject(new Error(err.message || "Speech worker crashed."));
    };

    worker.addEventListener("message", handleMessage);
    worker.addEventListener("error", handleError);
    worker.postMessage({ id, ...payload }, transferables);
  });
}

export async function preloadSpeechModel(
  modelId: LocalSpeechModelId,
  onProgress?: (ev: SttProgressEvent) => void
): Promise<void> {
  const spec = LOCAL_SPEECH_MODELS[modelId];
  await runWorkerRequest(
    {
      type: "load",
      repoId: spec.browserHfRepo,
    },
    [],
    onProgress
  );
  loadedSpeechModelId = modelId;
}

export async function transcribeBlobLocally(options: {
  blob: Blob;
  modelId: LocalSpeechModelId;
  languageHint?: SpeechLanguageHint;
  onProgress?: (ev: SttProgressEvent) => void;
}): Promise<LocalTranscriptionResult> {
  const start = performance.now();
  const spec = LOCAL_SPEECH_MODELS[options.modelId];
  const pcm = await decodeAudioBlobTo16kPcm(options.blob);

  // Transfer PCM buffer ownership to avoid double RAM allocation on mobile
  const copy = new Float32Array(pcm);
  const res = await runWorkerRequest<{
    text: string;
    segments: TranscriptSegment[];
  }>(
    {
      type: "transcribe",
      repoId: spec.browserHfRepo,
      audioPcm: copy,
      languageHint: options.languageHint ?? "auto",
    },
    [copy.buffer],
    options.onProgress
  );

  loadedSpeechModelId = options.modelId;
  const text = (res.text || "").trim();
  return {
    transcript: text || "[inaudible]",
    detectedLanguage: detectLanguageTag(text, options.languageHint ?? "auto"),
    segments: Array.isArray(res.segments) ? res.segments : [],
    modelId: options.modelId,
    processingMs: Math.round(performance.now() - start),
  };
}

export async function unloadSpeechModel(): Promise<void> {
  if (!sttWorker) {
    loadedSpeechModelId = null;
    return;
  }
  try {
    await runWorkerRequest({ type: "unload" });
  } catch {
    // Ignore errors during teardown
  } finally {
    sttWorker.terminate();
    sttWorker = null;
    loadedSpeechModelId = null;
  }
}
