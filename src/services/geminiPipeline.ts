import {
  computeMemoryFingerprint,
  deleteAudioDataForSession,
  deleteMemory,
  getAllAudioSessions,
  getAllContextEntities,
  getAllConversations,
  getAllMemories,
  getAllProcessingJobs,
  getAllRelationships,
  getAllSpeakerProfiles,
  getChunksForSession,
  runSpeakerSampleRetentionSweep,
  saveAudioSession,
  saveConversationRecord,
  saveMemoriesBatch,
  saveMemory,
  saveProcessingJob,
  saveRelationship,
  upsertContextEntitiesBatch,
  verifyMemoriesSaved,
} from "../db/indexedDb";
import {
  AudioChunk,
  AudioSession,
  ContextEntityType,
  ConversationRecord,
  DecisionHistoryEntry,
  EpistemicStatus,
  Memory,
  PermanentRoomId,
  ProcessingJob,
  RelationshipType,
  SpeakerSegment,
  UserSettings,
} from "../types/brainCastle";
import {
  ProviderHealth,
  getActiveAiProvider,
} from "./aiProvider";
import { buildRetrievedContextPackage } from "./contextRetrieval";
import {
  routeAndExtractMemories,
  routeAndTranscribeAudio,
} from "./processingRouter";
import { createRelationshipRecord } from "./relationshipEngine";
import {
  decodeSessionAudioChunksTo16kPcm,
  diarizeAndAlignTranscript,
} from "./speakerDiarization";
import {
  identifyDiarizedSpeakers,
  parseTextSpeakerSegments,
} from "./speakerIdentityService";
import { archiveConversationToDailyTranscripts } from "./transcriptArchive";
import { hourlyTranscriptArchiver } from "./hourlyTranscriptArchiver";

export type AiServerHealth = ProviderHealth;

const VALID_ROOMS = new Set<PermanentRoomId>([
  "knowledge_library",
  "idea_workshop",
  "experience_archive",
  "identity_chamber",
  "unsorted_hall",
]);

const VALID_REL_TYPES = new Set<RelationshipType>([
  "related_to",
  "supports",
  "contradicts",
  "updates",
  "derived_from",
  "part_of",
  "follow_up_to",
  "discussed_by",
  "mentioned_in",
]);

const VALID_ENTITY_TYPES = new Set<ContextEntityType>([
  "person",
  "project",
  "topic",
  "idea",
  "decision",
  "event",
  "fact",
  "question",
]);

export async function checkAiServerHealth(): Promise<AiServerHealth> {
  return getActiveAiProvider().checkHealth();
}

export async function enqueueSessionJob(
  session: AudioSession,
  liveState?: {
    transcript?: string;
    coveredSamples?: number;
    language?: string;
  }
): Promise<ProcessingJob> {
  const existingJobs = await getAllProcessingJobs();
  const existing = existingJobs.find((j) => j.sessionId === session.id);
  if (existing) return existing;

  const now = new Date().toISOString();
  const failedAtCapture = session.status === "failed" && !session.rawTextInput;
  const cleanLive = liveState?.transcript?.trim() || undefined;
  const job: ProcessingJob = {
    id: `job_${crypto.randomUUID()}`,
    sessionId: session.id,
    status: failedAtCapture ? "failed" : "pending",
    attempts: 0,
    maxAttempts: 4,
    lastError: failedAtCapture
      ? session.validationError ||
        "Recording failed local audio validation. Source audio preserved in Temporary Vault."
      : undefined,
    liveTranscript: cleanLive,
    liveCoveredSampleCursor: liveState?.coveredSamples,
    transcriptLanguage: liveState?.language,
    extractedMemoryIds: [],
    verifiedSaved: false,
    tempAudioDeleted: false,
    createdAt: now,
    updatedAt: now,
  };

  await saveProcessingJob(job);
  if (!failedAtCapture) {
    await saveAudioSession({ ...session, status: "queued", updatedAt: now });
  }
  return job;
}

export async function processJob(
  jobId: string,
  options: {
    settings: UserSettings;
    aiConfigured?: boolean;
    forceRetry?: boolean;
    useDemoModeForSample?: boolean;
    onProgress?: (job: ProcessingJob) => void;
  }
): Promise<ProcessingJob> {
  const { settings, onProgress } = options;
  const provider = getActiveAiProvider();
  const jobs = await getAllProcessingJobs();
  let job = jobs.find((j) => j.id === jobId);
  if (!job) throw new Error("Processing job not found.");

  const sessions = await getAllAudioSessions();
  const session = sessions.find((s) => s.id === job!.sessionId);
  if (!session) throw new Error("Associated audio session not found.");

  const isCloudEscalationRetry = Boolean(
    job.pendingCloudEscalation &&
      job.status === "completed" &&
      settings.allowGeminiFallback &&
      settings.processingMode !== "local_only"
  );

  if (job.status === "completed" && job.verifiedSaved && !isCloudEscalationRetry) {
    return job;
  }

  if (job.attempts >= job.maxAttempts && !options.forceRetry && !isCloudEscalationRetry) {
    throw new Error(
      `Maximum automatic attempts (${job.maxAttempts}) reached. Use manual Retry to try again.`
    );
  }

  const isOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
  let aiConfigured = options.aiConfigured;
  if (aiConfigured === undefined) {
    if (isOnline && !options.useDemoModeForSample) {
      const health = await checkAiServerHealth().catch(() => ({
        configured: false,
      }));
      aiConfigured = health.configured;
    } else {
      aiConfigured = false;
    }
  }

  const updateJob = async (patch: Partial<ProcessingJob>) => {
    job = {
      ...job!,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    await saveProcessingJob(job);
    onProgress?.(job);
  };

  try {
    await updateJob({
      attempts: job.attempts + 1,
      lastError: undefined,
    });
    await saveAudioSession({
      ...session,
      status: "processing",
      updatedAt: new Date().toISOString(),
    });

    // Retain raw chunks temporarily so acoustic speaker diarization can inspect them
    let sessionChunks: AudioChunk[] = [];
    if (session.chunkIds.length > 0) {
      sessionChunks = await getChunksForSession(session.id);
    }

    // Step 1: Transcription (prefers downloaded local Whisper/ONNX speech engine; falls back only if permitted)
    let transcript = job.transcript?.trim() || session.rawTextInput?.trim() || "";
    let transcriptLanguage =
      job.transcriptLanguage || settings.speechLanguageHint || "auto";
    let transcriptSegments = job.transcriptSegments;
    let usedLocalSpeech =
      job.routedBy?.startsWith("local_speech_") ?? false;

    if (!transcript) {
      await updateJob({ status: "transcribing" });
      if (sessionChunks.length === 0) {
        sessionChunks = await getChunksForSession(session.id);
      }
      if (sessionChunks.length === 0) {
        throw new Error(
          "No audio chunks or text found for this session. Cannot transcribe."
        );
      }

      const sttResult = await routeAndTranscribeAudio({
        chunks: sessionChunks,
        sessionId: session.id,
        session,
        settings,
        isOnline,
        aiConfigured,
        livePrefixTranscript: job.liveTranscript,
        liveCoveredSampleCursor: job.liveCoveredSampleCursor,
        liveLanguage: job.transcriptLanguage,
      });

      transcript = sttResult.transcript;
      transcriptLanguage = sttResult.detectedLanguage;
      transcriptSegments =
        sttResult.segments.length > 0 ? sttResult.segments : undefined;
      usedLocalSpeech = sttResult.usedLocalSpeech;

      await updateJob({
        transcript,
        transcriptLanguage,
        transcriptSegments,
      });
    }

    // Step 1.5: Acoustic Speaker Diarization & Local Voice Identification (never uploads raw voiceprints)
    const conversationId = job.conversationId ?? `conv_${crypto.randomUUID()}`;
    if (!job.conversationId) {
      await updateJob({ conversationId });
    }
    let speakerSegments: SpeakerSegment[] = [];
    let speakerTranscript = job.speakerTranscript || transcript;
    let matchedSpeakerIds: string[] = [];
    let matchedSpeakerNames: string[] = [];

    if (settings.speakerIdentificationEnabled !== false) {
      if (sessionChunks.length > 0) {
        try {
          const fullPcm = await decodeSessionAudioChunksTo16kPcm(sessionChunks);
          if (fullPcm.length > 0) {
            const diarization = diarizeAndAlignTranscript({
              pcm: fullPcm,
              transcript,
              transcriptSegments,
            });
            const idSummary = await identifyDiarizedSpeakers({
              diarization,
              conversationId,
              conversationTitle: session.title,
              capturedAt: session.createdAt,
              settings,
            });
            if (idSummary.segments.length > 0) {
              speakerSegments = idSummary.segments;
              speakerTranscript = idSummary.speakerTranscript || transcript;
              matchedSpeakerIds = idSummary.matchedSpeakerIds;
              matchedSpeakerNames = idSummary.matchedSpeakerNames;
            }
          }
        } catch {
          // Graceful degradation: audio decoding unavailable or corrupt chunk should not block transcription memories
        }
      } else {
        const knownProfiles = await getAllSpeakerProfiles();
        const parsed = parseTextSpeakerSegments(transcript, knownProfiles);
        speakerSegments = parsed.segments;
        speakerTranscript = parsed.speakerTranscript || transcript;
        matchedSpeakerIds = parsed.matchedSpeakerIds;
        matchedSpeakerNames = parsed.matchedSpeakerNames;
      }
    }

    // Step 2: Persistent Context Retrieval BEFORE Memory Extraction
    await updateJob({ status: "extracting" });
    const [
      allMemories,
      allRelationships,
      allContextEntities,
      allConversations,
      allSpeakerProfiles,
    ] = await Promise.all([
      getAllMemories(),
      getAllRelationships(),
      getAllContextEntities(),
      getAllConversations(),
      getAllSpeakerProfiles(),
    ]);

    const priorDraftIds = isCloudEscalationRetry ? job.extractedMemoryIds : [];
    const existingForPrompt = allMemories.filter(
      (m) => !priorDraftIds.includes(m.id)
    );

    const retrievedContext = buildRetrievedContextPackage({
      transcript: speakerTranscript,
      speakerIds: matchedSpeakerIds,
      speakerNames: matchedSpeakerNames,
      memories: existingForPrompt,
      relationships: allRelationships,
      entities: allContextEntities,
      conversations: allConversations.filter((c) => c.id !== conversationId),
      speakerProfiles: allSpeakerProfiles,
    });

    // Limit existingMemories slice sent to cloud/local schema prompt to retrieved candidates + recent anchors
    const prioritizedExistingMap = new Map<
      string,
      Pick<Memory, "id" | "title" | "room" | "tags">
    >();
    for (const cm of retrievedContext.candidateMemories) {
      prioritizedExistingMap.set(cm.id, {
        id: cm.id,
        title: cm.title,
        room: cm.room,
        tags: cm.tags,
      });
    }
    for (const m of existingForPrompt.slice(0, 18)) {
      if (!prioritizedExistingMap.has(m.id)) {
        prioritizedExistingMap.set(m.id, {
          id: m.id,
          title: m.title,
          room: m.room,
          tags: m.tags,
        });
      }
    }

    const routedExtraction = await routeAndExtractMemories({
      transcript: speakerTranscript,
      existingMemories: Array.from(prioritizedExistingMap.values()),
      settings,
      sessionContext: session.consentContext,
      retrievedContext,
      isOnline,
      aiConfigured,
      usedLocalSpeech,
      useDemoModeForSample:
        options.useDemoModeForSample && session.sourceType === "demo_sample",
      isCloudEscalationRetry,
    });

    const extractionResult = routedExtraction.response;

    // Step 3: Save extracted memories, context entities, conversation & relationships
    await updateJob({ status: "saving" });
    const now = new Date().toISOString();
    const captureDate = session.createdAt.slice(0, 10);

    const candidateMemories: Memory[] = extractionResult.memories.map((item) => {
      const room: PermanentRoomId = VALID_ROOMS.has(item.room)
        ? item.room
        : "unsorted_hall";
      const epistemic: EpistemicStatus =
        item.epistemicStatus === "directly_stated" ||
        item.epistemicStatus === "reasonable_inference" ||
        item.epistemicStatus === "uncertain_interpretation"
          ? item.epistemicStatus
          : "uncertain_interpretation";

      const hasConflictRel = Boolean(
        item.suggestedRelationships?.some((r) => r.type === "contradicts")
      );
      const needsReview =
        room === "unsorted_hall" ||
        room === "identity_chamber" ||
        epistemic === "uncertain_interpretation" ||
        Boolean(item.possibleDuplicateOfId) ||
        hasConflictRel ||
        routedExtraction.pendingCloudEscalation;

      // Match speaker attribution cleanly for this memory
      const explicitSpeakerLabel = item.speakerLabel?.trim();
      let memorySpeakerIds = [...matchedSpeakerIds];
      let primarySpeakerName =
        explicitSpeakerLabel || matchedSpeakerNames[0] || undefined;

      if (explicitSpeakerLabel) {
        const matchedSeg = speakerSegments.find(
          (s) =>
            s.speakerDisplayName?.toLowerCase() ===
              explicitSpeakerLabel.toLowerCase() ||
            s.diarizationLabel.toLowerCase() === explicitSpeakerLabel.toLowerCase()
        );
        if (matchedSeg?.speakerId) {
          memorySpeakerIds = [matchedSeg.speakerId];
          primarySpeakerName = matchedSeg.speakerDisplayName;
        }
      }

      const id = `mem_${crypto.randomUUID()}`;
      return {
        id,
        title: String(item.title || "Untitled Memory").slice(0, 140),
        content: String(item.content || ""),
        room,
        category: String(item.category || "note"),
        subject: item.subject ? String(item.subject) : undefined,
        project: item.project
          ? String(item.project)
          : retrievedContext.activeProjects[0]?.name,
        tags: Array.isArray(item.tags)
          ? item.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean)
          : [],
        captureDate,
        sourceSessionId: session.id,
        sourceJobId: job!.id,
        conversationId,
        speakerIds: memorySpeakerIds.length > 0 ? memorySpeakerIds : undefined,
        primarySpeakerName,
        sourceTranscriptLanguage: transcriptLanguage,
        processingOrigin: routedExtraction.processingOrigin,
        confidence:
          typeof item.confidence === "number"
            ? Math.max(0, Math.min(1, item.confidence))
            : 0.75,
        evidence: String(item.evidence || transcript.slice(0, 180)),
        epistemicStatus: epistemic,
        confirmationStatus: needsReview ? "pending" : "approved",
        actualEvent: item.actualEvent,
        aiInterpretation: item.aiInterpretation,
        ideaStatus: room === "idea_workshop" ? item.ideaStatus ?? "new" : undefined,
        revisions:
          room === "idea_workshop"
            ? [
                {
                  version: 1,
                  timestamp: now,
                  content: String(item.content || ""),
                  status: item.ideaStatus ?? "new",
                  note: "Extracted from conversation",
                },
              ]
            : undefined,
        reviewReason:
          item.reviewReason ||
          (hasConflictRel
            ? "Conflicts with an earlier stored memory; both records preserved for review."
            : room === "identity_chamber"
            ? "Proposed for Identity Chamber. Confirm that this reflects an enduring goal or preference rather than a passing mood."
            : needsReview
            ? "Flagged for human verification before final archiving."
            : undefined),
        possibleDuplicateOfId: item.possibleDuplicateOfId || undefined,
        relatedMemoryIds: [],
        fingerprint: computeMemoryFingerprint(room, String(item.title || "")),
        version: 1,
        createdAt: now,
        updatedAt: now,
      };
    });

    // Optional semantic embeddings only when enabled, online, & Gemini allowed
    if (
      settings.semanticSearchEnabled &&
      settings.processingMode !== "local_only" &&
      settings.allowGeminiFallback &&
      candidateMemories.length > 0 &&
      !extractionResult.usedDemoFallback &&
      isOnline &&
      aiConfigured
    ) {
      const embeddings = await provider.embedTexts(
        candidateMemories.map((m) => `${m.title}. ${m.content}`)
      );
      if (embeddings) {
        candidateMemories.forEach((m, idx) => {
          if (Array.isArray(embeddings[idx])) {
            m.embedding = embeddings[idx];
          }
        });
      }
    }

    // Prevent duplicate memories if an earlier failed run of this same job already committed memories
    const existingForSameJob = !isCloudEscalationRetry
      ? allMemories.filter(
          (m) => m.sourceJobId === job!.id || m.sourceSessionId === session.id
        )
      : [];

    const savedMemories =
      existingForSameJob.length > 0
        ? existingForSameJob
        : await saveMemoriesBatch(candidateMemories);
    const savedIds = savedMemories.map((m) => m.id);

    // Upsert persistent ContextEntities & preserve decision history on updated/contradicted targets
    const validExistingIds = new Set([
      ...existingForPrompt.map((m) => m.id),
      ...savedIds,
    ]);
    const entityInputs: Parameters<typeof upsertContextEntitiesBatch>[0] = [];

    for (const ent of extractionResult.contextEntities ?? []) {
      if (!ent || !ent.name || !VALID_ENTITY_TYPES.has(ent.type)) continue;
      const linkedMem = savedMemories.find(
        (m) =>
          m.project?.toLowerCase() === ent.name.toLowerCase() ||
          m.content.toLowerCase().includes(ent.name.toLowerCase())
      );
      entityInputs.push({
        type: ent.type,
        name: ent.name,
        summary: ent.summary || ent.name,
        status: ent.status,
        memoryId: linkedMem?.id ?? savedIds[0],
        conversationId,
        confidence: 0.8,
        epistemicStatus: "directly_stated",
        note: `Updated from "${session.title}"`,
      });
    }

    for (const mem of savedMemories) {
      if (mem.project) {
        entityInputs.push({
          type: "project",
          name: mem.project,
          summary: mem.content.slice(0, 180),
          status: "active",
          memoryId: mem.id,
          conversationId,
          confidence: mem.confidence,
          epistemicStatus: mem.epistemicStatus,
          note: `${mem.title} (${captureDate})`,
        });
      }
      if (mem.category === "decision") {
        entityInputs.push({
          type: "decision",
          name: mem.title,
          summary: mem.content.slice(0, 180),
          status: "decided",
          memoryId: mem.id,
          conversationId,
          confidence: mem.confidence,
          epistemicStatus: mem.epistemicStatus,
          note: mem.content.slice(0, 140),
        });
      }
    }

    for (const spId of matchedSpeakerIds) {
      const prof = allSpeakerProfiles.find((p) => p.id === spId);
      if (prof && !/^Speaker\s+\d+$/i.test(prof.displayName)) {
        entityInputs.push({
          type: "person",
          name: prof.displayName,
          summary: `Discussed: ${extractionResult.summary.slice(0, 140)}`,
          status: "active",
          linkedSpeakerId: prof.id,
          memoryId: savedIds[0],
          conversationId,
          confidence: 0.9,
          epistemicStatus: "directly_stated",
          note: `Participated in "${session.title}"`,
        });
      }
    }

    const upsertedEntities =
      entityInputs.length > 0
        ? await upsertContextEntitiesBatch(entityInputs)
        : [];
    const contextEntityIds = upsertedEntities.map((e) => e.id);

    // Save relationships & non-destructively record decision evolution on prior memories
    for (let i = 0; i < extractionResult.memories.length; i++) {
      const sourceMem = savedMemories[i];
      const suggestions = extractionResult.memories[i]?.suggestedRelationships ?? [];
      for (const s of suggestions) {
        if (
          sourceMem &&
          s.targetMemoryId &&
          s.targetMemoryId !== sourceMem.id &&
          validExistingIds.has(s.targetMemoryId)
        ) {
          const relType: RelationshipType = VALID_REL_TYPES.has(s.type)
            ? s.type
            : "related_to";
          await saveRelationship(
            createRelationshipRecord(
              sourceMem.id,
              s.targetMemoryId,
              relType,
              s.rationale || "Connected via persistent context engine",
              "suggested"
            )
          );

          if (relType === "updates" || relType === "contradicts") {
            const targetMem = existingForPrompt.find(
              (m) => m.id === s.targetMemoryId
            );
            if (targetMem) {
              const historyEntry: DecisionHistoryEntry = {
                timestamp: now,
                summary: `${
                  relType === "contradicts" ? "Contradicted by" : "Updated by"
                } "${sourceMem.title}": ${sourceMem.content.slice(0, 120)}`,
                conversationId,
                status: relType === "contradicts" ? "contradicted" : "updated",
              };
              await saveMemory({
                ...targetMem,
                supersededByMemoryId:
                  relType === "updates"
                    ? sourceMem.id
                    : targetMem.supersededByMemoryId,
                decisionHistory: [
                  ...(targetMem.decisionHistory ?? []),
                  historyEntry,
                ],
                updatedAt: now,
              });
            }
          }
        }
      }
    }

    // Save structured ConversationRecord linking transcript, speakers, context & memories
    const convRecord: ConversationRecord = {
      id: conversationId,
      sessionId: session.id,
      jobId: job!.id,
      title: session.title,
      capturedAt: session.createdAt,
      durationMs: session.durationMs,
      detectedLanguage: transcriptLanguage,
      summary: extractionResult.summary,
      rawTranscript: transcript,
      speakerTranscript,
      segments: speakerSegments,
      speakerIds: matchedSpeakerIds,
      extractedMemoryIds: savedIds,
      contextEntityIds,
      retrievedContextSummary: retrievedContext.compactPromptContext.slice(0, 400),
      createdAt: now,
      updatedAt: now,
    };
    await saveConversationRecord(convRecord);
    if (settings.transcriptArchiveEnabled !== false) {
      await archiveConversationToDailyTranscripts(
        convRecord,
        session.ownerId
      )
        .then((savedEntries) => {
          if (savedEntries.length > 0) {
            void hourlyTranscriptArchiver.flushPendingWrites(session.ownerId);
          }
        })
        .catch(() => []);
    }

    // Step 4: Verify saved memories by reading back from IndexedDB
    await updateJob({ status: "verifying" });
    const verified = await verifyMemoriesSaved(savedIds);
    if (!verified) {
      throw new Error(
        "Database read-back verification failed. Temporary audio has NOT been deleted."
      );
    }

    // Replace unedited offline drafts ONLY AFTER new cloud memories are verified saved
    const retainedPriorIds: string[] = [];
    if (isCloudEscalationRetry && priorDraftIds.length > 0) {
      for (const oldId of priorDraftIds) {
        const oldMem = allMemories.find((m) => m.id === oldId);
        if (
          oldMem &&
          oldMem.confirmationStatus === "pending" &&
          oldMem.version === 1 &&
          oldMem.processingOrigin !== "gemini_fallback"
        ) {
          await deleteMemory(oldMem.id);
        } else if (oldMem) {
          retainedPriorIds.push(oldMem.id);
        }
      }
    }

    // Step 5: Mark complete & conditionally delete temporary audio
    let tempAudioDeleted = job.tempAudioDeleted;
    if (
      settings.autoDeleteVerifiedAudio &&
      settings.retentionHours === 0 &&
      session.chunkIds.length > 0 &&
      !routedExtraction.pendingCloudEscalation
    ) {
      await deleteAudioDataForSession(session.id);
      tempAudioDeleted = true;
    } else if (!tempAudioDeleted) {
      await saveAudioSession({
        ...session,
        status: "verified_complete",
        updatedAt: new Date().toISOString(),
      });
    }

    await runSpeakerSampleRetentionSweep().catch(() => 0);

    const finalMemoryIds = Array.from(new Set([...retainedPriorIds, ...savedIds]));

    await updateJob({
      status: "completed",
      summary: extractionResult.summary,
      discardedLowValueCount: extractionResult.discardedLowValueCount,
      extractedMemoryIds: finalMemoryIds,
      conversationId,
      speakerTranscript,
      verifiedSaved: true,
      tempAudioDeleted,
      modelUsed: extractionResult.model,
      usedDemoFallback: extractionResult.usedDemoFallback,
      routedBy: routedExtraction.routedBy,
      transcriptLanguage,
      transcriptSegments,
      escalationReason: routedExtraction.escalationReason,
      pendingCloudEscalation: routedExtraction.pendingCloudEscalation,
    });

    return job!;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Processing failed.";
    await saveAudioSession({
      ...session,
      status: "failed",
      updatedAt: new Date().toISOString(),
    });
    await updateJob({
      status: "failed",
      lastError: message,
      verifiedSaved: false,
      tempAudioDeleted: false,
    });
    return job!;
  }
}

export async function resumeQueuedCloudEscalations(
  settings: UserSettings,
  onProgress?: (job: ProcessingJob) => void
): Promise<number> {
  if (
    !settings.allowGeminiFallback ||
    settings.processingMode === "local_only" ||
    (typeof navigator !== "undefined" && !navigator.onLine)
  ) {
    return 0;
  }

  const health = await checkAiServerHealth().catch(() => ({
    configured: false,
  }));
  if (!health.configured) return 0;

  const jobs = await getAllProcessingJobs();
  const candidates = jobs.filter(
    (j) =>
      j.pendingCloudEscalation &&
      j.transcript &&
      (j.status === "completed" || j.status === "pending")
  );

  let upgraded = 0;
  for (const job of candidates) {
    const res = await processJob(job.id, {
      settings,
      aiConfigured: true,
      forceRetry: true,
      onProgress,
    });
    if (res.status === "completed" && !res.pendingCloudEscalation) {
      upgraded += 1;
    }
  }
  return upgraded;
}

export async function runRetentionSweep(retentionHours: number): Promise<number> {
  if (retentionHours <= 0) return 0;
  const [jobs, sessions] = await Promise.all([
    getAllProcessingJobs(),
    getAllAudioSessions(),
  ]);
  const cutoffMs = retentionHours * 3600 * 1000;
  const nowMs = Date.now();
  let purged = 0;

  for (const job of jobs) {
    if (
      job.status === "completed" &&
      job.verifiedSaved &&
      !job.pendingCloudEscalation &&
      !job.tempAudioDeleted &&
      nowMs - new Date(job.updatedAt).getTime() >= cutoffMs
    ) {
      const sess = sessions.find((s) => s.id === job.sessionId);
      if (sess && sess.chunkIds.length > 0) {
        await deleteAudioDataForSession(sess.id);
        await saveProcessingJob({
          ...job,
          tempAudioDeleted: true,
          updatedAt: new Date().toISOString(),
        });
        purged += 1;
      }
    }
  }
  return purged;
}
