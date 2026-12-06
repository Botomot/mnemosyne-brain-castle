import {
  AudioChunk,
  AudioSession,
  Memory,
  ProcessingRouteId,
  TranscriptSegment,
  UserSettings,
} from "../types/brainCastle";
import {
  ExtractMemoriesResponse,
  buildDemoSampleExtraction,
  getActiveAiProvider,
  isWhisperSensitivity,
} from "./aiProvider";
import { blobToBase64 } from "./audioCapture";
import {
  encodeFloat32PcmToWavBuffer,
  mergeTranscriptWithOverlap,
  prepareAudioSegmentsForGemini,
  updateAudioDiagnostic,
} from "./audioDiagnostics";
import { RetrievedContextPackage } from "./contextRetrieval";
import { extractMemoriesWithLocalLlm } from "./localLlmEngine";
import {
  runDeterministicLocalExtraction,
  validateExtractionOutput,
} from "./localSchemaExtractor";
import { transcribeBlobLocally } from "./localSpeechEngine";
import { localModelManager } from "./modelManager";

export interface RoutedTranscriptionOutput {
  transcript: string;
  detectedLanguage: string;
  segments: TranscriptSegment[];
  modelUsed: string;
  usedLocalSpeech: boolean;
}

export interface RoutedExtractionOutput {
  response: ExtractMemoriesResponse;
  routedBy: ProcessingRouteId;
  processingOrigin: NonNullable<Memory["processingOrigin"]>;
  pendingCloudEscalation: boolean;
  escalationReason?: string;
}

/**
 * Transcribes a single standalone audio Blob (e.g. a 16kHz WAV speech delta
 * emitted while recording in real time). Prefers downloaded local Whisper
 * models and falls back to Gemini only when online and permitted.
 */
export async function transcribeSingleAudioBlob(options: {
  blob: Blob;
  mimeType?: string;
  settings: UserSettings;
  isOnline: boolean;
  aiConfigured: boolean;
  hasLocalSpeech?: boolean;
}): Promise<{
  transcript: string;
  language?: string;
  usedLocalSpeech: boolean;
  modelUsed: string;
} | null> {
  const { blob, settings, isOnline, aiConfigured } = options;
  const mimeType = options.mimeType || blob.type || "audio/wav";
  const provider = getActiveAiProvider();
  const speechModelId = settings.localSpeechModelId ?? "whisper-small-q8";
  const canUseGemini =
    isOnline &&
    aiConfigured &&
    settings.processingMode !== "local_only" &&
    settings.allowGeminiFallback;
  const preferCloudFirst =
    settings.processingMode === "gemini_preferred" && canUseGemini;
  const speechCached =
    options.hasLocalSpeech ??
    (await localModelManager.isModelDownloaded(speechModelId));

  if (!preferCloudFirst && speechCached) {
    try {
      await localModelManager.acquireSpeechSlot(
        settings.processingIntensity ?? "balanced"
      );
      const res = await transcribeBlobLocally({
        blob,
        modelId: speechModelId,
        languageHint: settings.speechLanguageHint ?? "auto",
      });
      localModelManager.touchIdleTimer();
      const clean = res.transcript.trim();
      if (clean && clean !== "[inaudible]") {
        return {
          transcript: clean,
          language: res.detectedLanguage,
          usedLocalSpeech: true,
          modelUsed: speechModelId,
        };
      }
    } catch {
      if (!canUseGemini) return null;
    }
  }

  if (canUseGemini) {
    const base64Audio = await blobToBase64(blob);
    if (!base64Audio || base64Audio.length < 16) return null;
    const data = await provider.transcribeAudio({
      base64Audio,
      mimeType,
      model: settings.selectedTranscribeModel,
      whisperMode: isWhisperSensitivity(settings),
      languageHint: settings.speechLanguageHint ?? "auto",
    });
    const clean = data.transcript.trim();
    if (clean && clean !== "[inaudible]") {
      return {
        transcript: clean,
        language: settings.speechLanguageHint || "auto",
        usedLocalSpeech: false,
        modelUsed: settings.selectedTranscribeModel,
      };
    }
  }

  return null;
}

/**
 * Layer B Router: Reassembles and validates session chunks first so headerless
 * MediaRecorder continuation slices or empty containers never reach local STT
 * or Gemini. If real-time live transcription already covered part of the session,
 * transcribes only the remaining unprocessed tail instead of re-processing all audio.
 */
export async function routeAndTranscribeAudio(options: {
  chunks: AudioChunk[];
  sessionId?: string;
  session?: Pick<AudioSession, "durationMs" | "status" | "totalBytes">;
  settings: UserSettings;
  isOnline: boolean;
  aiConfigured: boolean;
  hasLocalSpeech?: boolean;
  livePrefixTranscript?: string;
  liveCoveredSampleCursor?: number;
  liveLanguage?: string;
}): Promise<RoutedTranscriptionOutput> {
  const { chunks, settings, isOnline, aiConfigured } = options;
  const sessionId = options.sessionId ?? chunks[0]?.sessionId ?? "sess_unknown";

  // Step 1: Reassemble ordered chunks, validate header/bytes/decodability, and
  // normalize to clean standalone WAV segments (or validated container fallback).
  const prepared = await prepareAudioSegmentsForGemini({
    sessionId,
    session: options.session,
    chunks,
  });

  const provider = getActiveAiProvider();
  const speechModelId = settings.localSpeechModelId ?? "whisper-small-q8";
  const canUseGemini =
    isOnline &&
    aiConfigured &&
    settings.processingMode !== "local_only" &&
    settings.allowGeminiFallback;

  const preferCloudFirst =
    settings.processingMode === "gemini_preferred" && canUseGemini;

  const speechCached =
    options.hasLocalSpeech ??
    (await localModelManager.isModelDownloaded(speechModelId));

  // Fast incremental completion when live transcription already processed the prefix
  const cleanLivePrefix = options.livePrefixTranscript?.trim() || "";
  if (
    cleanLivePrefix &&
    options.liveCoveredSampleCursor &&
    options.liveCoveredSampleCursor > 0 &&
    prepared.pcm16k &&
    prepared.pcm16k.length >= options.liveCoveredSampleCursor
  ) {
    let finalTranscript = cleanLivePrefix;
    let detectedLanguage =
      options.liveLanguage || settings.speechLanguageHint || "auto";
    let usedLocalSpeech = Boolean(speechCached) && !preferCloudFirst;
    let modelUsed: string = usedLocalSpeech
      ? speechModelId
      : settings.selectedTranscribeModel;

    const tailPcm = prepared.pcm16k.subarray(options.liveCoveredSampleCursor);
    if (tailPcm.length >= 9600) {
      let sumSq = 0;
      for (let i = 0; i < tailPcm.length; i++) {
        sumSq += tailPcm[i] * tailPcm[i];
      }
      const tailRms = Math.sqrt(sumSq / tailPcm.length);
      if (tailRms >= 0.002) {
        try {
          const tailWav = encodeFloat32PcmToWavBuffer(tailPcm, 16000);
          const tailBlob = new Blob([tailWav], { type: "audio/wav" });
          const tailRes = await transcribeSingleAudioBlob({
            blob: tailBlob,
            mimeType: "audio/wav",
            settings,
            isOnline,
            aiConfigured,
            hasLocalSpeech: speechCached,
          });
          if (tailRes?.transcript) {
            finalTranscript = mergeTranscriptWithOverlap(
              cleanLivePrefix,
              tailRes.transcript
            );
            if (tailRes.language) detectedLanguage = tailRes.language;
            usedLocalSpeech = tailRes.usedLocalSpeech;
            modelUsed = tailRes.modelUsed;
          }
        } catch {
          // Keep verified live prefix transcript even if tail call fails
        }
      }
    }

    updateAudioDiagnostic(sessionId, {
      geminiStatus: 200,
      geminiError: undefined,
    });

    return {
      transcript: finalTranscript,
      detectedLanguage,
      segments: [],
      modelUsed,
      usedLocalSpeech,
    };
  }

  // Local-First STT path (runs over validated standalone segments, never headerless chunks)
  if (!preferCloudFirst && speechCached) {
    try {
      await localModelManager.acquireSpeechSlot(
        settings.processingIntensity ?? "balanced"
      );

      const parts: string[] = [];
      const allSegments: TranscriptSegment[] = [];
      let detectedLanguage: string = settings.speechLanguageHint || "auto";
      let segmentOffsetSec = 0;

      for (const seg of prepared.segments) {
        const res = await transcribeBlobLocally({
          blob: seg.blob,
          modelId: speechModelId,
          languageHint: settings.speechLanguageHint ?? "auto",
        });
        const cleanText = res.transcript.trim();
        if (cleanText && cleanText !== "[inaudible]") {
          parts.push(cleanText);
          if (res.detectedLanguage) detectedLanguage = res.detectedLanguage;
          for (const tSeg of res.segments) {
            allSegments.push({
              startSec: Number((tSeg.startSec + segmentOffsetSec).toFixed(2)),
              endSec: Number((tSeg.endSec + segmentOffsetSec).toFixed(2)),
              text: tSeg.text,
            });
          }
        }
        segmentOffsetSec += Math.max(0.5, seg.durationSec);
        localModelManager.touchIdleTimer();
      }

      const transcript = parts.join(" ").trim();
      if (!transcript) {
        throw new Error(
          "No intelligible speech detected by local Whisper model. Source audio preserved safely."
        );
      }
      return {
        transcript,
        detectedLanguage,
        segments: allSegments,
        modelUsed: speechModelId,
        usedLocalSpeech: true,
      };
    } catch (localErr) {
      // Only fall back to Gemini STT if explicitly allowed & online
      if (!canUseGemini) {
        throw localErr;
      }
    }
  }

  // Gemini Speech fallback path (when user allowed fallback or selected gemini_preferred)
  if (canUseGemini) {
    const parts: string[] = [];
    for (const seg of prepared.segments) {
      const base64Audio = await blobToBase64(seg.blob);
      if (!base64Audio || base64Audio.length < 16) {
        const errMsg = "Encoded audio payload was empty before upload.";
        updateAudioDiagnostic(sessionId, {
          geminiStatus: 400,
          geminiError: errMsg,
        });
        throw new Error(errMsg);
      }

      try {
        const data = await provider.transcribeAudio({
          base64Audio,
          mimeType: seg.mimeType,
          model: settings.selectedTranscribeModel,
          whisperMode: isWhisperSensitivity(settings),
          languageHint: settings.speechLanguageHint ?? "auto",
        });

        updateAudioDiagnostic(sessionId, {
          geminiPayloadBytes: seg.sizeBytes,
          geminiStatus: 200,
          geminiError: undefined,
        });

        const clean = data.transcript.trim();
        if (clean && clean !== "[inaudible]") {
          parts.push(clean);
        }
      } catch (err: unknown) {
        const errWithStatus = err as Error & { httpStatus?: number };
        const msg = errWithStatus?.message || "Gemini audio transcription failed.";
        updateAudioDiagnostic(sessionId, {
          geminiPayloadBytes: seg.sizeBytes,
          geminiStatus: errWithStatus?.httpStatus ?? 500,
          geminiError: msg,
        });
        throw err;
      }
    }

    const transcript = parts.join(" ").trim();
    if (!transcript) {
      const emptyMsg =
        "Gemini returned no intelligible speech transcript (empty or [inaudible]). Source audio preserved safely.";
      updateAudioDiagnostic(sessionId, {
        geminiStatus: 422,
        geminiError: emptyMsg,
      });
      throw new Error(emptyMsg);
    }

    return {
      transcript,
      detectedLanguage: settings.speechLanguageHint || "auto",
      segments: [],
      modelUsed: settings.selectedTranscribeModel,
      usedLocalSpeech: false,
    };
  }

  // Explain why transcription cannot run offline yet, while preserving source audio safely
  if (settings.processingMode === "local_only") {
    throw new Error(
      `100% Offline Mode is active, but "${speechModelId}" is not downloaded yet. Open Settings → On-Device AI & Models to download Whisper weights once.`
    );
  }
  if (!isOnline) {
    throw new Error(
      "Device is offline and no local Whisper speech model is downloaded yet. Audio remains safely queued in Temporary Vault."
    );
  }
  throw new Error(
    "Online Gemini transcription fallback is disabled or server key is unavailable, and no local speech model is downloaded."
  );
}

/**
 * Layer C + D Router: Runs local structured extraction first (on-device Qwen GGUF
 * if downloaded & RAM permits, else deterministic zero-RAM schema extractor),
 * injects bounded persistent context retrieved prior to extraction,
 * validates grounding/conflicts/confidence, and only escalates genuinely complex
 * or uncertain tasks to Gemini when user policy permits.
 */
export async function routeAndExtractMemories(options: {
  transcript: string;
  existingMemories: Pick<Memory, "id" | "title" | "room" | "tags">[];
  settings: UserSettings;
  sessionContext: string;
  retrievedContext?: RetrievedContextPackage;
  isOnline: boolean;
  aiConfigured: boolean;
  usedLocalSpeech: boolean;
  useDemoModeForSample?: boolean;
  isCloudEscalationRetry?: boolean;
}): Promise<RoutedExtractionOutput> {
  const {
    transcript,
    existingMemories,
    settings,
    sessionContext,
    retrievedContext,
    isOnline,
    aiConfigured,
    usedLocalSpeech,
  } = options;

  if (options.useDemoModeForSample) {
    return {
      response: buildDemoSampleExtraction(transcript),
      routedBy: "demo_sample",
      processingOrigin: "demo",
      pendingCloudEscalation: false,
    };
  }

  const provider = getActiveAiProvider();
  const validIds = new Set(existingMemories.map((m) => m.id));
  const compactContextDigest = retrievedContext?.compactPromptContext || undefined;
  const canUseGemini =
    isOnline &&
    aiConfigured &&
    settings.processingMode !== "local_only" &&
    settings.allowGeminiFallback;

  // If this is a deferred retry specifically waiting for Gemini refinement when online:
  if (options.isCloudEscalationRetry && canUseGemini) {
    const cloudRes = await provider.extractMemories({
      transcript,
      existingMemories,
      model: settings.selectedTextModel,
      includeActionItems: settings.includeActionItems,
      sessionContext,
      retrievedContext: compactContextDigest,
      escalationReason: "Completing queued offline cloud refinement task.",
    });
    const validatedCloud = validateExtractionOutput({
      raw: cloudRes,
      sourceTranscript: transcript,
      validExistingIds: validIds,
    });
    return {
      response: {
        ...cloudRes,
        memories: validatedCloud.validatedMemories,
      },
      routedBy: "local_plus_gemini_fallback",
      processingOrigin: "gemini_fallback",
      pendingCloudEscalation: false,
    };
  }

  // Gemini-preferred explicit user override (receives only compact text context, never biometric voiceprints)
  if (settings.processingMode === "gemini_preferred" && canUseGemini) {
    const cloudRes = await provider.extractMemories({
      transcript,
      existingMemories,
      model: settings.selectedTextModel,
      includeActionItems: settings.includeActionItems,
      sessionContext,
      retrievedContext: compactContextDigest,
    });
    const validatedCloud = validateExtractionOutput({
      raw: cloudRes,
      sourceTranscript: transcript,
      validExistingIds: validIds,
    });
    return {
      response: {
        ...cloudRes,
        memories: validatedCloud.validatedMemories,
      },
      routedBy: "gemini_only",
      processingOrigin: "gemini_fallback",
      pendingCloudEscalation: false,
    };
  }

  // Layer C Stage 1: On-Device Extraction (llama.cpp GGUF if cached & RAM safe, else deterministic schema engine)
  let rawLocalResponse: ExtractMemoriesResponse | null = null;
  let usedLocalLlm = false;
  const detResult = runDeterministicLocalExtraction({
    transcript,
    existingMemories,
    includeActionItems: settings.includeActionItems,
    retrievedContext,
  });

  const qwenRequested = settings.localLlmModelId === "qwen2.5-0.5b-q4";
  if (qwenRequested) {
    const qwenCached = await localModelManager.isModelDownloaded("qwen2.5-0.5b-q4");
    const memSnap = localModelManager.getMemoryPressureSnapshot(
      settings.processingIntensity ?? "balanced"
    );
    if (qwenCached && memSnap.heavyLocalInferenceAllowed) {
      try {
        await localModelManager.acquireLlmSlot(
          settings.processingIntensity ?? "balanced"
        );
        rawLocalResponse = await extractMemoriesWithLocalLlm({
          request: {
            transcript,
            existingMemories,
            model: "qwen2.5-0.5b-q4",
            includeActionItems: settings.includeActionItems,
            sessionContext,
            retrievedContext: compactContextDigest,
          },
          settings,
        });
        usedLocalLlm = true;
        localModelManager.touchIdleTimer();
      } catch {
        rawLocalResponse = null;
        usedLocalLlm = false;
      }
    }
  }

  const candidateResponse = rawLocalResponse ?? detResult.response;
  const validation = validateExtractionOutput({
    raw: candidateResponse,
    sourceTranscript: transcript,
    validExistingIds: validIds,
    conflictDetectedHint: detResult.conflictDetected,
    multiTopicHint: detResult.multiTopicComplexity > 0,
  });

  const escalationReason = validation.escalationReasons.join(" ");

  // Routine & locally validated -> complete purely offline with zero cloud calls!
  if (!validation.requiresEscalation) {
    const route: ProcessingRouteId = usedLocalLlm
      ? usedLocalSpeech
        ? "local_speech_local_llm"
        : "local_llm_only"
      : usedLocalSpeech
      ? "local_speech_heuristic"
      : "local_heuristic_only";

    return {
      response: {
        ...candidateResponse,
        memories: validation.validatedMemories,
        contextEntities:
          candidateResponse.contextEntities ?? detResult.response.contextEntities,
      },
      routedBy: route,
      processingOrigin: usedLocalLlm ? "local_llm" : "local_heuristic",
      pendingCloudEscalation: false,
    };
  }

  // Layer D: Complex / conflicting / uncertain task -> optional Gemini escalation
  if (canUseGemini) {
    try {
      const cloudRes = await provider.extractMemories({
        transcript,
        existingMemories,
        model: settings.selectedTextModel,
        includeActionItems: settings.includeActionItems,
        sessionContext,
        retrievedContext: compactContextDigest,
        escalationReason,
      });
      const validatedCloud = validateExtractionOutput({
        raw: cloudRes,
        sourceTranscript: transcript,
        validExistingIds: validIds,
      });
      return {
        response: {
          ...cloudRes,
          memories: validatedCloud.validatedMemories,
          contextEntities:
            cloudRes.contextEntities ?? detResult.response.contextEntities,
        },
        routedBy: "local_plus_gemini_fallback",
        processingOrigin: "gemini_fallback",
        pendingCloudEscalation: false,
        escalationReason,
      };
    } catch {
      // Cloud request failed transiently; fall back gracefully to local validated memories + queue escalation
    }
  }

  const allowDeferredCloud = Boolean(
    settings.processingMode !== "local_only" && settings.allowGeminiFallback
  );

  const flaggedMemories = validation.validatedMemories.map((m) => ({
    ...m,
    reviewReason:
      m.reviewReason ||
      (allowDeferredCloud
        ? `Saved locally offline (${escalationReason || "Complex note"}); queued for optional Gemini refinement when connected.`
        : `Extracted locally (${escalationReason || "Review recommended"}).`),
  }));

  const route: ProcessingRouteId = usedLocalLlm
    ? usedLocalSpeech
      ? "local_speech_local_llm"
      : "local_llm_only"
    : usedLocalSpeech
    ? "local_speech_heuristic"
    : "local_heuristic_only";

  return {
    response: {
      ...candidateResponse,
      summary: allowDeferredCloud
        ? `${candidateResponse.summary} (Queued for optional cloud refinement.)`
        : candidateResponse.summary,
      memories: flaggedMemories,
      contextEntities:
        candidateResponse.contextEntities ?? detResult.response.contextEntities,
    },
    routedBy: route,
    processingOrigin: usedLocalLlm ? "local_llm" : "local_heuristic",
    pendingCloudEscalation: allowDeferredCloud,
    escalationReason,
  };
}
