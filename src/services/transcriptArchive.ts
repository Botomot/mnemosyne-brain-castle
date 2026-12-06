import {
  getActiveOwnerProfile,
  getAllDailyTranscripts,
  saveDailyTranscriptEntriesBatch,
  saveTranscriptWriteQueueItem,
} from "../db/indexedDb";
import {
  ConversationRecord,
  DailyTranscriptEntry,
  TranscriptWriteQueueItem,
} from "../types/brainCastle";

const DAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatHourSlotPart(hour24: number): string {
  const h = ((hour24 % 24) + 24) % 24;
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad2(h12)}-00 ${period}`;
}

export function getLocalFolderMetadata(isoOrMs: string | number): {
  localDate: string;
  dateFolderName: string;
  hourFolderName: string;
  hourKey: string;
  timezone: string;
  relativePath: string;
} {
  const d =
    typeof isoOrMs === "number" ? new Date(isoOrMs) : new Date(isoOrMs);
  const validDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const yyyy = validDate.getFullYear();
  const mm = pad2(validDate.getMonth() + 1);
  const dd = pad2(validDate.getDate());
  const localDate = `${yyyy}-${mm}-${dd}`;
  const dayName = DAY_NAMES[validDate.getDay()] ?? "Day";
  const dateFolderName = `${localDate} ${dayName}`;
  const hour24 = validDate.getHours();
  const nextHour24 = (hour24 + 1) % 24;
  const hourFolderName = `${formatHourSlotPart(hour24)} - ${formatHourSlotPart(
    nextHour24
  )}`;
  const hourKey = `${localDate}::${hourFolderName}`;
  const timezone =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone || "local"
      : "local";
  const relativePath = `Brain Castle/Daily Transcripts/${dateFolderName}/${hourFolderName}/transcript.txt`;

  return {
    localDate,
    dateFolderName,
    hourFolderName,
    hourKey,
    timezone,
    relativePath,
  };
}

/**
 * Returns the exact epoch milliseconds of the next local top-of-hour boundary
 * strictly after `epochMs`. Properly follows local calendar date & timezone rules
 * (including midnight and DST rollovers).
 */
export function nextLocalHourBoundaryMs(epochMs: number): number {
  const d = new Date(epochMs);
  const next = new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate(),
    d.getHours() + 1,
    0,
    0,
    0
  );
  return next.getTime();
}

export interface SplitTranscriptSegmentInput {
  baseId: string;
  ownerId: string;
  sessionId: string;
  sessionTitle: string;
  startMs: number;
  endMs: number;
  text: string;
  speakerId?: string;
  speakerLabel: string;
  language?: string;
  confidence?: number;
  isUncertain?: boolean;
  status?: DailyTranscriptEntry["status"];
}

/**
 * Splits a transcript segment across any local hourly (or midnight) boundaries
 * based strictly on its actual recording timestamps [startMs, endMs].
 * Splits at clean word boundaries so no words are duplicated or lost.
 */
export function splitSegmentAcrossHourlyBoundaries(
  input: SplitTranscriptSegmentInput
): DailyTranscriptEntry[] {
  const cleanText = input.text.trim();
  if (!cleanText) return [];

  const safeStartMs = Number.isFinite(input.startMs) ? input.startMs : Date.now();
  const safeEndMs = Math.max(
    safeStartMs + 50,
    Number.isFinite(input.endMs) ? input.endMs : safeStartMs + 50
  );

  // Compute all hour slices [sliceStart, sliceEnd] covered by [safeStartMs, safeEndMs]
  const slices: Array<{ startMs: number; endMs: number }> = [];
  let cursor = safeStartMs;
  let guard = 0;
  while (cursor < safeEndMs && guard < 48) {
    guard += 1;
    const boundary = nextLocalHourBoundaryMs(cursor);
    if (safeEndMs <= boundary) {
      slices.push({ startMs: cursor, endMs: safeEndMs });
      break;
    }
    slices.push({ startMs: cursor, endMs: Math.max(cursor + 1, boundary - 1) });
    cursor = boundary;
  }

  if (slices.length === 0) {
    slices.push({ startMs: safeStartMs, endMs: safeEndMs });
  }

  const now = new Date().toISOString();
  const words = cleanText.split(/\s+/).filter(Boolean);
  const totalDuration = Math.max(1, safeEndMs - safeStartMs);

  const entries: DailyTranscriptEntry[] = [];
  let wordCursor = 0;

  for (let i = 0; i < slices.length; i++) {
    const slice = slices[i];
    let sliceText = "";

    if (slices.length === 1) {
      sliceText = cleanText;
    } else if (i === slices.length - 1) {
      sliceText = words.slice(wordCursor).join(" ");
    } else {
      const sliceDuration = Math.max(1, slice.endMs - slice.startMs + 1);
      const targetWordCount = Math.max(
        1,
        Math.round((sliceDuration / totalDuration) * words.length)
      );
      const remainingSlices = slices.length - 1 - i;
      const maxAllowableEnd = Math.max(
        wordCursor,
        words.length - remainingSlices
      );
      const nextWordCursor = Math.min(maxAllowableEnd, wordCursor + targetWordCount);
      sliceText = words.slice(wordCursor, nextWordCursor).join(" ");
      wordCursor = nextWordCursor;
    }

    if (!sliceText.trim()) continue;

    const meta = getLocalFolderMetadata(slice.startMs);
    const id = slices.length === 1 ? input.baseId : `${input.baseId}_p${i}`;

    entries.push({
      id,
      segmentId: id,
      ownerId: input.ownerId,
      sessionId: input.sessionId,
      sessionTitle: input.sessionTitle,
      localDate: meta.localDate,
      dateFolderName: meta.dateFolderName,
      hourFolderName: meta.hourFolderName,
      timezone: meta.timezone,
      startedAtIso: new Date(slice.startMs).toISOString(),
      endedAtIso: new Date(slice.endMs).toISOString(),
      speakerId: input.speakerId,
      speakerLabel: input.speakerLabel,
      text: sliceText.trim(),
      language: input.language,
      confidence: input.confidence,
      isUncertain: input.isUncertain,
      status: input.status ?? "complete",
      archiveStatus: "pending_file_write",
      archiveFilePath: meta.relativePath,
      createdAt: now,
      updatedAt: now,
    });
  }

  return entries;
}

export async function enqueueEntriesForHourlyWrite(
  entries: DailyTranscriptEntry[],
  explicitOwnerId?: string
): Promise<TranscriptWriteQueueItem[]> {
  if (entries.length === 0) return [];
  const grouped = new Map<string, DailyTranscriptEntry[]>();
  for (const e of entries) {
    const key = `${e.ownerId}::${e.localDate}::${e.hourFolderName}`;
    const list = grouped.get(key) ?? [];
    list.push(e);
    grouped.set(key, list);
  }

  const now = new Date().toISOString();
  const savedItems: TranscriptWriteQueueItem[] = [];
  for (const [id, list] of grouped.entries()) {
    const first = list[0];
    const targetRelativePath =
      first.archiveFilePath ||
      `Brain Castle/Daily Transcripts/${first.dateFolderName}/${first.hourFolderName}/transcript.txt`;
    const item = await saveTranscriptWriteQueueItem(
      {
        id,
        ownerId: explicitOwnerId || first.ownerId,
        localDate: first.localDate,
        dateFolderName: first.dateFolderName,
        hourFolderName: first.hourFolderName,
        targetRelativePath,
        segmentIds: list.map((e) => e.id),
        attempts: 0,
        status: "pending",
        createdAt: now,
        updatedAt: now,
      },
      explicitOwnerId || first.ownerId
    );
    savedItems.push(item);
  }
  return savedItems;
}

export async function archiveConversationToDailyTranscripts(
  conv: ConversationRecord,
  explicitOwnerId?: string
): Promise<DailyTranscriptEntry[]> {
  const activeOwner = await getActiveOwnerProfile();
  const ownerId = explicitOwnerId || conv.ownerId || activeOwner?.id || "";
  if (activeOwner && activeOwner.storageConfig.localArchiveEnabled === false) {
    return [];
  }

  const baseMs = new Date(conv.capturedAt).getTime();
  const safeBaseMs = Number.isNaN(baseMs) ? Date.now() : baseMs;

  // Check if live incremental segments already exist for this session so we upgrade/preserve cleanly without duplicating
  const existingForOwner = await getAllDailyTranscripts(ownerId || undefined);
  const existingIncremental = existingForOwner.filter(
    (e) => e.sessionId === conv.sessionId && e.id.startsWith(`tr_live_${conv.sessionId}_`)
  );

  const entries: DailyTranscriptEntry[] = [];
  if (existingIncremental.length > 0 && conv.segments.length > 0) {
    // Enrich existing live incremental entries with finalized speaker identity & confidence
    for (const inc of existingIncremental) {
      const incStartMs = new Date(inc.startedAtIso).getTime();
      const incEndMs = new Date(inc.endedAtIso).getTime();
      const incMidSec = Math.max(0, (incStartMs + incEndMs) / 2 - safeBaseMs) / 1000;
      const matchedSeg =
        conv.segments.find(
          (s) => incMidSec >= s.startSec && incMidSec <= s.endSec + 0.5
        ) || conv.segments[0];
      const speakerLabel =
        matchedSeg?.speakerDisplayName ||
        (matchedSeg?.matchStatus === "confirmed_primary"
          ? activeOwner?.displayName || "Primary User"
          : inc.speakerLabel);
      entries.push({
        ...inc,
        speakerId: matchedSeg?.speakerId ?? inc.speakerId,
        speakerLabel,
        language: conv.detectedLanguage || inc.language,
        confidence: matchedSeg?.confidence ?? inc.confidence,
        isUncertain:
          matchedSeg?.matchStatus === "uncertain_overlapping" ||
          matchedSeg?.matchStatus === "probable_match",
        status: "complete",
        archiveStatus: "pending_file_write",
        updatedAt: new Date().toISOString(),
      });
    }
  } else if (conv.segments.length > 0 && existingIncremental.length === 0) {
    for (let i = 0; i < conv.segments.length; i++) {
      const seg = conv.segments[i];
      const text = seg.text.trim();
      if (!text) continue;
      const startMs = safeBaseMs + seg.startSec * 1000;
      const endMs = Math.max(startMs + 500, safeBaseMs + seg.endSec * 1000);
      const speakerLabel =
        seg.speakerDisplayName ||
        (seg.matchStatus === "confirmed_primary"
          ? activeOwner?.displayName || "Primary User"
          : seg.diarizationLabel || "Unidentified Speaker");

      const split = splitSegmentAcrossHourlyBoundaries({
        baseId: `tr_${conv.sessionId}_${i + 1}`,
        ownerId,
        sessionId: conv.sessionId,
        sessionTitle: conv.title,
        startMs,
        endMs,
        text,
        speakerId: seg.speakerId,
        speakerLabel,
        language: conv.detectedLanguage,
        confidence: seg.confidence,
        isUncertain:
          seg.matchStatus === "uncertain_overlapping" ||
          seg.matchStatus === "probable_match",
        status: "complete",
      });
      entries.push(...split);
    }
  } else if (existingIncremental.length === 0 && conv.rawTranscript.trim()) {
    const split = splitSegmentAcrossHourlyBoundaries({
      baseId: `tr_${conv.sessionId}_1`,
      ownerId,
      sessionId: conv.sessionId,
      sessionTitle: conv.title,
      startMs: safeBaseMs,
      endMs: safeBaseMs + Math.max(1000, conv.durationMs),
      text: conv.rawTranscript.trim(),
      speakerLabel: activeOwner?.displayName || "Speaker",
      language: conv.detectedLanguage,
      status: "complete",
    });
    entries.push(...split);
  }

  if (entries.length === 0) return existingIncremental;
  const saved = await saveDailyTranscriptEntriesBatch(entries, ownerId);
  await enqueueEntriesForHourlyWrite(saved, ownerId);
  return saved;
}

export function renderDailyTranscriptTxt(
  entries: DailyTranscriptEntry[],
  header?: {
    ownerDisplayName?: string;
    dateFolderName?: string;
    hourFolderName?: string;
  }
): string {
  // Deterministic deduplication by stable segmentId/id and chronological ordering
  const dedupedMap = new Map<string, DailyTranscriptEntry>();
  for (const entry of entries) {
    const key = entry.segmentId || entry.id;
    dedupedMap.set(key, entry);
  }
  const ordered = Array.from(dedupedMap.values()).sort((a, b) =>
    a.startedAtIso.localeCompare(b.startedAtIso)
  );

  const first = ordered[0];
  const dateLabel = header?.dateFolderName || first?.dateFolderName || "All Dates";
  const hourLabel = header?.hourFolderName || first?.hourFolderName || "<hour>";

  const lines: string[] = [
    "================================================================",
    `BRAIN CASTLE DAILY TRANSCRIPT ARCHIVE${
      header?.ownerDisplayName ? ` — ${header.ownerDisplayName}` : ""
    }`,
    `Date Folder: ${dateLabel}`,
    header?.hourFolderName || first?.hourFolderName
      ? `Hour Slot: ${hourLabel}`
      : "",
    `Path: Brain Castle/Daily Transcripts/${dateLabel}/${hourLabel}/transcript.txt`,
    first?.timezone ? `Timezone: ${first.timezone}` : "",
    "================================================================",
    "",
  ].filter((x) => x !== "");

  let currentHour = "";
  let currentSession = "";
  for (const entry of ordered) {
    if (entry.hourFolderName !== currentHour) {
      currentHour = entry.hourFolderName;
      lines.push(`--- ${entry.dateFolderName} / ${currentHour} ---`);
    }
    if (entry.sessionId !== currentSession) {
      currentSession = entry.sessionId;
      lines.push(`[Session: ${entry.sessionTitle}]`);
    }
    const t = new Date(entry.startedAtIso).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    const metaTags: string[] = [];
    if (entry.language && entry.language !== "auto") metaTags.push(entry.language);
    if (typeof entry.confidence === "number") {
      metaTags.push(`${Math.round(entry.confidence * 100)}%`);
    }
    if (entry.isUncertain) metaTags.push("needs review");
    const tagStr = metaTags.length > 0 ? ` [${metaTags.join(" · ")}]` : "";
    lines.push(`[${t}] ${entry.speakerLabel}${tagStr}: ${entry.text}`);
  }

  return lines.join("\n") + "\n";
}

export async function getOwnerDailyTranscriptFolders(explicitOwnerId?: string): Promise<
  Array<{
    localDate: string;
    dateFolderName: string;
    hourFolders: Array<{
      hourFolderName: string;
      entries: DailyTranscriptEntry[];
    }>;
  }>
> {
  const all = await getAllDailyTranscripts(explicitOwnerId);
  const byDate = new Map<
    string,
    {
      localDate: string;
      dateFolderName: string;
      byHour: Map<string, DailyTranscriptEntry[]>;
    }
  >();

  for (const entry of all) {
    let dateBucket = byDate.get(entry.localDate);
    if (!dateBucket) {
      dateBucket = {
        localDate: entry.localDate,
        dateFolderName: entry.dateFolderName,
        byHour: new Map(),
      };
      byDate.set(entry.localDate, dateBucket);
    }
    const list = dateBucket.byHour.get(entry.hourFolderName) ?? [];
    list.push(entry);
    dateBucket.byHour.set(entry.hourFolderName, list);
  }

  return Array.from(byDate.values())
    .sort((a, b) => b.localDate.localeCompare(a.localDate))
    .map((d) => ({
      localDate: d.localDate,
      dateFolderName: d.dateFolderName,
      hourFolders: Array.from(d.byHour.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([hourFolderName, entries]) => ({
          hourFolderName,
          entries,
        })),
    }));
}
