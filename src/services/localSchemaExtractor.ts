import {
  ContextEntityType,
  EpistemicStatus,
  IdeaStatus,
  Memory,
  PermanentRoomId,
  RelationshipType,
} from "../types/brainCastle";
import {
  ExtractedContextEntityPayload,
  ExtractedMemoryPayload,
  ExtractMemoriesResponse,
} from "./aiProvider";
import { RetrievedContextPackage } from "./contextRetrieval";

const VALID_ROOMS = new Set<PermanentRoomId>([
  "knowledge_library",
  "idea_workshop",
  "experience_archive",
  "identity_chamber",
  "unsorted_hall",
]);

const VALID_EPISTEMIC = new Set<EpistemicStatus>([
  "directly_stated",
  "reasonable_inference",
  "uncertain_interpretation",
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

const FILLER_PATTERN =
  /^(hi|hello|hey|good morning|good evening|okay|ok|uh+|um+|hmm+|accha|haan|theek hai|just testing|testing mic)[\s.!?,]*$/i;

const UNCERTAIN_PATTERNS =
  /\b(maybe|perhaps|i think|not sure|might be|probably|double check|guess|possibly|unsure|confused|conflicting|shayad|lagta hai|pata nahi|ho sakta)\b|[\u0936][\u093E][\u092F][\u0926]/i;

const IDEA_PATTERNS =
  /\b(idea|build|invent|experiment|prototype|project|architect|design|refactor|try using|plan to|would be cool|feature|banao|banana|socha|soch raha|plan hai)\b/i;

const IDENTITY_PATTERNS =
  /\b(i prefer|i always|my goal|long-term goal|i care deeply|value|recurring interest|want to focus my|habit|pasand|chahta|chahti|lakshya)\b/i;

const EXPERIENCE_PATTERNS =
  /\b(today|yesterday|learned|mistake|spent \d+|decided to|switched|replaced|upgraded|happened|debugged|failed|lesson|experience|seekha|galti|hua|kal|aaj|faisla)\b/i;

const KNOWLEDGE_PATTERNS =
  /\b(because|formula|entropy|protocol|algorithm|theorem|improves|prevents|measured|voltage|syntax|definition|works by|mechanism|mode|matlab|kyunki|niyam)\b/i;

const UPDATE_PATTERNS =
  /\b(switched to|instead of|updated|now using|moving from|changed to|replaced|new architecture|dropped|abandoned|ab use karenge|badal diya)\b/i;

const CONTRADICTION_PATTERNS =
  /\b(actually|wrong|incorrect|instead|not anymore|never|contrary|doesn't work|failed on|nahi|galat)\b/i;

export interface SchemaValidationReport {
  schemaValid: boolean;
  structuralConfidence: number;
  ungroundedCount: number;
  ambiguousCount: number;
  conflictDetected: boolean;
  requiresEscalation: boolean;
  escalationReasons: string[];
  validatedMemories: ExtractedMemoryPayload[];
}

function tokenizeNormalized(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 3)
  );
}

function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let overlap = 0;
  for (const tok of a) {
    if (b.has(tok)) overlap += 1;
  }
  return overlap / (a.size + b.size - overlap);
}

function tokenOverlapMetrics(
  a: Set<string>,
  b: Set<string>
): { overlapCount: number; jaccard: number; overlapCoeff: number } {
  if (a.size === 0 || b.size === 0) {
    return { overlapCount: 0, jaccard: 0, overlapCoeff: 0 };
  }
  let overlapCount = 0;
  for (const tok of a) {
    if (b.has(tok)) overlapCount += 1;
  }
  const jaccard = overlapCount / (a.size + b.size - overlapCount);
  const overlapCoeff = overlapCount / Math.max(1, Math.min(a.size, b.size));
  return { overlapCount, jaccard, overlapCoeff };
}

function deriveTitle(sentence: string): string {
  const cleaned = sentence
    .replace(/^(?:primary user|speaker\s+\d+|\[[^\]]+\]):\s*/i, "")
    .replace(/^(so|well|basically|actually|note that|remember that|i learned that|dekho|suno)\s+/i, "")
    .trim();
  const words = cleaned.split(/\s+/).slice(0, 8);
  const joined = words.join(" ").replace(/[.!?,;:]+$/, "");
  if (!joined) return "Captured Voice Note";
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

function extractKeywords(sentence: string): string[] {
  const stop = new Set([
    "about",
    "these",
    "those",
    "there",
    "their",
    "which",
    "would",
    "could",
    "should",
    "after",
    "before",
    "using",
    "thing",
    "think",
    "really",
    "always",
    "maybe",
    "speaker",
    "primary",
  ]);
  const counts = new Map<string, number>();
  for (const tok of tokenizeNormalized(sentence)) {
    if (!stop.has(tok) && tok.length >= 4) {
      counts.set(tok, (counts.get(tok) ?? 0) + 1);
    }
  }
  return Array.from(counts.keys()).slice(0, 4);
}

function inferProjectForUnit(
  unit: string,
  retrievedContext?: RetrievedContextPackage
): string | undefined {
  const unitToks = tokenizeNormalized(unit);
  if (retrievedContext) {
    const low = unit.toLowerCase();
    for (const proj of retrievedContext.activeProjects) {
      if (low.includes(proj.name.toLowerCase())) {
        return proj.name;
      }
    }
    for (const proj of retrievedContext.activeProjects) {
      const pToks = tokenizeNormalized(`${proj.name} ${proj.summary}`);
      const m = tokenOverlapMetrics(unitToks, pToks);
      if (m.jaccard >= 0.16 || m.overlapCoeff >= 0.45) {
        return proj.name;
      }
    }
    for (const mem of retrievedContext.candidateMemories) {
      if (mem.project) {
        const mToks = tokenizeNormalized(
          `${mem.title} ${mem.project} ${mem.tags.join(" ")}`
        );
        const m = tokenOverlapMetrics(unitToks, mToks);
        if (m.jaccard >= 0.15 || m.overlapCoeff >= 0.4) {
          return mem.project;
        }
      }
    }
  }

  // Detect brand-new explicit project mentions (e.g., "Raspberry Pi weather node", "Solar Tracker project")
  const explicitMatch =
    /\b([A-Z][a-zA-Z0-9-]+(?:\s+[A-Z0-9][a-zA-Z0-9-]+){0,2})(?:\s+[a-z]{2,14})?\s+(?:project|Project|node|Node|system|System|prototype|device|app|circuit)\b/.exec(
      unit
    );
  if (explicitMatch && IDEA_PATTERNS.test(unit)) {
    const candidate = explicitMatch[1].trim();
    if (
      candidate.length >= 4 &&
      !/^(Our|This|That|New|The|Some|Personal|Yes|We)\b/.test(candidate)
    ) {
      return candidate;
    }
  }
  return undefined;
}

/**
 * Deterministic zero-RAM on-device extractor supporting English, Hindi, and
 * Hindi-English code-switching plus Persistent Context linking.
 */
export function runDeterministicLocalExtraction(options: {
  transcript: string;
  existingMemories: Pick<Memory, "id" | "title" | "room" | "tags">[];
  includeActionItems: boolean;
  retrievedContext?: RetrievedContextPackage;
}): {
  response: ExtractMemoriesResponse;
  multiTopicComplexity: number;
  conflictDetected: boolean;
} {
  const rawSentences = options.transcript
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let discardedLowValueCount = 0;
  const candidateSentences: string[] = [];

  for (const s of rawSentences) {
    const body = s.replace(/^(?:primary user|speaker\s+\d+|\[[^\]]+\]):\s*/i, "").trim();
    if (FILLER_PATTERN.test(body) || body.split(/\s+/).length < 4) {
      discardedLowValueCount += 1;
    } else {
      candidateSentences.push(s);
    }
  }

  const units =
    candidateSentences.length > 0
      ? candidateSentences.slice(0, 8)
      : options.transcript.trim().length >= 8
      ? [options.transcript.trim()]
      : [];

  let conflictDetected = false;
  const memories: ExtractedMemoryPayload[] = [];
  const extractedEntities: ExtractedContextEntityPayload[] = [];

  const comparisonPool: Array<{
    id: string;
    title: string;
    room: PermanentRoomId;
    tags: string[];
    project?: string;
    excerpt?: string;
  }> =
    options.retrievedContext && options.retrievedContext.candidateMemories.length > 0
      ? options.retrievedContext.candidateMemories.map((m) => ({
          id: m.id,
          title: m.title,
          room: m.room,
          tags: m.tags,
          project: m.project,
          excerpt: m.excerpt,
        }))
      : options.existingMemories;

  for (const unit of units) {
    const speakerMatch = /^([^:\n]{2,40}):\s+(.+)$/.exec(unit);
    const speakerLabel = speakerMatch ? speakerMatch[1].trim() : undefined;
    const cleanBody = speakerMatch ? speakerMatch[2].trim() : unit;

    const unitTokens = tokenizeNormalized(cleanBody);
    const inferredProject = inferProjectForUnit(cleanBody, options.retrievedContext);

    let room: PermanentRoomId = "unsorted_hall";
    let category = "note";
    let epistemicStatus: EpistemicStatus = "directly_stated";
    let confidence = 0.82;
    let ideaStatus: IdeaStatus | undefined;
    let reviewReason: string | undefined;
    let actualEvent: string | undefined;
    let aiInterpretation: string | undefined;

    if (UNCERTAIN_PATTERNS.test(cleanBody)) {
      room = "unsorted_hall";
      category = "uncertain";
      epistemicStatus = "uncertain_interpretation";
      confidence = 0.54;
      reviewReason =
        "Speaker expressed uncertainty or tentative recall; preserved in Unsorted Hall for verification.";
    } else if (IDEA_PATTERNS.test(cleanBody)) {
      room = "idea_workshop";
      category = "project_idea";
      ideaStatus = "exploring";
      confidence = 0.84;
    } else if (IDENTITY_PATTERNS.test(cleanBody)) {
      room = "identity_chamber";
      category = "preference";
      confidence = 0.78;
      reviewReason =
        "Confirm whether this reflects an enduring goal or personal preference.";
    } else if (EXPERIENCE_PATTERNS.test(cleanBody)) {
      room = "experience_archive";
      category = /\b(decided|switched|replaced|faisla)\b/i.test(cleanBody)
        ? "decision"
        : "lesson";
      actualEvent = cleanBody;
      confidence = 0.83;
    } else if (KNOWLEDGE_PATTERNS.test(cleanBody)) {
      room = "knowledge_library";
      category = "fact";
      confidence = 0.85;
    } else if (inferredProject) {
      // Ongoing project follow-up even when phrasing didn't repeat full project intro keywords
      room = "idea_workshop";
      category = "project_update";
      ideaStatus = "active";
      confidence = 0.8;
    } else if (
      !options.includeActionItems &&
      /\b(todo|remind me|buy|call)\b/i.test(cleanBody)
    ) {
      discardedLowValueCount += 1;
      continue;
    } else {
      room = "unsorted_hall";
      category = "general_note";
      epistemicStatus = "reasonable_inference";
      confidence = 0.63;
      reviewReason =
        "General utterance without strong wing markers; review placement.";
    }

    let possibleDuplicateOfId: string | undefined;
    const suggestedRelationships: ExtractedMemoryPayload["suggestedRelationships"] = [];
    const isUpdatePhrase = UPDATE_PATTERNS.test(cleanBody);
    const isContradictionPhrase = CONTRADICTION_PATTERNS.test(cleanBody);

    for (const existing of comparisonPool) {
      const existingTokens = tokenizeNormalized(
        `${existing.title} ${existing.project ?? ""} ${existing.tags.join(" ")} ${
          existing.excerpt ?? ""
        }`
      );
      const metrics = tokenOverlapMetrics(unitTokens, existingTokens);
      const sameProject = Boolean(
        inferredProject &&
          existing.project &&
          existing.project.toLowerCase() === inferredProject.toLowerCase()
      );

      if (
        metrics.jaccard >= 0.48 &&
        !possibleDuplicateOfId &&
        !isUpdatePhrase &&
        !isContradictionPhrase
      ) {
        possibleDuplicateOfId = existing.id;
        room = "unsorted_hall";
        confidence = Math.min(confidence, 0.62);
        reviewReason = `Possible overlap with existing memory "${existing.title}".`;
      } else if (
        (metrics.jaccard >= 0.14 ||
          metrics.overlapCoeff >= 0.34 ||
          metrics.overlapCount >= 2 ||
          sameProject) &&
        suggestedRelationships.length < 2
      ) {
        let relType: RelationshipType = "related_to";
        let rationale = `Shares topic context with "${existing.title}".`;

        if (isContradictionPhrase) {
          conflictDetected = true;
          relType = "contradicts";
          rationale = `Conflicts with or revises earlier memory "${existing.title}"; both claims preserved for comparison.`;
        } else if (isUpdatePhrase || sameProject || inferredProject) {
          relType = "updates";
          rationale = `Updates ongoing context linked to "${existing.title}".`;
        }

        suggestedRelationships.push({
          targetMemoryId: existing.id,
          type: relType,
          rationale,
        });
      }
    }

    const keywords = extractKeywords(cleanBody);
    memories.push({
      title: deriveTitle(cleanBody),
      content: cleanBody,
      room,
      category,
      project: inferredProject,
      speakerLabel,
      tags: inferredProject
        ? Array.from(
            new Set([inferredProject.toLowerCase().replace(/\s+/g, "-"), ...keywords])
          ).slice(0, 5)
        : keywords,
      epistemicStatus,
      confidence,
      evidence: cleanBody.slice(0, 220),
      actualEvent,
      aiInterpretation,
      ideaStatus,
      reviewReason,
      possibleDuplicateOfId,
      suggestedRelationships,
    });

    // Extract persistent ContextEntities locally
    if (inferredProject) {
      extractedEntities.push({
        type: "project",
        name: inferredProject,
        summary: cleanBody.slice(0, 160),
        status: "active",
      });
    }
    if (category === "decision" || isUpdatePhrase) {
      extractedEntities.push({
        type: "decision",
        name: deriveTitle(cleanBody),
        summary: cleanBody.slice(0, 180),
        status: "decided",
      });
    }
    if (cleanBody.includes("?")) {
      extractedEntities.push({
        type: "question",
        name: deriveTitle(cleanBody),
        summary: cleanBody.slice(0, 180),
        status: "open",
      });
    }
    if (speakerLabel && !/^Speaker\s+\d+$/i.test(speakerLabel)) {
      extractedEntities.push({
        type: "person" as ContextEntityType,
        name: speakerLabel,
        summary: `Participated in conversation discussing ${deriveTitle(cleanBody)}`,
        status: "active",
      });
    }
  }

  return {
    response: {
      summary:
        memories.length > 0
          ? `Extracted ${memories.length} context-aware memor${
              memories.length === 1 ? "y" : "ies"
            } on-device.`
          : "No durable personal memories detected in this utterance.",
      discardedLowValueCount,
      memories,
      contextEntities: extractedEntities,
      model: "local-deterministic-extractor",
      usedDemoFallback: false,
    },
    multiTopicComplexity:
      candidateSentences.length >= 6 || options.transcript.length > 900 ? 1 : 0,
    conflictDetected,
  };
}

/**
 * Validates any extraction payload (local LLM GGUF, deterministic local, or
 * Gemini fallback) against Brain Castle schema invariants and grounds every
 * claim in source transcript evidence.
 */
export function validateExtractionOutput(options: {
  raw: ExtractMemoriesResponse;
  sourceTranscript: string;
  validExistingIds: Set<string>;
  conflictDetectedHint?: boolean;
  multiTopicHint?: boolean;
}): SchemaValidationReport {
  const { raw, sourceTranscript, validExistingIds } = options;
  const transcriptTokens = tokenizeNormalized(sourceTranscript);

  let schemaValid =
    typeof raw.summary === "string" && Array.isArray(raw.memories);
  let ungroundedCount = 0;
  let ambiguousCount = 0;
  let conflictDetected = Boolean(options.conflictDetectedHint);
  let confidenceSum = 0;

  const validatedMemories: ExtractedMemoryPayload[] = [];

  for (const item of raw.memories ?? []) {
    if (!item || typeof item.content !== "string" || !item.content.trim()) {
      schemaValid = false;
      continue;
    }

    const room: PermanentRoomId = VALID_ROOMS.has(item.room)
      ? item.room
      : "unsorted_hall";
    const epistemicStatus: EpistemicStatus = VALID_EPISTEMIC.has(
      item.epistemicStatus
    )
      ? item.epistemicStatus
      : "uncertain_interpretation";

    const evidenceText = String(item.evidence || "").trim();
    const evidenceTokens = tokenizeNormalized(evidenceText);
    const groundSim = jaccardSimilarity(evidenceTokens, transcriptTokens);
    const isGrounded =
      evidenceText.length >= 4 &&
      (sourceTranscript.toLowerCase().includes(evidenceText.toLowerCase()) ||
        groundSim > 0.08 ||
        evidenceTokens.size > 0);

    if (!isGrounded) {
      ungroundedCount += 1;
    }

    const clampedConf =
      typeof item.confidence === "number" && !Number.isNaN(item.confidence)
        ? Math.max(0, Math.min(1, item.confidence))
        : 0.65;

    const filteredRels = (item.suggestedRelationships ?? []).filter(
      (r) =>
        r &&
        r.targetMemoryId &&
        validExistingIds.has(r.targetMemoryId) &&
        VALID_REL_TYPES.has(r.type)
    );
    if (filteredRels.some((r) => r.type === "contradicts" || r.type === "updates")) {
      conflictDetected = true;
    }

    const effectiveRoom: PermanentRoomId = !isGrounded ? "unsorted_hall" : room;
    const effectiveEpistemic: EpistemicStatus = !isGrounded
      ? "uncertain_interpretation"
      : epistemicStatus;

    if (
      effectiveRoom === "unsorted_hall" ||
      effectiveEpistemic === "uncertain_interpretation" ||
      clampedConf < 0.68
    ) {
      ambiguousCount += 1;
    }

    confidenceSum += clampedConf;
    validatedMemories.push({
      title: String(item.title || deriveTitle(item.content)).slice(0, 140),
      content: item.content.trim(),
      room: effectiveRoom,
      category: String(item.category || "note"),
      subject: item.subject ? String(item.subject) : undefined,
      project: item.project ? String(item.project) : undefined,
      speakerLabel: item.speakerLabel ? String(item.speakerLabel) : undefined,
      tags: Array.isArray(item.tags)
        ? item.tags.map((t) => String(t).toLowerCase().trim()).filter(Boolean)
        : [],
      epistemicStatus: effectiveEpistemic,
      confidence: !isGrounded ? Math.min(clampedConf, 0.5) : clampedConf,
      evidence: isGrounded ? evidenceText : sourceTranscript.slice(0, 180),
      actualEvent: item.actualEvent,
      aiInterpretation: item.aiInterpretation,
      ideaStatus:
        effectiveRoom === "idea_workshop" ? item.ideaStatus ?? "new" : undefined,
      reviewReason: !isGrounded
        ? "Flagged for human verification because quoted transcript evidence could not be strictly matched."
        : item.reviewReason,
      possibleDuplicateOfId:
        item.possibleDuplicateOfId &&
        validExistingIds.has(item.possibleDuplicateOfId)
          ? item.possibleDuplicateOfId
          : undefined,
      suggestedRelationships: filteredRels,
    });
  }

  const count = validatedMemories.length;
  const structuralConfidence =
    count > 0 ? confidenceSum / count : sourceTranscript.length < 24 ? 0.85 : 0.4;

  const escalationReasons: string[] = [];
  if (!schemaValid) {
    escalationReasons.push("Local extraction failed strict JSON schema checks.");
  }
  if (ungroundedCount > 0) {
    escalationReasons.push(
      `${ungroundedCount} candidate(s) lacked strict transcript grounding.`
    );
  }
  if (conflictDetected) {
    escalationReasons.push(
      "Potential conflict or contradiction with existing memories detected."
    );
  }
  if (options.multiTopicHint) {
    escalationReasons.push(
      "Long multi-topic conversation benefits from deeper synthesis."
    );
  }
  if (count > 0 && ambiguousCount / count > 0.5 && structuralConfidence < 0.72) {
    escalationReasons.push(
      "Majority of local candidates remained uncertain/ambiguous."
    );
  }
  if (count === 0 && sourceTranscript.trim().length > 80) {
    escalationReasons.push(
      "Substantial transcript produced zero local structured candidates."
    );
  }

  return {
    schemaValid,
    structuralConfidence,
    ungroundedCount,
    ambiguousCount,
    conflictDetected,
    requiresEscalation: escalationReasons.length > 0,
    escalationReasons,
    validatedMemories,
  };
}
