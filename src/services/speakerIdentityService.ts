import {
  getActiveOwnerProfile,
  getAllSpeakerProfiles,
  getNextUnknownSpeakerNumber,
  getOwnerProfileById,
  saveIdentityEvent,
  saveOwnerProfile,
  saveSpeakerProfile,
  saveSpeakerSampleClip,
  upsertContextEntitiesBatch,
} from "../db/indexedDb";
import {
  SpeakerMatchStatus,
  SpeakerProfile,
  SpeakerSampleClip,
  SpeakerSegment,
  UserSettings,
} from "../types/brainCastle";
import {
  DiarizationResult,
  TARGET_SAMPLE_RATE,
  VOICEPRINT_METHOD,
  cosineSimilarity,
  extractAcousticVoiceprint,
} from "./speakerDiarization";
import {
  decryptBytesFromVault,
  decryptFloatVector,
  encodePcm16kToWavBytes,
  encryptBytesForVault,
  encryptFloatVector,
} from "./voiceCryptoVault";

export const MATCH_THRESHOLD_CONFIRMED = 0.88;
export const MATCH_THRESHOLD_PROBABLE = 0.79;
export const MARGIN_AMBIGUITY_MIN = 0.04;

export interface SpeakerIdentificationSummary {
  segments: SpeakerSegment[];
  speakerTranscript: string;
  matchedSpeakerIds: string[];
  matchedSpeakerNames: string[];
  newlyCreatedProfiles: SpeakerProfile[];
  probableConfirmationsNeeded: number;
}

/**
 * Enrolls or updates the consenting primary owner's local voiceprint.
 * Validates voiced duration & noise floor before sealing the embedding
 * and 5s verification WAV clip via local AES-GCM WebCrypto encryption.
 * Links the speaker profile permanently to the ownerId and records identity audit history.
 */
export async function enrollPrimarySpeakerFromAudio(options: {
  pcm: Float32Array;
  ownerId?: string;
  displayName?: string;
  sampleWords?: string;
}): Promise<{ profile: SpeakerProfile; sampleClip: SpeakerSampleClip }> {
  const vp = extractAcousticVoiceprint(options.pcm, TARGET_SAMPLE_RATE);
  if (vp.qualityStatus === "unsuitable" || vp.embedding.length === 0) {
    throw new Error(
      vp.qualityReason ||
        "Voice sample did not contain enough clear speech. Speak cleanly for at least 3 seconds."
    );
  }

  const activeOwner = options.ownerId
    ? await getOwnerProfileById(options.ownerId)
    : await getActiveOwnerProfile();
  const resolvedOwnerId = options.ownerId || activeOwner?.id || "";

  const now = new Date().toISOString();
  const displayName =
    options.displayName?.trim() || activeOwner?.displayName || "Primary User";
  const existingProfiles = await getAllSpeakerProfiles(
    resolvedOwnerId || undefined
  );
  const existingPrimary = existingProfiles.find((p) => p.isPrimaryUser);

  const encryptedVec = await encryptFloatVector(vp.embedding);
  const clipPcm = options.pcm.subarray(
    0,
    Math.min(options.pcm.length, 5 * TARGET_SAMPLE_RATE)
  );
  const wavBytes = encodePcm16kToWavBytes(clipPcm);
  const encryptedClip = await encryptBytesForVault(wavBytes);

  const profileId =
    existingPrimary?.id ?? `speaker_primary_${crypto.randomUUID().slice(0, 8)}`;
  const clipId = `clip_${crypto.randomUUID()}`;

  const [personEnt] = await upsertContextEntitiesBatch(
    [
      {
        type: "person",
        name: displayName,
        summary: `Device owner & primary enrolled voice (${displayName}).`,
        linkedSpeakerId: profileId,
        confidence: 0.98,
        epistemicStatus: "directly_stated",
        note: existingPrimary
          ? "Primary speaker voiceprint re-enrolled locally"
          : "Primary speaker voiceprint enrolled locally",
      },
    ],
    resolvedOwnerId || undefined
  );

  const sampleClip: SpeakerSampleClip = {
    id: clipId,
    ownerId: resolvedOwnerId || undefined,
    speakerId: profileId,
    durationSec: Number((clipPcm.length / TARGET_SAMPLE_RATE).toFixed(2)),
    voicedDurationSec: vp.voicedDurationSec,
    snrEstimateDb: vp.snrEstimateDb,
    qualityStatus: "good",
    recognizedWords:
      options.sampleWords || "Hi, this is my voice for Brain Castle.",
    mimeType: "audio/wav",
    encryptedAudioBlob: encryptedClip,
    createdAt: now,
  };

  const profile: SpeakerProfile = {
    id: profileId,
    ownerId: resolvedOwnerId || undefined,
    displayName,
    isPrimaryUser: true,
    profileStatus: "confirmed_primary",
    consentStatus: "consented_local_only",
    enrollmentDate: existingPrimary?.enrollmentDate ?? now,
    firstEncounteredAt: existingPrimary?.firstEncounteredAt ?? now,
    lastSeenAt: now,
    sampleSnippetWords: sampleClip.recognizedWords,
    linkedPersonEntityId: personEnt?.id ?? existingPrimary?.linkedPersonEntityId,
    sampleCount: (existingPrimary?.sampleCount ?? 0) + 1,
    voiceEmbeddingEncrypted: encryptedVec,
    embeddingDims: vp.embedding.length,
    extractionMethod: VOICEPRINT_METHOD,
    sampleClipId: clipId,
    sampleQuality: "good",
    createdAt: existingPrimary?.createdAt ?? now,
    updatedAt: now,
  };

  await saveSpeakerSampleClip(sampleClip, resolvedOwnerId || undefined);
  await saveSpeakerProfile(profile, resolvedOwnerId || undefined);

  if (activeOwner) {
    await saveOwnerProfile({
      ...activeOwner,
      displayName: activeOwner.displayName || displayName,
      primarySpeakerId: profile.id,
      onboardingStepCompleted: Math.max(activeOwner.onboardingStepCompleted, 3),
    });
  }

  await saveIdentityEvent(
    {
      id: `idev_${crypto.randomUUID()}`,
      ownerId: resolvedOwnerId || undefined,
      action: existingPrimary ? "re_enroll_primary" : "enroll_primary",
      timestamp: now,
      sourceSpeakerId: profile.id,
      description: existingPrimary
        ? `Re-enrolled primary owner voiceprint for "${displayName}"`
        : `Enrolled primary owner voiceprint for "${displayName}"`,
      snapshotBefore: JSON.stringify({
        profiles: existingPrimary ? [existingPrimary] : [],
      }),
      undone: false,
    },
    resolvedOwnerId || undefined
  );

  return { profile, sampleClip };
}

/**
 * Generates an ephemeral in-memory ObjectURL for an encrypted WAV sample clip
 * so the user can listen and confirm or name an unidentified speaker locally.
 */
export async function decryptSpeakerSampleAudioUrl(
  clip: SpeakerSampleClip
): Promise<string> {
  if (!clip.encryptedAudioBlob) {
    throw new Error("No stored sample clip audio exists for this speaker.");
  }
  const bytes = await decryptBytesFromVault(clip.encryptedAudioBlob);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: clip.mimeType || "audio/wav" });
  return URL.createObjectURL(blob);
}

/**
 * Matches diarized speaker clusters against locally consented encrypted voiceprints
 * with strict confidence + runner-up margin rules. Unsuitable/noisy/overlapping clips
 * refuse forced identity guesses, and unknown clean speakers receive sequential IDs
 * (`Speaker 004`, `Speaker 005`...) with an optional encrypted ~5s sample clip.
 */
export async function identifyDiarizedSpeakers(options: {
  diarization: DiarizationResult;
  conversationId: string;
  conversationTitle: string;
  capturedAt: string;
  settings: UserSettings;
}): Promise<SpeakerIdentificationSummary> {
  const { diarization, conversationId, conversationTitle, capturedAt, settings } =
    options;

  if (diarization.turns.length === 0) {
    return {
      segments: [],
      speakerTranscript: "",
      matchedSpeakerIds: [],
      matchedSpeakerNames: [],
      newlyCreatedProfiles: [],
      probableConfirmationsNeeded: 0,
    };
  }

  const allProfiles = await getAllSpeakerProfiles();
  const consentedProfiles = allProfiles.filter(
    (p) =>
      (p.consentStatus === "consented_local_only" || p.profileStatus === "unidentified") &&
      p.voiceEmbeddingEncrypted
  );

  const decryptedVectors = new Map<string, number[]>();
  for (const p of consentedProfiles) {
    if (!p.voiceEmbeddingEncrypted) continue;
    try {
      const vec = await decryptFloatVector(p.voiceEmbeddingEncrypted);
      if (vec.length > 0) decryptedVectors.set(p.id, vec);
    } catch {
      // Skip corrupted or rotated key vector cleanly
    }
  }

  const labelResolution = new Map<
    string,
    {
      speakerId?: string;
      displayName: string;
      matchStatus: SpeakerMatchStatus;
      similarityScore?: number;
      confidence: number;
      needsConfirmation: boolean;
    }
  >();

  const newlyCreatedProfiles: SpeakerProfile[] = [];
  let nextUnknownNum = await getNextUnknownSpeakerNumber();
  const retentionDays = settings.speakerSampleRetentionDays ?? 30;
  const expiresAt =
    retentionDays > 0
      ? new Date(Date.now() + retentionDays * 86400 * 1000).toISOString()
      : undefined;

  for (const [label, embedding] of diarization.clusterEmbeddings.entries()) {
    const clipMeta = diarization.clusterReferenceClips.get(label);

    // Gate 1: Unsuitable / noisy / < 1.8s clip -> refuse forced identity guess or bogus enrollment
    if (!clipMeta || clipMeta.qualityStatus === "unsuitable" || embedding.length === 0) {
      labelResolution.set(label, {
        displayName: "Uncertain Speaker",
        matchStatus: "uncertain_overlapping",
        confidence: 0.25,
        needsConfirmation: true,
      });
      continue;
    }

    // Score against existing profiles
    const candidates: Array<{ profile: SpeakerProfile; sim: number }> = [];
    for (const p of consentedProfiles) {
      const vec = decryptedVectors.get(p.id);
      if (!vec || vec.length !== embedding.length) continue;
      candidates.push({ profile: p, sim: cosineSimilarity(embedding, vec) });
    }
    candidates.sort((a, b) => b.sim - a.sim);

    const best = candidates[0];
    const second = candidates[1];
    const margin = best && second ? best.sim - second.sim : 1.0;

    if (
      best &&
      best.sim >= MATCH_THRESHOLD_CONFIRMED &&
      margin >= MARGIN_AMBIGUITY_MIN &&
      (best.profile.profileStatus === "confirmed_primary" ||
        best.profile.profileStatus === "confirmed" ||
        best.profile.profileStatus === "unidentified")
    ) {
      const status: SpeakerMatchStatus = best.profile.isPrimaryUser
        ? "confirmed_primary"
        : best.profile.profileStatus === "confirmed"
        ? "confirmed"
        : "unknown";

      // Update lastSeen & sampleCount cleanly
      await saveSpeakerProfile({
        ...best.profile,
        lastSeenAt: capturedAt,
        sampleCount: best.profile.sampleCount + 1,
      });

      labelResolution.set(label, {
        speakerId: best.profile.id,
        displayName: best.profile.displayName,
        matchStatus: status,
        similarityScore: Number(best.sim.toFixed(3)),
        confidence: Number(Math.min(0.99, best.sim).toFixed(2)),
        needsConfirmation: false,
      });
      continue;
    }

    // Ambiguous / similar voice band -> Probable Match requiring explicit confirmation
    if (best && best.sim >= MATCH_THRESHOLD_PROBABLE) {
      labelResolution.set(label, {
        speakerId: best.profile.id,
        displayName: `Probably ${best.profile.displayName}?`,
        matchStatus: "probable_match",
        similarityScore: Number(best.sim.toFixed(3)),
        confidence: Number(best.sim.toFixed(2)),
        needsConfirmation: true,
      });
      continue;
    }

    // Unknown speaker -> Assign sequential persistent ID (Speaker 004, Speaker 005...)
    const speakerNumStr = String(nextUnknownNum).padStart(3, "0");
    nextUnknownNum += 1;
    const newLabel = `Speaker ${speakerNumStr}`;
    const newProfileId = `speaker_${speakerNumStr}_${crypto.randomUUID().slice(0, 6)}`;
    const now = new Date().toISOString();
    const encryptedVec = await encryptFloatVector(embedding);

    let savedClipId: string | undefined;
    if (settings.storeUnknownSpeakerSamples !== false && clipMeta.pcm.length > 0) {
      const wavBytes = encodePcm16kToWavBytes(clipMeta.pcm);
      const encryptedAudioBlob = await encryptBytesForVault(wavBytes);
      const clipId = `clip_${crypto.randomUUID()}`;
      await saveSpeakerSampleClip({
        id: clipId,
        speakerId: newProfileId,
        conversationId,
        durationSec: clipMeta.durationSec,
        voicedDurationSec: clipMeta.voicedDurationSec,
        snrEstimateDb: clipMeta.snrEstimateDb,
        qualityStatus: clipMeta.qualityStatus,
        qualityReason: clipMeta.qualityReason,
        recognizedWords: clipMeta.sampleWords,
        mimeType: "audio/wav",
        encryptedAudioBlob,
        createdAt: now,
        expiresAt,
      });
      savedClipId = clipId;
    }

    const newProfile: SpeakerProfile = {
      id: newProfileId,
      displayName: newLabel,
      isPrimaryUser: false,
      profileStatus: "unidentified",
      consentStatus: "unidentified_pending",
      firstEncounteredAt: capturedAt,
      lastSeenAt: capturedAt,
      firstConversationId: conversationId,
      firstConversationTitle: conversationTitle,
      sampleSnippetWords: clipMeta.sampleWords,
      sampleCount: 1,
      voiceEmbeddingEncrypted: encryptedVec,
      embeddingDims: embedding.length,
      extractionMethod: VOICEPRINT_METHOD,
      sampleClipId: savedClipId,
      sampleQuality: clipMeta.qualityStatus,
      sampleQualityReason: clipMeta.qualityReason,
      createdAt: now,
      updatedAt: now,
    };

    await saveSpeakerProfile(newProfile);
    newlyCreatedProfiles.push(newProfile);
    consentedProfiles.push(newProfile);
    decryptedVectors.set(newProfile.id, embedding);

    labelResolution.set(label, {
      speakerId: newProfile.id,
      displayName: newLabel,
      matchStatus: "unknown",
      confidence: 0.72,
      needsConfirmation: false,
    });
  }

  const segments: SpeakerSegment[] = diarization.turns.map((t) => {
    const res = labelResolution.get(t.diarizationLabel) ?? {
      displayName: t.diarizationLabel,
      matchStatus: "unknown" as const,
      confidence: 0.5,
      needsConfirmation: false,
    };
    return {
      id: t.id,
      startSec: t.startSec,
      endSec: t.endSec,
      text: t.text,
      diarizationLabel: t.diarizationLabel,
      speakerId: res.speakerId,
      speakerDisplayName: res.displayName,
      matchStatus: res.matchStatus,
      similarityScore: res.similarityScore,
      confidence: res.confidence,
      needsConfirmation: res.needsConfirmation,
    };
  });

  const speakerTranscript = segments
    .filter((s) => s.text.trim().length > 0)
    .map((s) => `${s.speakerDisplayName || s.diarizationLabel}: ${s.text}`)
    .join("\n");

  const matchedSpeakerIds = Array.from(
    new Set(segments.map((s) => s.speakerId).filter((x): x is string => Boolean(x)))
  );
  const matchedSpeakerNames = Array.from(
    new Set(
      segments
        .map((s) => s.speakerDisplayName?.replace(/^Probably\s+|\?$/g, ""))
        .filter((x): x is string => Boolean(x && x !== "Uncertain Speaker"))
    )
  );
  const probableConfirmationsNeeded = segments.filter(
    (s) => s.matchStatus === "probable_match"
  ).length;

  return {
    segments,
    speakerTranscript,
    matchedSpeakerIds,
    matchedSpeakerNames,
    newlyCreatedProfiles,
    probableConfirmationsNeeded,
  };
}

/**
 * Parses text-only multi-speaker notes formatted with "Name: utterance" lines
 * cleanly into SpeakerSegments when no audio binary chunks exist (e.g., typed
 * notes or simulated transcripts).
 */
export function parseTextSpeakerSegments(
  transcript: string,
  knownProfiles: SpeakerProfile[]
): {
  segments: SpeakerSegment[];
  speakerTranscript: string;
  matchedSpeakerIds: string[];
  matchedSpeakerNames: string[];
} {
  const lines = transcript
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const byLowerName = new Map(
    knownProfiles.map((p) => [p.displayName.toLowerCase(), p])
  );
  const segments: SpeakerSegment[] = [];
  let cursorSec = 0;

  for (let i = 0; i < lines.length; i++) {
    const m = /^([A-Z][\w\s]{1,28}):\s+(.+)$/.exec(lines[i]);
    if (m) {
      const rawSpeaker = m[1].trim();
      const text = m[2].trim();
      const matched = byLowerName.get(rawSpeaker.toLowerCase());
      const dur = Math.max(2, Math.round(text.split(/\s+/).length / 2.4));
      segments.push({
        id: `seg_txt_${i + 1}`,
        startSec: cursorSec,
        endSec: cursorSec + dur,
        text,
        diarizationLabel: rawSpeaker,
        speakerId: matched?.id,
        speakerDisplayName: matched?.displayName ?? rawSpeaker,
        matchStatus: matched
          ? matched.isPrimaryUser
            ? "confirmed_primary"
            : "confirmed"
          : "unknown",
        confidence: matched ? 0.9 : 0.65,
        needsConfirmation: !matched,
      });
      cursorSec += dur;
    } else {
      const dur = Math.max(2, Math.round(lines[i].split(/\s+/).length / 2.4));
      const primary = knownProfiles.find((p) => p.isPrimaryUser);
      segments.push({
        id: `seg_txt_${i + 1}`,
        startSec: cursorSec,
        endSec: cursorSec + dur,
        text: lines[i],
        diarizationLabel: primary?.displayName || "Speaker 001",
        speakerId: primary?.id,
        speakerDisplayName: primary?.displayName,
        matchStatus: primary ? "confirmed_primary" : "unknown",
        confidence: primary ? 0.72 : 0.5,
      });
      cursorSec += dur;
    }
  }

  return {
    segments,
    speakerTranscript: transcript,
    matchedSpeakerIds: Array.from(
      new Set(segments.map((s) => s.speakerId).filter((x): x is string => Boolean(x)))
    ),
    matchedSpeakerNames: Array.from(
      new Set(
        segments
          .map((s) => s.speakerDisplayName)
          .filter((x): x is string => Boolean(x))
      )
    ),
  };
}
