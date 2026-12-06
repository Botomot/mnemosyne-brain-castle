import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Castle,
  Check,
  Cloud,
  FileText,
  HardDrive,
  Lightbulb,
  Lock,
  Mic,
  Play,
  Shield,
  Square,
  UserCheck,
  Volume2,
  X,
} from "lucide-react";
import { enrollPrimarySpeakerFromAudio } from "../services/speakerIdentityService";
import { decodeBlobTo16kPcmSafe } from "../services/speakerDiarization";
import { generatePermanentOwnerId } from "../db/indexedDb";
import { OwnerProfile, OwnerStorageMode } from "../types/brainCastle";

export type OnboardingStepId =
  | "entrance"
  | "owner_profile"
  | "storage_login"
  | "voice_enrollment"
  | "castle_init";

interface WelcomeOnboardingModalProps {
  firebaseConfigured: boolean;
  existingMemoryCount: number;
  existingOwner: OwnerProfile | null;
  initialStep?: OnboardingStepId;
  standaloneVoiceMode?: boolean;
  onSaveOwnerDraft: (options: {
    ownerId: string;
    displayName: string;
    onboardingStepCompleted?: number;
  }) => Promise<OwnerProfile>;
  onSaveStorageConfig: (options: {
    ownerId: string;
    mode: OwnerStorageMode;
    cloudSyncEnabled: boolean;
    localArchiveEnabled: boolean;
  }) => Promise<OwnerProfile>;
  onLinkGoogleAccount: (ownerId: string) => Promise<OwnerProfile>;
  onUnlinkGoogleAccount: (ownerId: string) => Promise<OwnerProfile>;
  onCompleteOnboarding: (ownerId: string) => Promise<void>;
  onVoiceEnrolled?: (displayName: string, speakerId: string) => void;
  onCloseDirect?: () => void;
}

const ENROLLMENT_PROMPT =
  "Hi, this is my voice for Brain Castle. I am recording a clear voice sample in a quiet room so my memory castle can recognize when I am speaking during real conversations. Every project, lesson, decision, and daily transcript belongs strictly to my private sanctuary on this device.";

const WINGS_SUMMARY = [
  { name: "Knowledge Library", icon: BookOpen, color: "#5FA88F" },
  { name: "Idea Workshop", icon: Lightbulb, color: "#D4A353" },
  { name: "Experience Archive", icon: FileText, color: "#7C97C9" },
  { name: "Identity Chamber", icon: UserCheck, color: "#A78BFA" },
  { name: "Unsorted Hall", icon: Castle, color: "#9CA3B8" },
  { name: "Temporary Vault", icon: HardDrive, color: "#7FA896" },
];

export const WelcomeOnboardingModal: React.FC<WelcomeOnboardingModalProps> = ({
  firebaseConfigured,
  existingMemoryCount,
  existingOwner,
  initialStep = "entrance",
  standaloneVoiceMode = false,
  onSaveOwnerDraft,
  onSaveStorageConfig,
  onLinkGoogleAccount,
  onUnlinkGoogleAccount,
  onCompleteOnboarding,
  onVoiceEnrolled,
  onCloseDirect,
}) => {
  const [step, setStep] = useState<OnboardingStepId>(initialStep);
  const [busy, setBusy] = useState<
    "owner" | "google" | "storage" | "saving_voice" | "completing" | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  // Permanent single-owner identity locked once per onboarding flow
  const initialOwnerId = useMemo(
    () => existingOwner?.id || generatePermanentOwnerId(),
    [existingOwner?.id]
  );
  const [ownerId, setOwnerId] = useState<string>(initialOwnerId);
  const [ownerName, setOwnerName] = useState<string>(
    existingOwner?.displayName || ""
  );

  // Step 2: Separated Storage Mode vs Cloud Sync
  const [storageMode, setStorageMode] = useState<OwnerStorageMode>(
    existingOwner?.storageConfig.mode ?? "local_only"
  );
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState<boolean>(
    existingOwner?.storageConfig.cloudSyncEnabled ?? false
  );
  const [localArchiveEnabled, setLocalArchiveEnabled] = useState<boolean>(
    existingOwner?.storageConfig.localArchiveEnabled ?? true
  );
  const [linkedEmail, setLinkedEmail] = useState<string | undefined>(
    existingOwner?.linkedEmail
  );
  const [linkedGoogleUid, setLinkedGoogleUid] = useState<string | undefined>(
    existingOwner?.linkedGoogleUid
  );

  // Step 3: Voice enrollment state
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [voiceOwnedConfirmed, setVoiceOwnedConfirmed] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [enrolledSpeakerId, setEnrolledSpeakerId] = useState<
    string | undefined
  >(existingOwner?.primarySpeakerId);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const cancelledCaptureRef = useRef<boolean>(false);

  useEffect(() => {
    if (existingOwner) {
      setOwnerId(existingOwner.id);
      if (existingOwner.displayName && !ownerName) {
        setOwnerName(existingOwner.displayName);
      }
      setLinkedEmail(existingOwner.linkedEmail);
      setLinkedGoogleUid(existingOwner.linkedGoogleUid);
      if (existingOwner.primarySpeakerId) {
        setEnrolledSpeakerId(existingOwner.primarySpeakerId);
      }
    }
  }, [existingOwner]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioCtxRef.current?.close().catch(() => {});
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [recordedUrl]);

  const stopVoiceCapture = (discard = false) => {
    cancelledCaptureRef.current = discard;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setIsRecording(false);
    setMicLevel(0);
    if (discard) {
      chunksRef.current = [];
      setRecordedBlob(null);
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
        setRecordedUrl(null);
      }
      setVoiceOwnedConfirmed(false);
      setElapsedSec(0);
    }
  };

  const handleStep1OwnerSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = ownerName.trim();
    if (trimmed.length < 2) {
      setError("Please enter an owner display name (at least 2 characters).");
      return;
    }
    setBusy("owner");
    try {
      const saved = await onSaveOwnerDraft({
        ownerId,
        displayName: trimmed,
        onboardingStepCompleted: 1,
      });
      setOwnerId(saved.id);
      setOwnerName(saved.displayName);
      setStep("storage_login");
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not initialize local owner profile."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleLinkGoogle = async () => {
    setError(null);
    if (!firebaseConfigured) {
      setError(
        "Google Sign-In is unavailable in this environment. Continue in Local-Only mode without an account."
      );
      return;
    }
    setBusy("google");
    try {
      // Ensure owner profile draft exists before linking Google
      const drafted = await onSaveOwnerDraft({
        ownerId,
        displayName: ownerName.trim() || "Castle Keeper",
        onboardingStepCompleted: 1,
      });
      const updated = await onLinkGoogleAccount(drafted.id);
      setOwnerId(updated.id);
      setOwnerName(updated.displayName);
      setStorageMode("google_linked");
      setLinkedEmail(updated.linkedEmail);
      setLinkedGoogleUid(updated.linkedGoogleUid);
      // Keep Cloud Sync strictly OFF by default until the owner explicitly turns it on
      setCloudSyncEnabled(updated.storageConfig.cloudSyncEnabled);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Google Sign-In was cancelled or failed. Your local owner profile remains intact."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSwitchToLocalMode = async () => {
    setError(null);
    setStorageMode("local_only");
    setCloudSyncEnabled(false);
    if (linkedGoogleUid) {
      setBusy("storage");
      try {
        const updated = await onUnlinkGoogleAccount(ownerId);
        setLinkedEmail(updated.linkedEmail);
        setLinkedGoogleUid(updated.linkedGoogleUid);
      } catch {
        // Non-blocking fallback
      } finally {
        setBusy(null);
      }
    }
  };

  const handleStep2StorageSubmit = async () => {
    setError(null);
    if (storageMode === "google_linked" && !linkedGoogleUid) {
      setError(
        "Sign in with Google above or switch to Local-Only Mode to continue offline."
      );
      return;
    }
    setBusy("storage");
    try {
      await onSaveStorageConfig({
        ownerId,
        mode: storageMode,
        cloudSyncEnabled:
          storageMode === "google_linked" ? cloudSyncEnabled : false,
        localArchiveEnabled,
      });
      setStep("voice_enrollment");
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save storage preferences."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleStartVoiceSample = async () => {
    setError(null);
    if (!voiceConsent) {
      setError(
        "Please read the biometric privacy terms and check consent before recording."
      );
      return;
    }
    try {
      cancelledCaptureRef.current = false;
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
        setRecordedUrl(null);
      }
      setRecordedBlob(null);
      setVoiceOwnedConfirmed(false);
      chunksRef.current = [];

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: false,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);
        const tickMeter = () => {
          analyser.getByteTimeDomainData(data);
          let peak = 0;
          for (let i = 0; i < data.length; i++) {
            const amp = Math.abs((data[i] - 128) / 128);
            if (amp > peak) peak = amp;
          }
          setMicLevel(Math.min(1, peak * 3.2));
          rafRef.current = requestAnimationFrame(tickMeter);
        };
        tickMeter();
      }

      const mr = new MediaRecorder(stream);
      recorderRef.current = mr;
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = () => {
        if (cancelledCaptureRef.current) {
          chunksRef.current = [];
          return;
        }
        const blob = new Blob(chunksRef.current, {
          type: mr.mimeType || "audio/webm",
        });
        setRecordedBlob(blob);
        setRecordedUrl(URL.createObjectURL(blob));
      };

      mr.start(300);
      setIsRecording(true);
      setElapsedSec(0);
      const startedAt = Date.now();
      timerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - startedAt) / 1000);
        setElapsedSec(sec);
        if (sec >= 30) {
          stopVoiceCapture(false);
        }
      }, 250);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Microphone access was denied or unavailable."
      );
      stopVoiceCapture(true);
    }
  };

  const handleSaveVoiceprint = async () => {
    if (!recordedBlob) return;
    if (!voiceOwnedConfirmed) {
      setError(
        "Please play back or review the sample and confirm that this recording belongs to you."
      );
      return;
    }
    setError(null);
    setBusy("saving_voice");
    try {
      const pcm = await decodeBlobTo16kPcmSafe(recordedBlob);
      const { profile } = await enrollPrimarySpeakerFromAudio({
        pcm,
        ownerId,
        displayName: ownerName.trim() || "Primary User",
        sampleWords: ENROLLMENT_PROMPT,
      });
      setEnrolledSpeakerId(profile.id);
      onVoiceEnrolled?.(profile.displayName, profile.id);
      if (standaloneVoiceMode) {
        onCloseDirect?.();
      } else {
        setStep("castle_init");
      }
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not extract voiceprint. Speak clearly in a quiet place for 20–30 seconds."
      );
    } finally {
      setBusy(null);
    }
  };

  const handleSkipOrCancelVoice = () => {
    if (isRecording) stopVoiceCapture(true);
    setRecordedBlob(null);
    setVoiceOwnedConfirmed(false);
    setError(null);
    if (standaloneVoiceMode && onCloseDirect) {
      onCloseDirect();
    } else {
      setStep("castle_init");
    }
  };

  const handleFinishCastleInit = async () => {
    setError(null);
    setBusy("completing");
    try {
      await onCompleteOnboarding(ownerId);
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not finalize castle initialization."
      );
      setBusy(null);
    }
  };

  const stepIndex =
    step === "owner_profile"
      ? 1
      : step === "storage_login"
      ? 2
      : step === "voice_enrollment"
      ? 3
      : step === "castle_init"
      ? 4
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090F]/95 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-castle-title"
    >
      <div className="max-h-[92dvh] w-full max-w-[520px] overflow-y-auto rounded-2xl border border-[#D4A353]/25 bg-[#101420] p-6 shadow-2xl sm:p-8">
        {/* Progress Header (steps 1..4 when in onboarding sequence) */}
        {stepIndex > 0 && !standaloneVoiceMode && (
          <div className="mb-6">
            <div className="flex items-center justify-between text-xs font-medium text-[#A9B0C4]">
              <span>Step {stepIndex} of 4 · Sanctuary Setup</span>
              <span className="font-mono text-[11px] text-[#7E869B]">
                {ownerId.slice(0, 14)}…
              </span>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className={`h-1.5 rounded-sm transition-colors ${
                    idx <= stepIndex ? "bg-[#D4A353]" : "bg-white/10"
                  }`}
                />
              ))}
            </div>
          </div>
        )}

        {/* STAGE 0: CASTLE ENTRANCE GATE */}
        {step === "entrance" && (
          <div className="text-center">
            <img
              src="./branding/mnemosyne-logo.png"
              alt="MNEMOSYNE: Brain Castle"
              className="mx-auto h-32 w-32 object-contain drop-shadow-[0_10px_28px_rgba(212,163,83,0.28)] sm:h-36 sm:w-36"
            />

            <div className="mt-3 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#D4A353]">
              MNEMOSYNE · Version 1.0.0
            </div>

            <h1
              id="welcome-castle-title"
              className="mt-2 font-display text-3xl font-semibold tracking-tight text-[#F6F0E4] sm:text-4xl"
            >
              The Gates of MNEMOSYNE: Brain Castle
            </h1>

            <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-[#C2C7D6]">
              Establish your permanent castle keeper identity and private storage
              vault before entering the six memory wings.
            </p>

            <div className="mt-6 space-y-2.5 rounded-xl border border-white/10 bg-[#151A29] p-4 text-left text-xs text-[#C7C2B6]">
              <div className="flex items-start gap-2.5">
                <Shield className="mt-0.5 h-4 w-4 shrink-0 text-[#D4A353]" aria-hidden="true" />
                <span>
                  <strong className="text-[#F5EFE2]">Single-Owner Sanctuary:</strong>{" "}
                  Your permanent Owner ID isolates all memories, speakers, and
                  daily transcripts locally on this device.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#7FA896]" aria-hidden="true" />
                <span>
                  <strong className="text-[#F5EFE2]">Local-First Privacy:</strong>{" "}
                  Works completely offline with optional Google Sign-In and
                  explicit opt-in cloud sync.
                </span>
              </div>
            </div>

            {existingMemoryCount > 0 && (
              <p className="mt-4 text-xs font-medium text-[#7FA896]">
                {existingMemoryCount} starter{" "}
                {existingMemoryCount === 1 ? "memory" : "memories"} waiting
                inside the castle wings
              </p>
            )}

            <button
              type="button"
              onClick={() => setStep("owner_profile")}
              className="mt-7 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-3 text-sm font-semibold text-[#11131C] transition-colors hover:bg-[#E2B567]"
            >
              <span>Begin Sanctuary Setup</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* STEP 1: OWNER IDENTITY SETUP */}
        {step === "owner_profile" && (
          <form onSubmit={handleStep1OwnerSubmit}>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4A353]/40 bg-[#181D2D] text-[#D4A353]">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1
                  id="welcome-castle-title"
                  className="font-display text-2xl font-semibold text-[#F6F0E4]"
                >
                  Create Owner Profile
                </h1>
                <p className="text-xs text-[#9CA3B8]">
                  Establish your permanent Brain Castle identity
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="owner-display-name"
                  className="block text-xs font-medium text-[#E5DFD2]"
                >
                  Owner Display Name
                </label>
                <input
                  id="owner-display-name"
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Enter your name (e.g., Arjun)"
                  autoFocus
                  maxLength={80}
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/15 bg-[#161B29] px-3.5 py-2.5 text-sm text-[#F5EFE2] placeholder:text-[#6D758C] focus:border-[#D4A353] focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-white/10 bg-[#151A28] p-3.5">
                <div className="flex items-center justify-between text-[11px] uppercase tracking-wider text-[#9CA3B8]">
                  <span>Permanent Owner ID</span>
                  <span className="text-[#7FA896]">Locked to this vault</span>
                </div>
                <div className="mt-1 break-all font-mono text-xs text-[#EDE8DC]">
                  {ownerId}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#9CA3B8]">
                  Your personal profile, memories, conversations, daily
                  transcripts, speaker voiceprints, and 3D castle state are bound
                  permanently to this ID and isolated from any other owners.
                </p>
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-6 flex gap-2.5">
              <button
                type="button"
                onClick={() => setStep("entrance")}
                className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="submit"
                disabled={busy !== null}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
              >
                <span>
                  {busy === "owner"
                    ? "Initializing Owner Vault..."
                    : "Save Owner Identity & Continue"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: SECURE STORAGE CHAMBER (STORAGE & LOGIN SEPARATED) */}
        {step === "storage_login" && (
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4A353]/40 bg-[#181D2D] text-[#D4A353]">
                <HardDrive className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1
                  id="welcome-castle-title"
                  className="font-display text-2xl font-semibold text-[#F6F0E4]"
                >
                  Secure Storage Chamber
                </h1>
                <p className="text-xs text-[#9CA3B8]">
                  Choose local-only storage or optional Google sign-in
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-3">
              {/* Option A: Local-Only Mode */}
              <button
                type="button"
                onClick={handleSwitchToLocalMode}
                disabled={busy !== null}
                className={`w-full rounded-xl border p-4 text-left transition-colors ${
                  storageMode === "local_only"
                    ? "border-[#D4A353] bg-[#181E2F]"
                    : "border-white/12 bg-[#141926] hover:border-white/25"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F6F0E4]">
                    <Lock className="h-4 w-4 text-[#7FA896]" aria-hidden="true" />
                    <span>Local-Only Mode (No Account Required)</span>
                  </div>
                  {storageMode === "local_only" && (
                    <Check className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#B4BACB]">
                  All memories, conversations, daily transcripts, and encrypted
                  voiceprints stay exclusively on this device. Full offline
                  operation forever.
                </p>
              </button>

              {/* Option B: Google Sign-In Mode */}
              <div
                className={`rounded-xl border p-4 transition-colors ${
                  storageMode === "google_linked"
                    ? "border-[#D4A353] bg-[#181E2F]"
                    : "border-white/12 bg-[#141926]"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setStorageMode("google_linked")}
                    className="flex flex-1 items-center gap-2.5 text-left text-sm font-semibold text-[#F6F0E4]"
                  >
                    <Cloud className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                    <span>Google Sign-In Mode</span>
                  </button>
                  {storageMode === "google_linked" && (
                    <Check className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                  )}
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#B4BACB]">
                  Links a Google account to your owner profile for optional
                  backup. Signing in does <strong>not</strong> enable cloud sync
                  automatically.
                </p>

                {storageMode === "google_linked" && (
                  <div className="mt-3 border-t border-white/10 pt-3">
                    {linkedGoogleUid ? (
                      <div className="flex items-center justify-between gap-2 text-xs text-[#7FA896]">
                        <span>
                          Signed in: <strong className="text-[#F5EFE2]">{linkedEmail || linkedGoogleUid}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={handleSwitchToLocalMode}
                          className="min-h-[36px] rounded-lg border border-white/15 px-2.5 text-[11px] text-[#C9C4B8] hover:text-white"
                        >
                          Switch to Local-Only
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busy !== null}
                        onClick={handleLinkGoogle}
                        className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#D4A353]/50 bg-[#20273C] px-4 py-2 text-xs font-semibold text-[#F5EFE2] hover:bg-[#28314A] disabled:opacity-50"
                      >
                        <span
                          className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-white text-[10px] font-bold text-[#11131C]"
                          aria-hidden="true"
                        >
                          G
                        </span>
                        <span>
                          {busy === "google"
                            ? "Connecting Google..."
                            : "Sign In with Google"}
                        </span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Separate Configurable Cloud Sync & Daily Archive Controls */}
              <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#141824] p-4">
                <label className="flex cursor-pointer items-start justify-between gap-3 text-xs">
                  <span>
                    <span className="block font-medium text-[#F5EFE2]">
                      Enable Cloud Memory Sync (Optional)
                    </span>
                    <span className="mt-0.5 block text-[#9CA3B8]">
                      {storageMode === "google_linked"
                        ? "Off by default. When enabled, copies structured text memories to your private Firestore vault. Raw audio and voiceprints never upload."
                        : "Available only when Google Sign-In Mode is connected."}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    disabled={storageMode !== "google_linked"}
                    checked={
                      storageMode === "google_linked" && cloudSyncEnabled
                    }
                    onChange={(e) => setCloudSyncEnabled(e.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#D4A353] disabled:opacity-40"
                  />
                </label>

                <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-white/10 pt-2.5 text-xs">
                  <span>
                    <span className="block font-medium text-[#F5EFE2]">
                      Local Daily Transcript Archive
                    </span>
                    <span className="mt-0.5 block text-[#9CA3B8]">
                      Automatically organizes full chronological transcripts by
                      local date and hour on this device.
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    checked={localArchiveEnabled}
                    onChange={(e) => setLocalArchiveEnabled(e.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#D4A353]"
                  />
                </label>
              </div>

              {/* Backup & Recovery Limitations Explanation */}
              <div className="rounded-xl border border-[#D4A353]/20 bg-[#171B26] p-3.5 text-xs leading-relaxed text-[#B9B3A5]">
                <strong className="text-[#E8C587]">
                  Backup & Recovery Notice:
                </strong>{" "}
                Local-only vaults cannot be recovered by Brain Castle if you
                clear browser/app data or lose this device. Export JSON backups
                anytime in Settings; voiceprints always remain encrypted on the
                local device only.
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-6 flex gap-2.5">
              <button
                type="button"
                onClick={() => setStep("owner_profile")}
                className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleStep2StorageSubmit}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
              >
                <span>
                  {busy === "storage"
                    ? "Saving Storage Settings..."
                    : "Continue to Voice Enrollment"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: VOICE ENROLLMENT CHAMBER */}
        {step === "voice_enrollment" && (
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4A353]/40 bg-[#181D2D] text-[#D4A353]">
                  <Volume2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h1
                    id="welcome-castle-title"
                    className="font-display text-2xl font-semibold text-[#F6F0E4]"
                  >
                    Voice Enrollment Chamber
                  </h1>
                  <p className="text-xs text-[#9CA3B8]">
                    Optional · Local AES-GCM Biometric Storage
                  </p>
                </div>
              </div>
              {standaloneVoiceMode && onCloseDirect && (
                <button
                  type="button"
                  onClick={handleSkipOrCancelVoice}
                  aria-label="Cancel voice enrollment"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-white/12 text-[#9CA3B8] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-white/10 bg-[#151A28] p-3.5 text-xs leading-relaxed text-[#C2C7D6]">
              <p>
                Record a 20–30 second sample so Brain Castle can recognize when{" "}
                <strong className="text-[#F5EFE2]">
                  {ownerName.trim() || "you"}
                </strong>{" "}
                are speaking versus other people. Your voiceprint and audio
                reference stay AES-GCM encrypted locally and are never uploaded.
              </p>
              <p className="text-[#E8C587]">
                <strong>Privacy Guarantee:</strong> Voice recognition is used
                strictly for speaker attribution in transcripts — it never
                authenticates or unlocks accounts.
              </p>
            </div>

            <div className="mt-4 rounded-xl border border-[#D4A353]/25 bg-[#161A28] p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#D4A353]">
                Guided Reading Sample (20–30 seconds recommended)
              </div>
              <blockquote className="mt-1.5 font-display text-base leading-relaxed text-[#F5EFE2]">
                &ldquo;{ENROLLMENT_PROMPT}&rdquo;
              </blockquote>
            </div>

            <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-xs text-[#D6D0C4]">
              <input
                type="checkbox"
                checked={voiceConsent}
                onChange={(e) => setVoiceConsent(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#D4A353]"
              />
              <span>
                I give explicit consent to analyze my voice locally and store an
                encrypted AES-GCM voiceprint on this device for speaker labeling
                only.
              </span>
            </label>

            {error && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-5 space-y-3">
              {isRecording ? (
                <div className="space-y-3 rounded-xl border border-rose-500/40 bg-[#1B1017] p-4">
                  <div className="flex items-center justify-between text-xs text-rose-200 tabular-nums">
                    <span>
                      {elapsedSec < 20
                        ? "Listening cleanly · aim for 20–30 seconds..."
                        : "Recommended 20–30s length captured"}
                    </span>
                    <span>{elapsedSec}s / 30s</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-[#D4A353] transition-all duration-75"
                      style={{
                        width: `${Math.max(8, Math.round(micLevel * 100))}%`,
                      }}
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={elapsedSec < 5}
                      onClick={() => stopVoiceCapture(false)}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>
                        {elapsedSec < 5
                          ? `Speak ${5 - elapsedSec}s more...`
                          : elapsedSec < 20
                          ? "Stop & Review Early"
                          : "Finish 20–30s Sample"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stopVoiceCapture(true)}
                      className="min-h-[44px] rounded-xl border border-white/20 px-3.5 text-xs text-[#E5DFD2] hover:bg-white/5"
                    >
                      Cancel Recording
                    </button>
                  </div>
                </div>
              ) : recordedBlob ? (
                <div className="space-y-3 rounded-xl border border-white/12 bg-[#161B29] p-4">
                  {recordedUrl && (
                    <div className="flex items-center gap-2">
                      <Play className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                      <audio controls src={recordedUrl} className="h-9 w-full" />
                    </div>
                  )}
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#E5DFD2]">
                    <input
                      type="checkbox"
                      checked={voiceOwnedConfirmed}
                      onChange={(e) => setVoiceOwnedConfirmed(e.target.checked)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#D4A353]"
                    />
                    <span>
                      I listened to the playback and confirm this voice sample
                      belongs to me.
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy !== null || !voiceOwnedConfirmed}
                      onClick={handleSaveVoiceprint}
                      className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-4 py-2.5 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {busy === "saving_voice"
                          ? "Encrypting Locally..."
                          : "Confirm & Save Voiceprint"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={handleStartVoiceSample}
                      className="min-h-[46px] rounded-xl border border-white/15 px-3.5 py-2.5 text-xs text-[#C9C4B8] hover:text-white"
                    >
                      Re-record
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleStartVoiceSample}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-3 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567]"
                >
                  <Mic className="h-4 w-4" aria-hidden="true" />
                  <span>Record 20–30s Voice Sample</span>
                </button>
              )}

              <div className="flex gap-2">
                {!standaloneVoiceMode && (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => {
                      if (isRecording) stopVoiceCapture(true);
                      setStep("storage_login");
                    }}
                    className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Back</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleSkipOrCancelVoice}
                  className="flex min-h-[44px] flex-1 items-center justify-center rounded-xl border border-white/10 text-xs font-medium text-[#9CA3B8] hover:bg-white/5 hover:text-[#EDE8DC]"
                >
                  {standaloneVoiceMode
                    ? "Cancel Without Saving Profile"
                    : "Skip Voice Setup for Now"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: CASTLE INITIALIZATION & FINAL ENTRANCE */}
        {step === "castle_init" && (
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-[#D4A353]/45 bg-[#181D2D] text-[#D4A353]">
                <Castle className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h1
                  id="welcome-castle-title"
                  className="font-display text-2xl font-semibold text-[#F6F0E4]"
                >
                  Your Castle Is Ready
                </h1>
                <p className="text-xs text-[#9CA3B8]">
                  Six architectural memory wings prepared for {ownerName || "you"}
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {WINGS_SUMMARY.map((wing) => {
                const Icon = wing.icon;
                return (
                  <div
                    key={wing.name}
                    className="rounded-xl border border-white/10 bg-[#151A28] p-3 text-left"
                  >
                    <Icon
                      className="h-4 w-4"
                      style={{ color: wing.color }}
                      aria-hidden="true"
                    />
                    <div className="mt-1.5 text-xs font-medium text-[#EDE8DC]">
                      {wing.name}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mt-5 space-y-2 rounded-xl border border-white/10 bg-[#151A28] p-4 text-xs text-[#C7C2B6]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9CA3B8]">Castle Owner</span>
                <span className="font-semibold text-[#F5EFE2]">
                  {ownerName.trim() || "Castle Keeper"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9CA3B8]">Storage Vault</span>
                <span className="font-medium text-[#EDE8DC]">
                  {storageMode === "google_linked"
                    ? cloudSyncEnabled
                      ? "Google Linked · Cloud Sync ON"
                      : "Google Linked · Sync OFF (Local First)"
                    : "Local-Only (100% Offline)"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9CA3B8]">Primary Voiceprint</span>
                <span
                  className={`font-medium ${
                    enrolledSpeakerId ? "text-[#7FA896]" : "text-[#9CA3B8]"
                  }`}
                >
                  {enrolledSpeakerId
                    ? "Enrolled Locally (AES-GCM)"
                    : "Skipped · Enroll anytime in Settings"}
                </span>
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-6 flex gap-2.5">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setStep("voice_enrollment")}
                className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleFinishCastleInit}
                className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-3 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
              >
                <Castle className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busy === "completing"
                    ? "Opening Castle Gates..."
                    : "Enter Brain Castle"}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
