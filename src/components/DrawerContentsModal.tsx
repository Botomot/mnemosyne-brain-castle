import React, { useMemo, useState } from "react";
import {
  ArrowRightLeft,
  Compass,
  FileAudio,
  FolderOpen,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { ROOM_BY_ID, ROOM_DEFINITIONS } from "../data/rooms";
import {
  DrawerDefinition,
  getDrawersForRoom,
  getMemoriesInDrawer,
  getVaultItemsInDrawer,
} from "../services/castleWorldPlanner";
import { OBJECT_TYPE_LABELS } from "../services/spatialPlacement";
import { VaultAudioInspector } from "./VaultAudioInspector";
import {
  AudioSession,
  Memory,
  PermanentRoomId,
  ProcessingJob,
} from "../types/brainCastle";

interface DrawerContentsModalProps {
  drawer: DrawerDefinition;
  memories: Memory[];
  sessions: AudioSession[];
  jobs: ProcessingJob[];
  onClose: () => void;
  onSwitchDrawer: (drawerId: string) => void;
  onInspectMemory: (memory: Memory) => void;
  onMoveMemory: (options: {
    memoryId: string;
    targetRoomId: PermanentRoomId;
    targetDrawer: DrawerDefinition;
  }) => Promise<void>;
  onRestoreOriginalLocation: (memoryId: string) => Promise<void>;
  onFocusMemoryIn3D: (memory: Memory) => void;
  onRetryJob: (jobId: string, useDemo?: boolean) => Promise<void>;
  onDeleteSessionAudio: (sessionId: string) => Promise<void>;
  onDeleteSessionAndJob: (sessionId: string, jobId?: string) => Promise<void>;
}

export const DrawerContentsModal: React.FC<DrawerContentsModalProps> = ({
  drawer,
  memories,
  sessions,
  jobs,
  onClose,
  onSwitchDrawer,
  onInspectMemory,
  onMoveMemory,
  onRestoreOriginalLocation,
  onFocusMemoryIn3D,
  onRetryJob,
  onDeleteSessionAudio,
  onDeleteSessionAndJob,
}) => {
  const [query, setQuery] = useState("");
  const [movingMemoryId, setMovingMemoryId] = useState<string | null>(null);
  const [targetRoom, setTargetRoom] = useState<PermanentRoomId>("knowledge_library");
  const [targetDrawerId, setTargetDrawerId] = useState<string>("lib_physics");
  const [busyId, setBusyId] = useState<string | null>(null);

  const room = ROOM_BY_ID[drawer.roomId];
  const siblingDrawers = useMemo(
    () => getDrawersForRoom(drawer.roomId),
    [drawer.roomId]
  );

  const drawerMemories = useMemo(() => {
    if (drawer.roomId === "temporary_storage") return [];
    const list = getMemoriesInDrawer(drawer.id, memories);
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (m) =>
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.tags.some((t) => t.toLowerCase().includes(q)) ||
        (m.project ?? "").toLowerCase().includes(q)
    );
  }, [drawer.id, drawer.roomId, memories, query]);

  const vaultItems = useMemo(() => {
    if (drawer.roomId !== "temporary_storage") return [];
    const list = getVaultItemsInDrawer(drawer.id, sessions, jobs);
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      ({ session, job }) =>
        session.title.toLowerCase().includes(q) ||
        (job?.summary ?? "").toLowerCase().includes(q) ||
        (job?.transcript ?? "").toLowerCase().includes(q)
    );
  }, [drawer.id, drawer.roomId, sessions, jobs, query]);

  const targetRoomDrawers = useMemo(
    () => getDrawersForRoom(targetRoom),
    [targetRoom]
  );

  const startMove = (mem: Memory) => {
    setMovingMemoryId(mem.id);
    setTargetRoom(mem.room);
    const first = getDrawersForRoom(mem.room)[0];
    setTargetDrawerId(first?.id ?? "lib_physics");
  };

  const confirmMove = async () => {
    if (!movingMemoryId) return;
    const destDrawer = targetRoomDrawers.find((d) => d.id === targetDrawerId);
    if (!destDrawer) return;
    setBusyId(movingMemoryId);
    try {
      await onMoveMemory({
        memoryId: movingMemoryId,
        targetRoomId: targetRoom,
        targetDrawer: destDrawer,
      });
      setMovingMemoryId(null);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-modal-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#2E3650] bg-[#101420] shadow-2xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-[#9CA3B8]">
              <FolderOpen
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: room.accentHex }}
                aria-hidden="true"
              />
              <span className="font-semibold" style={{ color: room.accentHex }}>
                {room.name}
              </span>
              <span>· Drawer &amp; Cabinet</span>
            </div>
            <h2
              id="drawer-modal-title"
              className="mt-1 font-display text-3xl font-semibold text-[#F7F1E3]"
            >
              {drawer.label}
            </h2>
            <p className="mt-0.5 text-xs text-[#B4B9C9]">{drawer.subtitle}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl border border-white/12 bg-[#161B2B] text-[#C9C4B8] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sibling Drawers Switcher */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/8 bg-[#131725] px-5 py-2.5">
          {siblingDrawers.map((d) => {
            const active = d.id === drawer.id;
            const count =
              d.roomId === "temporary_storage"
                ? getVaultItemsInDrawer(d.id, sessions, jobs).length
                : getMemoriesInDrawer(d.id, memories).length;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => onSwitchDrawer(d.id)}
                className={`min-h-[34px] shrink-0 rounded-lg px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? "bg-[#D4A353] text-[#11131C]"
                    : "border border-white/10 bg-[#171C2C] text-[#C9C4B8] hover:text-white"
                }`}
              >
                {d.label} ({count})
              </button>
            );
          })}
        </div>

        {/* Search Filter */}
        <div className="border-b border-white/8 px-5 py-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E95A8]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Filter records inside ${drawer.label}...`}
              className="w-full rounded-xl border border-white/12 bg-[#161B2A] py-2 pl-9 pr-3 text-xs text-[#F5EFE2] placeholder-[#7B8399] focus:border-[#D4A353] focus:outline-none"
            />
          </div>
        </div>

        {/* Records List */}
        <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
          {drawer.roomId === "temporary_storage" ? (
            vaultItems.length === 0 ? (
              <div className="rounded-xl border border-white/8 bg-[#141826] p-8 text-center">
                <FileAudio className="mx-auto h-7 w-7 text-[#7E88A6]" />
                <p className="mt-2 font-display text-xl text-[#F5EFE2]">
                  No vault items in {drawer.label}
                </p>
                <p className="mt-1 text-xs text-[#9CA3B8]">
                  Only real audio sessions and processing jobs in your local vault appear here.
                </p>
              </div>
            ) : (
              vaultItems.map(({ session, job }) => {
                const isFailed = job?.status === "failed" || session.status === "failed";
                const isComplete = job?.status === "completed" && job.verifiedSaved;
                return (
                  <div
                    key={session.id}
                    className="rounded-xl border border-white/10 bg-[#151A28] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="text-[11px] text-[#9CA3B8] tabular-nums">
                          {session.sourceType.replace("_", " ")} ·{" "}
                          {new Date(session.createdAt).toLocaleString()} ·{" "}
                          {Math.round(session.totalBytes / 1024)} KB
                        </div>
                        <h3 className="mt-1 font-display text-xl font-semibold text-[#F5EFE2]">
                          {session.title}
                        </h3>
                        {job?.summary && (
                          <p className="mt-1 text-xs text-[#C9C4B8]">{job.summary}</p>
                        )}
                        {(job?.lastError || session.validationError) && (
                          <p className="mt-1 text-xs text-rose-300">
                            {job?.lastError || session.validationError}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {job && (job.status === "pending" || isFailed) && (
                          <button
                            type="button"
                            onClick={() => void onRetryJob(job.id)}
                            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#D4A353] px-3 py-1 text-xs font-semibold text-[#11131C]"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>{isFailed ? "Validate & Retry" : "Process"}</span>
                          </button>
                        )}
                        {session.chunkIds.length > 0 && isComplete && (
                          <button
                            type="button"
                            onClick={() => void onDeleteSessionAudio(session.id)}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/15 px-3 py-1 text-xs text-[#EDE8DC]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Clear Audio</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteSessionAndJob(session.id, job?.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-rose-500/35 px-3 py-1 text-xs text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                    <VaultAudioInspector session={session} job={job} />
                  </div>
                );
              })
            )
          ) : drawerMemories.length === 0 ? (
            <div className="rounded-xl border border-white/8 bg-[#141826] p-8 text-center">
              <p className="font-display text-xl text-[#F5EFE2]">
                No stored memories in {drawer.label}
              </p>
              <p className="mt-1 text-xs text-[#9CA3B8]">
                This drawer reflects real database entries only. Move or capture memories to populate it.
              </p>
            </div>
          ) : (
            drawerMemories.map((mem) => (
              <div
                key={mem.id}
                className="rounded-xl border border-white/10 bg-[#151A28] p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#D4A353]">
                      <span>{OBJECT_TYPE_LABELS[mem.location?.objectType ?? "book"]}</span>
                      <span className="text-[#8E95A8]">· {mem.captureDate}</span>
                      {mem.project && (
                        <span className="text-[#B4B9C9]">· {mem.project}</span>
                      )}
                      {mem.location?.customMoved && (
                        <span className="text-emerald-300">· Relocated</span>
                      )}
                    </div>
                    <h3 className="mt-1 font-display text-xl font-semibold text-[#F5EFE2]">
                      {mem.title}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#C9C4B8]">
                      {mem.content}
                    </p>
                  </div>
                </div>

                {/* Move Panel if toggled */}
                {movingMemoryId === mem.id && (
                  <div className="mt-3 space-y-2.5 rounded-lg border border-[#D4A353]/35 bg-[#101420] p-3">
                    <div className="text-[11px] font-medium text-[#D4A353]">
                      Move to another room or drawer (persisted to database)
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        value={targetRoom}
                        onChange={(e) => {
                          const nextR = e.target.value as PermanentRoomId;
                          setTargetRoom(nextR);
                          const firstD = getDrawersForRoom(nextR)[0];
                          if (firstD) setTargetDrawerId(firstD.id);
                        }}
                        className="rounded-lg border border-white/15 bg-[#161B2A] px-2.5 py-2 text-xs text-[#F5EFE2]"
                      >
                        {ROOM_DEFINITIONS.filter((r) => r.isPermanent).map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>

                      <select
                        value={targetDrawerId}
                        onChange={(e) => setTargetDrawerId(e.target.value)}
                        className="rounded-lg border border-white/15 bg-[#161B2A] px-2.5 py-2 text-xs text-[#F5EFE2]"
                      >
                        {targetRoomDrawers.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busyId === mem.id}
                        onClick={() => void confirmMove()}
                        className="min-h-[34px] rounded-lg bg-[#D4A353] px-3.5 py-1 text-xs font-semibold text-[#11131C]"
                      >
                        {busyId === mem.id ? "Moving..." : "Save New Location"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setMovingMemoryId(null)}
                        className="min-h-[34px] rounded-lg px-3 py-1 text-xs text-[#9CA3B8]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/8 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onInspectMemory(mem);
                    }}
                    className="min-h-[36px] rounded-lg bg-[#D4A353] px-3 py-1 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                  >
                    Inspect &amp; Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onFocusMemoryIn3D(mem);
                    }}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/12 bg-[#1B2032] px-3 py-1 text-xs text-[#F5EFE2]"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#D4A353]" />
                    <span>Focus 3D</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => startMove(mem)}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-white/12 bg-[#1B2032] px-3 py-1 text-xs text-[#EDE8DC]"
                  >
                    <ArrowRightLeft className="h-3.5 w-3.5 text-[#D4A353]" />
                    <span>Move</span>
                  </button>
                  {mem.location?.customMoved && mem.location?.originalLocation && (
                    <button
                      type="button"
                      disabled={busyId === mem.id}
                      onClick={() => void onRestoreOriginalLocation(mem.id)}
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-3 py-1 text-xs text-emerald-200"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Return to Original</span>
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
