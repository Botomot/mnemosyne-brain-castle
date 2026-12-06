import React, { useState } from "react";
import { ArrowRight, Compass, List, Sparkles } from "lucide-react";
import { CASTLE_PALACE_IMAGE, ROOM_DEFINITIONS } from "../data/rooms";
import { Memory, ProcessingJob, RoomId } from "../types/brainCastle";

interface CastleMapViewProps {
  memories: Memory[];
  jobs: ProcessingJob[];
  tempSessionCount: number;
  reducedMotion: boolean;
  lowPerformanceMode: boolean;
  onEnterRoom: (roomId: RoomId) => void;
  onSwitchTo3D?: () => void;
  onOpenCapture: () => void;
  onOpenSearch?: () => void;
}

export const CastleMapView: React.FC<CastleMapViewProps> = ({
  memories,
  jobs,
  tempSessionCount,
  reducedMotion,
  lowPerformanceMode,
  onEnterRoom,
  onSwitchTo3D,
  onOpenCapture,
  onOpenSearch,
}) => {
  const [directoryView, setDirectoryView] = useState(false);

  const getRoomStats = (roomId: RoomId) => {
    if (roomId === "temporary_storage") {
      const pendingJobs = jobs.filter(
        (j) => j.status !== "completed"
      ).length;
      return {
        total: tempSessionCount,
        pending: pendingJobs,
        label:
          pendingJobs > 0
            ? `${pendingJobs} queued`
            : `${tempSessionCount} buffered`,
      };
    }
    const roomMems = memories.filter((m) => m.room === roomId && !m.isArchived);
    const pending = roomMems.filter(
      (m) => m.confirmationStatus === "pending"
    ).length;
    return {
      total: roomMems.length,
      pending,
      label:
        pending > 0
          ? `${roomMems.length} · ${pending} review`
          : `${roomMems.length} stored`,
    };
  };

  return (
    <section className="mx-auto w-full max-w-7xl px-4 pb-16 pt-6 sm:px-6">
      {/* Clean Header & Mode Switch */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#F5EFE2] sm:text-4xl">
            Castle Atlas & Directory
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[#B4B9C9]">
            Choose any wing of the castle to enter, or return to the 3D palace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenSearch && (
            <button
              type="button"
              onClick={onOpenSearch}
              className="flex min-h-[40px] items-center gap-2 rounded-lg border border-white/15 bg-[#151824] px-3 py-1.5 text-xs font-medium text-[#EDE8DC] hover:border-[#D4A353]/60"
            >
              <span>Search</span>
            </button>
          )}
          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#151824] p-1"
            role="group"
            aria-label="Castle navigation mode"
          >
            {onSwitchTo3D && (
              <button
                type="button"
                onClick={onSwitchTo3D}
                className="flex min-h-[40px] items-center gap-2 rounded-md bg-[#D4A353] px-3 py-1.5 text-xs font-semibold text-[#11131C] whitespace-nowrap shrink-0 transition-colors hover:bg-[#E2B567]"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                <span>3D Castle</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setDirectoryView(false)}
              className={`flex min-h-[40px] items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A353] ${
                !directoryView
                  ? "bg-[#252A3D] text-[#F5EFE2]"
                  : "text-[#9CA3B8] hover:text-[#F5EFE2]"
              }`}
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>Illustrated Castle</span>
            </button>
            <button
              type="button"
              onClick={() => setDirectoryView(true)}
              className={`flex min-h-[40px] items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A353] ${
                directoryView
                  ? "bg-[#252A3D] text-[#F5EFE2]"
                  : "text-[#9CA3B8] hover:text-[#F5EFE2]"
              }`}
            >
              <List className="h-4 w-4" aria-hidden="true" />
              <span>Room Directory</span>
            </button>
          </div>
        </div>
      </div>

      {!directoryView ? (
        <div className="space-y-6">
          {/* Interactive Illustrated Castle Canvas */}
          <div className="relative overflow-hidden rounded-2xl border border-[#2D3348] bg-[#121520] shadow-2xl">
            {/* Scrollable horizontally on narrow phones so the castle architecture stays crisp and tappable */}
            <div className="relative overflow-x-auto">
              <div className="relative min-w-[720px] w-full aspect-[16/9]">
                <img
                  src={CASTLE_PALACE_IMAGE}
                  alt="Interactive illustration of Brain Castle showing the Library Tower, Idea Workshop, Experience Cloister, Identity Keep, Unsorted Gatehouse, and Lower Temp Vault"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover select-none"
                />

                {/* Subtle twilight vignette scrim for legibility */}
                <div
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0D0F17]/80 via-transparent to-[#0D0F17]/25"
                  aria-hidden="true"
                />

                {/* Restrained floating ember particles when motion allowed */}
                {!reducedMotion && !lowPerformanceMode && (
                  <div
                    className="pointer-events-none absolute inset-0 overflow-hidden"
                    aria-hidden="true"
                  >
                    <span className="animate-ember absolute left-[24%] top-[36%] h-1.5 w-1.5 rounded-full bg-[#F2C572]/60 blur-[1px]" />
                    <span
                      className="animate-ember absolute left-[52%] top-[44%] h-1 w-1 rounded-full bg-[#F2C572]/50"
                      style={{ animationDelay: "1.6s" }}
                    />
                    <span
                      className="animate-ember absolute left-[82%] top-[55%] h-1.5 w-1.5 rounded-full bg-[#9CA8E8]/50 blur-[1px]"
                      style={{ animationDelay: "3.1s" }}
                    />
                  </div>
                )}

                {/* Interactive Room Hotspots */}
                {ROOM_DEFINITIONS.map((room) => {
                  const stats = getRoomStats(room.id);
                  return (
                    <button
                      key={room.id}
                      type="button"
                      onClick={() => onEnterRoom(room.id)}
                      aria-label={`Enter ${room.name} (${stats.label})`}
                      style={{
                        left: `${room.hotspot.xPercent}%`,
                        top: `${room.hotspot.yPercent}%`,
                      }}
                      className="group absolute -translate-x-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] rounded-xl border border-[#D4A353]/50 bg-[#0F121C]/85 px-3 py-2 text-left backdrop-blur-md transition-transform duration-200 hover:scale-105 hover:border-[#F2C572] hover:bg-[#171B2A]/95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F2C572]"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-sm"
                          style={{ backgroundColor: room.accentHex }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-semibold tracking-wide text-[#F5EFE2] whitespace-nowrap">
                          {room.shortName}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-[#C8C3B8] tabular-nums whitespace-nowrap">
                        <span>{stats.label}</span>
                        <ArrowRight
                          className="h-3 w-3 text-[#D4A353] opacity-75 transition-transform group-hover:translate-x-0.5"
                          aria-hidden="true"
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quiet Mobile Hint + Quick Action Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#121520]/95 px-4 py-3">
              <p className="text-xs text-[#9CA3B8]">
                On portrait screens, pan sideways across the castle facade or tap any wing below.
              </p>
              <button
                type="button"
                onClick={onOpenCapture}
                className="flex min-h-[40px] items-center gap-2 rounded-lg bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] transition-colors hover:bg-[#E2B567] whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Capture Thought or Audio</span>
              </button>
            </div>
          </div>

          {/* Accessible Quick Wing Grid Below Castle */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ROOM_DEFINITIONS.map((room) => {
              const stats = getRoomStats(room.id);
              return (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => onEnterRoom(room.id)}
                  className="group flex min-h-[84px] items-center justify-between gap-4 rounded-xl border border-[#262B3D] bg-[#151824] p-4 text-left transition-colors hover:border-[#D4A353]/60 hover:bg-[#1B1F2E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#D4A353]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: room.accentHex }}
                        aria-hidden="true"
                      />
                      <h2 className="font-display text-xl font-semibold text-[#F5EFE2] truncate">
                        {room.name}
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-[#9CA3B8] truncate">
                      {room.subtitle}
                    </p>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-base font-semibold text-[#F5EFE2]">
                      {stats.total}
                    </div>
                    <div className="text-[11px] text-[#D4A353]">
                      {stats.pending > 0
                        ? `${stats.pending} pending`
                        : room.isPermanent
                        ? "memories"
                        : "sessions"}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* Accessible Linear Room Directory */
        <div
          className="divide-y divide-white/10 overflow-hidden rounded-2xl border border-[#262B3D] bg-[#151824]"
          role="region"
          aria-label="Accessible castle room directory"
        >
          {ROOM_DEFINITIONS.map((room) => {
            const stats = getRoomStats(room.id);
            return (
              <button
                key={room.id}
                type="button"
                onClick={() => onEnterRoom(room.id)}
                className="flex w-full min-h-[76px] items-center justify-between gap-4 px-5 py-4 text-left transition-colors hover:bg-[#1C2030] focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#D4A353]"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-sm"
                      style={{ backgroundColor: room.accentHex }}
                      aria-hidden="true"
                    />
                    <h2 className="font-display text-2xl font-semibold text-[#F5EFE2]">
                      {room.name}
                    </h2>
                    <span className="text-xs text-[#8E95A8]">
                      · {room.subtitle}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-[#B4B9C9]">
                    {room.storesDescription}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-4 tabular-nums">
                  <div className="text-right">
                    <div className="text-lg font-semibold text-[#F5EFE2]">
                      {stats.total}
                    </div>
                    <div className="text-xs text-[#D4A353]">
                      {stats.pending > 0 ? `${stats.pending} needs review` : "Enter"}
                    </div>
                  </div>
                  <ArrowRight className="h-5 w-5 text-[#9CA3B8]" aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
