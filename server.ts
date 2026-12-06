import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_TEXT_MODELS = new Set([
  "gemini-4-hydrogen",
  "gemini-3.1-flash-lite",
]);

const ALLOWED_TRANSCRIBE_MODELS = new Set([
  "gemini-3.5-transcribe",
  "gemini-4-hydrogen",
]);

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/webm;codecs=opus",
  "audio/ogg",
  "audio/ogg;codecs=opus",
  "audio/mp3",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/mp4",
  "audio/m4a",
  "audio/x-m4a",
  "audio/aac",
  "audio/flac",
]);

function getGeminiClient(apiVersion?: "v1" | "v1beta"): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function normalizeAudioMime(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase() || "audio/webm";
  if (base === "video/webm") return "audio/webm";
  if (base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if (base === "audio/mp3") return "audio/mpeg";
  return base;
}

function inspectServerAudioBuffer(
  buf: Buffer,
  declaredMime: string
): {
  valid: boolean;
  effectiveMime: string;
  container: string;
  reason?: string;
} {
  if (buf.byteLength < 44) {
    return {
      valid: false,
      effectiveMime: declaredMime,
      container: "too_small",
      reason: `Audio buffer is too small (${buf.byteLength} bytes).`,
    };
  }

  let hasNonZero = false;
  const checkLimit = Math.min(buf.byteLength, 4096);
  for (let i = 0; i < checkLimit; i++) {
    if (buf[i] !== 0) {
      hasNonZero = true;
      break;
    }
  }
  if (!hasNonZero) {
    return {
      valid: false,
      effectiveMime: declaredMime,
      container: "all_zero",
      reason: "Audio buffer contains only zero bytes.",
    };
  }

  const isEbml =
    buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  if (isEbml) {
    const clusterSig = Buffer.from([0x1f, 0x43, 0xb6, 0x75]);
    if (buf.indexOf(clusterSig) < 0 && buf.byteLength < 1024) {
      return {
        valid: false,
        effectiveMime: "audio/webm",
        container: "webm_header_only",
        reason: `WebM payload (${buf.byteLength} bytes) contains only an EBML header with no Cluster audio frames.`,
      };
    }
    return { valid: true, effectiveMime: "audio/webm", container: "webm" };
  }

  const isRiffWave =
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WAVE";
  if (isRiffWave) {
    if (buf.byteLength <= 44) {
      return {
        valid: false,
        effectiveMime: "audio/wav",
        container: "wav_header_only",
        reason: "WAV payload contains only a 44-byte header with 0 audio samples.",
      };
    }
    return { valid: true, effectiveMime: "audio/wav", container: "wav" };
  }

  if (buf.subarray(0, 4).toString("ascii") === "OggS") {
    return { valid: true, effectiveMime: "audio/ogg", container: "ogg" };
  }

  if (buf.subarray(0, 4).toString("ascii") === "fLaC") {
    return { valid: true, effectiveMime: "audio/flac", container: "flac" };
  }

  if (buf.subarray(4, 8).toString("ascii") === "ftyp") {
    return { valid: true, effectiveMime: "audio/mp4", container: "mp4" };
  }

  const isId3 = buf.subarray(0, 3).toString("ascii") === "ID3";
  const isFrameSync = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
  if (isId3 || isFrameSync) {
    return {
      valid: true,
      effectiveMime:
        declaredMime === "audio/aac" ? "audio/aac" : "audio/mpeg",
      container: declaredMime === "audio/aac" ? "aac" : "mp3",
    };
  }

  return {
    valid: false,
    effectiveMime: declaredMime,
    container: "unrecognized",
    reason: `Unrecognized or headerless audio stream (header hex: ${buf
      .subarray(0, 8)
      .toString("hex")}).`,
  };
}

function extractGeminiErrorStatus(err: unknown, message: string): number {
  const numericStatus = (err as { status?: number })?.status;
  if (typeof numericStatus === "number" && numericStatus >= 400 && numericStatus < 600) {
    return numericStatus;
  }
  if (message.includes('"code": 400') || message.includes('"code":400') || message.includes("INVALID_ARGUMENT")) {
    return 400;
  }
  if (message.includes("429") || message.includes("RESOURCE_EXHAUSTED")) {
    return 429;
  }
  if (message.includes("503") || message.includes("UNAVAILABLE")) {
    return 503;
  }
  return 500;
}

const extractionResponseSchema = {
  type: Type.OBJECT,
  properties: {
    summary: {
      type: Type.STRING,
      description: "One-sentence neutral summary of what the session covered.",
    },
    discardedLowValueCount: {
      type: Type.INTEGER,
      description: "Estimated count of casual filler, greetings, or low-value utterances intentionally filtered out.",
    },
    contextEntities: {
      type: Type.ARRAY,
      description: "Persistent people, projects, topics, decisions, or unresolved questions referenced or updated.",
      items: {
        type: Type.OBJECT,
        properties: {
          type: {
            type: Type.STRING,
            description: "One of: person, project, topic, idea, decision, event, fact, question",
          },
          name: { type: Type.STRING },
          summary: { type: Type.STRING },
          status: {
            type: Type.STRING,
            description: "One of: active, open, resolved, superseded, decided",
          },
        },
        required: ["type", "name", "summary"],
      },
    },
    memories: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: {
            type: Type.STRING,
            description: "Concise, memorable title (4-9 words).",
          },
          content: {
            type: Type.STRING,
            description: "Clear, self-contained explanation or record of the memory.",
          },
          room: {
            type: Type.STRING,
            description:
              "One of: knowledge_library, idea_workshop, experience_archive, identity_chamber, unsorted_hall",
          },
          category: {
            type: Type.STRING,
            description:
              "Specific category such as concept, fact, invention, project_idea, experiment, event, decision, lesson, goal, preference, action_item, or uncertain.",
          },
          subject: {
            type: Type.STRING,
            description: "Primary domain or subject area (e.g. Physics, Embedded Systems, Personal Reflection).",
          },
          project: {
            type: Type.STRING,
            description: "Optional persistent project name if this memory belongs to or updates an ongoing project.",
          },
          speakerLabel: {
            type: Type.STRING,
            description: "Speaker attribution if clearly present in transcript (e.g. Primary User, Speaker 004, or named person).",
          },
          tags: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: "2 to 5 concise lowercase keyword tags.",
          },
          epistemicStatus: {
            type: Type.STRING,
            description:
              "Must be strictly one of: directly_stated, reasonable_inference, uncertain_interpretation.",
          },
          confidence: {
            type: Type.NUMBER,
            description: "Confidence score from 0.0 to 1.0.",
          },
          evidence: {
            type: Type.STRING,
            description: "Exact or faithful short quote/excerpt from the source transcript supporting this memory.",
          },
          actualEvent: {
            type: Type.STRING,
            description: "For experience_archive: what objectively happened, separated from interpretation.",
          },
          aiInterpretation: {
            type: Type.STRING,
            description: "Optional careful reflection or inference clearly marked as AI interpretation, never stated as fact.",
          },
          ideaStatus: {
            type: Type.STRING,
            description: "For idea_workshop only: new, exploring, active, paused, completed, or abandoned.",
          },
          reviewReason: {
            type: Type.STRING,
            description: "If placed in unsorted_hall or awaiting review, explain clearly why user review is needed.",
          },
          possibleDuplicateOfId: {
            type: Type.STRING,
            description: "ID of an existing memory if this appears to duplicate or update an existing memory, otherwise empty string.",
          },
          suggestedRelationships: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                targetMemoryId: { type: Type.STRING },
                type: {
                  type: Type.STRING,
                  description:
                    "One of: related_to, supports, contradicts, updates, derived_from, part_of, follow_up_to, discussed_by, mentioned_in",
                },
                rationale: { type: Type.STRING },
              },
              required: ["targetMemoryId", "type", "rationale"],
            },
          },
        },
        required: [
          "title",
          "content",
          "room",
          "category",
          "tags",
          "epistemicStatus",
          "confidence",
          "evidence",
        ],
      },
    },
  },
  required: ["summary", "discardedLowValueCount", "memories"],
};

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "30mb" }));

  // Serve local llama.cpp WASM binary so offline GGUF inference has zero external CDN dependency
  app.get("/wasm/wllama.wasm", (_req, res) => {
    const wasmPath = path.resolve(
      __dirname,
      "node_modules/@wllama/wllama/esm/wasm/wllama.wasm"
    );
    res.setHeader("Content-Type", "application/wasm");
    res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    res.sendFile(wasmPath);
  });

  // Health & model availability check (never leaks API key)
  app.get("/api/ai/health", (_req, res) => {
    const client = getGeminiClient();
    res.json({
      configured: client !== null,
      textModels: Array.from(ALLOWED_TEXT_MODELS),
      transcribeModels: Array.from(ALLOWED_TRANSCRIBE_MODELS),
      embeddingModel: "gemini-embedding-2",
    });
  });

  // Audio transcription endpoint (uses v1beta for gemini-3.5-transcribe with resilient gemini-4-hydrogen fallback)
  app.post("/api/ai/transcribe", async (req, res) => {
    const v1Client = getGeminiClient();
    const v1BetaClient = getGeminiClient("v1beta");
    if (!v1Client || !v1BetaClient) {
      res.status(503).json({
        error: "Gemini API key is not configured on the server.",
        code: "API_NOT_CONFIGURED",
      });
      return;
    }

    try {
      const { base64Audio, mimeType, model, whisperMode, languageHint } =
        req.body ?? {};
      if (typeof base64Audio !== "string") {
        res.status(400).json({
          error: "Valid base64Audio string is required.",
          code: "INVALID_AUDIO_PAYLOAD",
        });
        return;
      }

      const cleanedBase64 = base64Audio
        .replace(/^data:[^;]+;base64,/i, "")
        .replace(/\s+/g, "");
      if (
        cleanedBase64.length < 16 ||
        !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)
      ) {
        res.status(400).json({
          error: "Audio base64 payload is empty or malformed.",
          code: "INVALID_BASE64",
        });
        return;
      }

      const audioBuffer = Buffer.from(cleanedBase64, "base64");
      const rawMime =
        typeof mimeType === "string"
          ? mimeType.trim().toLowerCase()
          : "audio/webm";
      if (
        !ALLOWED_AUDIO_MIMES.has(rawMime) &&
        !rawMime.startsWith("audio/") &&
        rawMime !== "video/webm"
      ) {
        res.status(400).json({
          error: `Unsupported audio MIME type: ${rawMime}`,
          code: "UNSUPPORTED_MIME",
        });
        return;
      }

      const declaredNormalized = normalizeAudioMime(rawMime);
      const inspected = inspectServerAudioBuffer(audioBuffer, declaredNormalized);
      if (!inspected.valid) {
        console.warn("[BrainCastle][Transcribe] Rejected invalid audio input", {
          container: inspected.container,
          bytes: audioBuffer.byteLength,
          declaredMime: rawMime,
        });
        res.status(400).json({
          error:
            inspected.reason ||
            "Audio file or media data is empty, headerless, or corrupted.",
          code: "INVALID_AUDIO_CONTAINER",
          container: inspected.container,
          bytes: audioBuffer.byteLength,
        });
        return;
      }

      const requestedModel =
        typeof model === "string" && ALLOWED_TRANSCRIBE_MODELS.has(model)
          ? model
          : "gemini-4-hydrogen";

      const langInstruction =
        languageHint === "hi"
          ? "Primary language hint: Hindi (preserve Hinglish/English technical words accurately)."
          : languageHint === "hi-en"
          ? "Expect Hindi-English code-switching (transcribe both languages faithfully)."
          : languageHint === "en"
          ? "Primary language hint: English."
          : "Audio may be in English, Hindi, or Hindi-English code-switching; preserve exact spoken words and technical terms.";

      const transcribePrompt = whisperMode
        ? `Transcribe this spoken audio accurately and faithfully, paying extra attention to very quiet speech, soft voices, and whispers despite ambient room noise. ${langInstruction} Only return '[inaudible]' if there is genuinely no intelligible speech—never invent words.`
        : `Transcribe this spoken audio accurately and faithfully. ${langInstruction} If the audio is silent or unintelligible, return '[inaudible]' instead of inventing words.`;

      const normalizedMime = inspected.effectiveMime;
      const audioParts = [
        {
          inlineData: {
            mimeType: normalizedMime,
            data: cleanedBase64,
          },
        },
        {
          text: transcribePrompt,
        },
      ];

      let usedModel = requestedModel;
      let fallbackFrom: string | undefined;
      let response;

      if (requestedModel === "gemini-3.5-transcribe") {
        try {
          response = await v1BetaClient.models.generateContent({
            model: "gemini-3.5-transcribe",
            contents: { parts: audioParts },
          });
        } catch (primaryErr: unknown) {
          const msg =
            primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
          const isModelUnsupported =
            msg.includes("404") ||
            msg.includes("NOT_FOUND") ||
            msg.includes("not found") ||
            msg.includes("not supported");
          if (!isModelUnsupported) {
            throw primaryErr;
          }
          // Automatic fallback to multimodal gemini-4-hydrogen when 3.5-transcribe endpoint is unavailable
          fallbackFrom = "gemini-3.5-transcribe";
          usedModel = "gemini-4-hydrogen";
          response = await v1Client.models.generateContent({
            model: "gemini-4-hydrogen",
            contents: { parts: audioParts },
          });
        }
      } else {
        response = await v1Client.models.generateContent({
          model: requestedModel,
          contents: { parts: audioParts },
        });
      }

      const rawTranscript = (response.text ?? "").trim();
      const finishReason = response.candidates?.[0]?.finishReason;

      console.info("[BrainCastle][Transcribe] Gemini response received", {
        model: usedModel,
        mime: normalizedMime,
        container: inspected.container,
        payloadBytes: audioBuffer.byteLength,
        transcriptChars: rawTranscript.length,
        finishReason: finishReason ?? "unknown",
      });

      if (!rawTranscript) {
        res.status(422).json({
          error:
            "Gemini returned an empty transcription for the submitted audio.",
          code: "EMPTY_TRANSCRIPTION",
          model: usedModel,
          finishReason,
        });
        return;
      }

      res.json({
        transcript: rawTranscript,
        model: usedModel,
        ...(fallbackFrom ? { fallbackFrom } : {}),
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Audio transcription failed.";
      const status = extractGeminiErrorStatus(err, message);
      console.warn("[BrainCastle][Transcribe] Gemini error", {
        status,
        error: message.slice(0, 300),
      });
      res.status(status).json({ error: message, code: "TRANSCRIBE_FAILED" });
    }
  });

  // Memory extraction, room classification, deduplication & relationship suggestions
  app.post("/api/ai/extract", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: "Gemini API key is not configured on the server.",
        code: "API_NOT_CONFIGURED",
      });
      return;
    }

    try {
      const {
        transcript,
        existingMemories = [],
        model = "gemini-4-hydrogen",
        includeActionItems = true,
        sessionContext = "Personal spoken note",
        retrievedContext,
        escalationReason,
      } = req.body ?? {};

      if (typeof transcript !== "string" || transcript.trim().length < 3) {
        res.status(400).json({ error: "Transcript text is required for memory extraction." });
        return;
      }

      const selectedModel =
        typeof model === "string" && ALLOWED_TEXT_MODELS.has(model)
          ? model
          : "gemini-4-hydrogen";

      const existingDigest = Array.isArray(existingMemories)
        ? existingMemories.slice(0, 32).map((m: Record<string, unknown>) => ({
            id: String(m.id ?? ""),
            title: String(m.title ?? ""),
            room: String(m.room ?? ""),
            tags: Array.isArray(m.tags) ? m.tags.slice(0, 6) : [],
          }))
        : [];

      const safeRetrievedContext =
        typeof retrievedContext === "string" ? retrievedContext.slice(0, 3500) : "";

      const systemInstruction = `You are the Brain Castle Memory Architect.
Your job is to extract ONLY useful, durable personal memories and persistent knowledge entities from a spoken transcript or speaker-attributed conversation (English, Hindi, or Hindi-English code-switching).

CORE RULES:
1. Remember useful information, not entire conversations. Discard greetings, filler, or transient chatter and count filtered utterances in discardedLowValueCount.
2. Persistent Context & Evolution:
   - Read the Retrieved Prior Context carefully so ongoing projects, recurring people, open questions, and prior decisions are linked over time.
   - If the speaker updates a prior decision or project plan, preserve BOTH history and change using relationship type "updates" or "follow_up_to" (NEVER silently erase history).
   - If a statement conflicts with an earlier memory, flag it with relationship type "contradicts" and place uncertain conflicts in "unsorted_hall" with clear reviewReason.
   - Populate "project" when a memory belongs to a recurring project, and populate "contextEntities" for key people, projects, topics, decisions, and unresolved questions.
3. Distinguish epistemic status strictly:
   - "directly_stated": Explicitly spoken by the speaker.
   - "reasonable_inference": Sensibly implied from context, must be clearly noted.
   - "uncertain_interpretation": Ambiguous, incomplete, or speculative.
4. Room assignment rules:
   - "knowledge_library": Scientific concepts, mathematics, technical knowledge, verified facts, explanations.
   - "idea_workshop": Inventions, project ideas, experiments, plans, unfinished projects (set ideaStatus).
   - "experience_archive": Events, decisions, lessons, mistakes, reflections (separate actualEvent from aiInterpretation).
   - "identity_chamber": ONLY clear explicit long-term goals, recurring interests, or enduring preferences. Otherwise "unsorted_hall".
   - "unsorted_hall": Uncertain memories, incomplete info, possible duplicates, conflicts, or unconfirmed traits.
5. ${includeActionItems ? "Extract concrete action items when clearly stated." : "Do NOT extract routine to-do items unless part of a durable project plan."}
6. Only link relationships ("related_to", "supports", "contradicts", "updates", "derived_from", "part_of", "follow_up_to", "discussed_by", "mentioned_in") to IDs present in existingMemories.`;

      const prompt = `Session context: ${String(sessionContext).slice(0, 200)}
${escalationReason ? `Router escalation note: ${String(escalationReason).slice(0, 300)}\n` : ""}
${safeRetrievedContext ? `Retrieved Persistent Context (Related Projects, People, Decisions & Memories):\n${safeRetrievedContext}\n` : ""}
Existing Relevant Memory Index:
${JSON.stringify(existingDigest)}

Source Transcript (may include speaker labels such as Primary User or Speaker 004):
"""
${transcript.slice(0, 24000)}
"""

Extract structured memories and persistent contextEntities following the JSON schema.`;

      const config: Record<string, unknown> = {
        systemInstruction,
        responseMimeType: "application/json",
        responseSchema: extractionResponseSchema,
      };

      if (selectedModel === "gemini-4-hydrogen") {
        config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
      }

      let usedModel = selectedModel;
      let response;
      try {
        response = await ai.models.generateContent({
          model: selectedModel,
          contents: prompt,
          config,
        });
      } catch (primaryErr: unknown) {
        const msg =
          primaryErr instanceof Error ? primaryErr.message : String(primaryErr);
        const isTransientOverload =
          msg.includes("503") ||
          msg.includes("UNAVAILABLE") ||
          msg.includes("high demand") ||
          msg.includes("429");
        if (selectedModel !== "gemini-3.1-flash-lite" && isTransientOverload) {
          usedModel = "gemini-3.1-flash-lite";
          const fallbackConfig = { ...config };
          delete fallbackConfig.thinkingConfig;
          response = await ai.models.generateContent({
            model: "gemini-3.1-flash-lite",
            contents: prompt,
            config: fallbackConfig,
          });
        } else {
          throw primaryErr;
        }
      }

      const rawJson = (response.text ?? "{}").trim();
      const parsed = JSON.parse(rawJson);
      res.json({
        model: usedModel,
        summary: parsed.summary ?? "",
        discardedLowValueCount: Number(parsed.discardedLowValueCount ?? 0),
        memories: Array.isArray(parsed.memories) ? parsed.memories : [],
        contextEntities: Array.isArray(parsed.contextEntities)
          ? parsed.contextEntities
          : [],
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Memory extraction failed.";
      const status =
        message.includes("429") || message.includes("RESOURCE_EXHAUSTED")
          ? 429
          : message.includes("503") || message.includes("UNAVAILABLE")
          ? 503
          : 500;
      res.status(status).json({ error: message, code: "EXTRACTION_FAILED" });
    }
  });

  // Semantic embedding endpoint (optional enhancement over offline search)
  app.post("/api/ai/embed", async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: "Gemini API key is not configured on the server.",
        code: "API_NOT_CONFIGURED",
      });
      return;
    }

    try {
      const { texts } = req.body ?? {};
      if (!Array.isArray(texts) || texts.length === 0 || texts.length > 25) {
        res.status(400).json({ error: "Provide an array of 1 to 25 strings." });
        return;
      }

      const cleanTexts = texts.map((t) => String(t).slice(0, 4000));
      const result = await ai.models.embedContent({
        model: "gemini-embedding-2",
        contents: cleanTexts,
      });

      const embeddings = (result.embeddings ?? []).map((e) => e.values ?? []);
      res.json({ embeddings, model: "gemini-embedding-2" });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Embedding generation failed.";
      res.status(500).json({ error: message, code: "EMBED_FAILED" });
    }
  });

  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Brain Castle server listening on http://localhost:${PORT}`);
  });
}

startServer();
