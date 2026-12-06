import {
  AudioChunk,
  TranscriptSegment,
} from "../types/brainCastle";
import { reassembleSessionChunks } from "./audioDiagnostics";
import { decodeAudioBlobTo16kPcm } from "./localSpeechEngine";

export const VOICEPRINT_METHOD = "acoustic-mfcc-f0-spectral-v1";
export const TARGET_SAMPLE_RATE = 16000;

export interface VoiceprintExtractionResult {
  embedding: number[];
  totalDurationSec: number;
  voicedDurationSec: number;
  snrEstimateDb: number;
  meanPitchHz: number;
  qualityStatus: "good" | "unsuitable";
  qualityReason?: string;
}

export interface DiarizedTurn {
  id: string;
  diarizationLabel: string;
  startSec: number;
  endSec: number;
  text: string;
  embedding: number[];
  voicedDurationSec: number;
  snrEstimateDb: number;
  qualityStatus: "good" | "unsuitable";
  qualityReason?: string;
  referencePcm: Float32Array;
}

export interface DiarizationResult {
  turns: DiarizedTurn[];
  clusterEmbeddings: Map<string, number[]>;
  clusterReferenceClips: Map<
    string,
    {
      pcm: Float32Array;
      durationSec: number;
      voicedDurationSec: number;
      snrEstimateDb: number;
      qualityStatus: "good" | "unsuitable";
      qualityReason?: string;
      sampleWords: string;
    }
  >;
}

/**
 * Decodes standard 16-bit PCM RIFF WAV bytes cleanly in both Browser and Node.js
 * without needing AudioContext, resampling linearly to 16kHz mono when required.
 */
export function parseWavPcmIfApplicable(bytes: Uint8Array): Float32Array | null {
  if (bytes.byteLength < 44) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff =
    String.fromCharCode(
      bytes[0],
      bytes[1],
      bytes[2],
      bytes[3]
    ) === "RIFF" &&
    String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) === "WAVE";
  if (!riff) return null;

  let offset = 12;
  let audioFormat = 1;
  let numChannels = 1;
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
      numChannels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitsPerSample = view.getUint16(offset + 22, true);
    } else if (chunkId === "data") {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, bytes.byteLength - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || audioFormat !== 1 || bitsPerSample !== 16 || dataSize < 2) {
    return null;
  }

  const bytesPerFrame = numChannels * 2;
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  const mono = new Float32Array(frameCount);
  for (let i = 0; i < frameCount; i++) {
    let sum = 0;
    for (let ch = 0; ch < numChannels; ch++) {
      sum += view.getInt16(dataOffset + i * bytesPerFrame + ch * 2, true) / 32768;
    }
    mono[i] = sum / numChannels;
  }

  if (sampleRate === TARGET_SAMPLE_RATE) return mono;

  const outLen = Math.max(
    1,
    Math.round((mono.length * TARGET_SAMPLE_RATE) / sampleRate)
  );
  const resampled = new Float32Array(outLen);
  const ratio = (mono.length - 1) / Math.max(1, outLen - 1);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const lo = Math.floor(pos);
    const hi = Math.min(mono.length - 1, lo + 1);
    const frac = pos - lo;
    resampled[i] = mono[lo] * (1 - frac) + mono[hi] * frac;
  }
  return resampled;
}

export async function decodeBlobTo16kPcmSafe(blob: Blob): Promise<Float32Array> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const wav = parseWavPcmIfApplicable(bytes);
  if (wav) return wav;
  return decodeAudioBlobTo16kPcm(blob);
}

export async function decodeSessionAudioChunksTo16kPcm(
  chunks: AudioChunk[]
): Promise<Float32Array> {
  if (chunks.length === 0) return new Float32Array(0);
  const reassembled = await reassembleSessionChunks(chunks);
  if (reassembled.combinedBytes.byteLength === 0) {
    return new Float32Array(0);
  }

  // If chunks belong to one continuous MediaRecorder stream or single chunk, decode merged container once
  if (
    reassembled.sortedChunks.length === 1 ||
    reassembled.headerlessSliceCount > 0 ||
    reassembled.detectedContainer !== "wav"
  ) {
    return decodeBlobTo16kPcmSafe(reassembled.combinedBlob);
  }

  const parts: Float32Array[] = [];
  let totalLen = 0;
  for (const ch of reassembled.sortedChunks) {
    const pcm = await decodeBlobTo16kPcmSafe(ch.blob);
    parts.push(pcm);
    totalLen += pcm.length;
  }
  const merged = new Float32Array(totalLen);
  let cursor = 0;
  for (const p of parts) {
    merged.set(p, cursor);
    cursor += p.length;
  }
  return merged;
}

// ---------- DSP CORE: FFT, MEL FILTERBANK MFCC, F0 PITCH, VAD ----------

const FFT_SIZE = 512;
const FRAME_LEN = 400; // 25ms @ 16kHz
const HOP_LEN = 160; // 10ms @ 16kHz
const NUM_MEL_FILTERS = 18;
const NUM_MFCC = 16;

let hammingWindow: Float32Array | null = null;
function getHammingWindow(): Float32Array {
  if (hammingWindow) return hammingWindow;
  const w = new Float32Array(FRAME_LEN);
  for (let n = 0; n < FRAME_LEN; n++) {
    w[n] = 0.54 - 0.46 * Math.cos((2 * Math.PI * n) / (FRAME_LEN - 1));
  }
  hammingWindow = w;
  return w;
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}
function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

let melBankCache: Float32Array[] | null = null;
function getMelFilterBank(): Float32Array[] {
  if (melBankCache) return melBankCache;
  const halfFft = FFT_SIZE / 2 + 1;
  const minMel = hzToMel(80);
  const maxMel = hzToMel(7400);
  const melPoints: number[] = [];
  for (let i = 0; i < NUM_MEL_FILTERS + 2; i++) {
    melPoints.push(minMel + ((maxMel - minMel) * i) / (NUM_MEL_FILTERS + 1));
  }
  const bins = melPoints.map((m) =>
    Math.min(
      halfFft - 1,
      Math.max(0, Math.floor(((FFT_SIZE + 1) * melToHz(m)) / TARGET_SAMPLE_RATE))
    )
  );
  const filters: Float32Array[] = [];
  for (let m = 1; m <= NUM_MEL_FILTERS; m++) {
    const f = new Float32Array(halfFft);
    const left = bins[m - 1];
    const center = bins[m];
    const right = bins[m + 1];
    for (let k = left; k < center; k++) {
      f[k] = (k - left) / Math.max(1, center - left);
    }
    for (let k = center; k <= right; k++) {
      f[k] = (right - k) / Math.max(1, right - center);
    }
    filters.push(f);
  }
  melBankCache = filters;
  return filters;
}

function computeMagnitudeSpectrum(frame: Float32Array): Float32Array {
  const re = new Float32Array(FFT_SIZE);
  const im = new Float32Array(FFT_SIZE);
  const win = getHammingWindow();
  for (let i = 0; i < FRAME_LEN; i++) {
    re[i] = frame[i] * win[i];
  }

  // In-place radix-2 Cooley-Tukey FFT
  const n = FFT_SIZE;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
    }
    let bit = n >> 1;
    while (bit > 0 && j >= bit) {
      j -= bit;
      bit >>= 1;
    }
    j += bit;
  }

  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(angle);
    const wlenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;
        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;
        const nextRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextRe;
      }
    }
  }

  const out = new Float32Array(n / 2 + 1);
  for (let k = 0; k < out.length; k++) {
    out[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
  }
  return out;
}

function estimateFramePitchHz(frame: Float32Array): { hz: number; clarity: number } {
  const minLag = Math.floor(TARGET_SAMPLE_RATE / 340); // ~47 samples
  const maxLag = Math.floor(TARGET_SAMPLE_RATE / 65); // ~246 samples
  let energy0 = 0;
  for (let i = 0; i < frame.length; i++) energy0 += frame[i] * frame[i];
  if (energy0 < 1e-6) return { hz: 0, clarity: 0 };

  let bestLag = 0;
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let dot = 0;
    let eA = 0;
    let eB = 0;
    const limit = frame.length - lag;
    for (let i = 0; i < limit; i++) {
      const a = frame[i];
      const b = frame[i + lag];
      dot += a * b;
      eA += a * a;
      eB += b * b;
    }
    const denom = Math.sqrt(eA * eB);
    const corr = denom > 1e-8 ? dot / denom : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  if (bestLag === 0 || bestCorr < 0.34) return { hz: 0, clarity: bestCorr };
  return { hz: TARGET_SAMPLE_RATE / bestLag, clarity: bestCorr };
}

export function cosineSimilarity(a: number[], b: number[]): number {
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

function normalizeL2(vec: number[]): number[] {
  let sumSq = 0;
  for (const v of vec) sumSq += v * v;
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-9) return vec.map(() => 0);
  return vec.map((v) => Number((v / norm).toFixed(6)));
}

function computeAdaptiveVadThreshold(rms: Float32Array): {
  noiseFloor: number;
  speechThresh: number;
  continuousMode: boolean;
} {
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const low5 = sorted[Math.floor(sorted.length * 0.05)] ?? 1e-4;
  const peak92 = sorted[Math.floor(sorted.length * 0.92)] ?? low5;
  const continuousMode = peak92 / Math.max(low5, 1e-5) < 2.6;
  const noiseFloor = continuousMode
    ? Math.max(1e-5, Math.min(low5, peak92 * 0.16))
    : Math.max(1e-5, low5);
  const speechThresh = continuousMode
    ? Math.max(0.005, peak92 * 0.35)
    : Math.min(
        Math.max(noiseFloor * 2.1, 0.006),
        Math.max(0.006, peak92 * 0.45)
      );
  return { noiseFloor, speechThresh, continuousMode };
}

/**
 * Extracts a privacy-preserving local acoustic speaker representation
 * combining volume-invariant MFCC spectral tract envelope, fundamental
 * pitch statistics (F0), harmonic band ratios, and SNR quality checks.
 */
export function extractAcousticVoiceprint(
  pcm: Float32Array,
  sampleRate = TARGET_SAMPLE_RATE
): VoiceprintExtractionResult {
  const totalDurationSec = Number((pcm.length / sampleRate).toFixed(2));
  if (pcm.length < FRAME_LEN * 4) {
    return {
      embedding: [],
      totalDurationSec,
      voicedDurationSec: 0,
      snrEstimateDb: 0,
      meanPitchHz: 0,
      qualityStatus: "unsuitable",
      qualityReason: "Clip is too short (< 0.1s) to extract speaker identity.",
    };
  }

  const numFrames = Math.floor((pcm.length - FRAME_LEN) / HOP_LEN) + 1;
  const frameRms = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    const start = f * HOP_LEN;
    let sum = 0;
    for (let i = 0; i < FRAME_LEN; i++) {
      const s = pcm[start + i];
      sum += s * s;
    }
    frameRms[f] = Math.sqrt(sum / FRAME_LEN);
  }

  const { noiseFloor, speechThresh, continuousMode } =
    computeAdaptiveVadThreshold(frameRms);

  const mfccAccum = new Float64Array(NUM_MFCC);
  const melFilters = getMelFilterBank();
  const pitchValues: number[] = [];
  const centroids: number[] = [];
  const rolloffs: number[] = [];
  let zcrSum = 0;
  let flatnessSum = 0;
  let pitchClaritySum = 0;
  let lowBandSum = 0;
  let midBandSum = 0;
  let highBandSum = 0;
  let voicedCount = 0;
  let voicedRmsSum = 0;

  const frameBuf = new Float32Array(FRAME_LEN);
  const freqStep = sampleRate / FFT_SIZE;

  for (let f = 0; f < numFrames; f++) {
    if (frameRms[f] < speechThresh) continue;
    const start = f * HOP_LEN;
    frameBuf.set(pcm.subarray(start, start + FRAME_LEN));

    // Pre-emphasis (0.97) boosts vocal-tract formant clarity cleanly
    const preEmph = new Float32Array(FRAME_LEN);
    preEmph[0] = frameBuf[0];
    for (let i = 1; i < FRAME_LEN; i++) {
      preEmph[i] = frameBuf[i] - 0.97 * frameBuf[i - 1];
    }

    const mag = computeMagnitudeSpectrum(preEmph);
    const melLogs = new Float64Array(NUM_MEL_FILTERS);
    for (let m = 0; m < NUM_MEL_FILTERS; m++) {
      const filter = melFilters[m];
      let e = 0;
      for (let k = 0; k < mag.length; k++) {
        e += mag[k] * mag[k] * filter[k];
      }
      melLogs[m] = Math.log(Math.max(e, 1e-10));
    }

    // DCT coeffs k=1..NUM_MFCC (skips k=0 volume coefficient for whisper invariance)
    for (let k = 1; k <= NUM_MFCC; k++) {
      let c = 0;
      for (let m = 0; m < NUM_MEL_FILTERS; m++) {
        c +=
          melLogs[m] *
          Math.cos((Math.PI * k * (m + 0.5)) / NUM_MEL_FILTERS);
      }
      mfccAccum[k - 1] += c;
    }

    // Pitch on un-emphasized frame
    const pitch = estimateFramePitchHz(frameBuf);
    pitchClaritySum += pitch.clarity;
    if (pitch.hz > 0) pitchValues.push(pitch.hz);

    // Spectral statistics
    let magSum = 0;
    let weightedFreqSum = 0;
    let logGeoSum = 0;
    let validBins = 0;
    let lowE = 0;
    let midE = 0;
    let highE = 0;
    for (let k = 2; k < mag.length; k++) {
      const hz = k * freqStep;
      const v = mag[k];
      magSum += v;
      weightedFreqSum += hz * v;
      logGeoSum += Math.log(Math.max(v, 1e-7));
      validBins++;
      if (hz < 500) lowE += v;
      else if (hz < 2200) midE += v;
      else if (hz < 6400) highE += v;
    }
    const centroidHz = magSum > 1e-6 ? weightedFreqSum / magSum : 0;
    centroids.push(centroidHz);

    let cum = 0;
    let rolloffHz = 0;
    const target85 = magSum * 0.85;
    for (let k = 2; k < mag.length; k++) {
      cum += mag[k];
      if (cum >= target85) {
        rolloffHz = k * freqStep;
        break;
      }
    }
    rolloffs.push(rolloffHz);

    const arithMean = validBins > 0 ? magSum / validBins : 1e-6;
    const geoMean = validBins > 0 ? Math.exp(logGeoSum / validBins) : 0;
    flatnessSum += arithMean > 1e-7 ? geoMean / arithMean : 1;

    const bandTot = Math.max(1e-6, lowE + midE + highE);
    lowBandSum += lowE / bandTot;
    midBandSum += midE / bandTot;
    highBandSum += highE / bandTot;

    let zc = 0;
    for (let i = 1; i < FRAME_LEN; i++) {
      if ((frameBuf[i] >= 0) !== (frameBuf[i - 1] >= 0)) zc++;
    }
    zcrSum += zc / FRAME_LEN;

    voicedRmsSum += frameRms[f];
    voicedCount++;
  }

  const voicedDurationSec = Number(
    ((voicedCount * HOP_LEN) / sampleRate).toFixed(2)
  );
  const meanSpeechRms = voicedCount > 0 ? voicedRmsSum / voicedCount : 0;
  const meanClarity = voicedCount > 0 ? pitchClaritySum / voicedCount : 0;
  const avgFlatness = voicedCount > 0 ? flatnessSum / voicedCount : 1;
  const hasPitch = pitchValues.length >= Math.max(3, voicedCount * 0.12);

  // When speech is continuous without pauses, use Harmonic-to-Noise Ratio from autocorrelation
  const snrEstimateDb = Number(
    (continuousMode
      ? Math.min(28, 10 * Math.log10(Math.max(0.05, meanClarity) / Math.max(0.05, 1 - meanClarity)) + 6)
      : 20 * Math.log10(Math.max(meanSpeechRms, 1e-5) / noiseFloor)
    ).toFixed(1)
  );

  const meanPitchHz =
    pitchValues.length > 0
      ? Number(
          (
            pitchValues.reduce((a, b) => a + b, 0) / pitchValues.length
          ).toFixed(1)
        )
      : 0;
  const pitchStd =
    pitchValues.length > 1
      ? Math.sqrt(
          pitchValues.reduce(
            (acc, p) => acc + Math.pow(p - meanPitchHz, 2),
            0
          ) / pitchValues.length
        )
      : 0;

  let qualityStatus: "good" | "unsuitable" = "good";
  let qualityReason: string | undefined;
  if (voicedDurationSec < 1.8) {
    qualityStatus = "unsuitable";
    qualityReason = `Only ${voicedDurationSec}s of clear speech detected (minimum 1.8s needed for reliable speaker identity).`;
  } else if (snrEstimateDb < 6.5 || (avgFlatness > 0.52 && !hasPitch)) {
    qualityStatus = "unsuitable";
    qualityReason = `High background noise or non-vocal interference (SNR ~${snrEstimateDb} dB).`;
  }

  if (voicedCount === 0) {
    return {
      embedding: [],
      totalDurationSec,
      voicedDurationSec: 0,
      snrEstimateDb: 0,
      meanPitchHz: 0,
      qualityStatus: "unsuitable",
      qualityReason: "Silent or noise-only audio with no detectable speech.",
    };
  }

  const meanMfcc = Array.from(mfccAccum).map((v) => v / voicedCount);
  const mfccVar =
    meanMfcc.reduce((acc, v) => acc + v * v, 0) / meanMfcc.length;
  const mfccScale = Math.sqrt(Math.max(mfccVar, 1e-4));

  const meanCentroid =
    centroids.reduce((a, b) => a + b, 0) / Math.max(1, centroids.length);
  const centroidStd = Math.sqrt(
    centroids.reduce((a, c) => a + Math.pow(c - meanCentroid, 2), 0) /
      Math.max(1, centroids.length)
  );
  const meanRolloff =
    rolloffs.reduce((a, b) => a + b, 0) / Math.max(1, rolloffs.length);

  // Assemble weighted acoustic descriptor (26 dims) before L2 normalization
  const rawVec: number[] = [
    ...meanMfcc.map((v) => (v / mfccScale) * 0.85),
    meanPitchHz > 0 ? ((meanPitchHz - 165) / 80) * 1.45 : 0, // F0 weight helps distinguish vocal register cleanly
    meanPitchHz > 0 ? Math.min(2, pitchStd / 35) * 0.45 : 0,
    ((meanCentroid - 1600) / 1100) * 0.75,
    (centroidStd / 900) * 0.35,
    ((meanRolloff - 3200) / 1600) * 0.65,
    avgFlatness * 0.5,
    (zcrSum / voicedCount) * 1.8,
    (lowBandSum / voicedCount) * 1.1,
    (midBandSum / voicedCount) * 1.1,
    (highBandSum / voicedCount) * 1.1,
  ];

  return {
    embedding: normalizeL2(rawVec),
    totalDurationSec,
    voicedDurationSec,
    snrEstimateDb,
    meanPitchHz,
    qualityStatus,
    qualityReason,
  };
}

/**
 * Slices up to `targetDurationSec` of clean voiced speech belonging to a speaker
 * for encrypted local verification playback.
 */
export function sliceBestReferenceClipPcm(
  pcm: Float32Array,
  windows: Array<{ startSample: number; endSample: number }>,
  targetDurationSec = 5.0
): Float32Array {
  const maxSamples = Math.floor(targetDurationSec * TARGET_SAMPLE_RATE);
  const parts: Float32Array[] = [];
  let collected = 0;

  for (const w of windows) {
    if (collected >= maxSamples) break;
    const start = Math.max(0, w.startSample);
    const end = Math.min(pcm.length, w.endSample);
    const take = Math.min(end - start, maxSamples - collected);
    if (take > TARGET_SAMPLE_RATE * 0.3) {
      parts.push(pcm.subarray(start, start + take));
      collected += take;
    }
  }

  const out = new Float32Array(collected);
  let cursor = 0;
  for (const p of parts) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}

/**
 * Splits transcript cleanly across diarized speaker turn windows, honoring
 * explicit "Name: utterance" annotations when present in text input.
 */
function alignTranscriptToTurns(
  turns: Array<{
    startSec: number;
    endSec: number;
    diarizationLabel: string;
    embedding: number[];
    voicedDurationSec: number;
    snrEstimateDb: number;
    qualityStatus: "good" | "unsuitable";
    qualityReason?: string;
    referencePcm: Float32Array;
  }>,
  transcript: string,
  segments?: TranscriptSegment[]
): DiarizedTurn[] {
  if (turns.length === 0) return [];

  if (segments && segments.length > 0) {
    const turnTexts = turns.map(() => [] as string[]);
    for (const seg of segments) {
      const mid = (seg.startSec + seg.endSec) / 2;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < turns.length; i++) {
        const t = turns[i];
        const dist =
          mid >= t.startSec && mid <= t.endSec
            ? 0
            : Math.min(Math.abs(mid - t.startSec), Math.abs(mid - t.endSec));
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      turnTexts[bestIdx].push(seg.text.trim());
    }
    return turns.map((t, i) => ({
      id: `turn_${i + 1}`,
      ...t,
      text: turnTexts[i].join(" ").trim(),
    }));
  }

  const sentences = transcript
    .split(/(?<=[.?!।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) {
    return turns.map((t, i) => ({
      id: `turn_${i + 1}`,
      ...t,
      text: transcript.trim(),
    }));
  }

  const totalDur = turns.reduce(
    (acc, t) => acc + Math.max(0.4, t.endSec - t.startSec),
    0
  );
  const allocations = turns.map((t) =>
    Math.max(
      1,
      Math.round(
        ((t.endSec - t.startSec) / Math.max(0.5, totalDur)) * sentences.length
      )
    )
  );

  let sentCursor = 0;
  return turns.map((t, idx) => {
    const isLast = idx === turns.length - 1;
    const count = isLast
      ? sentences.length - sentCursor
      : Math.min(allocations[idx], Math.max(0, sentences.length - sentCursor));
    const slice = sentences.slice(sentCursor, sentCursor + count);
    sentCursor += slice.length;
    return {
      id: `turn_${idx + 1}`,
      ...t,
      text: slice.join(" "),
    };
  });
}

/**
 * Acoustic VAD + sliding-window embedding extraction + agglomerative cosine clustering
 * to separate speakers inside a multi-speaker or single-speaker recording.
 */
export function diarizeAndAlignTranscript(options: {
  pcm: Float32Array;
  transcript: string;
  transcriptSegments?: TranscriptSegment[];
  clusterCosineThreshold?: number;
}): DiarizationResult {
  const {
    pcm,
    transcript,
    transcriptSegments,
    clusterCosineThreshold = 0.81,
  } = options;

  if (pcm.length < TARGET_SAMPLE_RATE * 0.4) {
    return {
      turns: [],
      clusterEmbeddings: new Map(),
      clusterReferenceClips: new Map(),
    };
  }

  // 1. Frame energy VAD -> contiguous voiced islands
  const totalFrames = Math.floor((pcm.length - FRAME_LEN) / HOP_LEN) + 1;
  const rms = new Float32Array(totalFrames);
  for (let f = 0; f < totalFrames; f++) {
    let s = 0;
    const off = f * HOP_LEN;
    for (let i = 0; i < FRAME_LEN; i++) s += pcm[off + i] * pcm[off + i];
    rms[f] = Math.sqrt(s / FRAME_LEN);
  }
  const { speechThresh: thresh } = computeAdaptiveVadThreshold(rms);

  const activeIslands: Array<{ startFrame: number; endFrame: number }> = [];
  let inSpeech = false;
  let curStart = 0;
  for (let f = 0; f < totalFrames; f++) {
    if (rms[f] >= thresh && !inSpeech) {
      inSpeech = true;
      curStart = f;
    } else if (rms[f] < thresh && inSpeech) {
      inSpeech = false;
      activeIslands.push({ startFrame: curStart, endFrame: f });
    }
  }
  if (inSpeech) {
    activeIslands.push({ startFrame: curStart, endFrame: totalFrames - 1 });
  }

  // Bridge pauses shorter than 0.35s (35 frames)
  const mergedIslands: Array<{ startFrame: number; endFrame: number }> = [];
  for (const isl of activeIslands) {
    const prev = mergedIslands.at(-1);
    if (prev && isl.startFrame - prev.endFrame <= 35) {
      prev.endFrame = isl.endFrame;
    } else if (isl.endFrame - isl.startFrame >= 25) {
      mergedIslands.push({ ...isl });
    }
  }

  // Subdivide islands into <= 2.4s windows for turn-level voiceprint clustering
  interface RawWin {
    startSample: number;
    endSample: number;
    startSec: number;
    endSec: number;
    vp: VoiceprintExtractionResult;
    clusterIdx: number;
  }
  const windows: RawWin[] = [];
  const maxWinFrames = 240; // 2.4s

  for (const isl of mergedIslands) {
    let f = isl.startFrame;
    while (f < isl.endFrame) {
      const endF = Math.min(isl.endFrame, f + maxWinFrames);
      const startSample = f * HOP_LEN;
      const endSample = Math.min(pcm.length, endF * HOP_LEN + FRAME_LEN);
      const subPcm = pcm.subarray(startSample, endSample);
      const vp = extractAcousticVoiceprint(subPcm);
      if (vp.embedding.length > 0 && vp.voicedDurationSec >= 0.45) {
        windows.push({
          startSample,
          endSample,
          startSec: Number((startSample / TARGET_SAMPLE_RATE).toFixed(2)),
          endSec: Number((endSample / TARGET_SAMPLE_RATE).toFixed(2)),
          vp,
          clusterIdx: -1,
        });
      }
      f = endF;
    }
  }

  // Whole-clip fallback if recording had sparse speech windows
  if (windows.length === 0) {
    const wholeVp = extractAcousticVoiceprint(pcm);
    const label = "Speaker 001";
    const clipPcm = pcm.subarray(0, Math.min(pcm.length, 5 * TARGET_SAMPLE_RATE));
    const singleTurn: DiarizedTurn = {
      id: "turn_1",
      diarizationLabel: label,
      startSec: 0,
      endSec: Number((pcm.length / TARGET_SAMPLE_RATE).toFixed(2)),
      text: transcript.trim(),
      embedding: wholeVp.embedding,
      voicedDurationSec: wholeVp.voicedDurationSec,
      snrEstimateDb: wholeVp.snrEstimateDb,
      qualityStatus: wholeVp.qualityStatus,
      qualityReason: wholeVp.qualityReason,
      referencePcm: clipPcm,
    };
    const clusterEmbeddings = new Map<string, number[]>();
    if (wholeVp.embedding.length > 0) clusterEmbeddings.set(label, wholeVp.embedding);
    const clusterReferenceClips = new Map();
    clusterReferenceClips.set(label, {
      pcm: clipPcm,
      durationSec: Number((clipPcm.length / TARGET_SAMPLE_RATE).toFixed(2)),
      voicedDurationSec: wholeVp.voicedDurationSec,
      snrEstimateDb: wholeVp.snrEstimateDb,
      qualityStatus: wholeVp.qualityStatus,
      qualityReason: wholeVp.qualityReason,
      sampleWords: transcript.slice(0, 120),
    });
    return {
      turns: [singleTurn],
      clusterEmbeddings,
      clusterReferenceClips,
    };
  }

  // 2. Greedy + centroid agglomerative cosine clustering across windows
  interface Cluster {
    centroid: number[];
    windows: RawWin[];
  }
  const clusters: Cluster[] = [];

  for (const w of windows) {
    let bestC = -1;
    let bestSim = -1;
    for (let c = 0; c < clusters.length; c++) {
      const sim = cosineSimilarity(w.vp.embedding, clusters[c].centroid);
      if (sim > bestSim) {
        bestSim = sim;
        bestC = c;
      }
    }
    if (bestC >= 0 && bestSim >= clusterCosineThreshold) {
      w.clusterIdx = bestC;
      clusters[bestC].windows.push(w);
      // Update L2 centroid
      const dims = clusters[bestC].centroid.length;
      const sum = new Array(dims).fill(0);
      for (const cw of clusters[bestC].windows) {
        for (let d = 0; d < dims; d++) sum[d] += cw.vp.embedding[d];
      }
      clusters[bestC].centroid = normalizeL2(sum);
    } else {
      w.clusterIdx = clusters.length;
      clusters.push({
        centroid: [...w.vp.embedding],
        windows: [w],
      });
    }
  }

  // Merge adjacent windows sharing the same cluster into clean turns
  const groupedTurns: Array<{
    clusterIdx: number;
    startSec: number;
    endSec: number;
    winList: RawWin[];
  }> = [];

  for (const w of windows) {
    const prev = groupedTurns.at(-1);
    if (prev && prev.clusterIdx === w.clusterIdx) {
      prev.endSec = w.endSec;
      prev.winList.push(w);
    } else {
      groupedTurns.push({
        clusterIdx: w.clusterIdx,
        startSec: w.startSec,
        endSec: w.endSec,
        winList: [w],
      });
    }
  }

  const labelForCluster = (idx: number) =>
    `Speaker ${String(idx + 1).padStart(3, "0")}`;

  // Build cluster-level combined voiceprints + 5s reference clips
  const clusterEmbeddings = new Map<string, number[]>();
  const clusterQuality = new Map<
    string,
    {
      voicedDurationSec: number;
      snrEstimateDb: number;
      qualityStatus: "good" | "unsuitable";
      qualityReason?: string;
      pcm: Float32Array;
    }
  >();

  clusters.forEach((c, idx) => {
    const label = labelForCluster(idx);
    const refPcm = sliceBestReferenceClipPcm(pcm, c.windows, 5.0);
    const fullVp = extractAcousticVoiceprint(refPcm);
    clusterEmbeddings.set(
      label,
      fullVp.embedding.length > 0 ? fullVp.embedding : c.centroid
    );
    clusterQuality.set(label, {
      voicedDurationSec: fullVp.voicedDurationSec,
      snrEstimateDb: fullVp.snrEstimateDb,
      qualityStatus: fullVp.qualityStatus,
      qualityReason: fullVp.qualityReason,
      pcm: refPcm,
    });
  });

  const rawTurns = groupedTurns.map((g) => {
    const label = labelForCluster(g.clusterIdx);
    const cq = clusterQuality.get(label)!;
    const turnRef = sliceBestReferenceClipPcm(pcm, g.winList, 5.0);
    return {
      startSec: g.startSec,
      endSec: g.endSec,
      diarizationLabel: label,
      embedding: clusterEmbeddings.get(label)!,
      voicedDurationSec: cq.voicedDurationSec,
      snrEstimateDb: cq.snrEstimateDb,
      qualityStatus: cq.qualityStatus,
      qualityReason: cq.qualityReason,
      referencePcm: turnRef,
    };
  });

  const alignedTurns = alignTranscriptToTurns(
    rawTurns,
    transcript,
    transcriptSegments
  );

  const clusterReferenceClips = new Map<
    string,
    {
      pcm: Float32Array;
      durationSec: number;
      voicedDurationSec: number;
      snrEstimateDb: number;
      qualityStatus: "good" | "unsuitable";
      qualityReason?: string;
      sampleWords: string;
    }
  >();

  for (const [label, q] of clusterQuality.entries()) {
    const wordsForLabel = alignedTurns
      .filter((t) => t.diarizationLabel === label && t.text)
      .map((t) => t.text)
      .join(" ")
      .slice(0, 140);
    clusterReferenceClips.set(label, {
      pcm: q.pcm,
      durationSec: Number((q.pcm.length / TARGET_SAMPLE_RATE).toFixed(2)),
      voicedDurationSec: q.voicedDurationSec,
      snrEstimateDb: q.snrEstimateDb,
      qualityStatus: q.qualityStatus,
      qualityReason: q.qualityReason,
      sampleWords: wordsForLabel || "(speech sample)",
    });
  }

  return {
    turns: alignedTurns,
    clusterEmbeddings,
    clusterReferenceClips,
  };
}
