import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Compass,
  FileAudio,
  Hammer,
  HardDrive,
  Link2,
  MapPin,
  Plus,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  Star,
  Trash2,
} from "lucide-react";
import { ROOM_BY_ID } from "../data/rooms";
import { OBJECT_TYPE_LABELS } from "../services/spatialPlacement";
import { VaultAudioInspector } from "./VaultAudioInspector";
import {
  AudioSession,
  IdeaStatus,
  Memory,
  MemoryRelationship,
  ProcessingJob,
  RoomId,
  StorageStatus,
} from "../types/brainCastle";

interface RoomViewProps {
  roomId: RoomId;
  memories: Memory[];
  relationships: MemoryRelationship[];
  sessions: AudioSession[];
  jobs: ProcessingJob[];
  storageStatus: StorageStatus | null;
  isOnline: boolean;
  aiConfigured: boolean;
  onBackToCastle: () => void;
  onFocusWingIn3D?: (roomId: RoomId) => void;
  onSelectMemory: (memory: Memory) => void;
  onLocateIn3D: (memory: Memory) => void;
  onCreateManualMemory: (roomId: RoomId) => void;
  onApproveMemory: (memoryId: string) => void;
  onRetryJob: (jobId: string, useDemo?: boolean) => void;
  onDeleteSessionAudio: (sessionId: string) => void;
  onDeleteSessionAndJob: (sessionId: string, jobId?: string) => void;
  onProcessAllPending: () => void;
  onResumeEscalations?: () => void;
  onOpenCapture: () => void;
}

const IDEA_STATUS_OPTIONS: Array<{ value: IdeaStatus | "all"; label: string }> = [
  { value: "all", label: "All Ideas" },
  { value: "new", label: "New" },
  { value: "exploring", label: "Exploring" },
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "completed", label: "Completed" },
  { value: "abandoned", label: "Abandoned" },
];

export const RoomView: React.FC<RoomViewProps> = ({
  roomId,
  memories,
  relationships,
  sessions,
  jobs,
  storageStatus,
  isOnline,
  aiConfigured,
  onBackToCastle,
  onFocusWingIn3D,
  onSelectMemory,
  onLocateIn3D,
  onCreateManualMemory,
  onApproveMemory,
  onRetryJob,
  onDeleteSessionAudio,
  onDeleteSessionAndJob,
  onProcessAllPending,
  onResumeEscalations,
  onOpenCapture,
}) => {
  const room = ROOM_BY_ID[roomId];
  const [confirmationFilter, setConfirmationFilter] = useState<
    "all" | "pending" | "approved" | "favorites" | "archived"
  >("all");
  const [ideaFilter, setIdeaFilter] = useState<IdeaStatus | "all">("all");

  const allInRoom = useMemo(
    () => memories.filter((m) => m.room === roomId),
    [memories, roomId]
  );

  const realStats = useMemo(() => {
    const active = allInRoom.filter((m) => !m.isArchived);
    const pending = active.filter((m) => m.confirmationStatus === "pending").length;
    const favorites = active.filter((m) => m.isFavorite).length;
    const archived = allInRoom.filter((m) => m.isArchived).length;
    return { active: active.length, pending, favorites, archived };
  }, [allInRoom]);

  const roomMemories = useMemo(() => {
    return allInRoom
      .filter((m) => {
        if (confirmationFilter === "archived") return Boolean(m.isArchived);
        if (m.isArchived) return false;
        if (confirmationFilter === "favorites") return Boolean(m.isFavorite);
        if (confirmationFilter === "all") return true;
        return m.confirmationStatus === confirmationFilter;
      })
      .filter((m) =>
        roomId === "idea_workshop" && ideaFilter !== "all"
          ? m.ideaStatus === ideaFilter
          : true
      );
  }, [allInRoom, roomId, confirmationFilter, ideaFilter]);

  const getRelCount = (memoryId: string) =>
    relationships.filter(
      (r) =>
        r.status !== "rejected" &&
        (r.sourceMemoryId === memoryId || r.targetMemoryId === memoryId)
    ).length;

  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <section className="min-h-screen bg-[#0D0F17] pb-20">
      {/* Persistent Unobstructed Wing Navigation Bar */}
      <div className="sticky top-0 z-30 border-b border-white/10 bg-[#0D0F17]/95 px-4 py-2.5 sm:px-6">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToCastle}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-[#151A28] px-3.5 py-2 text-xs font-medium text-[#F5EFE2] transition-colors hover:border-[#D4A353]/60 hover:bg-[#1C2234]"
          >
            <ArrowLeft className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
            <span>Back to Castle</span>
          </button>

          {onFocusWingIn3D && (
            <button
              type="button"
              onClick={() => onFocusWingIn3D(roomId)}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-[#151A28] px-3.5 py-2 text-xs font-medium text-[#EDE8DC] transition-colors hover:border-[#D4A353]/60 hover:bg-[#1C2234]"
            >
              <Compass className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
              <span>View Wing in 3D</span>
            </button>
          )}
        </div>
      </div>

      {/* Full-Bleed Architectural Wing Hero (natural document flow prevents text/button overlap) */}
      <div className="relative w-full overflow-hidden">
        {room.imagePath ? (
          <img
            src={room.imagePath}
            alt={`${room.name} chamber`}
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#191D2D] via-[#121622] to-[#0D0F17]">
            <HardDrive
              className="h-20 w-20 text-[#8E95A8]/25"
              aria-hidden="true"
            />
          </div>
        )}

        {/* Seamless dark atmospheric transition into stone chamber below */}
        <div
          className="absolute inset-0 bg-gradient-to-t from-[#0D0F17] via-[#0D0F17]/65 to-[#0D0F17]/35"
          aria-hidden="true"
        />

        {/* Chamber Title & Single Primary Action */}
        <div className="relative z-10 mx-auto flex max-w-5xl flex-col justify-end gap-5 px-4 pb-6 pt-16 sm:flex-row sm:items-end sm:justify-between sm:px-6 sm:pt-28">
          <div className="max-w-2xl">
            <div className="text-xs font-medium tracking-wider text-[#D4A353]">
              {room.subtitle}
            </div>
            <h1 className="mt-1 font-display text-4xl font-semibold text-[#F7F1E3] drop-shadow-[0_2px_12px_rgba(0,0,0,0.8)] sm:text-5xl">
              {room.name}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-[#D8D2C5]">
              {room.architecturalLore}
            </p>
            {room.isPermanent && (
              <p className="mt-1.5 text-xs text-[#B4B9C9] tabular-nums">
                {realStats.active} {realStats.active === 1 ? "entry" : "entries"}
                {realStats.pending > 0 ? ` · ${realStats.pending} awaiting review` : ""}
                {realStats.favorites > 0 ? ` · ${realStats.favorites} favorited` : ""}
              </p>
            )}
          </div>

          {room.isPermanent ? (
            <button
              type="button"
              onClick={() => onCreateManualMemory(roomId)}
              className="inline-flex min-h-[44px] shrink-0 self-start items-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-xs font-semibold text-[#11131C] shadow-lg transition-colors hover:bg-[#E2B567] sm:self-end"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add {room.objectMetaphor}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenCapture}
              className="inline-flex min-h-[44px] shrink-0 self-start items-center gap-2 rounded-xl bg-[#D4A353] px-5 py-2.5 text-xs font-semibold text-[#11131C] shadow-lg transition-colors hover:bg-[#E2B567] sm:self-end"
            >
              <FileAudio className="h-4 w-4" aria-hidden="true" />
              <span>Capture Audio</span>
            </button>
          )}
        </div>
      </div>

      <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-6">
        {/* TEMPORARY STORAGE VAULT */}
        {roomId === "temporary_storage" ? (
          <div className="space-y-6">
            <div className="rounded-xl border border-[#262C3F] bg-[#131723] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#F5EFE2]">
                    Transient Processing Vault
                  </h2>
                  <p className="mt-1 text-sm text-[#B4B9C9]">
                    Audio chunks rest safely on-device here until AI extraction
                    succeeds and verified memories are saved.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onResumeEscalations &&
                    isOnline &&
                    aiConfigured &&
                    jobs.some((j) => j.pendingCloudEscalation) && (
                      <button
                        type="button"
                        onClick={onResumeEscalations}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                      >
                        <RefreshCw className="h-4 w-4" aria-hidden="true" />
                        <span>
                          Refine Queued Cloud Tasks (
                          {jobs.filter((j) => j.pendingCloudEscalation).length})
                        </span>
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={onProcessAllPending}
                    disabled={jobs.every((j) => j.status === "completed")}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#D4A353]/50 bg-[#1D2234] px-4 py-2 text-xs font-semibold text-[#F5EFE2] hover:bg-[#272E46] disabled:opacity-40"
                  >
                    <RefreshCw className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                    <span>Process Pending Queue</span>
                  </button>
                </div>
              </div>

              {storageStatus && (
                <div className="mt-4 grid grid-cols-1 gap-4 border-t border-white/10 pt-4 text-xs sm:grid-cols-3 tabular-nums">
                  <div>
                    <span className="text-[#9CA3B8]">Buffered Audio</span>
                    <div className="mt-0.5 text-base font-semibold text-[#F5EFE2]">
                      {formatBytes(storageStatus.tempAudioBytes)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[#9CA3B8]">Local Vault Space</span>
                    <div className="mt-0.5 text-base font-semibold text-[#F5EFE2]">
                      {formatBytes(storageStatus.usageBytes)} (
                      {storageStatus.percentUsed}%)
                    </div>
                  </div>
                  <div>
                    <span className="text-[#9CA3B8]">Extraction Engine</span>
                    <div className="mt-0.5 text-sm font-medium text-[#F5EFE2]">
                      {!isOnline
                        ? "Offline · Local-First Ready"
                        : aiConfigured
                        ? "Local-First + Gemini Fallback Ready"
                        : "Local-First Active"}
                    </div>
                  </div>
                </div>
              )}

              {storageStatus?.isLowStorage && (
                <div className="mt-4 flex items-start gap-3 rounded-lg border border-amber-500/35 bg-amber-950/25 p-3 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Local storage usage is high. Process or clear temporary audio
                    below; saved memories are never deleted automatically.
                  </span>
                </div>
              )}
            </div>

            <div className="space-y-3">
              {sessions.length === 0 && jobs.length === 0 ? (
                <div className="rounded-xl border border-[#24293B] bg-[#131723] p-10 text-center">
                  <p className="font-display text-2xl text-[#F5EFE2]">
                    The transit vault is clear
                  </p>
                  <p className="mt-1.5 text-xs text-[#9CA3B8]">
                    Spoken sessions and imported audio appear here while awaiting
                    verification.
                  </p>
                </div>
              ) : (
                sessions.map((session) => {
                  const job = jobs.find((j) => j.sessionId === session.id);
                  const isComplete =
                    job?.status === "completed" && job.verifiedSaved;
                  const isFailed =
                    job?.status === "failed" || session.status === "failed";

                  return (
                    <div
                      key={session.id}
                      className="rounded-xl border border-[#24293B] bg-[#131723] p-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3B8] tabular-nums">
                            <span className="capitalize">
                              {session.sourceType.replace("_", " ")}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {new Date(session.createdAt).toLocaleString()}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{formatBytes(session.totalBytes)}</span>
                          </div>
                          <h3 className="mt-1 font-display text-2xl font-semibold text-[#F5EFE2]">
                            {session.title}
                          </h3>
                          <p className="mt-0.5 text-xs text-[#9CA3B8]">
                            {session.consentContext}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {job && (job.status === "pending" || isFailed) && (
                            <button
                              type="button"
                              onClick={() =>
                                onRetryJob(
                                  job.id,
                                  session.sourceType === "demo_sample" &&
                                    !aiConfigured
                                )
                              }
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#D4A353] px-3.5 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                            >
                              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {isFailed
                                  ? "Validate & Retry"
                                  : session.sourceType === "demo_sample" &&
                                    !aiConfigured
                                  ? "Demo Extract"
                                  : "Process Now"}
                              </span>
                            </button>
                          )}

                          {session.chunkIds.length > 0 && isComplete && (
                            <button
                              type="button"
                              onClick={() => onDeleteSessionAudio(session.id)}
                              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#1B2030] px-3 py-2 text-xs font-medium text-[#EDE8DC] hover:bg-[#252C42]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Clear Audio</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              onDeleteSessionAndJob(session.id, job?.id)
                            }
                            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-rose-500/30 px-3 py-2 text-xs font-medium text-rose-300 hover:bg-rose-950/30"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>

                      <VaultAudioInspector session={session} job={job} />

                      {job && (
                        <div className="mt-3 border-t border-white/10 pt-3 text-xs text-[#C9C4B8]">
                          <div className="flex flex-wrap items-center gap-2 tabular-nums">
                            <span className="capitalize text-[#D4A353]">
                              {job.status}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Verified: {job.verifiedSaved ? "Yes" : "Pending"}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {job.tempAudioDeleted
                                ? "Temp audio cleared"
                                : session.chunkIds.length > 0
                                ? "Audio preserved locally"
                                : "Text session"}
                            </span>
                            {job.routedBy && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#9DB4F0]">
                                  Route: {job.routedBy.replace(/_/g, " ")}
                                </span>
                              </>
                            )}
                            {job.transcriptLanguage && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Lang: {job.transcriptLanguage}</span>
                              </>
                            )}
                            {job.pendingCloudEscalation && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-300">
                                  Queued for optional cloud refinement
                                </span>
                              </>
                            )}
                          </div>
                          {job.summary && (
                            <p className="mt-1.5 text-sm text-[#EDE8DC]">
                              {job.summary}
                            </p>
                          )}
                          {job.escalationReason && (
                            <p className="mt-1 text-[11px] text-[#9CA3B8]">
                              Routing note: {job.escalationReason}
                            </p>
                          )}
                          {(job.lastError || session.validationError) && (
                            <div className="mt-2 flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-950/25 p-2.5 text-xs text-rose-200">
                              <ShieldAlert
                                className="mt-0.5 h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{job.lastError || session.validationError}</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          /* PERMANENT CHAMBER ARCHIVE GALLERY */
          <div>
            {/* Clean Hairline Underline Tabs (no noisy segmented boxes) */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10">
              <div
                className="flex items-center gap-5 overflow-x-auto"
                role="tablist"
                aria-label="Filter chamber contents"
              >
                {(
                  [
                    { id: "all", label: "All Volumes" },
                    { id: "pending", label: "Needs Review" },
                    { id: "favorites", label: "Favorites" },
                    {
                      id: "archived",
                      label:
                        realStats.archived > 0
                          ? `Archived (${realStats.archived})`
                          : "Archived",
                    },
                  ] as const
                ).map((tab) => {
                  const active = confirmationFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setConfirmationFilter(tab.id)}
                      className={`min-h-[44px] border-b-2 px-1 py-2.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? "border-[#D4A353] text-[#F5EFE2]"
                          : "border-transparent text-[#8E95A8] hover:text-[#EDE8DC]"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {roomId === "idea_workshop" && (
                <select
                  aria-label="Filter ideas by stage"
                  value={ideaFilter}
                  onChange={(e) =>
                    setIdeaFilter(e.target.value as IdeaStatus | "all")
                  }
                  className="mb-1.5 min-h-[36px] rounded-lg border border-white/15 bg-[#141824] px-3 text-xs text-[#EDE8DC] focus:border-[#D4A353] focus:outline-none"
                >
                  {IDEA_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {roomMemories.length === 0 ? (
              <div className="mt-8 rounded-2xl border border-[#23283A] bg-[#121622] px-6 py-12 text-center">
                <p className="font-display text-2xl text-[#F5EFE2]">
                  {confirmationFilter === "all"
                    ? "These shelves await your first memory"
                    : "No memories in this view"}
                </p>
                <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-[#9CA3B8]">
                  {room.storesDescription}
                </p>
                <div className="mt-6 flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => onCreateManualMemory(roomId)}
                    className="min-h-[44px] rounded-xl bg-[#D4A353] px-5 py-2.5 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                  >
                    Create {room.objectMetaphor}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenCapture}
                    className="min-h-[44px] rounded-xl border border-white/15 bg-[#1A1F30] px-5 py-2.5 text-xs font-medium text-[#F5EFE2] hover:bg-[#232A40]"
                  >
                    Capture Spoken Thought
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                {roomMemories.map((mem) => {
                  const relCount = getRelCount(mem.id);
                  return (
                    <article
                      key={mem.id}
                      className="group flex flex-col justify-between rounded-xl border border-[#242A3C] bg-[#121622] p-5 transition-colors hover:border-[#D4A353]/50"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs text-[#9CA3B8]">
                          <span className="inline-flex items-center gap-1.5 text-[#D4A353]">
                            {roomId === "knowledge_library" ? (
                              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : roomId === "idea_workshop" ? (
                              <Hammer className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : roomId === "experience_archive" ? (
                              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                            <span>
                              {mem.location
                                ? mem.location.shelfLabel
                                : mem.subject || room.objectMetaphor}
                            </span>
                          </span>

                          <div className="flex items-center gap-2">
                            {mem.ideaStatus && (
                              <span className="capitalize text-[#E08B4F]">
                                {mem.ideaStatus}
                              </span>
                            )}
                            {mem.isFavorite && (
                              <Star
                                className="h-3.5 w-3.5 fill-[#D4A353] text-[#D4A353]"
                                aria-label="Favorited"
                              />
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onSelectMemory(mem)}
                          className="mt-2 block w-full text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A353]"
                        >
                          <h3 className="font-display text-2xl font-semibold text-[#F5EFE2] transition-colors group-hover:text-[#E5B869]">
                            {mem.title}
                          </h3>
                        </button>

                        {mem.location && (
                          <div className="mt-1 flex items-center gap-1 text-[11px] text-[#8E95A8]">
                            <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>
                              {mem.location.areaLabel} ·{" "}
                              {OBJECT_TYPE_LABELS[mem.location.objectType]}
                            </span>
                          </div>
                        )}

                        <p className="mt-2.5 line-clamp-2 text-sm leading-relaxed text-[#C9C4B8]">
                          {mem.content}
                        </p>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/8 pt-3 text-xs">
                        <div className="flex items-center gap-2 text-[#8E95A8] tabular-nums">
                          <span>{mem.captureDate}</span>
                          {relCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-[#A7B4E6]">
                                <Link2 className="h-3 w-3" aria-hidden="true" />
                                {relCount} linked
                              </span>
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          {mem.confirmationStatus === "pending" && (
                            <button
                              type="button"
                              onClick={() => onApproveMemory(mem.id)}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-950/30 px-2.5 py-1 text-xs font-medium text-emerald-200 hover:bg-emerald-950/50"
                            >
                              <CheckCircle2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Approve</span>
                            </button>
                          )}
                          {!mem.isArchived && (
                            <button
                              type="button"
                              onClick={() => onLocateIn3D(mem)}
                              aria-label={`Locate ${mem.title} in 3D castle`}
                              className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#D4A353]/35 bg-[#181D2D] px-2.5 py-1 text-xs font-medium text-[#D4A353] hover:bg-[#232A42]"
                            >
                              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>3D</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectMemory(mem)}
                            className="min-h-[36px] rounded-lg border border-white/12 bg-[#1A1F30] px-3 py-1 text-xs font-medium text-[#F5EFE2] hover:bg-[#252C44]"
                          >
                            Read
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
