import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  BatteryCharging,
  CheckCircle2,
  ChevronDown,
  FileAudio,
  FileText,
  Mic,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Square,
  Upload,
  X,
} from "lucide-react";
import { SAMPLE_VOICE_TRANSCRIPTS } from "../data/seedMemories";
import { MicSensitivityMode } from "../services/audioCapture";
import {
  NativeRecordingServiceStatus,
  openAndroidAppPermissions,
  openAndroidBatterySettings,
  readNativeRecordingStatus,
  requestNativeMicAndNotificationPermissions,
} from "../services/nativeAndroidBridge";
import {
  TranscriptArchiveRuntimeStatus,
  UserSettings,
} from "../types/brainCastle";

interface CaptureModalProps {
  isRecording: boolean;
  isRecordingPaused: boolean;
  supportsPause: boolean;
  micExplainedCompleted: boolean;
  aiConfigured: boolean;
  isOnline: boolean;
  settings: UserSettings;
  isNativeAndroidHost?: boolean;
  nativeServiceStatus?: NativeRecordingServiceStatus | null;
  liveTranscript?: string;
  liveTranscribeStatus?: string;
  archiveStatus?: TranscriptArchiveRuntimeStatus | null;
  onOpenTranscriptArchive?: () => void;
  onAcknowledgeMicExplanation: () => Promise<void>;
  onClose: () => void;
  onStartRecording: (
    title: string,
    consentContext: string,
    sensitivity: MicSensitivityMode
  ) => Promise<void>;
  onPauseRecording: () => void;
  onResumeRecording: () => void;
  onStopRecording: () => Promise<void>;
  onImportAudioFile: (
    file: File,
    title: string,
    consentContext: string
  ) => Promise<void>;
  onSubmitTextOrSample: (options: {
    title: string;
    text: string;
    sourceType: "text_note" | "demo_sample";
    runDemoFallback: boolean;
  }) => Promise<void>;
}

export const CaptureModal: React.FC<CaptureModalProps> = ({
  isRecording,
  isRecordingPaused,
  supportsPause,
  micExplainedCompleted,
  aiConfigured,
  isOnline,
  settings,
  isNativeAndroidHost = false,
  nativeServiceStatus = null,
  liveTranscript = "",
  liveTranscribeStatus = "",
  archiveStatus = null,
  onOpenTranscriptArchive,
  onAcknowledgeMicExplanation,
  onClose,
  onStartRecording,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
  onImportAudioFile,
  onSubmitTextOrSample,
}) => {
  const [tab, setTab] = useState<"mic" | "import" | "note">("mic");
  const [title, setTitle] = useState("");
  const [consentConfirmed, setConsentConfirmed] = useState(micExplainedCompleted);
  const consentContext =
    "Automatic multi-speaker & solo capture (any number of speakers)";
  const [sensitivity, setSensitivity] = useState<MicSensitivityMode>(
    settings.micSensitivityMode ?? "standard"
  );
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [noteText, setNoteText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAlwaysOnHelp, setShowAlwaysOnHelp] = useState(false);
  const [localNativeStatus, setLocalNativeStatus] =
    useState<NativeRecordingServiceStatus | null>(nativeServiceStatus);

  useEffect(() => {
    setLocalNativeStatus(nativeServiceStatus);
  }, [nativeServiceStatus]);

  useEffect(() => {
    if (!isNativeAndroidHost) return;
    const latest = readNativeRecordingStatus();
    if (latest) setLocalNativeStatus(latest);
  }, [isNativeAndroidHost]);

  useEffect(() => {
    if (micExplainedCompleted) {
      setConsentConfirmed(true);
    }
  }, [micExplainedCompleted]);

  const handleEnableMicExplanation = async () => {
    setError(null);
    await onAcknowledgeMicExplanation();
    setConsentConfirmed(true);
  };

  const handleStartMic = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await onStartRecording(title, consentContext, sensitivity);
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not start recording."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setError("Please select an audio file to import.");
      return;
    }
    if (!micExplainedCompleted && !consentConfirmed) {
      setError("Please confirm recording permission for this audio file.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onImportAudioFile(selectedFile, title, consentContext);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Audio import failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (noteText.trim().length < 5) {
      setError("Please enter a spoken note or transcript to extract memories.");
      return;
    }
    setError(null);
    setBusy(true);
    try {
      await onSubmitTextOrSample({
        title: title.trim() || "Written Thought Note",
        text: noteText.trim(),
        sourceType: "text_note",
        runDemoFallback: false,
      });
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleRunSample = async (
    sample: (typeof SAMPLE_VOICE_TRANSCRIPTS)[number],
    runDemoFallback: boolean
  ) => {
    setError(null);
    setBusy(true);
    try {
      await onSubmitTextOrSample({
        title: sample.title,
        text: sample.transcript,
        sourceType: "demo_sample",
        runDemoFallback,
      });
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Sample processing failed."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="capture-modal-title"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#2C334A] bg-[#121520] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div>
            <h2
              id="capture-modal-title"
              className="font-display text-2xl font-semibold text-[#F5EFE2]"
            >
              Capture Spoken Thoughts & Audio
            </h2>
            <p className="text-xs text-[#9CA3B8]">
              Saves locally in chunks and transcribes live while recording.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close capture dialog"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/10 bg-[#1A1E2D] text-[#C9C4B8] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="border-b border-white/10 px-5 py-3">
          <div
            className="grid grid-cols-3 gap-1 rounded-lg border border-white/10 bg-[#171B28] p-1"
            role="tablist"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === "mic"}
              onClick={() => {
                setTab("mic");
                setError(null);
              }}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === "mic"
                  ? "bg-[#282E44] text-[#F5EFE2]"
                  : "text-[#9CA3B8] hover:text-[#F5EFE2]"
              }`}
            >
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Phone Mic</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "import"}
              onClick={() => {
                setTab("import");
                setError(null);
              }}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === "import"
                  ? "bg-[#282E44] text-[#F5EFE2]"
                  : "text-[#9CA3B8] hover:text-[#F5EFE2]"
              }`}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Import Audio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "note"}
              onClick={() => {
                setTab("note");
                setError(null);
              }}
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                tab === "note"
                  ? "bg-[#282E44] text-[#F5EFE2]"
                  : "text-[#9CA3B8] hover:text-[#F5EFE2]"
              }`}
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Note / Demo</span>
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs text-rose-200">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{error}</span>
            </div>
          )}

          {tab === "mic" && (
            <>
              {/* Active recording controls if already recording */}
              {isRecording ? (
                <div className="space-y-4 rounded-xl border border-rose-500/40 bg-rose-950/25 p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-rose-100">
                        {isRecordingPaused
                          ? "Recording Paused"
                          : "Phone Microphone Recording & Live Transcription"}
                      </div>
                      <p className="mt-1 text-xs text-rose-200/80">
                        Audio saves locally while speech transcribes in real
                        time. Multiple speakers are separated automatically.
                      </p>
                    </div>
                  </div>

                  {(liveTranscript || liveTranscribeStatus) && (
                    <div className="rounded-xl border border-white/10 bg-[#120C12] p-3.5 text-xs">
                      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                        {liveTranscribeStatus || "Live Transcript"}
                      </div>
                      <p className="max-h-36 overflow-y-auto whitespace-pre-wrap leading-relaxed text-[#F5EFE2]">
                        {liveTranscript || "Listening for speech..."}
                      </p>
                    </div>
                  )}

                  {archiveStatus && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#171118] px-3.5 py-2.5 text-[11px] text-[#D6D0C4]">
                      <div>
                        <span className="font-semibold text-[#D4A353]">
                          Hourly TXT Archive:
                        </span>{" "}
                        {archiveStatus.currentHourDateFolder} ·{" "}
                        {archiveStatus.currentHourSlot} (
                        {archiveStatus.savedSegmentsCount} saved,{" "}
                        {archiveStatus.pendingWritesCount} pending)
                      </div>
                      {onOpenTranscriptArchive && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenTranscriptArchive();
                          }}
                          className="rounded-lg border border-white/15 bg-[#231B26] px-2.5 py-1 text-[11px] font-medium text-[#F5EFE2] hover:bg-[#312536]"
                        >
                          Open Archive
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3">
                    {supportsPause && (
                      <button
                        type="button"
                        onClick={
                          isRecordingPaused
                            ? onResumeRecording
                            : onPauseRecording
                        }
                        className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#1B2030] px-4 py-2.5 text-xs font-semibold text-[#F5EFE2] hover:bg-[#252C42]"
                      >
                        {isRecordingPaused ? (
                          <>
                            <Play className="h-4 w-4" aria-hidden="true" />
                            <span>Resume Recording</span>
                          </>
                        ) : (
                          <>
                            <Pause className="h-4 w-4" aria-hidden="true" />
                            <span>Pause Recording</span>
                          </>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={async () => {
                        await onStopRecording();
                        onClose();
                      }}
                      className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Stop & Queue Memories</span>
                    </button>
                  </div>
                </div>
              ) : !micExplainedCompleted ? (
                /* Pre-Permission First-Time Microphone Setup Disclosure */
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#D4A353]/40 bg-[#171B2A] p-5">
                    <div className="flex items-center gap-2.5 text-[#D4A353]">
                      <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                      <h3 className="font-display text-2xl font-semibold text-[#F5EFE2]">
                        Before Enabling Your Phone Microphone
                      </h3>
                    </div>

                    <dl className="mt-4 space-y-3 text-xs leading-relaxed text-[#D6D0C4]">
                      <div>
                        <dt className="font-semibold text-[#F5EFE2]">
                          Why microphone access is needed
                        </dt>
                        <dd className="text-[#B4B9C9]">
                          To capture spoken thoughts, study notes, or consented
                          conversations directly into your Brain Castle.
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[#F5EFE2]">
                          What is recorded & how it is processed
                        </dt>
                        <dd className="text-[#B4B9C9]">
                          Audio is recorded only after you press Start, saved in{" "}
                          {settings.chunkDurationSec}-second local chunks, and
                          processed locally first (Whisper / on-device extractor).
                          Complex tasks only reach Gemini if you permit optional
                          fallback while online.
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[#F5EFE2]">
                          Where temporary recordings are stored & deleted
                        </dt>
                        <dd className="text-[#B4B9C9]">
                          Chunks live strictly in your browser&apos;s IndexedDB
                          Temporary Storage vault. Once extracted memories are
                          saved and verified, temporary audio is deleted (
                          {settings.retentionHours === 0
                            ? "immediately after verification"
                            : `after ${settings.retentionHours}h`}
                          ). Failed jobs never delete audio.
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-[#F5EFE2]">
                          Browser & Android screen-off limits
                        </dt>
                        <dd className="text-[#B4B9C9]">
                          Because this runs in a browser/PWA, Android may stop
                          the microphone if you lock your screen or close the
                          tab. Continuous screen-off capture requires a native
                          Android Foreground Service (documented in Settings). A
                          persistent recording indicator stays visible whenever
                          the mic is open.
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <button
                    type="button"
                    onClick={handleEnableMicExplanation}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-3 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567]"
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>I Understand — Continue to Recording Setup</span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleStartMic} className="space-y-4">
                  <div className="rounded-xl border border-white/10 bg-[#171B28] p-3.5 text-xs leading-relaxed text-[#C9C4B8]">
                    Speech is transcribed live while recording and chunks stay
                    backed up locally until verified. Any number of speakers is
                    detected automatically.
                  </div>

                  {isNativeAndroidHost && (
                    <div className="space-y-2.5 rounded-xl border border-[#D4A353]/25 bg-[#151A28] p-3.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-[#F5EFE2]">
                          Android Background &amp; Screen-Off Mic Access
                        </span>
                        <span
                          className={`font-medium ${
                            localNativeStatus?.micPermissionGranted
                              ? "text-[#7FA896]"
                              : "text-amber-300"
                          }`}
                        >
                          {localNativeStatus?.micPermissionGranted
                            ? "Mic Ready ✓"
                            : "Mic Permission Needed"}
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
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#1C2336] px-3 py-1.5 text-xs font-medium text-[#F5EFE2] hover:border-[#D4A353]/60"
                        >
                          <Mic className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                          <span>
                            {localNativeStatus?.micPermissionGranted &&
                            localNativeStatus?.notificationPermissionGranted
                              ? "Mic & Notifications Allowed"
                              : "Allow Mic & Notifications"}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => openAndroidBatterySettings()}
                          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#1C2336] px-3 py-1.5 text-xs font-medium text-[#F5EFE2] hover:border-[#D4A353]/60"
                        >
                          <BatteryCharging
                            className="h-3.5 w-3.5 text-[#7FA896]"
                            aria-hidden="true"
                          />
                          <span>
                            {localNativeStatus?.batteryOptimizationExempt
                              ? "Background Always Active ✓"
                              : "Allow Background Always"}
                          </span>
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => setShowAlwaysOnHelp((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#9CA3B8] hover:text-[#F5EFE2]"
                      >
                        <span>Why Android shows &ldquo;While using the app&rdquo; for Mic</span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${
                            showAlwaysOnHelp ? "rotate-180" : ""
                          }`}
                          aria-hidden="true"
                        />
                      </button>

                      {showAlwaysOnHelp && (
                        <div className="space-y-1.5 border-t border-white/10 pt-2 text-[11px] leading-relaxed text-[#B4BACB]">
                          <p>
                            Android 11+ never displays an &ldquo;Allow all the time&rdquo; button in microphone permission popups. Choose{" "}
                            <strong className="text-[#F5EFE2]">While using the app</strong>, then tap{" "}
                            <strong className="text-[#F5EFE2]">Allow Background Always</strong> above (Battery: Unrestricted).
                          </p>
                          <p>
                            Once started, MNEMOSYNE runs a compliant Foreground Microphone Service notification that keeps capturing continuously even when the screen turns off.
                          </p>
                          <button
                            type="button"
                            onClick={() => openAndroidAppPermissions()}
                            className="font-medium text-[#D4A353] hover:underline"
                          >
                            Open Android App Permission Settings →
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#9CA3B8]">
                      Session Title (optional)
                    </label>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="e.g. Evening electronics reflection"
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#191D2B] px-3.5 py-2.5 text-sm text-[#F5EFE2]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#9CA3B8]">
                      Microphone Sensitivity
                    </label>
                    <select
                      value={sensitivity}
                      onChange={(e) =>
                        setSensitivity(e.target.value as MicSensitivityMode)
                      }
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#191D2B] px-3.5 py-2.5 text-sm text-[#F5EFE2]"
                    >
                      <option value="standard">
                        Standard (Normal voice, noise suppression on)
                      </option>
                      <option value="high">
                        High Sensitivity (2.2× boost for soft speech)
                      </option>
                      <option value="whisper_boost">
                        Whisper Boost (4× preamp + compression, raw mic)
                      </option>
                    </select>
                    {sensitivity !== "standard" && (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-[#D4A353]">
                        Boosted modes turn off aggressive noise suppression and
                        compress audio so soft voices/whispers stand out. Ambient
                        room noise also increases, and very faint sounds below
                        the phone&apos;s hardware mic floor cannot be recovered.
                      </p>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-3 text-sm font-semibold text-[#11131C] transition-colors hover:bg-[#E2B567] disabled:opacity-50"
                  >
                    <Mic className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {busy
                        ? "Requesting Microphone Permission..."
                        : "Start Recording & Live Transcription"}
                    </span>
                  </button>
                </form>
              )}
            </>
          )}

          {tab === "import" && (
            <form onSubmit={handleImport} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#9CA3B8]">
                  Select Audio File (.mp3, .wav, .webm, .ogg, .m4a — max 20 MB)
                </label>
                <label className="mt-1.5 flex min-h-[110px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[#3B425E] bg-[#161926] p-5 text-center transition-colors hover:border-[#D4A353]">
                  <FileAudio
                    className="h-8 w-8 text-[#D4A353]"
                    aria-hidden="true"
                  />
                  <span className="mt-2 text-sm font-medium text-[#F5EFE2]">
                    {selectedFile
                      ? selectedFile.name
                      : "Choose an audio recording"}
                  </span>
                  <span className="mt-0.5 text-xs text-[#9CA3B8]">
                    {selectedFile
                      ? `${(selectedFile.size / 1024).toFixed(1)} KB`
                      : "Stored locally in IndexedDB before processing"}
                  </span>
                  <input
                    type="file"
                    accept="audio/*"
                    onChange={(e) =>
                      setSelectedFile(e.target.files?.[0] ?? null)
                    }
                    className="sr-only"
                  />
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#9CA3B8]">
                  Session Title (optional)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Defaults to audio filename"
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#191D2B] px-3.5 py-2.5 text-sm text-[#F5EFE2]"
                />
              </div>

              {!micExplainedCompleted && (
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-[#171B28] p-3.5 text-xs text-[#DED8CA]">
                  <input
                    type="checkbox"
                    checked={consentConfirmed}
                    onChange={(e) => setConsentConfirmed(e.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#D4A353]"
                  />
                  <span>
                    I confirm I have permission to transcribe and extract
                    memories from this recording.
                  </span>
                </label>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-5 py-3 text-sm font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>
                  {busy
                    ? "Importing..."
                    : settings.processingMode === "local_only"
                    ? "Import & Process Locally"
                    : isOnline && aiConfigured
                    ? "Import & Process (Local-First)"
                    : "Import & Run Local Pipeline"}
                </span>
              </button>
            </form>
          )}

          {tab === "note" && (
            <div className="space-y-6">
              <form onSubmit={handleSubmitNote} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#9CA3B8]">
                    Spoken Note or Transcript
                  </label>
                  <textarea
                    rows={4}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Paste a conversation snippet or speak/type a messy thought—Gemini will filter filler, extract structured memories, and assign castle rooms..."
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#191D2B] px-3.5 py-2.5 text-sm leading-relaxed text-[#F5EFE2]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#D4A353] px-4 py-2.5 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567] disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {settings.processingMode === "local_only"
                      ? "Extract Memories Locally (Offline)"
                      : isOnline && aiConfigured
                      ? "Extract Memories (Local-First)"
                      : "Extract Locally / Queue Online Escalation"}
                  </span>
                </button>
              </form>

              <div className="border-t border-white/10 pt-4">
                <h3 className="font-display text-xl font-semibold text-[#F5EFE2]">
                  Sample Voice Transcripts (Test Pipeline)
                </h3>
                <p className="mt-1 text-xs text-[#9CA3B8]">
                  {aiConfigured && isOnline
                    ? "Process a built-in realistic voice memo through the live Gemini pipeline."
                    : "Gemini API key is not configured or offline—use Demo Mode Preview to test extraction, filtering, and room routing locally."}
                </p>

                <div className="mt-3 space-y-2.5">
                  {SAMPLE_VOICE_TRANSCRIPTS.map((sample) => (
                    <div
                      key={sample.id}
                      className="rounded-xl border border-white/10 bg-[#171B28] p-3.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-[#F5EFE2]">
                          {sample.title}
                        </div>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            handleRunSample(
                              sample,
                              !(aiConfigured && isOnline)
                            )
                          }
                          className="min-h-[36px] rounded-lg border border-[#D4A353]/50 bg-[#23283B] px-3 py-1.5 text-xs font-medium text-[#F5EFE2] hover:bg-[#2F364F] whitespace-nowrap"
                        >
                          {aiConfigured && isOnline
                            ? "Process with Gemini"
                            : "Run Demo Preview"}
                        </button>
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs text-[#B4B9C9]">
                        "{sample.transcript}"
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
