import {
  ContextEntity,
  ContextEntityType,
  ConversationRecord,
  Memory,
  MemoryRelationship,
  SpeakerProfile,
} from "../types/brainCastle";

export interface RetrievedMemoryContextItem {
  id: string;
  title: string;
  room: Memory["room"];
  category: string;
  project?: string;
  tags: string[];
  captureDate: string;
  excerpt: string;
  relevanceScore: number;
}

export interface RetrievedContextPackage {
  extractedKeywords: string[];
  candidateMemories: RetrievedMemoryContextItem[];
  relevantEntities: ContextEntity[];
  activeProjects: ContextEntity[];
  knownPeople: ContextEntity[];
  unresolvedQuestions: ContextEntity[];
  recentDecisions: ContextEntity[];
  relatedConversations: Array<{
    id: string;
    title: string;
    capturedAt: string;
    summary: string;
    speakers: string[];
  }>;
  compactPromptContext: string;
}

const STOPWORDS = new Set([
  "the",
  "and",
  "that",
  "this",
  "with",
  "from",
  "have",
  "were",
  "been",
  "they",
  "what",
  "when",
  "where",
  "which",
  "will",
  "would",
  "could",
  "should",
  "about",
  "there",
  "their",
  "then",
  "than",
  "into",
  "just",
  "some",
  "more",
  "very",
  "also",
  "only",
  "over",
  "such",
  "here",
  "said",
  "says",
  "going",
  "think",
  "really",
  "actually",
  "maybe",
  "today",
  "yesterday",
  "tomorrow",
  "primary",
  "user",
  "speaker",
  "aur",
  "hai",
  "hain",
  "nahi",
  "kya",
  "kar",
  "main",
  "hum",
  "mein",
  "par",
  "bhi",
  "toh",
  "tha",
  "thi",
]);

export function tokenizeTextForContext(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function jaccardOverlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let hits = 0;
  for (const t of a) {
    if (b.has(t)) hits += 1;
  }
  return hits / (a.size + b.size - hits);
}

/**
 * Extracts lightweight candidate entities directly from text (capitalized
 * project/person phrases, explicit project mentions, open questions) so
 * retrieval works 100% locally offline before LLM extraction runs.
 */
export function extractQuerySignals(
  transcript: string,
  speakerNames: string[] = []
): {
  keywords: string[];
  candidateNames: string[];
  hasQuestionMarkers: boolean;
  dateHints: string[];
} {
  const tokenFreq = new Map<string, number>();
  for (const tok of tokenizeTextForContext(transcript)) {
    tokenFreq.set(tok, (tokenFreq.get(tok) ?? 0) + 1);
  }
  const keywords = Array.from(tokenFreq.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([k]) => k)
    .slice(0, 24);

  const nameSet = new Set<string>(
    speakerNames
      .map((s) => s.trim())
      .filter((s) => s && !/^Speaker\s+\d+$/i.test(s) && s !== "Primary User")
  );

  // Extract multi-word capitalized phrases (excluding sentence-start filler)
  const capPattern = /\b([A-Z][a-z0-9]{2,}(?:\s+[A-Z0-9][a-zA-Z0-9-]{1,}){0,2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = capPattern.exec(transcript)) !== null) {
    const phrase = m[1].trim();
    if (
      phrase.length >= 3 &&
      !/^(Primary User|Speaker|Today|Yesterday|Maybe|Actually|Because|However|Thanks|Hello|Morning|Evening)$/i.test(
        phrase
      )
    ) {
      nameSet.add(phrase);
    }
  }

  const dateMatches =
    transcript.match(
      /\b(\d{4}-\d{2}-\d{2}|monday|tuesday|wednesday|thursday|friday|saturday|sunday|last week|next week|kal|aaj|parso)\b/gi
    ) ?? [];

  return {
    keywords,
    candidateNames: Array.from(nameSet).slice(0, 14),
    hasQuestionMarkers:
      transcript.includes("?") ||
      /\b(unresolved|open question|need to check|verify|decide whether|not sure|still deciding)\b/i.test(
        transcript
      ),
    dateHints: Array.from(new Set(dateMatches.map((d) => d.toLowerCase()))),
  };
}

function cosineSim(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const d = Math.sqrt(na) * Math.sqrt(nb);
  return d === 0 ? 0 : dot / d;
}

/**
 * Retrieves ONLY bounded, highly relevant prior knowledge (memories, projects,
 * people, open questions, prior conversations) BEFORE extracting a new conversation.
 * Keeps LLM context clean and strictly avoids dumping the whole database.
 */
export function buildRetrievedContextPackage(options: {
  transcript: string;
  speakerIds?: string[];
  speakerNames?: string[];
  memories: Memory[];
  relationships: MemoryRelationship[];
  entities: ContextEntity[];
  conversations: ConversationRecord[];
  speakerProfiles?: SpeakerProfile[];
  queryEmbedding?: number[];
  maxMemories?: number;
}): RetrievedContextPackage {
  const {
    transcript,
    speakerIds = [],
    speakerNames = [],
    memories,
    relationships,
    entities,
    conversations,
    queryEmbedding,
    maxMemories = 14,
  } = options;

  const signals = extractQuerySignals(transcript, speakerNames);
  const queryTokenSet = new Set(signals.keywords);
  const candidateNameLower = signals.candidateNames.map((n) => n.toLowerCase());
  const nowMs = Date.now();

  // 1. Score existing ContextEntities (projects, people, decisions, questions, topics)
  const scoredEntities = entities
    .map((ent) => {
      const entTokens = new Set(
        tokenizeTextForContext(`${ent.name} ${ent.aliases.join(" ")} ${ent.summary}`)
      );
      let score = jaccardOverlap(queryTokenSet, entTokens) * 10;

      const nameLow = ent.name.toLowerCase();
      if (transcript.toLowerCase().includes(nameLow)) score += 6;
      if (candidateNameLower.some((c) => nameLow.includes(c) || c.includes(nameLow))) {
        score += 4;
      }
      if (ent.linkedSpeakerId && speakerIds.includes(ent.linkedSpeakerId)) {
        score += 7;
      }
      if (ent.type === "project" && ent.status === "active") score += 0.8;
      if (ent.type === "question" && ent.status === "open") score += 0.6;

      return { entity: ent, score };
    })
    .filter((s) => s.score >= 1.2 || (s.entity.linkedSpeakerId && speakerIds.includes(s.entity.linkedSpeakerId)))
    .sort((a, b) => b.score - a.score);

  const relevantEntities = scoredEntities.slice(0, 16).map((s) => s.entity);
  const boostedMemoryIds = new Set<string>();
  for (const ent of relevantEntities) {
    ent.relatedMemoryIds.forEach((id) => boostedMemoryIds.add(id));
  }

  // 2. Score Memories via keyword overlap, tag/project match, entity links, optional vector sim, and recency
  const activeMemories = memories.filter(
    (m) => !m.isArchived && m.confirmationStatus !== "rejected"
  );
  const memoryScoreMap = new Map<string, number>();

  for (const mem of activeMemories) {
    const memTokens = new Set(
      tokenizeTextForContext(
        `${mem.title} ${mem.project ?? ""} ${mem.subject ?? ""} ${mem.tags.join(" ")} ${mem.content}`
      )
    );
    let score = jaccardOverlap(queryTokenSet, memTokens) * 12;

    if (mem.project && transcript.toLowerCase().includes(mem.project.toLowerCase())) {
      score += 5;
    }
    if (mem.tags.some((t) => queryTokenSet.has(t.toLowerCase()))) {
      score += 3;
    }
    if (mem.speakerIds?.some((id) => speakerIds.includes(id))) {
      score += 3.5;
    }
    if (boostedMemoryIds.has(mem.id)) {
      score += 4;
    }
    if (
      queryEmbedding &&
      mem.embedding &&
      mem.embedding.length === queryEmbedding.length
    ) {
      const sim = cosineSim(queryEmbedding, mem.embedding);
      if (sim > 0.35) score += sim * 8;
    }

    // Mild recency preference (up to +1.2 for recent 14 days)
    const ageDays = Math.max(
      0,
      (nowMs - new Date(mem.updatedAt).getTime()) / (1000 * 3600 * 24)
    );
    if (ageDays < 14) {
      score += (1 - ageDays / 14) * 1.2;
    }

    if (score >= 1.1) {
      memoryScoreMap.set(mem.id, score);
    }
  }

  // 3. Expand 1-hop through existing accepted/suggested relationships
  const topSeedIds = Array.from(memoryScoreMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([id]) => id);

  for (const rel of relationships) {
    if (rel.status === "rejected") continue;
    if (topSeedIds.includes(rel.sourceMemoryId)) {
      const prev = memoryScoreMap.get(rel.targetMemoryId) ?? 0;
      memoryScoreMap.set(rel.targetMemoryId, prev + 2.1);
    } else if (topSeedIds.includes(rel.targetMemoryId)) {
      const prev = memoryScoreMap.get(rel.sourceMemoryId) ?? 0;
      memoryScoreMap.set(rel.sourceMemoryId, prev + 2.1);
    }
  }

  const memById = new Map(activeMemories.map((m) => [m.id, m]));
  const candidateMemories: RetrievedMemoryContextItem[] = Array.from(
    memoryScoreMap.entries()
  )
    .map(([id, score]): RetrievedMemoryContextItem | null => {
      const m = memById.get(id);
      if (!m) return null;
      return {
        id: m.id,
        title: m.title,
        room: m.room,
        category: m.category,
        project: m.project || m.subject,
        tags: m.tags.slice(0, 5),
        captureDate: m.captureDate,
        excerpt: m.content.slice(0, 180),
        relevanceScore: Number(score.toFixed(2)),
      };
    })
    .filter((x): x is RetrievedMemoryContextItem => x !== null)
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, maxMemories);

  // 4. Retrieve relevant prior conversations (same speaker or shared keywords)
  const relatedConversations = conversations
    .map((c) => {
      const convTokens = new Set(
        tokenizeTextForContext(`${c.title} ${c.summary} ${c.rawTranscript.slice(0, 500)}`)
      );
      let score = jaccardOverlap(queryTokenSet, convTokens) * 10;
      if (c.speakerIds.some((id) => speakerIds.includes(id))) score += 4;
      return { conv: c, score };
    })
    .filter((x) => x.score >= 2.0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ conv }) => ({
      id: conv.id,
      title: conv.title,
      capturedAt: conv.capturedAt.slice(0, 10),
      summary: conv.summary.slice(0, 180),
      speakers: Array.from(
        new Set(
          conv.segments
            .map((s) => s.speakerDisplayName || s.diarizationLabel)
            .filter(Boolean)
        )
      ),
    }));

  const filterEnt = (type: ContextEntityType) =>
    relevantEntities.filter((e) => e.type === type).slice(0, 6);

  const activeProjects = filterEnt("project");
  const knownPeople = filterEnt("person");
  const unresolvedQuestions = relevantEntities
    .filter((e) => e.type === "question" && e.status !== "resolved")
    .slice(0, 5);
  const recentDecisions = filterEnt("decision");

  const promptLines: string[] = [];
  if (activeProjects.length > 0) {
    promptLines.push(
      `Active Related Projects:\n${activeProjects
        .map((p) => `- ${p.name} [${p.status || "active"}]: ${p.summary.slice(0, 150)}`)
        .join("\n")}`
    );
  }
  if (knownPeople.length > 0) {
    promptLines.push(
      `Relevant People:\n${knownPeople
        .map((p) => `- ${p.name}: ${p.summary.slice(0, 120)}`)
        .join("\n")}`
    );
  }
  if (recentDecisions.length > 0) {
    promptLines.push(
      `Prior Decisions (preserve contradictions/updates, do not overwrite silently):\n${recentDecisions
        .map((d) => `- ${d.name} (${d.lastUpdatedAt.slice(0, 10)}): ${d.summary.slice(0, 140)}`)
        .join("\n")}`
    );
  }
  if (unresolvedQuestions.length > 0) {
    promptLines.push(
      `Open Questions:\n${unresolvedQuestions
        .map((q) => `- ${q.name}: ${q.summary.slice(0, 120)}`)
        .join("\n")}`
    );
  }
  if (relatedConversations.length > 0) {
    promptLines.push(
      `Recent Related Conversations:\n${relatedConversations
        .map((c) => `- ${c.capturedAt} "${c.title}" (${c.speakers.join(", ") || "solo"}): ${c.summary}`)
        .join("\n")}`
    );
  }
  if (candidateMemories.length > 0) {
    promptLines.push(
      `Most Relevant Existing Memories (check for updates, contradictions, follow-ups, duplicates):\n${candidateMemories
        .map(
          (m) =>
            `- [${m.id}] (${m.room}, ${m.captureDate}${m.project ? `, project: ${m.project}` : ""}): ${m.title} — ${m.excerpt}`
        )
        .join("\n")}`
    );
  }

  return {
    extractedKeywords: signals.keywords.slice(0, 12),
    candidateMemories,
    relevantEntities,
    activeProjects,
    knownPeople,
    unresolvedQuestions,
    recentDecisions,
    relatedConversations,
    compactPromptContext: promptLines.join("\n\n").slice(0, 3200),
  };
}
