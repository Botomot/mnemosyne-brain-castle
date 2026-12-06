import { AudioChunk, AudioSession } from "../types/brainCastle";

export type AudioContainerFormat =
  | "webm"
  | "ogg"
  | "wav"
  | "mp4"
  | "mp3"
  | "flac"
  | "unknown";

export type AudioDecodeStatus =
  | "ok"
  | "not_attempted"
  | "failed"
  | "silent"
  | "empty_container";

export interface AudioInspectionReport {
  recordingId: string;
  timestamp: string;
  chunkCount: number;
  chunkSizes: number[];
  totalBytes: number;
  blobExists: boolean;
  mimeType: string;
  normalizedMime: string;
  detectedContainer: AudioContainerFormat;
  headerHexPrefix: string;
  recordingDurationMs: number;
  decodedDurationSec?: number;
  sampleRate?: number;
  channelCount?: number;
  rmsLevel?: number;
  peakLevel?: number;
  decodeStatus: AudioDecodeStatus;
  decodeError?: string;
  finalized: boolean;
  idbSaveVerified: boolean;
  retrievedBlobSize: number;
  geminiPayloadBytes?: number;
  geminiStatus?: number;
  geminiError?: string;
  isValidForProcessing: boolean;
  validationFailureReason?: string;
}

export interface PreparedTranscriptionSegment {
  index: number;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  sourceMethod: "normalized_wav_pcm" | "reassembled_container";
}

const DIAGNOSTICS_STORAGE_KEY = "brain_castle_audio_diagnostics_v1";
const MAX_DIAGNOSTIC_ENTRIES = 40;

const inMemoryDiagnostics = new Map<string, AudioInspectionReport>();

function readPersistedDiagnostics(): AudioInspectionReport[] {
  if (typeof localStorage === "undefined") {
    return Array.from(inMemoryDiagnostics.values());
  }
  try {
    const raw = localStorage.getItem(DIAGNOSTICS_STORAGE_KEY);
    if (!raw) return Array.from(inMemoryDiagnostics.values());
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed;
  } catch {
    return Array.from(inMemoryDiagnostics.values());
  }
}

function writePersistedDiagnostics(entries: AudioInspectionReport[]): void {
  const trimmed = entries.slice(-MAX_DIAGNOSTIC_ENTRIES);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DIAGNOSTICS_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors for diagnostic logs
  }
}

export function recordAudioDiagnostic(
  report: AudioInspectionReport
): AudioInspectionReport {
  inMemoryDiagnostics.set(report.recordingId, report);
  const existing = readPersistedDiagnostics().filter(
    (e) => e.recordingId !== report.recordingId
  );
  existing.push(report);
  writePersistedDiagnostics(existing);
  return report;
}

export function updateAudioDiagnostic(
  recordingId: string,
  patch: Partial<AudioInspectionReport>
): AudioInspectionReport | null {
  const existingList = readPersistedDiagnostics();
  const prev =
    inMemoryDiagnostics.get(recordingId) ??
    existingList.find((e) => e.recordingId === recordingId);
  if (!prev) return null;
  const updated: AudioInspectionReport = {
    ...prev,
    ...patch,
    timestamp: new Date().toISOString(),
  };
  return recordAudioDiagnostic(updated);
}

export function getAudioDiagnosticForSession(
  recordingId: string
): AudioInspectionReport | null {
  const mem = inMemoryDiagnostics.get(recordingId);
  if (mem) return mem;
  const list = readPersistedDiagnostics();
  return list.find((e) => e.recordingId === recordingId) ?? null;
}

export function getRecentAudioDiagnostics(): AudioInspectionReport[] {
  const list = readPersistedDiagnostics();
  for (const [k, v] of inMemoryDiagnostics.entries()) {
    if (!list.some((e) => e.recordingId === k)) {
      list.push(v);
    }
  }
  return list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
}

export function toHexPrefix(bytes: Uint8Array, count = 16): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, count));
  return Array.from(slice)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join(" ");
}

export function detectAudioContainerFromBytes(
  bytes: Uint8Array
): AudioContainerFormat {
  if (bytes.byteLength < 4) return "unknown";

  // EBML / WebM / Matroska: 1A 45 DF A3
  if (
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3
  ) {
    return "webm";
  }

  // RIFF .... WAVE
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45
  ) {
    return "wav";
  }

  // OggS
  if (
    bytes[0] === 0x4f &&
    bytes[1] === 0x67 &&
    bytes[2] === 0x67 &&
    bytes[3] === 0x53
  ) {
    return "ogg";
  }

  // fLaC
  if (
    bytes[0] === 0x66 &&
    bytes[1] === 0x4c &&
    bytes[2] === 0x61 &&
    bytes[3] === 0x43
  ) {
    return "flac";
  }

  // ISO BMFF / MP4 / M4A: "ftyp" at offset 4
  if (
    bytes.byteLength >= 12 &&
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    return "mp4";
  }

  // ID3 tag or raw MPEG ADTS/MP3 frame sync
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) ||
    (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)
  ) {
    return "mp3";
  }

  return "unknown";
}

export function normalizeAudioMimeType(
  rawMime: string | undefined,
  detectedContainer: AudioContainerFormat
): string {
  const containerDefaults: Record<AudioContainerFormat, string | null> = {
    wav: "audio/wav",
    webm: "audio/webm",
    ogg: "audio/ogg",
    mp4: "audio/mp4",
    mp3: "audio/mpeg",
    flac: "audio/flac",
    unknown: null,
  };
  const fromMagic = containerDefaults[detectedContainer];
  if (fromMagic) return fromMagic;

  const base = (rawMime ?? "").split(";")[0]?.trim().toLowerCase();
  if (!base) return "audio/webm";
  if (base === "video/webm") return "audio/webm";
  if (base === "audio/x-m4a" || base === "audio/m4a") return "audio/mp4";
  if (base === "audio/x-wav" || base === "audio/wave") return "audio/wav";
  if (base === "audio/mp3") return "audio/mpeg";
  return base;
}

function hasByteSequence(
  haystack: Uint8Array,
  pattern: number[]
): boolean {
  if (haystack.length < pattern.length) return false;
  outer: for (let i = 0; i <= haystack.length - pattern.length; i++) {
    for (let j = 0; j < pattern.length; j++) {
      if (haystack[i + j] !== pattern[j]) continue outer;
    }
    return true;
  }
  return false;
}

/**
 * Checks whether a container payload contains actual media frames/data rather
 * than a truncated or header-only stub (a common immediate-stop failure mode).
 */
export function isEmptyOrHeaderOnlyContainer(
  bytes: Uint8Array,
  container: AudioContainerFormat
): { empty: boolean; reason?: string } {
  if (bytes.byteLength === 0) {
    return { empty: true, reason: "Audio payload is 0 bytes." };
  }

  if (container === "wav") {
    if (bytes.byteLength <= 44) {
      return {
        empty: true,
        reason: `WAV container has only ${bytes.byteLength} bytes (header-only, 0 PCM audio samples).`,
      };
    }
    // Verify 'data' subchunk has non-trivial sample bytes
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 12;
    let dataBytes = 0;
    while (offset + 8 <= bytes.byteLength) {
      const id = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
      );
      const sz = view.getUint32(offset + 4, true);
      if (id === "data") {
        dataBytes = Math.min(sz, bytes.byteLength - (offset + 8));
        break;
      }
      offset += 8 + sz + (sz % 2);
    }
    if (dataBytes < 160) {
      return {
        empty: true,
        reason: `WAV data chunk contains insufficient audio samples (${dataBytes} bytes).`,
      };
    }
    return { empty: false };
  }

  if (container === "webm") {
    const hasCluster = hasByteSequence(bytes, [0x1f, 0x43, 0xb6, 0x75]);
    if (!hasCluster && bytes.byteLength < 1024) {
      return {
        empty: true,
        reason: `WebM container (${bytes.byteLength} bytes) contains only EBML header with no Cluster audio frames.`,
      };
    }
    if (bytes.byteLength < 180) {
      return {
        empty: true,
        reason: `WebM recording is too short/empty (${bytes.byteLength} bytes).`,
      };
    }
    return { empty: false };
  }

  if (bytes.byteLength < 128) {
    return {
      empty: true,
      reason: `Audio container is too small (${bytes.byteLength} bytes) to contain valid speech frames.`,
    };
  }

  return { empty: false };
}

/**
 * Reassembles ordered MediaRecorder chunks into a single coherent container Blob.
 * MediaRecorder only writes the EBML/container header into chunk[0]; chunks[1..N]
 * are raw Cluster slices that fail if decoded or uploaded individually.
 */
export async function reassembleSessionChunks(chunks: AudioChunk[]): Promise<{
  sortedChunks: AudioChunk[];
  combinedBlob: Blob;
  combinedBytes: Uint8Array;
  primaryMime: string;
  detectedContainer: AudioContainerFormat;
  headerlessSliceCount: number;
}> {
  const sortedChunks = [...chunks].sort((a, b) => a.index - b.index);
  if (sortedChunks.length === 0) {
    return {
      sortedChunks: [],
      combinedBlob: new Blob([], { type: "audio/webm" }),
      combinedBytes: new Uint8Array(0),
      primaryMime: "audio/webm",
      detectedContainer: "unknown",
      headerlessSliceCount: 0,
    };
  }

  let headerlessSliceCount = 0;
  for (let i = 0; i < sortedChunks.length; i++) {
    const chunkBlob = sortedChunks[i]?.blob;
    if (!chunkBlob || chunkBlob.size === 0) continue;
    const head = new Uint8Array(await chunkBlob.slice(0, 16).arrayBuffer());
    const fmt = detectAudioContainerFromBytes(head);
    if (i > 0 && fmt === "unknown") {
      headerlessSliceCount += 1;
    }
  }

  const rawPrimaryMime =
    sortedChunks[0]?.mimeType || sortedChunks[0]?.blob?.type || "audio/webm";
  const rawCombined = new Blob(
    sortedChunks.map((c) => c.blob),
    { type: rawPrimaryMime }
  );
  const combinedBytes = new Uint8Array(await rawCombined.arrayBuffer());
  const detectedContainer = detectAudioContainerFromBytes(combinedBytes);
  const primaryMime = normalizeAudioMimeType(rawPrimaryMime, detectedContainer);
  const combinedBlob =
    rawCombined.type === primaryMime
      ? rawCombined
      : new Blob([combinedBytes], { type: primaryMime });

  return {
    sortedChunks,
    combinedBlob,
    combinedBytes,
    primaryMime,
    detectedContainer,
    headerlessSliceCount,
  };
}

export function encodeFloat32PcmToWavBuffer(
  pcm: Float32Array,
  sampleRate = 16000
): ArrayBuffer {
  const numSamples = pcm.length;
  const byteLength = 44 + numSamples * 2;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM subchunk size
  view.setUint16(20, 1, true); // PCM format = 1
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byteRate
  view.setUint16(32, 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  writeStr(36, "data");
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, pcm[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

export function splitPcmIntoWavSegments(
  pcm: Float32Array,
  sampleRate = 16000,
  maxSegmentSec = 180
): PreparedTranscriptionSegment[] {
  const maxSamplesPerSegment = Math.max(
    sampleRate,
    Math.floor(maxSegmentSec * sampleRate)
  );
  const segments: PreparedTranscriptionSegment[] = [];
  let cursor = 0;
  let segIdx = 0;

  while (cursor < pcm.length) {
    const end = Math.min(pcm.length, cursor + maxSamplesPerSegment);
    const slice = pcm.subarray(cursor, end);
    const wavBuf = encodeFloat32PcmToWavBuffer(slice, sampleRate);
    const blob = new Blob([wavBuf], { type: "audio/wav" });
    segments.push({
      index: segIdx++,
      blob,
      mimeType: "audio/wav",
      sizeBytes: blob.size,
      durationSec: Number((slice.length / sampleRate).toFixed(2)),
      sourceMethod: "normalized_wav_pcm",
    });
    cursor = end;
  }

  return segments;
}

function parseWavSimpleMeta(bytes: Uint8Array): {
  sampleRate: number;
  channels: number;
  durationSec: number;
  pcm16k?: Float32Array;
  rms: number;
  peak: number;
} | null {
  if (bytes.byteLength < 44) return null;
  if (detectAudioContainerFromBytes(bytes) !== "wav") return null;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let audioFormat = 1;
  let channels = 1;
  let sampleRate = 16000;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === "fmt " && offset + 24 <= bytes.byteLength) {
      audioFormat = view.getUint16(offset + 8, true);
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, bytes.byteLength - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (
    dataOffset < 0 ||
    audioFormat !== 1 ||
    bitsPerSample !== 16 ||
    channels < 1 ||
    sampleRate < 4000 ||
    dataSize < 2
  ) {
    return null;
  }

  const bytesPerFrame = channels * 2;
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  const mono = new Float32Array(frameCount);
  let sumSq = 0;
  let peak = 0;
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < channels; ch++) {
      sum += view.getInt16(dataOffset + i * bytesPerFrame + ch * 2, true) / 32768;
    }
    const sample = sum / channels;
    mono[i] = sample;
    sumSq += sample * sample;
    const abs = Math.abs(sample);
    if (abs > peak) peak = abs;
  }

  let pcm16k = mono;
  if (sampleRate !== 16000 && mono.length > 1) {
    const outLen = Math.max(1, Math.round((mono.length * 16000) / sampleRate));
    const resampled = new Float32Array(outLen);
    const ratio = (mono.length - 1) / Math.max(1, outLen - 1);
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const lo = Math.floor(pos);
      const hi = Math.min(mono.length - 1, lo + 1);
      const frac = pos - lo;
      resampled[i] = mono[lo] * (1 - frac) + mono[hi] * frac;
    }
    pcm16k = resampled;
  }

  return {
    sampleRate,
    channels,
    durationSec: frameCount / sampleRate,
    pcm16k,
    rms: frameCount > 0 ? Math.sqrt(sumSq / frameCount) : 0,
    peak,
  };
}

async function probeHtmlAudioMetadata(blob: Blob): Promise<{
  playable: boolean;
  durationSec?: number;
  error?: string;
}> {
  if (
    typeof document === "undefined" ||
    typeof URL === "undefined" ||
    typeof URL.createObjectURL !== "function"
  ) {
    return { playable: false };
  }

  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = document.createElement("audio");
    let settled = false;
    const finish = (res: {
      playable: boolean;
      durationSec?: number;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(res);
    };

    const timer = window.setTimeout(
      () => finish({ playable: false, error: "Audio metadata probe timed out." }),
      1500
    );

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const dur = Number.isFinite(audio.duration) ? audio.duration : undefined;
      finish({ playable: true, durationSec: dur });
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      finish({
        playable: false,
        error: "Browser audio element rejected media container.",
      });
    };
    audio.src = url;
  });
}

async function decodeWithBrowserAudioContext(bytes: Uint8Array): Promise<{
  pcm16k: Float32Array;
  durationSec: number;
  sampleRate: number;
  channelCount: number;
  rms: number;
  peak: number;
} | null> {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  const ctx = new AudioCtx();
  try {
    const copy = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    ) as ArrayBuffer;
    const decoded = await ctx.decodeAudioData(copy);
    const targetSampleRate = 16000;
    const totalSamples = Math.max(
      1,
      Math.ceil(decoded.duration * targetSampleRate)
    );
    const offlineCtx = new OfflineAudioContext(1, totalSamples, targetSampleRate);
    const src = offlineCtx.createBufferSource();
    src.buffer = decoded;
    src.connect(offlineCtx.destination);
    src.start(0);
    const rendered = await offlineCtx.startRendering();
    const pcm16k = rendered.getChannelData(0);

    let sumSq = 0;
    let peak = 0;
    for (let i = 0; i < pcm16k.length; i++) {
      const s = pcm16k[i];
      sumSq += s * s;
      const abs = Math.abs(s);
      if (abs > peak) peak = abs;
    }

    return {
      pcm16k: new Float32Array(pcm16k),
      durationSec: Number(decoded.duration.toFixed(3)),
      sampleRate: decoded.sampleRate,
      channelCount: decoded.numberOfChannels,
      rms: pcm16k.length > 0 ? Math.sqrt(sumSq / pcm16k.length) : 0,
      peak,
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/**
 * Decodes WAV or browser-supported container bytes (WebM/Ogg/MP4/MP3) into
 * 16kHz mono Float32 PCM along with duration and RMS energy.
 */
export async function decodeContainerBytesTo16kPcm(bytes: Uint8Array): Promise<{
  pcm16k: Float32Array;
  durationSec: number;
  sampleRate: number;
  channelCount: number;
  rms: number;
  peak: number;
} | null> {
  if (bytes.byteLength < 44) return null;
  const wavMeta = parseWavSimpleMeta(bytes);
  if (wavMeta && wavMeta.pcm16k) {
    return {
      pcm16k: wavMeta.pcm16k,
      durationSec: wavMeta.durationSec,
      sampleRate: wavMeta.sampleRate,
      channelCount: wavMeta.channels,
      rms: wavMeta.rms,
      peak: wavMeta.peak,
    };
  }
  return decodeWithBrowserAudioContext(bytes);
}

/**
 * Cleanly appends a newly transcribed speech delta onto an accumulated live
 * transcript while collapsing minor word overlaps at slice boundaries.
 */
export function mergeTranscriptWithOverlap(
  existing: string,
  addition: string
): string {
  const cleanAdd = addition.trim();
  if (!cleanAdd) return existing.trim();
  const cleanPrev = existing.trim();
  if (!cleanPrev) return cleanAdd;

  const prevWords = cleanPrev.split(/\s+/);
  const addWords = cleanAdd.split(/\s+/);
  const maxOverlap = Math.min(6, prevWords.length, addWords.length);

  let overlapCount = 0;
  for (let k = maxOverlap; k >= 1; k--) {
    const tail = prevWords
      .slice(-k)
      .map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""))
      .join(" ");
    const head = addWords
      .slice(0, k)
      .map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""))
      .join(" ");
    if (tail && tail === head) {
      overlapCount = k;
      break;
    }
  }

  const remaining = addWords.slice(overlapCount).join(" ").trim();
  return remaining ? `${cleanPrev} ${remaining}`.trim() : cleanPrev;
}

export async function inspectAndValidateSessionAudio(options: {
  sessionId: string;
  session?: Pick<AudioSession, "durationMs" | "status" | "totalBytes">;
  chunks: AudioChunk[];
  idbSaveVerified?: boolean;
  finalized?: boolean;
  decodeAudio?: boolean;
}): Promise<{
  report: AudioInspectionReport;
  combinedBlob: Blob;
  combinedBytes: Uint8Array;
  pcm16k?: Float32Array;
}> {
  const {
    sessionId,
    session,
    chunks,
    idbSaveVerified = true,
    finalized = session ? session.status !== "recording" : true,
    decodeAudio = true,
  } = options;

  const {
    sortedChunks,
    combinedBlob,
    combinedBytes,
    primaryMime,
    detectedContainer,
  } = await reassembleSessionChunks(chunks);

  const chunkSizes = sortedChunks.map((c) => c.blob?.size ?? c.sizeBytes ?? 0);
  const blobExists =
    sortedChunks.length > 0 &&
    sortedChunks.every((c) => Boolean(c.blob) && c.blob instanceof Blob) &&
    combinedBytes.byteLength > 0;

  const baseReport: AudioInspectionReport = {
    recordingId: sessionId,
    timestamp: new Date().toISOString(),
    chunkCount: sortedChunks.length,
    chunkSizes,
    totalBytes: combinedBytes.byteLength,
    blobExists,
    mimeType: sortedChunks[0]?.mimeType || primaryMime,
    normalizedMime: primaryMime,
    detectedContainer,
    headerHexPrefix: toHexPrefix(combinedBytes, 16),
    recordingDurationMs: session?.durationMs ?? 0,
    decodeStatus: "not_attempted",
    finalized,
    idbSaveVerified,
    retrievedBlobSize: combinedBytes.byteLength,
    isValidForProcessing: false,
  };

  if (!blobExists || combinedBytes.byteLength === 0) {
    const report = recordAudioDiagnostic({
      ...baseReport,
      decodeStatus: "empty_container",
      validationFailureReason:
        "No valid audio bytes found in IndexedDB for this session.",
    });
    return { report, combinedBlob, combinedBytes };
  }

  if (detectedContainer === "unknown") {
    const report = recordAudioDiagnostic({
      ...baseReport,
      decodeStatus: "failed",
      decodeError: `Unrecognized audio container magic bytes (${baseReport.headerHexPrefix}).`,
      validationFailureReason:
        "Recorded audio header is corrupted or in an unrecognized binary format.",
    });
    return { report, combinedBlob, combinedBytes };
  }

  const emptyCheck = isEmptyOrHeaderOnlyContainer(
    combinedBytes,
    detectedContainer
  );
  if (emptyCheck.empty) {
    const report = recordAudioDiagnostic({
      ...baseReport,
      decodeStatus: "empty_container",
      decodeError: emptyCheck.reason,
      validationFailureReason:
        emptyCheck.reason ||
        "Recording stopped before valid audio frames were written.",
    });
    return { report, combinedBlob, combinedBytes };
  }

  // Fast pure-JS WAV parse (works in both browser and Node)
  const wavMeta = parseWavSimpleMeta(combinedBytes);
  if (wavMeta) {
    if (wavMeta.durationSec < 0.12) {
      const report = recordAudioDiagnostic({
        ...baseReport,
        decodedDurationSec: Number(wavMeta.durationSec.toFixed(3)),
        sampleRate: wavMeta.sampleRate,
        channelCount: wavMeta.channels,
        rmsLevel: Number(wavMeta.rms.toFixed(6)),
        peakLevel: Number(wavMeta.peak.toFixed(6)),
        decodeStatus: "empty_container",
        validationFailureReason: `Audio duration (${wavMeta.durationSec.toFixed(
          2
        )}s) is too short to contain speech.`,
      });
      return { report, combinedBlob, combinedBytes, pcm16k: wavMeta.pcm16k };
    }
    if (wavMeta.peak < 1e-5 && wavMeta.rms < 1e-6) {
      const report = recordAudioDiagnostic({
        ...baseReport,
        decodedDurationSec: Number(wavMeta.durationSec.toFixed(3)),
        sampleRate: wavMeta.sampleRate,
        channelCount: wavMeta.channels,
        rmsLevel: Number(wavMeta.rms.toFixed(6)),
        peakLevel: Number(wavMeta.peak.toFixed(6)),
        decodeStatus: "silent",
        validationFailureReason:
          "Recorded WAV contains only digital silence (all-zero samples). Check microphone mute state.",
      });
      return { report, combinedBlob, combinedBytes, pcm16k: wavMeta.pcm16k };
    }

    const report = recordAudioDiagnostic({
      ...baseReport,
      decodedDurationSec: Number(wavMeta.durationSec.toFixed(3)),
      sampleRate: wavMeta.sampleRate,
      channelCount: wavMeta.channels,
      rmsLevel: Number(wavMeta.rms.toFixed(6)),
      peakLevel: Number(wavMeta.peak.toFixed(6)),
      decodeStatus: "ok",
      isValidForProcessing: true,
    });
    return { report, combinedBlob, combinedBytes, pcm16k: wavMeta.pcm16k };
  }

  // Browser Web Audio decode for WebM / Ogg / MP3 / MP4 / FLAC
  if (decodeAudio && typeof window !== "undefined") {
    const hasAudioCtx = Boolean(
      window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext
    );
    if (hasAudioCtx) {
      try {
        const decoded = await decodeWithBrowserAudioContext(combinedBytes);
        if (decoded) {
          if (decoded.durationSec < 0.12) {
            const report = recordAudioDiagnostic({
              ...baseReport,
              decodedDurationSec: decoded.durationSec,
              sampleRate: decoded.sampleRate,
              channelCount: decoded.channelCount,
              rmsLevel: Number(decoded.rms.toFixed(6)),
              peakLevel: Number(decoded.peak.toFixed(6)),
              decodeStatus: "empty_container",
              validationFailureReason: `Decoded recording is too short (${decoded.durationSec.toFixed(
                2
              )}s). Hold recording slightly longer before stopping.`,
            });
            return {
              report,
              combinedBlob,
              combinedBytes,
              pcm16k: decoded.pcm16k,
            };
          }

          if (decoded.peak < 1e-5 && decoded.rms < 1e-6) {
            const report = recordAudioDiagnostic({
              ...baseReport,
              decodedDurationSec: decoded.durationSec,
              sampleRate: decoded.sampleRate,
              channelCount: decoded.channelCount,
              rmsLevel: Number(decoded.rms.toFixed(6)),
              peakLevel: Number(decoded.peak.toFixed(6)),
              decodeStatus: "silent",
              validationFailureReason:
                "Recorded audio is completely silent (zero microphone signal). Check microphone permissions or hardware mute.",
            });
            return {
              report,
              combinedBlob,
              combinedBytes,
              pcm16k: decoded.pcm16k,
            };
          }

          const report = recordAudioDiagnostic({
            ...baseReport,
            decodedDurationSec: decoded.durationSec,
            sampleRate: decoded.sampleRate,
            channelCount: decoded.channelCount,
            rmsLevel: Number(decoded.rms.toFixed(6)),
            peakLevel: Number(decoded.peak.toFixed(6)),
            decodeStatus: "ok",
            isValidForProcessing: true,
          });
          return {
            report,
            combinedBlob,
            combinedBytes,
            pcm16k: decoded.pcm16k,
          };
        }
      } catch (err: unknown) {
        const decodeErr =
          err instanceof Error ? err.message : "AudioContext.decodeAudioData failed";

        // For non-WebM imports (e.g. M4A/MP4/FLAC), check native <audio> playback metadata before rejecting
        if (
          (detectedContainer === "mp4" ||
            detectedContainer === "mp3" ||
            detectedContainer === "flac" ||
            detectedContainer === "ogg") &&
          combinedBytes.byteLength >= 1024
        ) {
          const probe = await probeHtmlAudioMetadata(combinedBlob);
          if (probe.playable) {
            const report = recordAudioDiagnostic({
              ...baseReport,
              decodedDurationSec: probe.durationSec,
              decodeStatus: "ok",
              isValidForProcessing: true,
            });
            return { report, combinedBlob, combinedBytes };
          }
        }

        const report = recordAudioDiagnostic({
          ...baseReport,
          decodeStatus: "failed",
          decodeError: decodeErr,
          validationFailureReason: `Audio stream could not be decoded (${decodeErr}). Recording may be corrupted or truncated.`,
        });
        return { report, combinedBlob, combinedBytes };
      }
    }
  }

  // Non-browser environment (Node tests) or browser without AudioContext: container magic + non-empty validated
  const report = recordAudioDiagnostic({
    ...baseReport,
    decodeStatus: "not_attempted",
    isValidForProcessing: true,
  });
  return { report, combinedBlob, combinedBytes };
}

/**
 * Reassembles chunks, validates audio integrity, and converts decodable PCM
 * into clean standalone 16kHz mono WAV segments so neither headerless continuation
 * chunks nor browser WebM framing quirks ever trigger Gemini HTTP 400 errors.
 */
export async function prepareAudioSegmentsForGemini(options: {
  sessionId: string;
  session?: Pick<AudioSession, "durationMs" | "status" | "totalBytes">;
  chunks: AudioChunk[];
}): Promise<{
  report: AudioInspectionReport;
  segments: PreparedTranscriptionSegment[];
  pcm16k?: Float32Array;
}> {
  const inspection = await inspectAndValidateSessionAudio({
    sessionId: options.sessionId,
    session: options.session,
    chunks: options.chunks,
    decodeAudio: true,
  });

  if (!inspection.report.isValidForProcessing) {
    throw new Error(
      inspection.report.validationFailureReason ||
        "Recorded audio failed local validation and was preserved safely in Temporary Vault."
    );
  }

  if (inspection.pcm16k && inspection.pcm16k.length >= 1600) {
    const segments = splitPcmIntoWavSegments(inspection.pcm16k, 16000, 180);
    const totalPayloadBytes = segments.reduce((acc, s) => acc + s.sizeBytes, 0);
    const updatedReport =
      updateAudioDiagnostic(options.sessionId, {
        geminiPayloadBytes: totalPayloadBytes,
      }) ?? inspection.report;
    return { report: updatedReport, segments, pcm16k: inspection.pcm16k };
  }

  const singleSegment: PreparedTranscriptionSegment = {
    index: 0,
    blob: inspection.combinedBlob,
    mimeType: inspection.report.normalizedMime,
    sizeBytes: inspection.combinedBlob.size,
    durationSec:
      inspection.report.decodedDurationSec ??
      Math.max(0.5, (options.session?.durationMs ?? 1000) / 1000),
    sourceMethod: "reassembled_container",
  };
  const updatedReport =
    updateAudioDiagnostic(options.sessionId, {
      geminiPayloadBytes: singleSegment.sizeBytes,
    }) ?? inspection.report;

  return {
    report: updatedReport,
    segments: [singleSegment],
    pcm16k: inspection.pcm16k,
  };
}
