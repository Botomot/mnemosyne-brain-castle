import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  FolderCheck,
  FolderOpen,
  GitMerge,
  Mic,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from "lucide-react";
import { decryptSpeakerSampleAudioUrl } from "../services/speakerIdentityService";
import {
  ConversationRecord,
  IdentityMergeEvent,
  Memory,
  SpeakerProfile,
  SpeakerSampleClip,
  TranscriptArchiveRuntimeStatus,
} from "../types/brainCastle";

interface SpeakerManagementModalProps {
  profiles: SpeakerProfile[];
  samples: SpeakerSampleClip[];
  identityEvents: IdentityMergeEvent[];
  memories?: Memory[];
  conversations?: ConversationRecord[];
  initialSelectedSpeakerId?: string | null;
  allowRetroactiveArchiveUpdate?: boolean;
  onToggleRetroactiveArchiveUpdate?: (allowed: boolean) => Promise<void>;
  archiveStatus?: TranscriptArchiveRuntimeStatus | null;
  onAuthorizeArchiveFolder?: () => Promise<{
    granted: boolean;
    folderName?: string;
    error?: string;
  }>;
  onSyncSavedArchiveFiles?: () => Promise<void>;
  onClose: () => void;
  onOpenVoiceEnrollment: () => void;
  onAssignName: (speakerId: string, newName: string) => Promise<void>;
  onMergeProfiles: (sourceId: string, targetId: string) => Promise<void>;
  onMarkDifferentPerson?: (speakerId: string) => Promise<void>;
  onUndoEvent: (eventId: string) => Promise<void>;
  onDeleteProfile: (speakerId: string) => Promise<void>;
  onSelectMemory?: (memory: Memory) => void;
}

export const SpeakerManagementModal: React.FC<SpeakerManagementModalProps> = ({
  profiles,
  samples,
  identityEvents,
  memories = [],
  conversations = [],
  initialSelectedSpeakerId = null,
  allowRetroactiveArchiveUpdate = true,
  onToggleRetroactiveArchiveUpdate,
  archiveStatus = null,
  onAuthorizeArchiveFolder,
  onSyncSavedArchiveFiles,
  onClose,
  onOpenVoiceEnrollment,
  onAssignName,
  onMergeProfiles,
  onMarkDifferentPerson,
  onUndoEvent,
  onDeleteProfile,
  onSelectMemory,
}) => {
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [mergingId, setMergingId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState("");
  const [expandedDossierId, setExpandedDossierId] = useState<string | null>(
    initialSelectedSpeakerId
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [playingSpeakerId, setPlayingSpeakerId] = useState<string | null>(null);
  const [audioUrls, setAudioUrls] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialSelectedSpeakerId) {
      setExpandedDossierId(initialSelectedSpeakerId);
    }
  }, [initialSelectedSpeakerId]);

  useEffect(() => {
    return () => {
      Object.values(audioUrls).forEach((u) => URL.revokeObjectURL(u));
    };
  }, [audioUrls]);

  const knownProfiles = profiles.filter(
    (p) => p.profileStatus !== "unidentified"
  );
  const unidentifiedProfiles = profiles.filter(
    (p) => p.profileStatus === "unidentified"
  );
  const undoableEvents = identityEvents.filter((e) => !e.undone).slice(0, 4);

  const handlePlaySample = async (profile: SpeakerProfile) => {
    setError(null);
    const clip = samples.find(
      (s) => s.id === profile.sampleClipId || s.speakerId === profile.id
    );
    if (!clip || !clip.encryptedAudioBlob) {
      setError(
        clip?.qualityReason ||
          "No encrypted reference audio clip stored for this speaker."
      );
      return;
    }
    try {
      let url = audioUrls[profile.id];
      if (!url) {
        url = await decryptSpeakerSampleAudioUrl(clip);
        setAudioUrls((prev) => ({ ...prev, [profile.id]: url }));
      }
      setPlayingSpeakerId(profile.id);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : "Could not decrypt audio sample."
      );
    }
  };

  const handleConfirmName = async (speakerId: string) => {
    if (!nameInput.trim()) return;
    const cleanName = nameInput.trim();
    setBusy(true);
    setError(null);
    try {
      await onAssignName(speakerId, cleanName);
      if (allowRetroactiveArchiveUpdate) {
        setNotice(
          archiveStatus?.folderAuthorized
            ? `Assigned "${cleanName}" across conversations, memories, and saved hourly transcript files.`
            : `Assigned "${cleanName}" across conversations, memories, and queued hourly transcripts (authorize a device folder below to apply to saved .txt files on disk).`
        );
      } else {
        setNotice(
          `Assigned "${cleanName}" in app conversations and memories (saved 1-hour .txt files kept unchanged).`
        );
      }
      setRenamingId(null);
      setNameInput("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Rename failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmMerge = async (sourceId: string) => {
    if (!mergeTargetId) return;
    setBusy(true);
    setError(null);
    try {
      await onMergeProfiles(sourceId, mergeTargetId);
      setNotice(
        allowRetroactiveArchiveUpdate
          ? "Merged speaker profiles and updated saved hourly transcripts (undoable below)."
          : "Merged speaker profiles in app records (saved 1-hour .txt files kept unchanged; undoable below)."
      );
      setMergingId(null);
      setMergeTargetId("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Merge failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleMarkDifferent = async (p: SpeakerProfile) => {
    if (!onMarkDifferentPerson) return;
    setBusy(true);
    setError(null);
    try {
      await onMarkDifferentPerson(p.id);
      setNotice(
        allowRetroactiveArchiveUpdate
          ? `Marked "${p.displayName}" as a separate unidentified person and queued hourly transcript updates (undoable below).`
          : `Marked "${p.displayName}" as a separate unidentified person (undoable below).`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Could not mark as distinct person.");
    } finally {
      setBusy(false);
    }
  };

  const handleGrantAndSyncFolder = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!archiveStatus?.folderAuthorized && onAuthorizeArchiveFolder) {
        const res = await onAuthorizeArchiveFolder();
        if (!res.granted) {
          if (res.error) setError(res.error);
          return;
        }
      }
      if (onSyncSavedArchiveFiles) {
        await onSyncSavedArchiveFiles();
      }
      setNotice("Synced speaker names into saved hourly transcript.txt files.");
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not sync speaker names to saved hourly files."
      );
    } finally {
      setBusy(false);
    }
  };

  const renderProfileRow = (p: SpeakerProfile) => {
    const clip = samples.find(
      (s) => s.id === p.sampleClipId || s.speakerId === p.id
    );
    const otherTargets = profiles.filter((x) => x.id !== p.id);

    const associatedConversations = conversations.filter((c) =>
      c.speakerIds.includes(p.id)
    );
    const associatedMemories = memories.filter(
      (m) =>
        !m.isArchived &&
        m.confirmationStatus !== "rejected" &&
        m.speakerIds?.includes(p.id)
    );
    const isExpanded = expandedDossierId === p.id;

    return (
      <div
        key={p.id}
        className="space-y-3 border-b border-white/8 py-4 last:border-b-0"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setExpandedDossierId(isExpanded ? null : p.id)
                }
                className="flex items-center gap-1.5 text-left font-display text-xl font-semibold text-[#F5EFE2] hover:text-[#D4A353]"
              >
                <span>{p.displayName}</span>
                {isExpanded ? (
                  <ChevronUp className="h-4 w-4 text-[#9CA3B8]" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[#9CA3B8]" />
                )}
              </button>
              <span className="text-xs text-[#D4A353]">
                {p.isPrimaryUser
                  ? "· Device Owner"
                  : p.profileStatus === "confirmed"
                  ? "· Identified"
                  : "· Unidentified"}
              </span>
            </div>

            <div className="mt-1 text-xs text-[#8E95A8] tabular-nums">
              {p.sampleCount} {p.sampleCount === 1 ? "clip" : "clips"} · Last
              heard {p.lastSeenAt.slice(0, 10)}
              {p.firstConversationTitle ? ` · ${p.firstConversationTitle}` : ""}
              {associatedMemories.length > 0
                ? ` · ${associatedMemories.length} ${
                    associatedMemories.length === 1 ? "memory" : "memories"
                  }`
                : ""}
            </div>

            {p.sampleSnippetWords && (
              <blockquote className="mt-2 border-l-2 border-[#D4A353]/40 pl-3 text-xs italic text-[#C9C4B8]">
                "{p.sampleSnippetWords}"
              </blockquote>
            )}

            {clip?.qualityStatus === "unsuitable" && clip.qualityReason && (
              <p className="mt-1.5 text-[11px] text-amber-300">
                Sample marked unsuitable: {clip.qualityReason}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {clip?.encryptedAudioBlob && (
              <button
                type="button"
                onClick={() => void handlePlaySample(p)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#EDE8DC] hover:border-[#D4A353]/60"
              >
                <Play className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                <span>Play Clip</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setRenamingId(renamingId === p.id ? null : p.id);
                setNameInput(p.profileStatus === "unidentified" ? "" : p.displayName);
                setMergingId(null);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#EDE8DC] hover:border-[#D4A353]/60"
            >
              <UserPlus className="h-3.5 w-3.5 text-[#7FA896]" aria-hidden="true" />
              <span>{p.profileStatus === "unidentified" ? "Assign Name" : "Rename"}</span>
            </button>

            {otherTargets.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMergingId(mergingId === p.id ? null : p.id);
                  setMergeTargetId(otherTargets[0]?.id ?? "");
                  setRenamingId(null);
                }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#C9C4B8] hover:text-white"
              >
                <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Merge</span>
              </button>
            )}

            {onMarkDifferentPerson && !p.isPrimaryUser && p.profileStatus === "confirmed" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMarkDifferent(p)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#C9C4B8] hover:border-amber-400/50 hover:text-white disabled:opacity-50"
              >
                <UserX className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                <span>Different Person</span>
              </button>
            )}

            {confirmDeleteId === p.id ? (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  await onDeleteProfile(p.id);
                  setConfirmDeleteId(null);
                  setBusy(false);
                  setNotice(`Deleted voiceprint and audio samples for ${p.displayName}.`);
                }}
                className="min-h-[38px] rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                Confirm Delete Voice
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(p.id)}
                aria-label={`Delete ${p.displayName}`}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs text-rose-300/80 hover:bg-rose-950/30 hover:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {playingSpeakerId === p.id && audioUrls[p.id] && (
          <div className="pt-1">
            <audio
              controls
              autoPlay
              src={audioUrls[p.id]}
              className="h-9 w-full"
            />
          </div>
        )}

        {/* Confirmed Memories & Conversations Dossier for Selected Person */}
        {isExpanded && (
          <div className="space-y-3 rounded-xl border border-white/10 bg-[#131724] p-4 text-xs">
            <div className="flex items-center gap-2 font-medium text-[#D4A353]">
              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                Confirmed Conversations &amp; Associated Memories ({p.displayName})
              </span>
            </div>

            {associatedConversations.length === 0 && associatedMemories.length === 0 ? (
              <p className="text-[#8E95A8]">
                No linked memories or conversations yet for this speaker.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 text-[11px] font-medium text-[#9CA3B8]">
                    Conversations ({associatedConversations.length})
                  </div>
                  {associatedConversations.length === 0 ? (
                    <p className="text-[#788096]">None yet</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {associatedConversations.slice(0, 6).map((c) => (
                        <li
                          key={c.id}
                          className="rounded-lg border border-white/8 bg-[#0E121D] px-2.5 py-2 text-[#D6D0C4]"
                        >
                          <div className="font-medium text-[#F5EFE2]">{c.title}</div>
                          <div className="mt-0.5 text-[11px] text-[#8E95A8] tabular-nums">
                            {c.capturedAt.slice(0, 10)} · {c.segments.length} turns
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-medium text-[#9CA3B8]">
                    Castle Memories ({associatedMemories.length})
                  </div>
                  {associatedMemories.length === 0 ? (
                    <p className="text-[#788096]">None yet</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {associatedMemories.slice(0, 6).map((m) => (
                        <li key={m.id}>
                          {onSelectMemory ? (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onSelectMemory(m);
                              }}
                              className="flex w-full items-start gap-2 rounded-lg border border-white/8 bg-[#0E121D] px-2.5 py-2 text-left hover:border-[#D4A353]/50"
                            >
                              <BookOpen className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D4A353]" />
                              <div className="min-w-0">
                                <div className="truncate font-medium text-[#F5EFE2]">
                                  {m.title}
                                </div>
                                <div className="text-[11px] text-[#8E95A8]">
                                  {m.captureDate}
                                  {m.project ? ` · ${m.project}` : ""}
                                </div>
                              </div>
                            </button>
                          ) : (
                            <div className="rounded-lg border border-white/8 bg-[#0E121D] px-2.5 py-2 text-[#F5EFE2]">
                              {m.title}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {renamingId === p.id && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#141825] p-3">
            <input
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              placeholder="Enter speaker's real name (e.g., Aarav)"
              className="min-w-[200px] flex-1 rounded-lg border border-white/15 bg-[#0F131E] px-3 py-2 text-xs text-[#F5EFE2] focus:border-[#D4A353] focus:outline-none"
            />
            <button
              type="button"
              disabled={busy || !nameInput.trim()}
              onClick={() => void handleConfirmName(p.id)}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg bg-[#D4A353] px-3.5 py-1.5 text-xs font-semibold text-[#11131C] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Save</span>
            </button>
            <button
              type="button"
              onClick={() => setRenamingId(null)}
              className="min-h-[36px] px-2.5 text-xs text-[#9CA3B8]"
            >
              Cancel
            </button>
          </div>
        )}

        {mergingId === p.id && otherTargets.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#141825] p-3">
            <span className="text-xs text-[#9CA3B8]">Merge into:</span>
            <select
              value={mergeTargetId}
              onChange={(e) => setMergeTargetId(e.target.value)}
              className="min-w-[180px] flex-1 rounded-lg border border-white/15 bg-[#0F131E] px-3 py-2 text-xs text-[#F5EFE2]"
            >
              {otherTargets.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.displayName} ({t.profileStatus.replace(/_/g, " ")})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || !mergeTargetId}
              onClick={() => void handleConfirmMerge(p.id)}
              className="min-h-[36px] rounded-lg bg-[#D4A353] px-3.5 py-1.5 text-xs font-semibold text-[#11131C] disabled:opacity-50"
            >
              Merge Profiles
            </button>
            <button
              type="button"
              onClick={() => setMergingId(null)}
              className="min-h-[36px] px-2.5 text-xs text-[#9CA3B8]"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="speaker-mgr-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#2C334A] bg-[#101420] shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-6 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#D4A353]/40 bg-[#181D2D] text-[#D4A353]">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="speaker-mgr-title"
                className="font-display text-2xl font-semibold text-[#F5EFE2]"
              >
                Speaker Identities &amp; Voice Vault
              </h2>
              <p className="text-xs text-[#9CA3B8]">
                Select any person to view confirmed memories &amp; conversations,
                play clips, name unidentified speakers, merge duplicates, or wipe
                voiceprints.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close speaker manager"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/10 text-[#9CA3B8] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/25 p-3 text-xs text-emerald-100">
              {notice}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D4A353]/25 bg-[#151A28] p-4">
            <div className="flex items-center gap-2.5 text-xs text-[#C9C4B8]">
              <Shield className="h-4 w-4 shrink-0 text-[#D4A353]" aria-hidden="true" />
              <span>
                Voiceprints and 5s clips are encrypted with AES-GCM on-device
                and never uploaded to Google or Gemini.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenVoiceEnrollment();
              }}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
            >
              <Mic className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Enroll / Update My Voice</span>
            </button>
          </div>

          <div className="rounded-xl border border-white/12 bg-[#141825] p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#E3DEC8]">
                <input
                  type="checkbox"
                  checked={allowRetroactiveArchiveUpdate}
                  disabled={busy || !onToggleRetroactiveArchiveUpdate}
                  onChange={(e) => {
                    if (onToggleRetroactiveArchiveUpdate) {
                      setBusy(true);
                      void onToggleRetroactiveArchiveUpdate(e.target.checked)
                        .then(() => {
                          setNotice(
                            e.target.checked
                              ? "Permission granted: saved 1-hour .txt transcript files will update automatically when you rename speakers."
                              : "Permission paused: completed 1-hour .txt files will keep their saved speaker numbers when you rename speakers."
                          );
                        })
                        .finally(() => setBusy(false));
                    }
                  }}
                  className="mt-0.5 h-4 w-4 rounded border-white/25 bg-[#0F131E] accent-[#D4A353]"
                />
                <span>
                  <span className="font-semibold text-[#F5EFE2]">
                    Allow updating saved person numbers with new names inside
                    completed 1-hour <code className="text-[#D4A353]">.txt</code>{" "}
                    transcript files
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[#9CA3B8]">
                    {allowRetroactiveArchiveUpdate
                      ? "Whenever you name, merge, split, or undo a speaker in the app, past hourly transcript.txt files are updated and re-verified automatically."
                      : "Past hourly .txt files stay unchanged on disk; only in-app conversations and new speech use updated speaker names."}
                  </span>
                </span>
              </label>

              {allowRetroactiveArchiveUpdate &&
                ((!archiveStatus?.folderAuthorized && onAuthorizeArchiveFolder) ||
                  ((archiveStatus?.pendingWritesCount ?? 0) > 0 &&
                    onSyncSavedArchiveFiles)) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleGrantAndSyncFolder()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#D4A353]/50 bg-[#1C2234] px-3 py-1.5 text-xs font-medium text-[#F5EFE2] hover:bg-[#252D44] disabled:opacity-50"
                  >
                    {archiveStatus?.folderAuthorized ? (
                      <RefreshCw className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                    )}
                    <span>
                      {archiveStatus?.folderAuthorized
                        ? `Sync ${archiveStatus.pendingWritesCount} Saved Hour(s)`
                        : "Grant Folder Permission & Update Saved Files"}
                    </span>
                  </button>
                )}
            </div>

            {archiveStatus?.folderAuthorized && (
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-300">
                <FolderCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Folder write permission active:{" "}
                  {archiveStatus.authorizedFolderName || "Authorized Folder"}
                </span>
              </div>
            )}
          </div>

          {unidentifiedProfiles.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#D4A353]">
                Unidentified Speakers ({unidentifiedProfiles.length})
              </h3>
              <div className="mt-2">{unidentifiedProfiles.map(renderProfileRow)}</div>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3B8]">
              Known &amp; Enrolled Profiles ({knownProfiles.length})
            </h3>
            {knownProfiles.length > 0 ? (
              <div className="mt-2">{knownProfiles.map(renderProfileRow)}</div>
            ) : (
              <p className="mt-2 text-xs text-[#8E95A8]">
                No enrolled speakers yet. Tap "Enroll / Update My Voice" to set
                up primary voice recognition locally.
              </p>
            )}
          </div>

          {undoableEvents.length > 0 && (
            <div className="border-t border-white/10 pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3B8]">
                Recent Identity Changes (Undoable)
              </h3>
              <div className="mt-2 space-y-2">
                {undoableEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#141825] px-3.5 py-2.5 text-xs"
                  >
                    <span className="text-[#C9C4B8]">{ev.description}</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        await onUndoEvent(ev.id);
                        setBusy(false);
                        setNotice(`Reverted: ${ev.description}`);
                      }}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs font-medium text-[#D4A353] hover:bg-white/5"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Undo</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
