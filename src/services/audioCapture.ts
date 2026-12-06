import {
  getChunksForSession,
  getStorageStatus,
  saveAudioChunk,
  saveAudioSession,
} from "../db/indexedDb";
import { AudioChunk, AudioSession, UserSettings } from "../types/brainCastle";
import {
  decodeContainerBytesTo16kPcm,
  encodeFloat32PcmToWavBuffer,
  inspectAndValidateSessionAudio,
  mergeTranscriptWithOverlap,
  recordAudioDiagnostic,
} from "./audioDiagnostics";
import { hourlyTranscriptArchiver } from "./hourlyTranscriptArchiver";

export function selectSupportedAudioMime(): string {
  if (typeof MediaRecorder === "undefined") return "audio/webm";
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return "audio/webm";
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read audio chunk."));
    reader.readAsDataURL(blob);
  });
}

export interface LiveTranscriptState {
  transcript: string;
  language?: string;
  coveredSamples: number;
}

export interface LiveTranscriptUpdate extends LiveTranscriptState {
  statusText: string;
  isTranscribing: boolean;
}

export interface ActiveRecorderHandle {
  session: AudioSession;
  stop: () => Promise<AudioSession>;
  pause: () => boolean;
  resume: () => boolean;
  isPaused: () => boolean;
  supportsPause: boolean;
  getElapsedMs: () => number;
  getChunkCount: () => number;
  getLiveTranscriptState: () => LiveTranscriptState;
}

export type MicSensitivityMode = "standard" | "high" | "whisper_boost";

export async function startConsentedRecordingSession(options: {
  title: string;
  consentContext: string;
  settings: UserSettings;
  sensitivityOverride?: MicSensitivityMode;
  onChunkSaved?: (session: AudioSession, chunkCount: number, bytes: number) => void;
  liveTranscriber?: (
    wavBlob: Blob,
    sliceDurationSec: number
  ) => Promise<{ transcript: string; language?: string } | null>;
  onLiveTranscript?: (update: LiveTranscriptUpdate) => void;
  onAutoStoppedLowStorage?: (reason: string) => void;
  onInterrupted?: (reason: string) => void;
}): Promise<ActiveRecorderHandle> {
  const { settings } = options;
  const sensitivity: MicSensitivityMode =
    options.sensitivityOverride ?? settings.micSensitivityMode ?? "standard";
  const isBoosted = sensitivity === "high" || sensitivity === "whisper_boost";

  const storage = await getStorageStatus(settings.maxStorageMb);
  if (storage.isLowStorage) {
    throw new Error(
      "Device browser storage is near its configured limit. Clear Temporary Storage or increase the storage limit before recording."
    );
  }

  if (
    !navigator.mediaDevices?.getUserMedia ||
    typeof MediaRecorder === "undefined"
  ) {
    throw new Error(
      "Microphone recording is not supported in this browser environment. You can import an audio file or write a spoken note instead."
    );
  }

  let rawStream: MediaStream;
  try {
    // Disabling WebRTC noiseSuppression/echoCancellation prevents browsers from gating soft whispers as background hiss
    rawStream = await navigator.mediaDevices.getUserMedia({
      audio: isBoosted
        ? {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: sensitivity === "high",
          }
        : {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
    });
  } catch (err: unknown) {
    const domErr = err as { name?: string; message?: string };
    if (
      domErr?.name === "NotAllowedError" ||
      domErr?.name === "PermissionDeniedError"
    ) {
      throw new Error(
        "Microphone permission was denied. Enable microphone access in your browser site settings, or import an audio file instead."
      );
    }
    if (domErr?.name === "NotFoundError") {
      throw new Error(
        "No microphone device was detected on this browser/phone."
      );
    }
    throw new Error(
      domErr?.message || "Could not access microphone device."
    );
  }

  let recordStream: MediaStream = rawStream;
  let audioCtx: AudioContext | null = null;

  if (isBoosted && typeof AudioContext !== "undefined") {
    try {
      audioCtx = new AudioContext();
      if (audioCtx.state === "suspended") {
        await audioCtx.resume();
      }
      const source = audioCtx.createMediaStreamSource(rawStream);

      // Remove low-frequency AC/wind rumble below 90 Hz before boosting quiet speech
      const highPass = audioCtx.createBiquadFilter();
      highPass.type = "highpass";
      highPass.frequency.value = 90;

      const gainNode = audioCtx.createGain();
      gainNode.gain.value = sensitivity === "whisper_boost" ? 4.0 : 2.2;

      // Soft compressor lifts whispers while protecting against sudden loud peaks clipping
      const compressor = audioCtx.createDynamicsCompressor();
      compressor.threshold.value = -36;
      compressor.knee.value = 24;
      compressor.ratio.value = 8;
      compressor.attack.value = 0.005;
      compressor.release.value = 0.2;

      const dest = audioCtx.createMediaStreamDestination();
      source.connect(highPass);
      highPass.connect(gainNode);
      gainNode.connect(compressor);
      compressor.connect(dest);
      if (dest.stream.getAudioTracks().length > 0 && audioCtx.state === "running") {
        recordStream = dest.stream;
      } else {
        throw new Error("WebAudio destination stream inactive.");
      }
    } catch {
      // Fallback safely to unamplified rawStream if Web Audio fails or stays suspended
      recordStream = rawStream;
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    }
  }

  const mimeType = selectSupportedAudioMime();
  const recorder = new MediaRecorder(recordStream, {
    mimeType,
    audioBitsPerSecond: settings.audioQualityKbps * 1000,
  });

  const sessionId = `sess_${crypto.randomUUID()}`;
  let activeStartMs = Date.now();
  let accumulatedActiveMs = 0;
  let paused = false;
  const nowIso = new Date().toISOString();

  let currentSession: AudioSession = {
    id: sessionId,
    title:
      options.title.trim() || `Voice Capture ${new Date().toLocaleTimeString()}`,
    sourceType: "mic_session",
    consentConfirmed: true,
    consentContext: `${options.consentContext}${
      sensitivity !== "standard" ? ` [${sensitivity.replace("_", " ")}]` : ""
    }`,
    createdAt: nowIso,
    updatedAt: nowIso,
    durationMs: 0,
    totalBytes: 0,
    chunkIds: [],
    status: "recording",
  };

  await saveAudioSession(currentSession);
  if (settings.transcriptArchiveEnabled !== false) {
    void hourlyTranscriptArchiver.beginContinuousSession({
      sessionId,
      sessionTitle: currentSession.title,
      startedAtMs: activeStartMs,
      ownerId: currentSession.ownerId,
    });
  }

  let chunkIndex = 0;
  let pendingWriteChain = Promise.resolve();
  let liveTranscribeChain = Promise.resolve();
  const inMemoryChunkBlobs: Blob[] = [];
  const chunkTimeline: Array<{
    startActiveMs: number;
    endActiveMs: number;
    startWallMs: number;
    endWallMs: number;
  }> = [];
  let cumulativeChunkActiveMs = 0;
  let liveTranscript = "";
  let liveLanguage: string | undefined;
  let coveredSamples = 0;
  let freezeLiveCursor = false;
  let lastChunkAtMs = activeStartMs;
  let recorderErrorMsg: string | null = null;
  let finalized = false;
  let stopPromise: Promise<AudioSession> | null = null;
  let stoppedResolve: ((s: AudioSession) => void) | null = null;

  const stopTracks = () => {
    rawStream.getTracks().forEach((t) => t.stop());
    if (recordStream !== rawStream) {
      recordStream.getTracks().forEach((t) => t.stop());
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  const getElapsedMs = () =>
    paused
      ? accumulatedActiveMs
      : accumulatedActiveMs + (Date.now() - activeStartMs);

  // Handle browser track interruption (e.g., Android mic hardware preemption or headset disconnect)
  rawStream.getAudioTracks().forEach((track) => {
    track.onended = () => {
      if (recorder.state !== "inactive") {
        recorder.stop();
        options.onInterrupted?.(
          "Microphone stream ended by browser/OS (e.g. screen lock or audio interruption). Recorded chunks were safely preserved in Temporary Storage."
        );
      }
    };
  });

  recorder.onerror = (ev: Event) => {
    const mediaErr = (ev as Event & { error?: { message?: string; name?: string } })
      .error;
    recorderErrorMsg =
      mediaErr?.message || mediaErr?.name || "MediaRecorder encountered a recording error.";
    console.warn("[BrainCastle][AudioCapture] MediaRecorder error", {
      recordingId: sessionId,
      error: recorderErrorMsg,
    });
  };

  const lookupActiveMsWallClock = (
    activeMs: number,
    timeline: typeof chunkTimeline
  ): number => {
    if (timeline.length === 0) return activeStartMs + activeMs;
    for (const seg of timeline) {
      if (activeMs <= seg.endActiveMs) {
        const segActiveDur = Math.max(1, seg.endActiveMs - seg.startActiveMs);
        const segWallDur = Math.max(1, seg.endWallMs - seg.startWallMs);
        const frac = Math.max(0, Math.min(1, (activeMs - seg.startActiveMs) / segActiveDur));
        return Math.round(seg.startWallMs + frac * segWallDur);
      }
    }
    return timeline[timeline.length - 1].endWallMs;
  };

  const mapSampleRangeToWallClock = (
    totalDecodedSamples: number,
    startSample: number,
    endSample: number,
    timelineSnapshot: typeof chunkTimeline
  ): { startMs: number; endMs: number } => {
    const firstStart = timelineSnapshot[0]?.startWallMs ?? activeStartMs;
    const lastEnd =
      timelineSnapshot[timelineSnapshot.length - 1]?.endWallMs ?? Date.now();
    if (totalDecodedSamples <= 0 || timelineSnapshot.length === 0) {
      return { startMs: firstStart, endMs: Math.max(firstStart + 100, lastEnd) };
    }
    const totalActiveMs =
      timelineSnapshot[timelineSnapshot.length - 1].endActiveMs;
    const startActiveMs =
      Math.max(0, Math.min(1, startSample / totalDecodedSamples)) * totalActiveMs;
    const endActiveMs =
      Math.max(0, Math.min(1, endSample / totalDecodedSamples)) * totalActiveMs;
    const startMs = lookupActiveMsWallClock(startActiveMs, timelineSnapshot);
    const endMs = Math.max(
      startMs + 100,
      lookupActiveMsWallClock(endActiveMs, timelineSnapshot)
    );
    return { startMs, endMs };
  };

  const scheduleLiveSliceTranscription = (chunkMime: string) => {
    const liveFn = options.liveTranscriber;
    if (!liveFn || freezeLiveCursor) return;

    const snapshotBlobs = [...inMemoryChunkBlobs];
    const timelineSnapshot = [...chunkTimeline];
    liveTranscribeChain = liveTranscribeChain
      .then(async () => {
        if (freezeLiveCursor || snapshotBlobs.length === 0) return;
        const combined = new Blob(snapshotBlobs, {
          type: chunkMime || mimeType,
        });
        const bytes = new Uint8Array(await combined.arrayBuffer());
        const decoded = await decodeContainerBytesTo16kPcm(bytes).catch(
          () => null
        );
        if (!decoded || freezeLiveCursor) return;

        const delta = decoded.pcm16k.subarray(coveredSamples);
        // Require at least ~1.2s of fresh audio per incremental slice
        if (delta.length < 19200) return;

        let sumSq = 0;
        for (let i = 0; i < delta.length; i++) {
          sumSq += delta[i] * delta[i];
        }
        const deltaRms = Math.sqrt(sumSq / delta.length);
        const prevCursor = coveredSamples;
        const nextCursor = decoded.pcm16k.length;
        const wallRange = mapSampleRangeToWallClock(
          decoded.pcm16k.length,
          prevCursor,
          nextCursor,
          timelineSnapshot
        );

        if (deltaRms < 0.0022) {
          if (!freezeLiveCursor) {
            coveredSamples = nextCursor;
            options.onLiveTranscript?.({
              transcript: liveTranscript,
              language: liveLanguage,
              coveredSamples,
              statusText: liveTranscript
                ? "Listening..."
                : "Listening for speech...",
              isTranscribing: false,
            });
          }
          return;
        }

        const wavBuf = encodeFloat32PcmToWavBuffer(delta, 16000);
        const wavBlob = new Blob([wavBuf], { type: "audio/wav" });

        options.onLiveTranscript?.({
          transcript: liveTranscript,
          language: liveLanguage,
          coveredSamples,
          statusText: "Transcribing live...",
          isTranscribing: true,
        });

        const res = await liveFn(wavBlob, delta.length / 16000);
        if (freezeLiveCursor) return;
        coveredSamples = nextCursor;

        if (res && res.transcript.trim() && res.transcript.trim() !== "[inaudible]") {
          liveTranscript = mergeTranscriptWithOverlap(
            liveTranscript,
            res.transcript
          );
          if (res.language) liveLanguage = res.language;

          if (settings.transcriptArchiveEnabled !== false) {
            void hourlyTranscriptArchiver
              .appendFinalizedLiveSegment({
                sessionId,
                sessionTitle: currentSession.title,
                startMs: wallRange.startMs,
                endMs: wallRange.endMs,
                text: res.transcript.trim(),
                language: res.language || liveLanguage,
                ownerId: currentSession.ownerId,
              })
              .catch(() => {});
          }
        }

        options.onLiveTranscript?.({
          transcript: liveTranscript,
          language: liveLanguage,
          coveredSamples,
          statusText: liveTranscript
            ? "Transcribing live"
            : "Listening for speech...",
          isTranscribing: false,
        });
      })
      .catch(() => {
        if (!freezeLiveCursor) {
          options.onLiveTranscript?.({
            transcript: liveTranscript,
            language: liveLanguage,
            coveredSamples,
            statusText: "Audio buffered locally (will finalize on stop)",
            isTranscribing: false,
          });
        }
      });
  };

  recorder.ondataavailable = (event) => {
    if (!event.data || event.data.size === 0) return;
    const blob = event.data;
    const idx = chunkIndex++;
    const nowMs = Date.now();
    const chunkStartMs = lastChunkAtMs;
    const chunkElapsed = Math.max(100, nowMs - lastChunkAtMs);
    lastChunkAtMs = nowMs;
    const chunkMime = blob.type || recorder.mimeType || mimeType;
    inMemoryChunkBlobs.push(blob);
    const startActive = cumulativeChunkActiveMs;
    const endActive = startActive + chunkElapsed;
    cumulativeChunkActiveMs = endActive;
    chunkTimeline.push({
      startActiveMs: startActive,
      endActiveMs: endActive,
      startWallMs: chunkStartMs,
      endWallMs: nowMs,
    });

    pendingWriteChain = pendingWriteChain
      .then(async () => {
        const chunkId = `chunk_${crypto.randomUUID()}`;
        const chunk: AudioChunk = {
          id: chunkId,
          sessionId,
          index: idx,
          mimeType: chunkMime,
          sizeBytes: blob.size,
          durationMs: chunkElapsed,
          createdAt: new Date().toISOString(),
          blob,
        };
        await saveAudioChunk(chunk);

        currentSession = {
          ...currentSession,
          chunkIds: [...currentSession.chunkIds, chunkId],
          totalBytes: currentSession.totalBytes + blob.size,
          durationMs: getElapsedMs(),
          updatedAt: new Date().toISOString(),
        };
        await saveAudioSession(currentSession);
        options.onChunkSaved?.(
          currentSession,
          currentSession.chunkIds.length,
          currentSession.totalBytes
        );

        scheduleLiveSliceTranscription(chunkMime);

        const check = await getStorageStatus(settings.maxStorageMb);
        if (check.isLowStorage && recorder.state === "recording") {
          recorder.stop();
          options.onAutoStoppedLowStorage?.(
            "Recording stopped and saved safely because local storage reached the safety threshold."
          );
        }
      })
      .catch((err: unknown) => {
        recorderErrorMsg =
          err instanceof Error ? err.message : "Failed to persist audio chunk to IndexedDB.";
      });
  };

  recorder.onstop = async () => {
    if (finalized) return;
    finalized = true;
    await pendingWriteChain;
    await Promise.race([
      liveTranscribeChain.catch(() => {}),
      new Promise<void>((r) => setTimeout(r, 2500)),
    ]);
    freezeLiveCursor = true;
    stopTracks();

    const actualDurationMs = Math.max(0, getElapsedMs());
    let retrievedChunks: AudioChunk[] = [];
    let idbSaveVerified = false;
    try {
      retrievedChunks = await getChunksForSession(sessionId);
      const retrievedBytes = retrievedChunks.reduce(
        (acc, c) => acc + (c.blob?.size ?? 0),
        0
      );
      idbSaveVerified =
        retrievedChunks.length === currentSession.chunkIds.length &&
        retrievedBytes === currentSession.totalBytes &&
        retrievedBytes > 0;
    } catch {
      idbSaveVerified = false;
    }

    const { report } = await inspectAndValidateSessionAudio({
      sessionId,
      session: {
        durationMs: actualDurationMs,
        status: "captured",
        totalBytes: currentSession.totalBytes,
      },
      chunks: retrievedChunks,
      idbSaveVerified,
      finalized: true,
      decodeAudio: true,
    });

    if (recorderErrorMsg && report.isValidForProcessing) {
      report.validationFailureReason = recorderErrorMsg;
    }

    const isValid =
      !recorderErrorMsg &&
      retrievedChunks.length > 0 &&
      idbSaveVerified &&
      report.isValidForProcessing;

    if (!isValid) {
      recordAudioDiagnostic({
        ...report,
        isValidForProcessing: false,
        validationFailureReason:
          recorderErrorMsg ||
          report.validationFailureReason ||
          "Recording captured no valid decodable audio.",
      });
    }

    console.info("[BrainCastle][AudioCapture] Session finalized", {
      recordingId: sessionId,
      chunkCount: retrievedChunks.length,
      blobSize: report.totalBytes,
      retrievedBlobSize: report.retrievedBlobSize,
      mimeType: report.mimeType,
      normalizedMime: report.normalizedMime,
      recordingDurationMs: actualDurationMs,
      decodedDurationSec: report.decodedDurationSec,
      decodeStatus: report.decodeStatus,
      idbSaveVerified,
      finalized: true,
      valid: isValid,
    });

    currentSession = {
      ...currentSession,
      durationMs: actualDurationMs,
      totalBytes: report.totalBytes,
      validationError: isValid
        ? undefined
        : recorderErrorMsg ||
          report.validationFailureReason ||
          "Captured audio was empty or invalid.",
      status: isValid ? "captured" : "failed",
      updatedAt: new Date().toISOString(),
    };
    await saveAudioSession(currentSession);
    if (settings.transcriptArchiveEnabled !== false) {
      await hourlyTranscriptArchiver
        .reconcileAndEndSession({
          sessionId,
          finalFullTranscript: liveTranscript,
          endedAtMs: Date.now(),
          language: liveLanguage,
          ownerId: currentSession.ownerId,
        })
        .catch(() => {});
    }
    stoppedResolve?.(currentSession);
  };

  const timesliceMs = options.liveTranscriber
    ? 4000
    : Math.max(5, settings.chunkDurationSec) * 1000;
  recorder.start(timesliceMs);

  const supportsPause =
    typeof recorder.pause === "function" &&
    typeof recorder.resume === "function";

  return {
    session: currentSession,
    supportsPause,
    isPaused: () => paused,
    getElapsedMs,
    getChunkCount: () => currentSession.chunkIds.length,
    getLiveTranscriptState: () => ({
      transcript: liveTranscript,
      language: liveLanguage,
      coveredSamples,
    }),
    pause: () => {
      if (!supportsPause || recorder.state !== "recording") return false;
      recorder.pause();
      accumulatedActiveMs += Date.now() - activeStartMs;
      paused = true;
      hourlyTranscriptArchiver.setRecordingPaused(true);
      return true;
    },
    resume: () => {
      if (!supportsPause || recorder.state !== "paused") return false;
      recorder.resume();
      activeStartMs = Date.now();
      lastChunkAtMs = activeStartMs;
      paused = false;
      hourlyTranscriptArchiver.setRecordingPaused(false);
      return true;
    },
    stop: () => {
      if (stopPromise) return stopPromise;
      stopPromise = new Promise<AudioSession>((resolve) => {
        if (recorder.state === "inactive") {
          void pendingWriteChain.then(() => resolve(currentSession));
          return;
        }
        stoppedResolve = resolve;
        recorder.stop();
      });
      return stopPromise;
    },
  };
}

export async function importAudioFileSession(options: {
  file: File;
  title?: string;
  consentContext: string;
  settings: UserSettings;
}): Promise<AudioSession> {
  const { file, settings } = options;
  const storage = await getStorageStatus(settings.maxStorageMb);
  if (storage.isLowStorage) {
    throw new Error("Local storage is near capacity. Free temporary space first.");
  }

  if (file.size === 0) {
    throw new Error("Selected audio file is empty (0 bytes).");
  }

  if (file.size > 20 * 1024 * 1024) {
    throw new Error(
      "Audio file exceeds the 20 MB browser chunk limit. Please split or compress the recording first."
    );
  }

  const sessionId = `sess_${crypto.randomUUID()}`;
  const chunkId = `chunk_${crypto.randomUUID()}`;
  const now = new Date().toISOString();

  const chunk: AudioChunk = {
    id: chunkId,
    sessionId,
    index: 0,
    mimeType: file.type || "audio/mpeg",
    sizeBytes: file.size,
    durationMs: 0,
    createdAt: now,
    blob: file,
  };
  await saveAudioChunk(chunk);

  const retrievedChunks = await getChunksForSession(sessionId);
  const idbSaveVerified =
    retrievedChunks.length === 1 &&
    retrievedChunks[0]?.blob?.size === file.size;

  const { report } = await inspectAndValidateSessionAudio({
    sessionId,
    session: {
      durationMs: 0,
      status: "captured",
      totalBytes: file.size,
    },
    chunks: retrievedChunks,
    idbSaveVerified,
    finalized: true,
    decodeAudio: true,
  });

  const session: AudioSession = {
    id: sessionId,
    title: options.title?.trim() || file.name.replace(/\.[^.]+$/, ""),
    sourceType: "imported_file",
    consentConfirmed: true,
    consentContext: options.consentContext,
    createdAt: now,
    updatedAt: now,
    durationMs: Math.round((report.decodedDurationSec ?? 0) * 1000),
    totalBytes: file.size,
    chunkIds: [chunkId],
    validationError: report.isValidForProcessing
      ? undefined
      : report.validationFailureReason,
    status: report.isValidForProcessing ? "captured" : "failed",
  };
  await saveAudioSession(session);
  return session;
}

export async function createTextNoteSession(options: {
  title: string;
  text: string;
  sourceType?: "text_note" | "demo_sample";
}): Promise<AudioSession> {
  const now = new Date().toISOString();
  const session: AudioSession = {
    id: `sess_${crypto.randomUUID()}`,
    title: options.title.trim() || "Spoken Note Transcript",
    sourceType: options.sourceType ?? "text_note",
    consentConfirmed: true,
    consentContext: "User-entered note or sample fixture",
    createdAt: now,
    updatedAt: now,
    durationMs: 0,
    totalBytes: new Blob([options.text]).size,
    chunkIds: [],
    rawTextInput: options.text,
    status: "captured",
  };
  await saveAudioSession(session);
  return session;
}
