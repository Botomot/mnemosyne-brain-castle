import { EpistemicStatus, Memory, PermanentRoomId } from "../types/brainCastle";
import { getActiveAiProvider } from "./aiProvider";

export interface SearchQuery {
  text: string;
  room?: PermanentRoomId | "all";
  category?: string;
  project?: string;
  tag?: string;
  epistemicStatus?: EpistemicStatus | "all";
  minConfidence?: number;
  includeArchived?: boolean;
  dateFrom?: string;
  dateTo?: string;
  onlyApproved?: boolean;
  queryEmbedding?: number[];
}

export interface SearchResult {
  memory: Memory;
  score: number;
  matchedFields: string[];
  usedSemantic: boolean;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

export function searchMemoriesLocal(
  memories: Memory[],
  query: SearchQuery
): SearchResult[] {
  const normalizedQuery = query.text.trim().toLowerCase();
  const terms = normalizedQuery
    .split(/\s+/)
    .filter((t) => t.length > 0);

  const results: SearchResult[] = [];

  for (const memory of memories) {
    if (!query.includeArchived && memory.isArchived) {
      continue;
    }
    if (query.room && query.room !== "all" && memory.room !== query.room) {
      continue;
    }
    if (
      query.category &&
      memory.category.toLowerCase() !== query.category.toLowerCase()
    ) {
      continue;
    }
    if (
      query.project &&
      (memory.project ?? memory.subject ?? "").toLowerCase() !==
        query.project.toLowerCase()
    ) {
      continue;
    }
    if (
      query.epistemicStatus &&
      query.epistemicStatus !== "all" &&
      memory.epistemicStatus !== query.epistemicStatus
    ) {
      continue;
    }
    if (
      typeof query.minConfidence === "number" &&
      memory.confidence < query.minConfidence
    ) {
      continue;
    }
    if (query.onlyApproved && memory.confirmationStatus !== "approved") {
      continue;
    }
    if (
      query.tag &&
      !memory.tags.some((t) => t.toLowerCase() === query.tag!.toLowerCase())
    ) {
      continue;
    }
    if (query.dateFrom && memory.captureDate < query.dateFrom) {
      continue;
    }
    if (query.dateTo && memory.captureDate > query.dateTo) {
      continue;
    }

    const matchedFields: string[] = [];
    let score = 0;

    if (terms.length === 0) {
      score = 1;
    } else {
      const titleLower = memory.title.toLowerCase();
      const contentLower = memory.content.toLowerCase();
      const subjectLower = (memory.subject ?? "").toLowerCase();
      const projectLower = (memory.project ?? "").toLowerCase();
      const speakerLower = (memory.primarySpeakerName ?? "").toLowerCase();
      const evidenceLower = (memory.evidence ?? "").toLowerCase();
      const areaLower = (memory.location?.areaLabel ?? "").toLowerCase();
      const tagsLower = memory.tags.map((t) => t.toLowerCase());

      for (const term of terms) {
        if (titleLower.includes(term)) {
          score += 5;
          if (!matchedFields.includes("title")) matchedFields.push("title");
        }
        if (tagsLower.some((t) => t.includes(term))) {
          score += 4;
          if (!matchedFields.includes("tags")) matchedFields.push("tags");
        }
        if (subjectLower.includes(term) || projectLower.includes(term)) {
          score += 3;
          if (!matchedFields.includes("subject")) matchedFields.push("subject");
        }
        if (speakerLower.includes(term)) {
          score += 3;
          if (!matchedFields.includes("speaker")) matchedFields.push("speaker");
        }
        if (contentLower.includes(term)) {
          score += 2.5;
          if (!matchedFields.includes("content")) matchedFields.push("content");
        }
        if (areaLower.includes(term)) {
          score += 2;
          if (!matchedFields.includes("location")) matchedFields.push("location");
        }
        if (evidenceLower.includes(term)) {
          score += 1.5;
          if (!matchedFields.includes("evidence")) matchedFields.push("evidence");
        }
      }
    }

    let usedSemantic = false;
    if (
      query.queryEmbedding &&
      query.queryEmbedding.length > 0 &&
      memory.embedding &&
      memory.embedding.length === query.queryEmbedding.length
    ) {
      const sim = cosineSimilarity(query.queryEmbedding, memory.embedding);
      if (sim > 0.35) {
        score += sim * 8;
        usedSemantic = true;
        if (!matchedFields.includes("semantic")) matchedFields.push("semantic");
      }
    }

    if (score > 0) {
      results.push({ memory, score, matchedFields, usedSemantic });
    }
  }

  return results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.memory.updatedAt.localeCompare(a.memory.updatedAt);
  });
}

export async function fetchQueryEmbedding(
  text: string
): Promise<number[] | null> {
  if (!text.trim() || !navigator.onLine) return null;
  const vectors = await getActiveAiProvider().embedTexts([text.trim()]);
  const vec = vectors?.[0];
  return Array.isArray(vec) && vec.length > 0 ? vec : null;
}
