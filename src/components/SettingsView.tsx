import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Compass,
  Cpu,
  Download,
  FolderOpen,
  HardDrive,
  LogIn,
  LogOut,
  Mic,
  RefreshCw,
  Share2,
  Shield,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Users,
} from "lucide-react";
import {
  ARCHITECTURE_ROADMAP,
  DEVICE_LIMITATIONS_AND_PRIVACY,
  GENERATED_ANDROID_FILES,
} from "../data/nativeAndroidBlueprint";
import { ROOM_BY_ID } from "../data/rooms";
import {
  LOCAL_LLM_MODELS,
  LOCAL_SPEECH_MODELS,
  SPEECH_ENGINE_EVALUATION,
} from "../services/localAiModels";
import {
  LocalModelKey,
  LocalModelStatus,
  localModelManager,
} from "../services/modelManager";
import {
  isStandaloneAndroidAppOrigin,
} from "../services/firebaseClient";
import {
  NativeHostEnvironment,
  NativeRecordingServiceStatus,
  openAndroidAppPermissions,
  openAndroidBatterySettings,
  openAndroidDefaultLauncherSettings,
  requestNativeMicAndNotificationPermissions,
} from "../services/nativeAndroidBridge";
import {
  renderDailyTranscriptTxt,
} from "../services/transcriptArchive";
import {
  CastleExportBundle,
  DailyTranscriptEntry,
  LocalLlmModelId,
  LocalSpeechModelId,
  OwnerProfile,
  ProcessingIntensity,
  ProcessingMode,
  SharedMemoryInfo,
  SpeakerProfile,
  SpeechLanguageHint,
  StorageStatus,
  TranscriptArchiveRuntimeStatus,
  UserAccountState,
  UserSettings,
} from "../types/brainCastle";

interface SettingsViewProps {
  settings: UserSettings;
  account: UserAccountState;
  ownerProfile?: OwnerProfile | null;
  allOwners?: OwnerProfile[];
  dailyTranscripts?: DailyTranscriptEntry[];
  speakerProfiles?: SpeakerProfile[];
  archiveStatus?: TranscriptArchiveRuntimeStatus | null;
  firebaseConfigured: boolean;
  cloudReachable: { ok: boolean; message?: string };
  sharedMemories: SharedMemoryInfo[];
  storageStatus: StorageStatus | null;
  aiConfigured: boolean;
  nativeHost?: NativeHostEnvironment;
  nativeServiceStatus?: NativeRecordingServiceStatus | null;
  onUpdateSettings: (next: UserSettings) => Promise<void>;
  onUpdateOwnerName?: (name: string) => Promise<void>;
  onSwitchOwner?: (ownerId: string) => Promise<void>;
  onCreateSeparateOwner?: (displayName: string) => Promise<void>;
  onDeleteLocalOwnerVault?: () => Promise<void>;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onToggleCloudSync: (enabled: boolean) => Promise<void>;
  onToggleAudioBackupOptIn: (enabled: boolean) => Promise<void>;
  onSyncNow: () => Promise<{ syncedMemories: number; syncedRelationships: number }>;
  onPullCloudMemories: () => Promise<number>;
  onUnshareMemory: (shareId: string) => Promise<void>;
  onReopenOnboarding: () => void;
  onOpenSpeakerManager?: () => void;
  onOpenVoiceEnrollment?: () => void;
  onOpenTranscriptArchive?: () => void;
  onAuthorizeArchiveFolder?: () => Promise<void>;
  onRetryArchiveWrites?: () => Promise<void>;
  onToggleRetroactiveArchiveUpdate?: (allowed: boolean) => Promise<void>;
  onWipeAllVoiceBiometrics?: () => Promise<void>;
  onExportBundle: () => Promise<void>;
  onImportBundle: (bundle: CastleExportBundle) => Promise<{
    importedMemories: number;
    importedRelationships: number;
  }>;
  onBackToCastle?: () => void;
}

type ChapterId =
  | "identity"
  | "sync"
  | "audio"
  | "speakers"
  | "ai"
  | "vault"
  | "android";

const ToggleSwitch: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
}> = ({ checked, disabled = false, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A353] disabled:opacity-40 ${
      checked
        ? "border-[#E5B869] bg-[#D4A353]"
        : "border-white/15 bg-[#1B2032]"
    }`}
  >
    <span
      className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
        checked ? "translate-x-6 bg-[#11131C]" : "translate-x-1 bg-[#9CA3B8]"
      }`}
    />
  </button>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  account,
  ownerProfile = null,
  allOwners = [],
  dailyTranscripts = [],
  speakerProfiles = [],
  archiveStatus = null,
  firebaseConfigured,
  cloudReachable,
  sharedMemories,
  storageStatus,
  aiConfigured,
  nativeHost,
  nativeServiceStatus,
  onUpdateSettings,
  onUpdateOwnerName,
  onSwitchOwner,
  onCreateSeparateOwner,
  onDeleteLocalOwnerVault,
  onSignInGoogle,
  onSignOutGoogle,
  onDeleteAccount,
  onToggleCloudSync,
  onToggleAudioBackupOptIn,
  onSyncNow,
  onPullCloudMemories,
  onUnshareMemory,
  onReopenOnboarding,
  onOpenSpeakerManager,
  onOpenVoiceEnrollment,
  onOpenTranscriptArchive,
  onAuthorizeArchiveFolder,
  onRetryArchiveWrites,
  onToggleRetroactiveArchiveUpdate,
  onWipeAllVoiceBiometrics,
  onExportBundle,
  onImportBundle,
  onBackToCastle,
}) => {
  const [openChapters, setOpenChapters] = useState<Record<ChapterId, boolean>>({
    identity: true,
    sync: false,
    audio: false,
    speakers: false,
    ai: false,
    vault: false,
    android: false,
  });

  // Nested sub-accordions so deep technical details remain calm and optional
  const [showPrivacyGuarantees, setShowPrivacyGuarantees] = useState(false);
  const [showSpeechComparison, setShowSpeechComparison] = useState(false);
  const [showCloudModelOptions, setShowCloudModelOptions] = useState(false);
  const [showAndroidNotes, setShowAndroidNotes] = useState(false);
  const [showAndroidFiles, setShowAndroidFiles] = useState(false);
  const [showRoadmap, setShowRoadmap] = useState(false);

  const [modelStatuses, setModelStatuses] = useState<LocalModelStatus[]>([]);
  const [memorySnap, setMemorySnap] = useState(() =>
    localModelManager.getMemoryPressureSnapshot(settings.processingIntensity ?? "balanced")
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);
  const [confirmDeleteLocalVault, setConfirmDeleteLocalVault] = useState(false);
  const [confirmWipeVoices, setConfirmWipeVoices] = useState(false);
  const [ownerNameDraft, setOwnerNameDraft] = useState(
    ownerProfile?.displayName || account.ownerDisplayName || "Primary User"
  );
  const [newOwnerName, setNewOwnerName] = useState("");
  const [showCreateOwnerBox, setShowCreateOwnerBox] = useState(false);

  useEffect(() => {
    setOwnerNameDraft(
      ownerProfile?.displayName || account.ownerDisplayName || "Primary User"
    );
  }, [ownerProfile?.displayName, account.ownerDisplayName]);

  useEffect(() => {
    let active = true;
    const syncModels = async () => {
      const list = await localModelManager.listModelStatuses();
      if (active) {
        setModelStatuses(list);
        setMemorySnap(
          localModelManager.getMemoryPressureSnapshot(
            settings.processingIntensity ?? "balanced"
          )
        );
      }
    };
    void syncModels();
    const unsub = localModelManager.subscribe(() => {
      void syncModels();
    });
    return () => {
      active = false;
      unsub();
    };
  }, [settings.processingIntensity]);

  const toggleChapter = (id: ChapterId) => {
    setOpenChapters((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const patch = (partial: Partial<UserSettings>) => {
    void onUpdateSettings({ ...settings, ...partial });
  };

  const runAction = async (label: string, fn: () => Promise<void>) => {
    setError(null);
    setStatusMessage(null);
    setBusyAction(label);
    try {
      await fn();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Operation failed.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setStatusMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as CastleExportBundle;
      const res = await onImportBundle(parsed);
      setStatusMessage(
        `Restored ${res.importedMemories} memories and ${res.importedRelationships} relationships into your local IndexedDB castle.`
      );
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Failed to import backup JSON."
      );
    }
  };

  const micModeLabel =
    settings.micSensitivityMode === "whisper_boost"
      ? "Whisper Boost (4×)"
      : settings.micSensitivityMode === "high"
      ? "High (2.2×)"
      : "Standard";

  const primarySpeaker = speakerProfiles.find((p) => p.isPrimaryUser);

  const identitySummary = ownerProfile
    ? `${ownerProfile.displayName} · ${
        account.mode === "account" && account.googleUid
          ? account.email || "Google Connected"
          : "Local-Only Sanctuary"
      }`
    : account.mode === "account" && account.googleUid
    ? account.email || account.displayName || "Google Connected"
    : "Local-Only Mode";

  const syncSummary =
    account.mode !== "account"
      ? "Local-only"
      : account.cloudSyncEnabled
      ? sharedMemories.length > 0
        ? `Sync On · ${sharedMemories.length} shared`
        : "Sync On"
      : sharedMemories.length > 0
      ? `Sync Off · ${sharedMemories.length} shared`
      : "Private to device";

  const vaultSummary = storageStatus
    ? `${(storageStatus.usageBytes / (1024 * 1024)).toFixed(2)} MB stored`
    : "JSON Export & 3D";

  return (
    <section className="min-h-screen bg-[#0D0F17] pb-20">
      {/* Unobstructed Sticky Return Bar */}
      {onBackToCastle && (
        <div className="sticky top-0 z-30 border-b border-white/10 bg-[#0D0F17]/95 px-4 py-2.5 sm:px-6">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBackToCastle}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-[#151A28] px-3.5 py-2 text-xs font-medium text-[#F5EFE2] transition-colors hover:border-[#D4A353]/60 hover:bg-[#1C2234]"
            >
              <ArrowLeft className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
              <span>Return to Castle</span>
            </button>

            <span className="text-xs font-medium text-[#8E95A8]">
              Sanctuary Vault
            </span>
          </div>
        </div>
      )}

      <div className="mx-auto w-full max-w-4xl px-4 pt-8 sm:px-6">
        {/* Quiet Architectural Header */}
        <header className="mb-8">
          <div className="text-xs font-medium tracking-wider text-[#D4A353]">
            Castle Keeper&apos;s Sanctum
          </div>
          <h1 className="mt-1 font-display text-4xl font-semibold text-[#F7F1E3] sm:text-5xl">
            Settings, Account &amp; Privacy
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#9CA3B8]">
            Expand any chamber below to adjust identity, voice capture, AI
            models, castle performance, or local sovereignty.
          </p>
        </header>

        {statusMessage && (
          <div className="mb-5 flex items-center gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-950/30 px-4 py-3 text-xs text-emerald-100">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/30 px-4 py-3 text-xs text-rose-100">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Calm Expandable Architectural Chapters */}
        <div className="divide-y divide-white/8 overflow-hidden rounded-2xl border border-[#24293C] bg-[#121622]">
          {/* CHAPTER 1: IDENTITY */}
          <div>
            <button
              type="button"
              aria-expanded={openChapters.identity}
              onClick={() => toggleChapter("identity")}
              className="flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#161B2A] sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4A353]/30 bg-[#1A1E2D] text-[#D4A353]">
                  <UserCheck className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    Identity &amp; Google Account
                  </div>
                  <div className="text-xs text-[#8E95A8] truncate">
                    {identitySummary}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#9CA3B8] transition-transform duration-200 ${
                  openChapters.identity ? "rotate-180 text-[#D4A353]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {openChapters.identity && (
              <div className="space-y-4 border-t border-white/8 bg-[#0F131E]/70 px-5 py-5 sm:px-6">
                {/* Permanent Single-Owner Profile Card */}
                {ownerProfile && (
                  <div className="rounded-xl border border-[#D4A353]/25 bg-[#151A28] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-medium uppercase tracking-wider text-[#D4A353]">
                          Permanent Owner Profile
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#9CA3B8] break-all">
                          Owner ID: {ownerProfile.id}
                        </div>
                      </div>
                      <div className="text-xs text-[#7FA896]">
                        {primarySpeaker
                          ? "Primary Voice Enrolled (AES-GCM)"
                          : "Voice Not Enrolled"}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={ownerNameDraft}
                        onChange={(e) => setOwnerNameDraft(e.target.value)}
                        aria-label="Owner Display Name"
                        maxLength={80}
                        className="min-h-[42px] flex-1 min-w-[180px] rounded-lg border border-white/15 bg-[#101420] px-3 text-sm text-[#F5EFE2] focus:border-[#D4A353] focus:outline-none"
                      />
                      {onUpdateOwnerName && (
                        <button
                          type="button"
                          disabled={
                            busyAction !== null ||
                            ownerNameDraft.trim().length < 2 ||
                            ownerNameDraft.trim() === ownerProfile.displayName
                          }
                          onClick={() =>
                            runAction("update_owner_name", async () => {
                              await onUpdateOwnerName(ownerNameDraft);
                              setStatusMessage("Updated Owner Profile display name.");
                            })
                          }
                          className="min-h-[42px] rounded-lg bg-[#D4A353] px-4 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-40"
                        >
                          Save Name
                        </button>
                      )}
                      {onOpenVoiceEnrollment && (
                        <button
                          type="button"
                          onClick={onOpenVoiceEnrollment}
                          className="min-h-[42px] rounded-lg border border-white/15 bg-[#192033] px-3.5 text-xs font-medium text-[#EDE8DC] hover:border-[#D4A353]/50"
                        >
                          {primarySpeaker ? "Re-enroll Voice" : "Complete Voice Enrollment"}
                        </button>
                      )}
                    </div>

                    {(!ownerProfile.onboardingCompleted || !primarySpeaker) && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#D4A353]/25 bg-[#181D2B] px-3 py-2 text-xs text-[#D6D0C4]">
                        <span>
                          {!primarySpeaker
                            ? "Primary voice recognition setup was skipped — enroll anytime for automatic speaker attribution."
                            : "First-time setup is partially complete."}
                        </span>
                        <button
                          type="button"
                          onClick={
                            !primarySpeaker && onOpenVoiceEnrollment
                              ? onOpenVoiceEnrollment
                              : onReopenOnboarding
                          }
                          className="font-medium text-[#D4A353] hover:underline"
                        >
                          Complete Setup →
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <p className="text-xs leading-relaxed text-[#9CA3B8]">
                  Google Sign-In only links your identity via OAuth and stays
                  separate from Cloud Synchronization. Signing in never uploads
                  your private memories, daily transcripts, or encrypted
                  voiceprints automatically.
                </p>

                {!firebaseConfigured && (
                  <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-950/25 p-3 text-xs text-amber-200">
                    Google Authentication is unavailable because Firebase
                    configuration is missing. Local Mode remains fully
                    functional.
                  </div>
                )}

                {firebaseConfigured && !cloudReachable.ok && (
                  <div className="mt-3 rounded-xl border border-amber-500/35 bg-amber-950/25 p-3 text-xs text-amber-200">
                    {cloudReachable.message ||
                      "Cloud services are currently offline. Local Mode remains active."}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#151A28] p-4">
                  {account.mode === "account" && account.googleUid ? (
                    <>
                      <div className="flex items-center gap-3">
                        {account.photoURL ? (
                          <img
                            src={account.photoURL}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="h-10 w-10 rounded-full border border-[#D4A353]/50"
                          />
                        ) : (
                          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#282F47] text-sm font-semibold text-[#D4A353]">
                            {(account.displayName || account.email || "U")[0].toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="text-sm font-semibold text-[#F5EFE2]">
                            {account.displayName || "Connected Google Account"}
                          </div>
                          <div className="text-xs text-[#9CA3B8]">
                            {account.email}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() =>
                            runAction("signout", async () => {
                              await onSignOutGoogle();
                              setStatusMessage(
                                "Signed out cleanly. Your permanent Owner ID and all local memories remain intact offline."
                              );
                            })
                          }
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#101420] px-3.5 py-2 text-xs font-medium text-[#EDE8DC] hover:bg-[#23293D]"
                        >
                          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Sign Out</span>
                        </button>

                        {!confirmDeleteAccount ? (
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => setConfirmDeleteAccount(true)}
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-500/35 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Delete Cloud Account</span>
                          </button>
                        ) : (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() =>
                                runAction("delete_account", async () => {
                                  await onDeleteAccount();
                                  setConfirmDeleteAccount(false);
                                  setStatusMessage(
                                    "Google account and synced cloud data were permanently deleted. Local device memories remain untouched."
                                  );
                                })
                              }
                              className="min-h-[38px] rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
                            >
                              {busyAction === "delete_account"
                                ? "Deleting..."
                                : "Confirm Permanent Delete"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAccount(false)}
                              className="min-h-[38px] rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#C9C4B8]"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  ) : (
                    <>
                      <div>
                        <div className="text-sm font-medium text-[#F5EFE2]">
                          Local-Only Sanctuary
                        </div>
                        <div className="text-xs text-[#9CA3B8]">
                          {isStandaloneAndroidAppOrigin()
                            ? "Google Sign-In is disabled in standalone APK builds unless SHA-1 Credential Manager is configured. Local-Only Mode works 100% offline."
                            : "Everything stays strictly on this device under your permanent Owner ID unless you link Google."}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={
                          !firebaseConfigured ||
                          isStandaloneAndroidAppOrigin() ||
                          busyAction !== null
                        }
                        onClick={() =>
                          runAction("signin", async () => {
                            await onSignInGoogle();
                            setStatusMessage(
                              "Linked Google account cleanly. Cloud sync stays off unless enabled explicitly."
                            );
                          })
                        }
                        className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-40"
                      >
                        <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {isStandaloneAndroidAppOrigin()
                            ? "Web Only (Local Mode Active)"
                            : busyAction === "signin"
                            ? "Signing In..."
                            : "Sign in with Google"}
                        </span>
                      </button>
                    </>
                  )}
                </div>

                {/* Isolated Multi-Owner Device Vaults & Active Owner Vault Deletion */}
                <div className="rounded-xl border border-white/10 bg-[#141825] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#EDE8DC]">
                      Device Owner Isolation ({allOwners.length} local{" "}
                      {allOwners.length === 1 ? "owner" : "owners"})
                    </span>
                    {onCreateSeparateOwner && (
                      <button
                        type="button"
                        onClick={() => setShowCreateOwnerBox((v) => !v)}
                        className="text-xs text-[#D4A353] hover:underline"
                      >
                        + Create Separate Owner Vault
                      </button>
                    )}
                  </div>

                  {allOwners.length > 1 && onSwitchOwner && (
                    <div className="flex flex-wrap gap-2">
                      {allOwners.map((ow) => (
                        <button
                          key={ow.id}
                          type="button"
                          disabled={ow.id === ownerProfile?.id || busyAction !== null}
                          onClick={() =>
                            runAction("switch_owner", () => onSwitchOwner(ow.id))
                          }
                          className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-medium ${
                            ow.id === ownerProfile?.id
                              ? "border-[#D4A353] bg-[#21263B] text-[#F5EFE2]"
                              : "border-white/15 bg-[#101420] text-[#B4BACB] hover:text-white"
                          }`}
                        >
                          {ow.displayName} ({ow.id.slice(0, 10)})
                        </button>
                      ))}
                    </div>
                  )}

                  {showCreateOwnerBox && onCreateSeparateOwner && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-white/8 pt-3">
                      <input
                        type="text"
                        value={newOwnerName}
                        onChange={(e) => setNewOwnerName(e.target.value)}
                        placeholder="New isolated owner name"
                        className="min-h-[40px] flex-1 rounded-lg border border-white/15 bg-[#101420] px-3 text-xs text-[#F5EFE2]"
                      />
                      <button
                        type="button"
                        disabled={newOwnerName.trim().length < 2 || busyAction !== null}
                        onClick={() =>
                          runAction("create_owner", async () => {
                            await onCreateSeparateOwner(newOwnerName);
                            setNewOwnerName("");
                            setShowCreateOwnerBox(false);
                          })
                        }
                        className="min-h-[40px] rounded-lg bg-[#D4A353] px-3.5 text-xs font-semibold text-[#11131C] disabled:opacity-40"
                      >
                        Create Isolated Vault
                      </button>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-3">
                    {ownerProfile && onDeleteLocalOwnerVault && (
                      !confirmDeleteLocalVault ? (
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setConfirmDeleteLocalVault(true)}
                          className="inline-flex min-h-[38px] items-center gap-1.5 text-xs text-rose-300 hover:underline"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete Active Owner Local Vault</span>
                        </button>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              runAction("delete_local_vault", async () => {
                                await onDeleteLocalOwnerVault();
                                setConfirmDeleteLocalVault(false);
                              })
                            }
                            className="min-h-[38px] rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white"
                          >
                            Confirm Delete All Local Data for {ownerProfile.displayName}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteLocalVault(false)}
                            className="min-h-[38px] rounded-lg border border-white/15 px-3 text-xs text-[#C9C4B8]"
                          >
                            Cancel
                          </button>
                        </div>
                      )
                    )}
                    <button
                      type="button"
                      onClick={onReopenOnboarding}
                      className="text-xs text-[#D4A353] hover:underline"
                    >
                      Reopen Sanctuary Setup →
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CHAPTER 2: CLOUD SYNC & DELIBERATE SHARING */}
          <div>
            <button
              type="button"
              aria-expanded={openChapters.sync}
              onClick={() => toggleChapter("sync")}
              className="flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#161B2A] sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#7FA896]/35 bg-[#162022] text-[#7FA896]">
                  <Cloud className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    Cloud Sync &amp; Deliberate Sharing
                  </div>
                  <div className="text-xs text-[#8E95A8] truncate">
                    {syncSummary}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#9CA3B8] transition-transform duration-200 ${
                  openChapters.sync ? "rotate-180 text-[#D4A353]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {openChapters.sync && (
              <div className="space-y-5 border-t border-white/8 bg-[#0F131E]/70 px-5 py-5 sm:px-6">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Opt-In Cross-Device Memory Sync
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Syncs structured text memories, shelf coordinates, and
                        links to your private cloud vault.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Opt-In Cross-Device Memory Sync"
                      disabled={account.mode !== "account" || busyAction !== null}
                      checked={account.cloudSyncEnabled}
                      onChange={(checked) =>
                        runAction("toggle_sync", async () => {
                          await onToggleCloudSync(checked);
                          setStatusMessage(
                            checked
                              ? "Cloud Sync enabled. Trigger manual sync below whenever ready."
                              : "Cloud Sync disabled. Updates stay purely local."
                          );
                        })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Audio Backup Opt-In Preference
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Raw recordings remain strictly on-device unless you
                        explicitly enable external audio backup.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Audio Backup Opt-In Preference"
                      disabled={account.mode !== "account" || busyAction !== null}
                      checked={account.audioBackupOptIn}
                      onChange={(checked) =>
                        runAction("toggle_audio", async () => {
                          await onToggleAudioBackupOptIn(checked);
                        })
                      }
                    />
                  </div>
                </div>

                {account.mode === "account" && account.cloudSyncEnabled && (
                  <div className="flex flex-wrap items-center gap-3 border-t border-white/8 pt-4">
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        runAction("sync_now", async () => {
                          const res = await onSyncNow();
                          setStatusMessage(
                            `Synced ${res.syncedMemories} memories and ${res.syncedRelationships} relationships.`
                          );
                        })
                      }
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {busyAction === "sync_now"
                          ? "Syncing..."
                          : "Sync Private Memories Now"}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() =>
                        runAction("pull_cloud", async () => {
                          const count = await onPullCloudMemories();
                          setStatusMessage(
                            `Restored ${count} new memory record(s) from cloud vault.`
                          );
                        })
                      }
                      className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-[#171C2B] px-4 py-2 text-xs font-medium text-[#EDE8DC] hover:bg-[#232A40]"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {busyAction === "pull_cloud"
                          ? "Restoring..."
                          : "Restore From Cloud"}
                      </span>
                    </button>

                    {account.lastSyncedAt && (
                      <span className="text-xs text-[#8E95A8]">
                        Last synced{" "}
                        {new Date(account.lastSyncedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                )}

                <div className="border-t border-white/8 pt-4">
                  <div className="flex items-center gap-2 text-xs font-medium text-[#8F9ED9]">
                    <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Shared Memories ({sharedMemories.length})</span>
                  </div>

                  {account.mode !== "account" ? (
                    <p className="mt-1.5 text-xs text-[#8E95A8]">
                      Sign in with Google to share individual volumes from their
                      detail drawer.
                    </p>
                  ) : sharedMemories.length === 0 ? (
                    <p className="mt-1.5 text-xs text-[#8E95A8]">
                      No memories shared. Everything remains private.
                    </p>
                  ) : (
                    <div className="mt-3 divide-y divide-white/8 rounded-xl border border-white/10 bg-[#141825]">
                      {sharedMemories.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                        >
                          <div>
                            <div className="text-sm font-medium text-[#F5EFE2]">
                              {item.title}
                            </div>
                            <div className="text-xs text-[#9CA3B8]">
                              {ROOM_BY_ID[item.room]?.name || item.room} ·{" "}
                              {new Date(item.updatedAt).toLocaleDateString()}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() =>
                              runAction(`unshare_${item.id}`, async () => {
                                await onUnshareMemory(item.id);
                                setStatusMessage(
                                  `Revoked sharing for "${item.title}".`
                                );
                              })
                            }
                            className="min-h-[34px] rounded-lg border border-rose-500/35 px-3 py-1 text-xs text-rose-200 hover:bg-rose-950/30"
                          >
                            Revoke Share
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* CHAPTER 3: VOICE CAPTURE & WHISPER SENSITIVITY */}
          <div>
            <button
              type="button"
              aria-expanded={openChapters.audio}
              onClick={() => toggleChapter("audio")}
              className="flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#161B2A] sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E08B4F]/35 bg-[#221A18] text-[#E08B4F]">
                  <Mic className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    Voice Capture &amp; Whisper Sensitivity
                  </div>
                  <div className="text-xs text-[#8E95A8] truncate">
                    {micModeLabel} · {settings.chunkDurationSec}s chunks ·{" "}
                    {settings.audioQualityKbps} kbps
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#9CA3B8] transition-transform duration-200 ${
                  openChapters.audio ? "rotate-180 text-[#D4A353]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {openChapters.audio && (
              <div className="space-y-4 border-t border-white/8 bg-[#0F131E]/70 px-5 py-5 sm:px-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Mic Sensitivity / Whisper Boost
                    </label>
                    <select
                      value={settings.micSensitivityMode ?? "standard"}
                      onChange={(e) =>
                        patch({
                          micSensitivityMode: e.target
                            .value as UserSettings["micSensitivityMode"],
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value="standard">Standard (Noise-suppressed)</option>
                      <option value="high">High Sensitivity (2.2× gain)</option>
                      <option value="whisper_boost">
                        Whisper Boost (4× gain + compressor)
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Recording Chunk Duration
                    </label>
                    <select
                      value={settings.chunkDurationSec}
                      onChange={(e) =>
                        patch({
                          chunkDurationSec: Number(e.target.value) as 15 | 30 | 60,
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value={15}>15 seconds (Safest)</option>
                      <option value={30}>30 seconds</option>
                      <option value={60}>60 seconds</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Opus Bitrate Quality
                    </label>
                    <select
                      value={settings.audioQualityKbps}
                      onChange={(e) =>
                        patch({
                          audioQualityKbps: Number(e.target.value) as 32 | 64 | 96,
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value={32}>32 kbps (Storage saver)</option>
                      <option value={64}>64 kbps (Balanced voice)</option>
                      <option value={96}>96 kbps (High clarity)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Verified Audio Retention
                    </label>
                    <select
                      value={settings.retentionHours}
                      onChange={(e) =>
                        patch({ retentionHours: Number(e.target.value) })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value={0}>Delete immediately after DB verify</option>
                      <option value={24}>Keep 24 hours after verify</option>
                      <option value={72}>Keep 72 hours after verify</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
                  <div>
                    <div className="text-sm font-medium text-[#F5EFE2]">
                      Auto-Delete Temporary Audio After Verified Save
                    </div>
                    <div className="text-xs text-[#9CA3B8]">
                      Audio is preserved automatically whenever transcription or
                      database verification fails.
                    </div>
                  </div>
                  <ToggleSwitch
                    ariaLabel="Auto-Delete Temporary Audio After Verified Save"
                    checked={settings.autoDeleteVerifiedAudio}
                    onChange={(checked) =>
                      patch({ autoDeleteVerifiedAudio: checked })
                    }
                  />
                </div>

                {nativeHost?.isNativeAndroidLauncher && (
                  <div className="space-y-2.5 rounded-xl border border-[#D4A353]/25 bg-[#151A28] p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#F5EFE2]">
                        Always-On Android Microphone &amp; Screen-Off Capture
                      </span>
                      <span
                        className={
                          nativeServiceStatus?.micPermissionGranted
                            ? "text-[#7FA896]"
                            : "text-amber-300"
                        }
                      >
                        {nativeServiceStatus?.micPermissionGranted
                          ? "Mic Allowed ✓"
                          : "Mic Permission Needed"}
                      </span>
                    </div>
                    <p className="text-[#9CA3B8] leading-relaxed">
                      Android 11+ never shows &ldquo;Allow all the time&rdquo; for Microphone in system prompts. Grant{" "}
                      <strong className="text-[#EDE8DC]">While using the app</strong> +{" "}
                      <strong className="text-[#EDE8DC]">Allow Background Always (Battery Unrestricted)</strong> so the foreground recording service keeps running when the screen turns off.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => requestNativeMicAndNotificationPermissions()}
                        className="min-h-[38px] rounded-lg bg-[#D4A353] px-3.5 py-1.5 text-xs font-semibold text-[#11131C]"
                      >
                        {nativeServiceStatus?.micPermissionGranted &&
                        nativeServiceStatus?.notificationPermissionGranted
                          ? "Mic & Notifications Active"
                          : "Allow Mic & Notifications"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openAndroidBatterySettings()}
                        className="min-h-[38px] rounded-lg border border-white/15 bg-[#171C2B] px-3.5 py-1.5 text-xs font-medium text-[#EDE8DC]"
                      >
                        {nativeServiceStatus?.batteryOptimizationExempt
                          ? "Battery Unrestricted ✓"
                          : "Allow Background Always (Battery)"}
                      </button>
                      <button
                        type="button"
                        onClick={() => openAndroidAppPermissions()}
                        className="min-h-[38px] rounded-lg border border-white/15 bg-[#171C2B] px-3.5 py-1.5 text-xs font-medium text-[#EDE8DC]"
                      >
                        Android App Settings
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* CHAPTER 3B: SPEAKER RECOGNITION & BIOMETRIC VOICE VAULT */}
          <div>
            <button
              type="button"
              aria-expanded={openChapters.speakers}
              onClick={() => toggleChapter("speakers")}
              className="flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#161B2A] sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4A353]/35 bg-[#221E14] text-[#D4A353]">
                  <Users className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    Speaker Identities &amp; Voice Privacy
                  </div>
                  <div className="text-xs text-[#8E95A8] truncate">
                    {speakerProfiles.length} local voice{" "}
                    {speakerProfiles.length === 1 ? "profile" : "profiles"} ·{" "}
                    {settings.speakerIdentificationEnabled !== false
                      ? "AES-GCM local matching active"
                      : "Paused"}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#9CA3B8] transition-transform duration-200 ${
                  openChapters.speakers ? "rotate-180 text-[#D4A353]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {openChapters.speakers && (
              <div className="space-y-4 border-t border-white/8 bg-[#0F131E]/70 px-5 py-5 sm:px-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-medium text-[#F5EFE2]">
                      Identify Speakers Locally in Conversations
                    </div>
                    <div className="text-xs text-[#9CA3B8]">
                      Separates speakers acoustically and compares only against
                      locally stored voiceprints. Voiceprints never upload.
                    </div>
                  </div>
                  <ToggleSwitch
                    ariaLabel="Identify Speakers Locally"
                    checked={settings.speakerIdentificationEnabled !== false}
                    onChange={(checked) =>
                      patch({ speakerIdentificationEnabled: checked })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-white/8 pt-4">
                  <div>
                    <div className="text-sm font-medium text-[#F5EFE2]">
                      Save 5s Verification Clips for Unidentified Voices
                    </div>
                    <div className="text-xs text-[#9CA3B8]">
                      Encrypts a brief speech-only WAV clip so you can listen
                      before naming or deleting Speaker 004, etc.
                    </div>
                  </div>
                  <ToggleSwitch
                    ariaLabel="Save 5s Verification Clips"
                    checked={settings.storeUnknownSpeakerSamples !== false}
                    onChange={(checked) =>
                      patch({ storeUnknownSpeakerSamples: checked })
                    }
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 border-t border-white/8 pt-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Auto-Expire Unidentified Voice Clips
                    </label>
                    <select
                      value={settings.speakerSampleRetentionDays ?? 30}
                      onChange={(e) =>
                        patch({
                          speakerSampleRetentionDays: Number(e.target.value),
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value={7}>After 7 days</option>
                      <option value={30}>After 30 days</option>
                      <option value={90}>After 90 days</option>
                      <option value={0}>Keep until manually deleted</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-end gap-2">
                    {onOpenVoiceEnrollment && (
                      <button
                        type="button"
                        onClick={onOpenVoiceEnrollment}
                        className="min-h-[42px] rounded-xl bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                      >
                        Enroll / Update My Voice
                      </button>
                    )}
                    {onOpenSpeakerManager && (
                      <button
                        type="button"
                        onClick={onOpenSpeakerManager}
                        className="min-h-[42px] rounded-xl border border-white/15 bg-[#171C2B] px-4 py-2 text-xs font-medium text-[#EDE8DC] hover:border-[#D4A353]/50"
                      >
                        Manage Speakers ({speakerProfiles.length})
                      </button>
                    )}
                  </div>
                </div>

                {onWipeAllVoiceBiometrics && (
                  <div className="border-t border-white/8 pt-4">
                    {!confirmWipeVoices ? (
                      <button
                        type="button"
                        onClick={() => setConfirmWipeVoices(true)}
                        className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-rose-500/35 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/30"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Delete All Local Voiceprints &amp; Audio Clips</span>
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-rose-200">
                          Permanently destroy all local voice biometrics &amp; key?
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            runAction("wipe_voices", async () => {
                              await onWipeAllVoiceBiometrics();
                              setConfirmWipeVoices(false);
                              setStatusMessage(
                                "All local speaker voiceprints, sample clips, and the local biometric key have been permanently erased."
                              );
                            })
                          }
                          className="min-h-[36px] rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                        >
                          Confirm Permanent Erase
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmWipeVoices(false)}
                          className="min-h-[36px] rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#C9C4B8]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* CHAPTER 4: ON-DEVICE AI, MODEL MANAGER & ROUTING */}
          <div>
            <button
              type="button"
              aria-expanded={openChapters.ai}
              onClick={() => toggleChapter("ai")}
              className="flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#161B2A] sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#8F9ED9]/35 bg-[#191D2C] text-[#8F9ED9]">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    On-Device AI, Model Manager &amp; Routing
                  </div>
                  <div className="text-xs text-[#8E95A8] truncate">
                    {settings.processingMode === "local_only"
                      ? "100% Offline Local-Only"
                      : settings.processingMode === "gemini_preferred"
                      ? `Gemini Preferred · ${settings.selectedTextModel}`
                      : "Local-First + Optional Gemini Escalation"}{" "}
                    · {modelStatuses.filter((m) => m.downloaded).length} local
                    model(s) ready
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#9CA3B8] transition-transform duration-200 ${
                  openChapters.ai ? "rotate-180 text-[#D4A353]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {openChapters.ai && (
              <div className="space-y-5 border-t border-white/8 bg-[#0F131E]/70 px-5 py-5 sm:px-6">
                {/* Core Routing Policy & Resource Intensity */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      AI Processing Mode
                    </label>
                    <select
                      value={settings.processingMode ?? "local_first"}
                      onChange={(e) =>
                        patch({
                          processingMode: e.target.value as ProcessingMode,
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value="local_first">
                        Local-First + Optional Gemini Escalation
                      </option>
                      <option value="local_only">
                        100% Offline Local-Only (Zero Cloud AI)
                      </option>
                      <option value="gemini_preferred">
                        Gemini Cloud Preferred (Online First)
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Processing Intensity (CPU &amp; RAM Budget)
                    </label>
                    <select
                      value={settings.processingIntensity ?? "balanced"}
                      onChange={(e) =>
                        patch({
                          processingIntensity: e.target
                            .value as ProcessingIntensity,
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value="battery_saver">
                        Battery Saver (2 threads, skips GGUF under pressure)
                      </option>
                      <option value="balanced">
                        Balanced (6 GB Android target, pauses during mic)
                      </option>
                      <option value="maximum_local">
                        Maximum Local Speed (Up to 6 threads)
                      </option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Spoken Language Focus (Hindi / English)
                    </label>
                    <select
                      value={settings.speechLanguageHint ?? "auto"}
                      onChange={(e) =>
                        patch({
                          speechLanguageHint: e.target
                            .value as SpeechLanguageHint,
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value="auto">
                        Auto-Detect (English / Hindi / Mixed)
                      </option>
                      <option value="hi-en">
                        Hindi-English Code-Switching
                      </option>
                      <option value="hi">Hindi (हिन्दी)</option>
                      <option value="en">English</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#B4B9C9]">
                      Active On-Device Extractor
                    </label>
                    <select
                      value={settings.localLlmModelId ?? "qwen2.5-0.5b-q4"}
                      onChange={(e) =>
                        patch({
                          localLlmModelId: e.target.value as LocalLlmModelId,
                        })
                      }
                      className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-sm text-[#F5EFE2]"
                    >
                      <option value="qwen2.5-0.5b-q4">
                        Qwen 2.5 0.5B GGUF (llama.cpp) + Deterministic Guard
                      </option>
                      <option value="heuristic-fast">
                        Zero-RAM Deterministic Schema Extractor Only
                      </option>
                    </select>
                  </div>
                </div>

                {/* Live RAM, Storage & Recording Priority Status */}
                <div className="rounded-xl border border-white/10 bg-[#141825] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-medium text-[#D4A353]">
                      <Cpu className="h-4 w-4" aria-hidden="true" />
                      <span>Model Lifecycle &amp; RAM Mutual Exclusion</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        runAction("unload_models", async () => {
                          await localModelManager.unloadAllHeavyModels();
                          setStatusMessage(
                            "Released loaded speech/LLM weights from memory cleanly."
                          );
                        })
                      }
                      className="min-h-[32px] rounded-lg border border-white/15 bg-[#1C2234] px-3 py-1 text-xs font-medium text-[#EDE8DC] hover:bg-[#252D44]"
                    >
                      Unload Active Model RAM
                    </button>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#9CA3B8]">
                    STT and LLM weights never stay loaded at the same time,
                    auto-unload after 60s idle, and yield immediately whenever
                    live microphone recording starts.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-[11px] text-[#B4B9C9] tabular-nums">
                    <span>
                      Device RAM:{" "}
                      {memorySnap.deviceMemoryGb
                        ? `${memorySnap.deviceMemoryGb} GB`
                        : "Browser protected"}
                    </span>
                    {memorySnap.jsHeapUsedMb !== null && (
                      <span>
                        JS Heap: {memorySnap.jsHeapUsedMb} /{" "}
                        {memorySnap.jsHeapLimitMb} MB
                      </span>
                    )}
                    <span>
                      Heavy Inference:{" "}
                      {memorySnap.heavyLocalInferenceAllowed
                        ? "Ready"
                        : "Paused (Safe Guard)"}
                    </span>
                  </div>
                  {memorySnap.reason && (
                    <p className="mt-1.5 text-[11px] text-amber-300">
                      {memorySnap.reason}
                    </p>
                  )}
                </div>

                {/* Local Model Downloads & Cache Management */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#D4A353]">
                      Offline Model Storage (Download Once · Persisted Locally)
                    </span>
                    <span className="text-[11px] text-[#8E95A8]">
                      Active STT: {settings.localSpeechModelId ?? "whisper-small-q8"}
                    </span>
                  </div>

                  <div className="divide-y divide-white/8 overflow-hidden rounded-xl border border-white/10 bg-[#141825]">
                    {modelStatuses.map((m) => {
                      const isSpeech = m.kind === "speech";
                      const speechSpec = isSpeech
                        ? LOCAL_SPEECH_MODELS[m.id as LocalSpeechModelId]
                        : null;
                      const llmSpec = !isSpeech
                        ? LOCAL_LLM_MODELS["qwen2.5-0.5b-q4"]
                        : null;
                      const isSelectedSpeech =
                        isSpeech &&
                        (settings.localSpeechModelId ?? "whisper-small-q8") ===
                          m.id;

                      return (
                        <div key={m.id} className="space-y-2.5 p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-[#F5EFE2]">
                                  {m.name}
                                </span>
                                {m.loadedInMemory && (
                                  <span className="rounded bg-emerald-950/70 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                                    Loaded in RAM
                                  </span>
                                )}
                                {m.downloaded && !m.loadedInMemory && (
                                  <span className="rounded bg-[#1E273B] px-2 py-0.5 text-[10px] font-medium text-[#9DB4F0]">
                                    Cached Offline
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-xs text-[#9CA3B8] tabular-nums">
                                ~{m.downloadSizeMb} MB download · ~
                                {m.estimatedPeakRamMb} MB peak RAM
                                {speechSpec?.supportsCodeSwitching
                                  ? " · Hindi + English + Hinglish"
                                  : isSpeech
                                  ? " · Fast English + basic Hindi"
                                  : ` · Native Android uses ${llmSpec?.androidRecommendedModel}`}
                              </div>
                              <p className="mt-1 text-xs text-[#B4B9C9]">
                                {speechSpec
                                  ? speechSpec.recommendedFor
                                  : llmSpec?.recommendedFor}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              {isSpeech && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    patch({
                                      localSpeechModelId:
                                        m.id as LocalSpeechModelId,
                                    })
                                  }
                                  className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-medium ${
                                    isSelectedSpeech
                                      ? "bg-[#D4A353]/20 text-[#D4A353] border border-[#D4A353]/50"
                                      : "border border-white/15 bg-[#1B2133] text-[#C9C4B8] hover:text-white"
                                  }`}
                                >
                                  {isSelectedSpeech ? "Selected" : "Use"}
                                </button>
                              )}

                              {!m.downloaded && !m.downloading && (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() =>
                                    runAction(`dl_${m.id}`, async () => {
                                      await localModelManager.downloadModel(
                                        m.id as LocalModelKey
                                      );
                                      setStatusMessage(
                                        `${m.name} cached locally for offline inference.`
                                      );
                                    })
                                  }
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg bg-[#D4A353] px-3 py-1 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                                >
                                  <Download
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Download</span>
                                </button>
                              )}

                              {m.downloaded && !m.downloading && (
                                <button
                                  type="button"
                                  disabled={busyAction !== null}
                                  onClick={() =>
                                    runAction(`del_${m.id}`, async () => {
                                      await localModelManager.deleteModel(
                                        m.id as LocalModelKey
                                      );
                                      setStatusMessage(
                                        `Removed cached weights for ${m.name}.`
                                      );
                                    })
                                  }
                                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-1 text-xs font-medium text-rose-300 hover:bg-rose-950/30"
                                >
                                  <Trash2
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          </div>

                          {m.downloading && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] text-[#D4A353] tabular-nums">
                                <span>
                                  {m.progressDetail || "Downloading weights..."}
                                </span>
                                <span>{m.progressPercent}%</span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                <div
                                  className="h-full bg-[#D4A353] transition-all"
                                  style={{ width: `${m.progressPercent}%` }}
                                />
                              </div>
                            </div>
                          )}

                          {m.lastError && (
                            <p className="text-[11px] text-rose-300">
                              {m.lastError}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Gemini Fallback & Search Toggles */}
                <div className="space-y-3 border-t border-white/8 pt-4">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Allow Optional Gemini Cloud Fallback for Complex Tasks
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Only escalates uncertain, conflicting, or multi-topic
                        notes when online ({aiConfigured ? "Server Key Ready" : "Server Key Unavailable"}). Audio/transcripts stay local otherwise.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Allow Optional Gemini Cloud Fallback"
                      checked={Boolean(settings.allowGeminiFallback)}
                      onChange={(checked) =>
                        patch({
                          allowGeminiFallback: checked,
                          cloudUploadDisclosed: checked,
                        })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Extract Action Items
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Include actionable next steps alongside facts, ideas, and
                        chronicles.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Extract Action Items"
                      checked={settings.includeActionItems}
                      onChange={(checked) =>
                        patch({ includeActionItems: checked })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Semantic Vector Search (gemini-embedding-2)
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Optional online concept vectors; local keyword search
                        always works offline.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Semantic Vector Search"
                      checked={settings.semanticSearchEnabled}
                      onChange={(checked) =>
                        patch({ semanticSearchEnabled: checked })
                      }
                    />
                  </div>
                </div>

                {/* Expandable Deep Details: Speech Engine Evaluation & Cloud Models */}
                <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-[#141825]">
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowSpeechComparison((v) => !v)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F30]"
                    >
                      <span>
                        Speech Engine Evaluation: whisper.cpp vs. sherpa-onnx
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                          showSpeechComparison ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {showSpeechComparison && (
                      <div className="space-y-3 border-t border-white/8 px-4 py-3 text-xs">
                        {SPEECH_ENGINE_EVALUATION.map((row) => (
                          <div key={row.engine} className="space-y-1">
                            <div className="font-semibold text-[#D4A353]">
                              {row.engine} · {row.recommendedModel}
                            </div>
                            <div className="text-[#C9C4B8]">
                              Hindi/EN/Hinglish: {row.hindiSupport} ·{" "}
                              {row.codeSwitching}
                            </div>
                            <div className="text-[#9CA3B8]">
                              Memory &amp; Speed: {row.memoryFootprint} ·{" "}
                              {row.speedOn6GbAndroid}
                            </div>
                            <div className="text-emerald-300/90">
                              Verdict: {row.verdict}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowCloudModelOptions((v) => !v)}
                      className="flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F30]"
                    >
                      <span>
                        Gemini Fallback Models ({settings.selectedTextModel} /{" "}
                        {settings.selectedTranscribeModel})
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                          showCloudModelOptions ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {showCloudModelOptions && (
                      <div className="grid grid-cols-1 gap-4 border-t border-white/8 px-4 py-4 sm:grid-cols-2">
                        <div>
                          <label className="block text-xs font-medium text-[#B4B9C9]">
                            Fallback Extraction Model
                          </label>
                          <select
                            value={settings.selectedTextModel}
                            onChange={(e) =>
                              patch({
                                selectedTextModel: e.target
                                  .value as UserSettings["selectedTextModel"],
                              })
                            }
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-xs text-[#F5EFE2]"
                          >
                            <option value="gemini-4-hydrogen">
                              gemini-4-hydrogen (Balanced Reasoning)
                            </option>
                            <option value="gemini-3.1-flash-lite">
                              gemini-3.1-flash-lite (Low Latency)
                            </option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-[#B4B9C9]">
                            Fallback Audio Transcription Model
                          </label>
                          <select
                            value={settings.selectedTranscribeModel}
                            onChange={(e) =>
                              patch({
                                selectedTranscribeModel: e.target
                                  .value as UserSettings["selectedTranscribeModel"],
                              })
                            }
                            className="mt-1 min-h-[40px] w-full rounded-lg border border-white/15 bg-[#171C2B] px-3 text-xs text-[#F5EFE2]"
                          >
                            <option value="gemini-4-hydrogen">
                              gemini-4-hydrogen (Multimodal Audio)
                            </option>
                            <option value="gemini-3.5-transcribe">
                              gemini-3.5-transcribe (v1beta STT + auto-fallback)
                            </option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CHAPTER 5: 3D CASTLE PERFORMANCE & LOCAL BACKUP */}
          <div>
            <button
              type="button"
              aria-expanded={openChapters.vault}
              onClick={() => toggleChapter("vault")}
              className="flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#161B2A] sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#D4A353]/30 bg-[#1B1D28] text-[#D4A353]">
                  <HardDrive className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    3D Castle, Performance &amp; Local Backup
                  </div>
                  <div className="text-xs text-[#8E95A8] truncate tabular-nums">
                    {vaultSummary}
                    {settings.lowPerformanceMode ? " · Low-Perf Mode" : ""}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#9CA3B8] transition-transform duration-200 ${
                  openChapters.vault ? "rotate-180 text-[#D4A353]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {openChapters.vault && (
              <div className="space-y-5 border-t border-white/8 bg-[#0F131E]/70 px-5 py-5 sm:px-6">
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Dedicated Launcher Home Mode
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Uses minimal castle chrome suited for a dedicated home
                        screen.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Dedicated Launcher Home Mode"
                      checked={Boolean(settings.launcherHomeMode)}
                      onChange={(checked) =>
                        patch({ launcherHomeMode: checked })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Low-Performance Mode (Battery Saver)
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Reduces WebGL shadow resolution and pixel ratio for
                        smooth mid-range Android performance.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Low-Performance Mode"
                      checked={settings.lowPerformanceMode}
                      onChange={(checked) =>
                        patch({ lowPerformanceMode: checked })
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-medium text-[#F5EFE2]">
                        Reduced Motion
                      </div>
                      <div className="text-xs text-[#9CA3B8]">
                        Disables idle camera drift and floating animations.
                      </div>
                    </div>
                    <ToggleSwitch
                      ariaLabel="Reduced Motion"
                      checked={settings.reducedMotion}
                      onChange={(checked) => patch({ reducedMotion: checked })}
                    />
                  </div>
                </div>

                <div className="border-t border-white/8 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#D4A353]">
                      Portability &amp; JSON Backup
                    </span>
                    {storageStatus && (
                      <span className="text-xs text-[#8E95A8] tabular-nums">
                        {(storageStatus.usageBytes / (1024 * 1024)).toFixed(2)}{" "}
                        MB local ·{" "}
                        {(storageStatus.tempAudioBytes / 1024).toFixed(1)} KB
                        temp audio
                      </span>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={onExportBundle}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                    >
                      <Download className="h-4 w-4" aria-hidden="true" />
                      <span>Export Backup (.json)</span>
                    </button>

                    <label className="inline-flex min-h-[42px] cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-[#171C2B] px-4 py-2 text-xs font-medium text-[#F5EFE2] hover:bg-[#232A40]">
                      <Upload className="h-4 w-4" aria-hidden="true" />
                      <span>Import / Restore (.json)</span>
                      <input
                        type="file"
                        accept="application/json,.json"
                        onChange={handleImportFile}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  <div className="mt-4 rounded-xl border border-white/10 bg-[#141825] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium text-[#F5EFE2]">
                          Automatic Hourly Plain-Text Transcript Archive
                        </div>
                        <div className="text-xs text-[#9CA3B8]">
                          Saves chronological{" "}
                          <span className="font-mono text-[11px]">
                            YYYY-MM-DD DayName/HH-00 AM - HH-00 PM/transcript.txt
                          </span>{" "}
                          across hourly boundaries while recording continues (
                          {dailyTranscripts.length} segment
                          {dailyTranscripts.length === 1 ? "" : "s"} logged
                          {archiveStatus
                            ? ` · ${archiveStatus.archivedSegmentsCount} verified · ${archiveStatus.pendingWritesCount} pending`
                            : ""}
                          )
                        </div>
                      </div>
                      <ToggleSwitch
                        ariaLabel="Automatic Daily Transcript Archive"
                        checked={settings.transcriptArchiveEnabled !== false}
                        onChange={(checked) =>
                          patch({ transcriptArchiveEnabled: checked })
                        }
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-3">
                      <div>
                        <div className="text-xs font-medium text-[#F5EFE2]">
                          Update saved hourly .txt files when speaker names
                          change
                        </div>
                        <div className="text-xs text-[#9CA3B8]">
                          Gives permission to replace saved person numbers (such
                          as Speaker 004) inside completed 1-hour{" "}
                          <span className="font-mono text-[11px]">
                            transcript.txt
                          </span>{" "}
                          files whenever you assign or merge a speaker in the
                          app.
                        </div>
                      </div>
                      <ToggleSwitch
                        ariaLabel="Update saved hourly txt files when speaker names change"
                        checked={
                          settings.allowRetroactiveSpeakerRenameInSavedTranscripts !==
                          false
                        }
                        onChange={(checked) => {
                          if (onToggleRetroactiveArchiveUpdate) {
                            void onToggleRetroactiveArchiveUpdate(checked);
                          } else {
                            patch({
                              allowRetroactiveSpeakerRenameInSavedTranscripts:
                                checked,
                            });
                          }
                        }}
                      />
                    </div>

                    {archiveStatus && (
                      <div className="rounded-lg border border-white/8 bg-[#101420] px-3 py-2 text-[11px] text-[#B4BACB]">
                        <div>
                          Active slot:{" "}
                          <span className="font-medium text-[#D4A353]">
                            {archiveStatus.currentHourDateFolder} ·{" "}
                            {archiveStatus.currentHourSlot}
                          </span>{" "}
                          · Target:{" "}
                          {archiveStatus.folderAuthorized
                            ? `${archiveStatus.authorizedFolderName || "Authorized Folder"} (${archiveStatus.backend})`
                            : "IndexedDB Local Vault (Authorize a folder to write OS .txt files)"}
                        </div>
                        {archiveStatus.lastError && (
                          <div className="mt-1 text-amber-300">
                            Last write notice: {archiveStatus.lastError}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-3">
                      <div className="flex flex-wrap gap-2">
                        {onOpenTranscriptArchive && (
                          <button
                            type="button"
                            onClick={onOpenTranscriptArchive}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#D4A353] px-3 py-1.5 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                          >
                            <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Browse Hourly Archive</span>
                          </button>
                        )}
                        {onAuthorizeArchiveFolder && (
                          <button
                            type="button"
                            onClick={() => void onAuthorizeArchiveFolder()}
                            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#EDE8DC] hover:bg-[#232A40]"
                          >
                            <span>
                              {archiveStatus?.folderAuthorized
                                ? "Change Device Folder"
                                : "Authorize Device Folder"}
                            </span>
                          </button>
                        )}
                        {onRetryArchiveWrites &&
                          (archiveStatus?.pendingWritesCount ?? 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => void onRetryArchiveWrites()}
                              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#EDE8DC] hover:bg-[#232A40]"
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Retry Pending Writes</span>
                            </button>
                          )}
                      </div>

                      {dailyTranscripts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const txt = renderDailyTranscriptTxt(
                              dailyTranscripts,
                              {
                                ownerDisplayName: ownerProfile?.displayName,
                              }
                            );
                            const blob = new Blob([txt], {
                              type: "text/plain;charset=utf-8",
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement("a");
                            a.href = url;
                            a.download = `brain-castle-daily-transcripts-${new Date()
                              .toISOString()
                              .slice(0, 10)}.txt`;
                            a.click();
                            URL.revokeObjectURL(url);
                          }}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#EDE8DC] hover:bg-[#232A40]"
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Export All (.txt)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-4">
                    <button
                      type="button"
                      onClick={() => setShowPrivacyGuarantees((v) => !v)}
                      className="inline-flex items-center gap-1.5 text-xs text-[#9CA3B8] hover:text-[#F5EFE2]"
                    >
                      <Shield className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                      <span>Local-First Privacy &amp; Recovery Notice</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${
                          showPrivacyGuarantees ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>

                    {showPrivacyGuarantees && (
                      <ul className="mt-2 space-y-1.5 rounded-xl border border-white/8 bg-[#141825] p-3.5 text-xs leading-relaxed text-[#B4B9C9]">
                        <li>
                          • Local Mode requires zero sign-in; memories remain
                          strictly on this device.
                        </li>
                        <li>
                          • Microphone recording is always user-initiated with a
                          persistent live banner.
                        </li>
                        <li>
                          • Gemini API keys remain exclusively on the server
                          proxy and are never exposed in the browser.
                        </li>
                      </ul>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* CHAPTER 6: ANDROID LAUNCHER & TECHNICAL ARCHITECTURE */}
          <div>
            <button
              type="button"
              aria-expanded={openChapters.android}
              onClick={() => toggleChapter("android")}
              className="flex min-h-[68px] w-full items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#161B2A] sm:px-6"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#171B2A] text-[#C9C4B8]">
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <div className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    Android Launcher &amp; System Architecture
                  </div>
                  <div className="text-xs text-[#8E95A8] truncate">
                    {nativeHost?.isNativeAndroidLauncher
                      ? `Native Host · ${nativeHost.deviceModel || "Android"}`
                      : "Web Preview · /android Kotlin shell included"}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-[#9CA3B8] transition-transform duration-200 ${
                  openChapters.android ? "rotate-180 text-[#D4A353]" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {openChapters.android && (
              <div className="space-y-4 border-t border-white/8 bg-[#0F131E]/70 px-5 py-5 sm:px-6">
                <div className="flex flex-col items-center gap-4 rounded-xl border border-[#D4A353]/25 bg-[#151A28] p-4 sm:flex-row sm:items-start">
                  <img
                    src="./branding/mnemosyne-logo.png"
                    alt="MNEMOSYNE: Brain Castle Logo"
                    className="h-24 w-24 shrink-0 object-contain drop-shadow-lg"
                  />
                  <div className="min-w-0 flex-1 text-center sm:text-left">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#D4A353]">
                      About Release
                    </div>
                    <h3 className="mt-0.5 font-display text-2xl font-semibold text-[#F6F0E4]">
                      MNEMOSYNE: Brain Castle
                    </h3>
                    <div className="mt-1 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-[#C9C4B8] sm:justify-start">
                      <span>Version 1.1.0 (Build 2)</span>
                      <span className="font-mono text-[#D4A353]">
                        com.mnemosyne.braincastle
                      </span>
                      <span>Apache-2.0 Open Source</span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#9CA3B8]">
                      IndexedDB (<span className="font-mono text-[11px]">brain_castle_db</span>), Room SQLite (<span className="font-mono text-[11px]">brain_castle_native.db</span>), and your{" "}
                      <span className="font-mono text-[11px]">Brain Castle/Daily Transcripts</span>{" "}
                      archive remain intact across APK version upgrades. Optional offline AI models (Whisper Base ~105 MB, Whisper Small ~240 MB, Qwen 2.5 0.5B ~405 MB, Native GGUF ~1.12 GB) are never downloaded automatically without displaying size and storage first.
                    </p>
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-[#B4B9C9]">
                  {nativeHost?.isNativeAndroidLauncher
                    ? `Connected to native Android host (${nativeHost.deviceModel || "Android"} · ${nativeHost.platformVersion || "Android 10+"}).`
                    : "Running in Browser / Web Preview mode. Native Android APK builds are compiled from /android/ via Android Studio or GitHub Actions."}
                </p>

                {nativeHost?.isNativeAndroidLauncher && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openAndroidDefaultLauncherSettings()}
                      className="min-h-[40px] rounded-xl bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C]"
                    >
                      {nativeServiceStatus?.isDefaultLauncher
                        ? "Default Home Launcher Active ✓"
                        : "Set as Default Home App"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openAndroidBatterySettings()}
                      className="min-h-[40px] rounded-xl border border-white/15 bg-[#171C2B] px-4 py-2 text-xs font-medium text-[#EDE8DC]"
                    >
                      {nativeServiceStatus?.batteryOptimizationExempt
                        ? "Battery Unrestricted ✓"
                        : "Allow Background Always (Battery)"}
                    </button>
                    <button
                      type="button"
                      onClick={() => requestNativeMicAndNotificationPermissions()}
                      className="min-h-[40px] rounded-xl border border-white/15 bg-[#171C2B] px-4 py-2 text-xs font-medium text-[#EDE8DC]"
                    >
                      {nativeServiceStatus?.micPermissionGranted
                        ? "Mic & Notifications ✓"
                        : "Allow Mic & Notifications"}
                    </button>
                    <button
                      type="button"
                      onClick={() => openAndroidAppPermissions()}
                      className="min-h-[40px] rounded-xl border border-white/15 bg-[#171C2B] px-4 py-2 text-xs font-medium text-[#EDE8DC]"
                    >
                      Android App Info
                    </button>
                  </div>
                )}

                {/* Nested Expandable: Android Privacy & Device Notes */}
                <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-[#141825]">
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowAndroidNotes((v) => !v)}
                      className="flex min-h-[46px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F30]"
                    >
                      <span>Android 12 Constraints &amp; Privacy Boundaries</span>
                      <ChevronDown
                        className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                          showAndroidNotes ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {showAndroidNotes && (
                      <div className="space-y-3 border-t border-white/8 px-4 py-3 text-xs">
                        {DEVICE_LIMITATIONS_AND_PRIVACY.map((item) => (
                          <div key={item.title}>
                            <div className="font-semibold text-[#D4A353]">
                              {item.title}
                            </div>
                            <p className="mt-0.5 leading-relaxed text-[#B4B9C9]">
                              {item.body}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowAndroidFiles((v) => !v)}
                      className="flex min-h-[46px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F30]"
                    >
                      <span>
                        Generated Native Android Source (/android ·{" "}
                        {GENERATED_ANDROID_FILES.length} files)
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                          showAndroidFiles ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {showAndroidFiles && (
                      <div className="divide-y divide-white/8 border-t border-white/8">
                        {GENERATED_ANDROID_FILES.map((file) => (
                          <div key={file.path} className="px-4 py-2.5">
                            <div className="font-mono text-[11px] text-[#D4A353] break-all">
                              {file.path}
                            </div>
                            <div className="mt-0.5 text-xs text-[#B4B9C9]">
                              {file.role}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setShowRoadmap((v) => !v)}
                      className="flex min-h-[46px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F30]"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Compass className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                        <span>Implementation Roadmap Phases</span>
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 text-[#9CA3B8] transition-transform ${
                          showRoadmap ? "rotate-180" : ""
                        }`}
                        aria-hidden="true"
                      />
                    </button>
                    {showRoadmap && (
                      <div className="space-y-3 border-t border-white/8 px-4 py-3 text-xs">
                        {ARCHITECTURE_ROADMAP.map((item) => (
                          <div key={item.phase}>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-[#F5EFE2]">
                                {item.phase}: {item.title}
                              </span>
                              <span className="text-[11px] text-[#D4A353]">
                                {item.status === "implemented"
                                  ? "Active"
                                  : item.status === "native_source_generated"
                                  ? "Generated (/android)"
                                  : "Future"}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[#B4B9C9]">
                              {item.summary}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
