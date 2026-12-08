import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BatteryCharging,
  BookOpen,
  Castle,
  Check,
  ChevronDown,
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
import { generatePermanentOwnerId } from "../db/indexedDb";
import { isStandaloneAndroidAppOrigin } from "../services/firebaseClient";
import {
  NativeRecordingServiceStatus,
  openAndroidAppPermissions,
  openAndroidBatterySettings,
  readNativeRecordingStatus,
  requestNativeMicAndNotificationPermissions,
} from "../services/nativeAndroidBridge";
import { decodeBlobTo16kPcmSafe } from "../services/speakerDiarization";
import { enrollPrimarySpeakerFromAudio } from "../services/speakerIdentityService";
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
  isNativeAndroidHost?: boolean;
  nativeServiceStatus?: NativeRecordingServiceStatus | null;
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
  "Hi, this is my voice for Brain Castle. I am recording a clear sample so MNEMOSYNE can recognize when I am speaking during real conversations.";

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
  isNativeAndroidHost = false,
  nativeServiceStatus = null,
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

  const isAndroidApk = isNativeAndroidHost || isStandaloneAndroidAppOrigin();
  const [localNativeStatus, setLocalNativeStatus] =
    useState<NativeRecordingServiceStatus | null>(nativeServiceStatus);

  // Permanent single-owner identity locked once per onboarding flow
  const initialOwnerId = useMemo(
    () => existingOwner?.id || generatePermanentOwnerId(),
    [existingOwner?.id]
  );
  const [ownerId, setOwnerId] = useState<string>(initialOwnerId);
  const [ownerName, setOwnerName] = useState<string>(
    existingOwner?.displayName || ""
  );

  // Step 2: Storage Mode vs Expandable Login & Advanced Storage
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

  // Collapsible accordions (collapsed by default to keep every mobile view calm & uncluttered)
  const [showEntranceDetails, setShowEntranceDetails] = useState(false);
  const [showOwnerIdDetails, setShowOwnerIdDetails] = useState(false);
  const [googleLoginExpanded, setGoogleLoginExpanded] = useState(
    existingOwner?.storageConfig.mode === "google_linked"
  );
  const [showStorageAdvanced, setShowStorageAdvanced] = useState(false);
  const [showVoicePrivacyDetails, setShowVoicePrivacyDetails] = useState(false);
  const [showAlwaysOnMicHelp, setShowAlwaysOnMicHelp] = useState(false);
  const [showWingsPreview, setShowWingsPreview] = useState(false);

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
    setLocalNativeStatus(nativeServiceStatus);
  }, [nativeServiceStatus]);

  useEffect(() => {
    if (!isAndroidApk) return;
    const latest = readNativeRecordingStatus();
    if (latest) setLocalNativeStatus(latest);
  }, [isAndroidApk, step]);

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
    if (isAndroidApk) {
      setError(
        "Google Sign-In is disabled inside standalone APK builds because Google blocks embedded WebViews. Stay in Local-Only Sanctuary — everything works 100% offline."
      );
      return;
    }
    if (!firebaseConfigured) {
      setError(
        "Google Sign-In is unavailable in this environment. Continue in Local-Only mode without an account."
      );
      return;
    }
    setBusy("google");
    try {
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
    setGoogleLoginExpanded(false);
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
    const effectiveMode: OwnerStorageMode =
      storageMode === "google_linked" && linkedGoogleUid
        ? "google_linked"
        : "local_only";

    if (storageMode === "google_linked" && !linkedGoogleUid && !isAndroidApk) {
      setError(
        "Sign in with Google above or switch to Local-Only Mode to continue offline."
      );
      return;
    }
    setBusy("storage");
    try {
      await onSaveStorageConfig({
        ownerId,
        mode: effectiveMode,
        cloudSyncEnabled:
          effectiveMode === "google_linked" ? cloudSyncEnabled : false,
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
        "Please check consent below before starting your voice sample."
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        "Microphone capture API is unavailable in this environment. You can skip voice enrollment and enroll later in Settings."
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
      const msg =
        err instanceof Error
          ? err.message
          : "Microphone permission was denied.";
      setError(
        isAndroidApk
          ? `${msg} Tap "Allow Mic & Notifications" above (or open Android App Settings if previously denied).`
          : msg
      );
      stopVoiceCapture(true);
    }
  };

  const handleSaveVoiceprint = async () => {
    if (!recordedBlob) return;
    if (!voiceOwnedConfirmed) {
      setError(
        "Please listen to playback or review the clip and confirm it belongs to you."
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
          : "Could not extract voiceprint. Speak clearly for 20–30 seconds."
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090F]/95 p-3 sm:p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-castle-title"
    >
      <div className="max-h-[92dvh] w-full max-w-[480px] overflow-y-auto rounded-2xl border border-[#D4A353]/25 bg-[#101420] p-5 shadow-2xl sm:p-7">
        {/* Progress Header */}
        {stepIndex > 0 && !standaloneVoiceMode && (
          <div className="mb-5">
            <div className="flex items-center justify-between text-xs font-medium text-[#A9B0C4]">
              <span>Step {stepIndex} of 4</span>
              <span className="font-mono text-[11px] text-[#7E869B]">
                {ownerId.slice(0, 12)}…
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
              className="mx-auto h-28 w-28 object-contain drop-shadow-[0_10px_28px_rgba(212,163,83,0.28)] sm:h-32 sm:w-32"
            />

            <div className="mt-2.5 text-[11px] font-semibold uppercase tracking-[0.22em] text-[#D4A353]">
              MNEMOSYNE · Version 1.1.0
            </div>

            <h1
              id="welcome-castle-title"
              className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-[#F6F0E4] sm:text-3xl"
            >
              Welcome to Brain Castle
            </h1>

            <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-[#C2C7D6] sm:text-sm">
              Private local memory sanctuary — quick 4-step setup before entering your six castle wings.
            </p>

            {/* Expandable Entrance Details (Collapsed by default) */}
            <div className="mt-4 rounded-xl border border-white/10 bg-[#151A29] text-left">
              <button
                type="button"
                aria-expanded={showEntranceDetails}
                onClick={() => setShowEntranceDetails((v) => !v)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-[#EDE8DC] hover:bg-white/5"
              >
                <span className="inline-flex items-center gap-2">
                  <Shield className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                  <span>Privacy &amp; Vault Details</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                    showEntranceDetails ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {showEntranceDetails && (
                <div className="space-y-2 border-t border-white/10 px-4 py-3 text-xs leading-relaxed text-[#C7C2B6]">
                  <div>
                    <strong className="text-[#F5EFE2]">Single-Owner Vault:</strong>{" "}
                    Isolates all memories, speaker profiles, and daily transcripts under your Owner ID on this device.
                  </div>
                  <div>
                    <strong className="text-[#F5EFE2]">Works 100% Offline:</strong>{" "}
                    No login required. Optional Google backup is off unless you turn it on.
                  </div>
                  {existingMemoryCount > 0 && (
                    <div className="text-[#7FA896]">
                      {existingMemoryCount} starter{" "}
                      {existingMemoryCount === 1 ? "memory" : "memories"} ready inside.
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setStep("owner_profile")}
              className="mt-5 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-3 text-sm font-semibold text-[#11131C] transition-colors hover:bg-[#E2B567]"
            >
              <span>Begin Setup</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* STEP 1: OWNER IDENTITY SETUP */}
        {step === "owner_profile" && (
          <form onSubmit={handleStep1OwnerSubmit}>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4A353]/40 bg-[#181D2D] text-[#D4A353]">
                <UserCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1
                  id="welcome-castle-title"
                  className="font-display text-2xl font-semibold text-[#F6F0E4]"
                >
                  Owner Profile
                </h1>
                <p className="text-xs text-[#9CA3B8]">
                  Name your private castle keeper vault
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              <div>
                <label
                  htmlFor="owner-display-name"
                  className="block text-xs font-medium text-[#E5DFD2]"
                >
                  Display Name
                </label>
                <input
                  id="owner-display-name"
                  type="text"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="Enter your name"
                  autoFocus
                  maxLength={80}
                  className="mt-1.5 min-h-[46px] w-full rounded-xl border border-white/15 bg-[#161B29] px-3.5 py-2.5 text-sm text-[#F5EFE2] placeholder:text-[#6D758C] focus:border-[#D4A353] focus:outline-none"
                />
              </div>

              {/* Expandable Owner ID Details */}
              <div className="rounded-xl border border-white/10 bg-[#151A28]">
                <button
                  type="button"
                  aria-expanded={showOwnerIdDetails}
                  onClick={() => setShowOwnerIdDetails((v) => !v)}
                  className="flex min-h-[42px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-xs text-[#C7C2B6] hover:bg-white/5"
                >
                  <span className="truncate font-mono text-[11px]">
                    ID: {ownerId}
                  </span>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 text-[#9CA3B8] transition-transform ${
                      showOwnerIdDetails ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {showOwnerIdDetails && (
                  <p className="border-t border-white/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#9CA3B8]">
                    Your memories, conversations, daily transcripts, and
                    encrypted voiceprints remain isolated locally under this permanent Owner ID.
                  </p>
                )}
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setStep("entrance")}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="submit"
                disabled={busy !== null}
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
              >
                <span>
                  {busy === "owner" ? "Saving..." : "Continue"}
                </span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        )}

        {/* STEP 2: EXPANDABLE STORAGE & LOGIN WINDOW */}
        {step === "storage_login" && (
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4A353]/40 bg-[#181D2D] text-[#D4A353]">
                <HardDrive className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1
                  id="welcome-castle-title"
                  className="font-display text-2xl font-semibold text-[#F6F0E4]"
                >
                  Vault &amp; Login
                </h1>
                <p className="text-xs text-[#9CA3B8]">
                  Tap an option below to expand details
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2.5">
              {/* Compact Option A: Local-Only Sanctuary */}
              <button
                type="button"
                onClick={handleSwitchToLocalMode}
                disabled={busy !== null}
                className={`w-full rounded-xl border px-4 py-3.5 text-left transition-colors ${
                  storageMode === "local_only"
                    ? "border-[#D4A353] bg-[#181E2F]"
                    : "border-white/12 bg-[#141926] hover:border-white/25"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F6F0E4]">
                    <Lock className="h-4 w-4 text-[#7FA896]" aria-hidden="true" />
                    <span>Local-Only Sanctuary</span>
                  </div>
                  <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#7FA896]">
                    {storageMode === "local_only" ? (
                      <>
                        <span>Active</span>
                        <Check className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                      </>
                    ) : (
                      "Offline"
                    )}
                  </span>
                </div>
                <p className="mt-1 text-xs text-[#9CA3B8]">
                  No account required. Everything stays strictly on this phone.
                </p>
              </button>

              {/* Expandable Option B: Google Account & Cloud Sync Drawer */}
              <div
                className={`rounded-xl border transition-colors ${
                  storageMode === "google_linked" || googleLoginExpanded
                    ? "border-[#D4A353]/60 bg-[#181E2F]"
                    : "border-white/12 bg-[#141926]"
                }`}
              >
                <button
                  type="button"
                  aria-expanded={googleLoginExpanded}
                  onClick={() => {
                    const next = !googleLoginExpanded;
                    setGoogleLoginExpanded(next);
                    if (next && !isAndroidApk) {
                      setStorageMode("google_linked");
                    }
                  }}
                  className="flex min-h-[52px] w-full items-center justify-between gap-2 px-4 py-3 text-left"
                >
                  <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F6F0E4]">
                    <Cloud className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                    <span>Google Login &amp; Cloud Sync</span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3B8]">
                    <span>
                      {linkedGoogleUid
                        ? "Connected"
                        : isAndroidApk
                        ? "APK Info"
                        : "Optional"}
                    </span>
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${
                        googleLoginExpanded ? "rotate-180 text-[#D4A353]" : ""
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </button>

                {googleLoginExpanded && (
                  <div className="space-y-3 border-t border-white/10 px-4 py-3.5 text-xs">
                    {isAndroidApk ? (
                      <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-950/25 p-3 text-[#F4DDA8]">
                        <p className="leading-relaxed">
                          Google OAuth popups cannot run inside standalone Android APK WebViews without registering this app&apos;s release SHA-1 in Firebase Console. Use{" "}
                          <strong className="text-white">Local-Only Sanctuary</strong> above — recording, voice ID, hourly archives, and 3D castle all work 100% offline.
                        </p>
                        <button
                          type="button"
                          onClick={handleSwitchToLocalMode}
                          className="min-h-[36px] rounded-lg bg-[#D4A353] px-3 py-1.5 text-xs font-semibold text-[#11131C]"
                        >
                          Use Local-Only Mode
                        </button>
                      </div>
                    ) : linkedGoogleUid ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-[#7FA896]">
                          <span className="truncate">
                            Signed in: <strong className="text-[#F5EFE2]">{linkedEmail || linkedGoogleUid}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={handleSwitchToLocalMode}
                            className="shrink-0 rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-[#C9C4B8] hover:text-white"
                          >
                            Unlink
                          </button>
                        </div>
                        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#121724] p-2.5">
                          <span className="text-[#EDE8DC]">
                            Enable Cloud Memory Sync
                          </span>
                          <input
                            type="checkbox"
                            checked={cloudSyncEnabled}
                            onChange={(e) => setCloudSyncEnabled(e.target.checked)}
                            className="h-4 w-4 accent-[#D4A353]"
                          />
                        </label>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-[#B4BACB]">
                          Optional Google sign-in links your account without turning on automatic cloud upload.
                        </p>
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={handleLinkGoogle}
                          className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#D4A353]/50 bg-[#20273C] px-4 py-2 text-xs font-semibold text-[#F5EFE2] hover:bg-[#28314A] disabled:opacity-50"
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
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Expandable Archive & Backup Details */}
              <div className="rounded-xl border border-white/10 bg-[#141824]">
                <button
                  type="button"
                  aria-expanded={showStorageAdvanced}
                  onClick={() => setShowStorageAdvanced((v) => !v)}
                  className="flex min-h-[44px] w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-[#D6D0C4] hover:bg-white/5"
                >
                  <span>Archive &amp; Backup Details</span>
                  <ChevronDown
                    className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                      showStorageAdvanced ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {showStorageAdvanced && (
                  <div className="space-y-3 border-t border-white/10 px-4 py-3 text-xs">
                    <label className="flex cursor-pointer items-start justify-between gap-3">
                      <span>
                        <span className="block font-medium text-[#F5EFE2]">
                          Local Daily Transcript Archive
                        </span>
                        <span className="mt-0.5 block text-[#9CA3B8]">
                          Organizes hourly transcripts under{" "}
                          <span className="font-mono text-[10px]">
                            YYYY-MM-DD DayName/HH-00.../transcript.txt
                          </span>
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={localArchiveEnabled}
                        onChange={(e) => setLocalArchiveEnabled(e.target.checked)}
                        className="mt-0.5 h-5 w-5 shrink-0 accent-[#D4A353]"
                      />
                    </label>
                    <p className="rounded-lg border border-[#D4A353]/20 bg-[#171B26] p-2.5 text-[11px] leading-relaxed text-[#B9B3A5]">
                      <strong className="text-[#E8C587]">Backup Notice:</strong>{" "}
                      Export JSON backups anytime in Settings. Voiceprints stay strictly encrypted on-device.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                onClick={() => setStep("owner_profile")}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleStep2StorageSubmit}
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
              >
                <span>
                  {busy === "storage" ? "Saving..." : "Continue"}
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
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4A353]/40 bg-[#181D2D] text-[#D4A353]">
                  <Volume2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h1
                    id="welcome-castle-title"
                    className="font-display text-2xl font-semibold text-[#F6F0E4]"
                  >
                    Owner Voice Sample
                  </h1>
                  <p className="text-xs text-[#9CA3B8]">
                    Optional · Recognizes {ownerName.trim() || "your"} voice locally
                  </p>
                </div>
              </div>
              {standaloneVoiceMode && onCloseDirect && (
                <button
                  type="button"
                  onClick={handleSkipOrCancelVoice}
                  aria-label="Cancel voice enrollment"
                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/12 text-[#9CA3B8] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* Android Mic & Always-On Permission Strip */}
            {isAndroidApk && (
              <div className="mt-3.5 space-y-2 rounded-xl border border-[#D4A353]/25 bg-[#151A28] p-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-[#F5EFE2]">
                    Android Microphone Permission
                  </span>
                  <span
                    className={
                      localNativeStatus?.micPermissionGranted
                        ? "text-[#7FA896]"
                        : "text-amber-300"
                    }
                  >
                    {localNativeStatus?.micPermissionGranted
                      ? "Mic Allowed ✓"
                      : "Permission Required"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      requestNativeMicAndNotificationPermissions();
                      const refreshed = readNativeRecordingStatus();
                      if (refreshed) setLocalNativeStatus(refreshed);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#1C2336] px-3 py-1.5 text-xs font-medium text-[#F5EFE2]"
                  >
                    <Mic className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                    <span>
                      {localNativeStatus?.micPermissionGranted
                        ? "Permissions Active"
                        : "Allow Mic & Notifications"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openAndroidBatterySettings()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#1C2336] px-3 py-1.5 text-xs font-medium text-[#F5EFE2]"
                  >
                    <BatteryCharging className="h-3.5 w-3.5 text-[#7FA896]" aria-hidden="true" />
                    <span>
                      {localNativeStatus?.batteryOptimizationExempt
                        ? "Background Always ✓"
                        : "Allow Always (Battery)"}
                    </span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAlwaysOnMicHelp((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] text-[#9CA3B8] hover:text-white"
                >
                  <span>Why Android has no &ldquo;Allow all the time&rdquo; popup</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showAlwaysOnMicHelp ? "rotate-180" : ""
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {showAlwaysOnMicHelp && (
                  <div className="space-y-1.5 border-t border-white/10 pt-2 text-[11px] text-[#B4BACB]">
                    <p>
                      Select <strong className="text-white">While using the app</strong> in the mic prompt and enable{" "}
                      <strong className="text-white">Allow Always (Battery Unrestricted)</strong>. The native foreground microphone service handles continuous screen-off recording.
                    </p>
                    <button
                      type="button"
                      onClick={() => openAndroidAppPermissions()}
                      className="text-[#D4A353] hover:underline"
                    >
                      Open Android App Settings →
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-3.5 rounded-xl border border-[#D4A353]/25 bg-[#161A28] p-3.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#D4A353]">
                Read Aloud (20–30s Recommended)
              </div>
              <blockquote className="mt-1.5 font-display text-sm leading-relaxed text-[#F5EFE2] sm:text-base">
                &ldquo;{ENROLLMENT_PROMPT}&rdquo;
              </blockquote>
            </div>

            <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-xs text-[#D6D0C4]">
              <input
                type="checkbox"
                checked={voiceConsent}
                onChange={(e) => setVoiceConsent(e.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 accent-[#D4A353]"
              />
              <span>
                Analyze my voice locally only (stored with AES-GCM encryption for speaker labeling).
              </span>
            </label>

            {/* Expandable Privacy Details */}
            <div className="mt-2.5 rounded-xl border border-white/10 bg-[#141824]">
              <button
                type="button"
                aria-expanded={showVoicePrivacyDetails}
                onClick={() => setShowVoicePrivacyDetails((v) => !v)}
                className="flex min-h-[38px] w-full items-center justify-between gap-2 px-3.5 py-2 text-left text-[11px] text-[#9CA3B8] hover:text-white"
              >
                <span>Biometric Privacy Guarantee Details</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    showVoicePrivacyDetails ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {showVoicePrivacyDetails && (
                <p className="border-t border-white/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-[#B4BACB]">
                  Voice embeddings never upload to any server and are strictly used to label your speaker turns in transcripts — never as an authentication key.
                </p>
              )}
            </div>

            {error && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-4 space-y-2.5">
              {isRecording ? (
                <div className="space-y-3 rounded-xl border border-rose-500/40 bg-[#1B1017] p-4">
                  <div className="flex items-center justify-between text-xs text-rose-200 tabular-nums">
                    <span>
                      {elapsedSec < 20
                        ? "Listening cleanly..."
                        : "Recommended length captured"}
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
                      className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>
                        {elapsedSec < 5
                          ? `Speak ${5 - elapsedSec}s...`
                          : "Stop & Review"}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stopVoiceCapture(true)}
                      className="min-h-[42px] rounded-xl border border-white/20 px-3.5 text-xs text-[#E5DFD2] hover:bg-white/5"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : recordedBlob ? (
                <div className="space-y-3 rounded-xl border border-white/12 bg-[#161B29] p-3.5">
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
                    <span>I confirm this playback is my voice.</span>
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy !== null || !voiceOwnedConfirmed}
                      onClick={handleSaveVoiceprint}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
                    >
                      <Check className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {busy === "saving_voice"
                          ? "Encrypting..."
                          : "Save Voiceprint"}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={handleStartVoiceSample}
                      className="min-h-[44px] rounded-xl border border-white/15 px-3.5 py-2 text-xs text-[#C9C4B8] hover:text-white"
                    >
                      Re-record
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={handleStartVoiceSample}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567]"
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
                    className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                    <span>Back</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={handleSkipOrCancelVoice}
                  className="flex min-h-[42px] flex-1 items-center justify-center rounded-xl border border-white/10 text-xs font-medium text-[#9CA3B8] hover:bg-white/5 hover:text-[#EDE8DC]"
                >
                  {standaloneVoiceMode ? "Cancel" : "Skip Voice Setup for Now"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 4: CASTLE INITIALIZATION & FINAL ENTRANCE */}
        {step === "castle_init" && (
          <div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-[#D4A353]/45 bg-[#181D2D] text-[#D4A353]">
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
                  Prepared for {ownerName.trim() || "Castle Keeper"}
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-2 rounded-xl border border-white/10 bg-[#151A28] p-4 text-xs text-[#C7C2B6]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9CA3B8]">Owner</span>
                <span className="font-semibold text-[#F5EFE2]">
                  {ownerName.trim() || "Castle Keeper"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9CA3B8]">Storage</span>
                <span className="font-medium text-[#EDE8DC]">
                  {storageMode === "google_linked" && linkedGoogleUid
                    ? cloudSyncEnabled
                      ? "Google Linked · Sync ON"
                      : "Google Linked · Local First"
                    : "Local-Only (100% Offline)"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#9CA3B8]">Voiceprint</span>
                <span
                  className={`font-medium ${
                    enrolledSpeakerId ? "text-[#7FA896]" : "text-[#9CA3B8]"
                  }`}
                >
                  {enrolledSpeakerId
                    ? "Enrolled Locally ✓"
                    : "Skipped (Enroll in Settings)"}
                </span>
              </div>
            </div>

            {/* Expandable 6 Wings Preview */}
            <div className="mt-3 rounded-xl border border-white/10 bg-[#141824]">
              <button
                type="button"
                aria-expanded={showWingsPreview}
                onClick={() => setShowWingsPreview((v) => !v)}
                className="flex min-h-[42px] w-full items-center justify-between gap-2 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-white/5"
              >
                <span>Preview Six Castle Wings</span>
                <ChevronDown
                  className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                    showWingsPreview ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>
              {showWingsPreview && (
                <div className="grid grid-cols-2 gap-2 border-t border-white/10 p-3 sm:grid-cols-3">
                  {WINGS_SUMMARY.map((wing) => {
                    const Icon = wing.icon;
                    return (
                      <div
                        key={wing.name}
                        className="rounded-lg border border-white/10 bg-[#151A28] p-2.5 text-left"
                      >
                        <Icon
                          className="h-4 w-4"
                          style={{ color: wing.color }}
                          aria-hidden="true"
                        />
                        <div className="mt-1 text-[11px] font-medium text-[#EDE8DC]">
                          {wing.name}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="mt-5 flex gap-2.5">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setStep("voice_enrollment")}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-white/15 px-4 text-xs font-medium text-[#C9C4B8] hover:text-white"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back</span>
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={handleFinishCastleInit}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
              >
                <Castle className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busy === "completing" ? "Opening..." : "Enter Brain Castle"}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
