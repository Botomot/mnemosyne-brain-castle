import { ModelManager, Wllama } from "@wllama/wllama";
import {
  LOCAL_LLM_MODELS,
  LocalLlmModelSpec,
} from "./localAiModels";
import {
  ExtractMemoriesRequest,
  ExtractMemoriesResponse,
  ExtractedMemoryPayload,
} from "./aiProvider";
import {
  ProcessingIntensity,
  UserSettings,
} from "../types/brainCastle";

const WLLAMA_ASSETS = {
  default: "/wasm/wllama.wasm",
};

let wllamaInstance: Wllama | null = null;
let loadedModelId: string | null = null;
let sharedModelManager: ModelManager | null = null;

function getModelManager(): ModelManager {
  if (!sharedModelManager) {
    sharedModelManager = new ModelManager({
      allowOffline: true,
      parallelDownloads: 2,
    });
  }
  return sharedModelManager;
}

function getThreadsForIntensity(intensity: ProcessingIntensity): number {
  const hw =
    typeof navigator !== "undefined" && navigator.hardwareConcurrency
      ? navigator.hardwareConcurrency
      : 4;
  if (intensity === "battery_saver") return Math.min(2, hw);
  if (intensity === "maximum_local") return Math.min(6, Math.max(2, hw));
  return Math.min(4, Math.max(2, hw - 1));
}

export function isLocalLlmLoaded(): boolean {
  return Boolean(wllamaInstance && wllamaInstance.isModelLoaded());
}

export function getLoadedLocalLlmId(): string | null {
  return isLocalLlmLoaded() ? loadedModelId : null;
}

export async function unloadLlmModel(): Promise<void> {
  if (wllamaInstance) {
    try {
      await wllamaInstance.exit();
    } catch {
      // Ignore cleanup errors if already disposed
    }
    wllamaInstance = null;
    loadedModelId = null;
  }
}

export async function isLocalLlmCached(
  modelId: "qwen2.5-0.5b-q4" = "qwen2.5-0.5b-q4"
): Promise<boolean> {
  const spec = LOCAL_LLM_MODELS[modelId];
  if (!spec || !spec.ggufUrl) return false;
  try {
    const models = await getModelManager().getModels();
    return models.some((m) => m.url === spec.ggufUrl && m.size > 0);
  } catch {
    return false;
  }
}

export async function downloadLocalLlmModel(
  modelId: "qwen2.5-0.5b-q4" = "qwen2.5-0.5b-q4",
  onProgress?: (percent: number, detail: string) => void
): Promise<void> {
  const spec = LOCAL_LLM_MODELS[modelId];
  if (!spec || !spec.ggufUrl) {
    throw new Error(`No downloadable GGUF URL configured for ${modelId}.`);
  }
  const mm = getModelManager();
  await mm.downloadModel(spec.ggufUrl, {
    progressCallback: ({ loaded, total }) => {
      if (total > 0 && onProgress) {
        const pct = Math.min(100, Math.round((loaded / total) * 100));
        onProgress(
          pct,
          `${(loaded / (1024 * 1024)).toFixed(1)} / ${(total / (1024 * 1024)).toFixed(1)} MB`
        );
      }
    },
  });
}

export async function removeCachedLocalLlmModel(
  modelId: "qwen2.5-0.5b-q4" = "qwen2.5-0.5b-q4"
): Promise<void> {
  await unloadLlmModel();
  const spec = LOCAL_LLM_MODELS[modelId];
  if (!spec?.ggufUrl) return;
  try {
    const models = await getModelManager().getModels({ includeInvalid: true });
    for (const m of models) {
      if (m.url === spec.ggufUrl) {
        await m.remove();
      }
    }
  } catch {
    // Best-effort cache cleanup
  }
}

function parseJsonFromLlmOutput(rawText: string): Partial<ExtractMemoriesResponse> | null {
  const stripped = rawText
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  const start = stripped.indexOf("{");
  const end = stripped.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;

  const jsonSlice = stripped.slice(start, end + 1);
  try {
    return JSON.parse(jsonSlice) as Partial<ExtractMemoriesResponse>;
  } catch {
    // Minor trailing-comma repair before failing safely back to caller
    try {
      const repaired = jsonSlice.replace(/,\s*([}\]])/g, "$1");
      return JSON.parse(repaired) as Partial<ExtractMemoriesResponse>;
    } catch {
      return null;
    }
  }
}

async function ensureLlmLoaded(
  spec: LocalLlmModelSpec,
  intensity: ProcessingIntensity,
  onProgress?: (percent: number, detail: string) => void
): Promise<Wllama> {
  if (wllamaInstance && wllamaInstance.isModelLoaded() && loadedModelId === spec.id) {
    return wllamaInstance;
  }

  await unloadLlmModel();

  const wllama = new Wllama(WLLAMA_ASSETS, {
    allowOffline: true,
    parallelDownloads: 2,
    suppressNativeLog: true,
    modelManager: getModelManager(),
  });

  const threads = getThreadsForIntensity(intensity);
  await wllama.loadModelFromUrl(spec.ggufUrl, {
    n_ctx: spec.contextLength,
    n_threads: threads,
    useCache: true,
    progressCallback: ({ loaded, total }) => {
      if (total > 0 && onProgress) {
        const pct = Math.min(100, Math.round((loaded / total) * 100));
        onProgress(pct, "Loading quantized GGUF weights into WASM RAM");
      }
    },
  });

  wllamaInstance = wllama;
  loadedModelId = spec.id;
  return wllama;
}

/**
 * Runs structured Brain Castle JSON memory extraction on-device via @wllama/wllama
 * (llama.cpp WebAssembly) with strict anti-hallucination prompting.
 */
export async function extractMemoriesWithLocalLlm(options: {
  request: ExtractMemoriesRequest;
  settings: UserSettings;
  onProgress?: (percent: number, detail: string) => void;
}): Promise<ExtractMemoriesResponse> {
  const { request, settings, onProgress } = options;
  const spec = LOCAL_LLM_MODELS["qwen2.5-0.5b-q4"];

  const cached = await isLocalLlmCached("qwen2.5-0.5b-q4");
  if (!cached && typeof navigator !== "undefined" && !navigator.onLine) {
    throw new Error(
      "Local Qwen 2.5 0.5B GGUF model is not downloaded yet and device is offline."
    );
  }

  const wllama = await ensureLlmLoaded(
    spec,
    settings.processingIntensity ?? "balanced",
    onProgress
  );

  const existingDigest = request.existingMemories
    .slice(0, 18)
    .map((m) => `- ${m.id} [${m.room}]: ${m.title}`)
    .join("\n");

  const systemPrompt = [
    "You are Brain Castle's strict offline memory extractor.",
    "Convert messy transcripts (English, Hindi, or Hindi-English Hinglish) into STRICT JSON.",
    "NEVER invent personal facts, names, dates, or events not directly spoken.",
    "Every memory MUST quote an exact substring from the transcript in `evidence`.",
    "Rooms allowed ONLY: knowledge_library, idea_workshop, experience_archive, identity_chamber, unsorted_hall.",
    "epistemicStatus allowed ONLY: directly_stated, reasonable_inference, uncertain_interpretation.",
    "Put uncertain claims, contradictory statements, or duplicates in unsorted_hall with reviewReason.",
    "Return ONLY valid JSON with shape:",
    '{"summary":"string","discardedLowValueCount":0,"memories":[{"title":"string","content":"string","room":"knowledge_library","category":"string","subject":"string","tags":["tag"],"epistemicStatus":"directly_stated","confidence":0.85,"evidence":"exact quote","actualEvent":"optional","aiInterpretation":"optional","ideaStatus":"new","reviewReason":"optional","possibleDuplicateOfId":"optional","suggestedRelationships":[{"targetMemoryId":"id","type":"related_to","rationale":"why"}]}]}',
  ].join("\n");

  const userPrompt = [
    `Session context: ${request.sessionContext}`,
    `Include action items: ${request.includeActionItems ? "yes" : "no"}`,
    request.retrievedContext
      ? `Retrieved Prior Context:\n${request.retrievedContext.slice(0, 1100)}`
      : existingDigest
      ? `Existing memories:\n${existingDigest}`
      : "Existing memories: none",
    `Transcript:\n"""${request.transcript.slice(0, 2600)}"""`,
    "Respond ONLY with valid JSON:",
  ].join("\n\n");

  const completion = await wllama.createChatCompletion({
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    stream: false,
    temperature: 0.1,
    max_tokens: 720,
  });

  const rawText = completion.choices?.[0]?.message?.content ?? "";
  const parsed = parseJsonFromLlmOutput(rawText);

  if (!parsed || !Array.isArray(parsed.memories)) {
    throw new Error("Local GGUF model output failed strict JSON parsing.");
  }

  return {
    summary: String(parsed.summary || "Extracted memories via on-device llama.cpp GGUF."),
    discardedLowValueCount: Number(parsed.discardedLowValueCount ?? 0),
    memories: parsed.memories as ExtractedMemoryPayload[],
    contextEntities: Array.isArray(parsed.contextEntities)
      ? parsed.contextEntities
      : [],
    model: spec.id,
    usedDemoFallback: false,
  };
}
