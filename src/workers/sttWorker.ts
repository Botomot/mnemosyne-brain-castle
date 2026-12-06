import {
  env,
  pipeline,
  type AutomaticSpeechRecognitionPipeline,
} from "@huggingface/transformers";

// Allow persistent browser CacheStorage caching for true offline reuse after download
env.allowLocalModels = false;
env.useBrowserCache = true;

interface WorkerRequest {
  id: string;
  type: "load" | "transcribe" | "unload";
  repoId?: string;
  audioPcm?: Float32Array;
  languageHint?: "auto" | "en" | "hi" | "hi-en";
}

let activePipeline: AutomaticSpeechRecognitionPipeline | null = null;
let loadedRepoId: string | null = null;

async function pickPreferredDevice(): Promise<"webgpu" | "wasm"> {
  try {
    const nav = navigator as Navigator & {
      gpu?: { requestAdapter?: () => Promise<unknown> };
    };
    if (nav.gpu?.requestAdapter) {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) return "webgpu";
    }
  } catch {
    // WebGPU unavailable; safely use WASM CPU execution
  }
  return "wasm";
}

async function ensurePipelineLoaded(repoId: string, requestId: string) {
  if (activePipeline && loadedRepoId === repoId) {
    return activePipeline;
  }
  if (activePipeline) {
    try {
      await activePipeline.dispose();
    } catch {
      // Ignore disposal errors when swapping models
    }
    activePipeline = null;
    loadedRepoId = null;
  }

  const device = await pickPreferredDevice();
  const created = await pipeline("automatic-speech-recognition", repoId, {
    dtype: "q8",
    device,
    progress_callback: (info) => {
      self.postMessage({
        id: requestId,
        type: "progress",
        progressInfo: info,
      });
    },
  });

  activePipeline = created;
  loadedRepoId = repoId;
  return created;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === "unload") {
      if (activePipeline) {
        await activePipeline.dispose();
        activePipeline = null;
        loadedRepoId = null;
      }
      self.postMessage({ id: msg.id, type: "unloaded" });
      return;
    }

    if (msg.type === "load") {
      if (!msg.repoId) throw new Error("Missing speech model repository ID.");
      await ensurePipelineLoaded(msg.repoId, msg.id);
      self.postMessage({
        id: msg.id,
        type: "loaded",
        repoId: msg.repoId,
      });
      return;
    }

    if (msg.type === "transcribe") {
      if (!msg.repoId || !msg.audioPcm) {
        throw new Error("Missing repoId or audio PCM buffer for transcription.");
      }
      const transcriber = await ensurePipelineLoaded(msg.repoId, msg.id);

      // For Hindi-English code-switching ("hi-en") or "auto", omit fixed language
      // so Whisper multilingual token detection can switch naturally.
      const whisperLang =
        msg.languageHint === "hi"
          ? "hindi"
          : msg.languageHint === "en"
          ? "english"
          : undefined;

      const output = await transcriber(msg.audioPcm, {
        task: "transcribe",
        language: whisperLang,
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: true,
      });

      const single = Array.isArray(output) ? output[0] : output;
      const chunks = Array.isArray(single?.chunks)
        ? single.chunks.map((c: { timestamp?: number[]; text?: string }) => ({
            startSec: Array.isArray(c.timestamp) ? Number(c.timestamp[0] ?? 0) : 0,
            endSec: Array.isArray(c.timestamp) ? Number(c.timestamp[1] ?? 0) : 0,
            text: String(c.text ?? "").trim(),
          }))
        : [];

      self.postMessage({
        id: msg.id,
        type: "result",
        text: String(single?.text ?? "").trim(),
        segments: chunks,
        repoId: msg.repoId,
      });
    }
  } catch (err: unknown) {
    self.postMessage({
      id: msg.id,
      type: "error",
      error: err instanceof Error ? err.message : "Offline speech worker error.",
    });
  }
};
