import React, { useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { ROOM_BY_ID } from "../data/rooms";
import { RELATIONSHIP_LABELS } from "../services/relationshipEngine";
import {
  ContextEntity,
  Memory,
  MemoryRelationship,
  SpeakerProfile,
} from "../types/brainCastle";

interface ConstellationViewProps {
  memories: Memory[];
  relationships: MemoryRelationship[];
  contextEntities?: ContextEntity[];
  speakerProfiles?: SpeakerProfile[];
  onBackToCastle?: () => void;
  onSelectMemory: (memory: Memory) => void;
  onAcceptRelationship: (relId: string) => void;
}

export const ConstellationView: React.FC<ConstellationViewProps> = ({
  memories,
  relationships,
  contextEntities = [],
  speakerProfiles = [],
  onBackToCastle,
  onSelectMemory,
  onAcceptRelationship,
}) => {
  const [filterValue, setFilterValue] = useState<string>("all");

  const filterOptions = useMemo(() => {
    const projects = Array.from(
      new Set([
        ...memories.map((m) => m.project).filter((x): x is string => Boolean(x)),
        ...contextEntities
          .filter((e) => e.type === "project")
          .map((e) => e.name),
      ])
    ).sort();
    const speakers = speakerProfiles.map((p) => ({
      id: p.id,
      label: p.displayName,
    }));
    return { projects, speakers };
  }, [memories, contextEntities, speakerProfiles]);

  const filteredMemories = useMemo(() => {
    if (filterValue === "all") return memories;
    if (filterValue.startsWith("project:")) {
      const targetProj = filterValue.slice("project:".length).toLowerCase();
      return memories.filter(
        (m) => m.project?.toLowerCase() === targetProj
      );
    }
    if (filterValue.startsWith("speaker:")) {
      const spId = filterValue.slice("speaker:".length);
      return memories.filter((m) => m.speakerIds?.includes(spId));
    }
    return memories;
  }, [memories, filterValue]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    memories[0]?.id ?? null
  );

  const visibleRels = useMemo(
    () => relationships.filter((r) => r.status !== "rejected"),
    [relationships]
  );

  // Lightweight deterministic radial layout so mid-range Android phones render instantaneously
  const layout = useMemo(() => {
    const width = 760;
    const height = 460;
    const cx = width / 2;
    const cy = height / 2;
    const displayMemories = filteredMemories.slice(0, 24);
    const count = Math.max(1, displayMemories.length);

    const positions = new Map<string, { x: number; y: number }>();
    displayMemories.forEach((m, idx) => {
      const ring = idx % 2 === 0 ? 175 : 105;
      const angle = (idx / count) * Math.PI * 2 - Math.PI / 2;
      positions.set(m.id, {
        x: cx + Math.cos(angle) * ring,
        y: cy + Math.sin(angle) * (ring * 0.72),
      });
    });

    return { width, height, displayMemories, positions };
  }, [filteredMemories]);

  const activeMemory =
    filteredMemories.find((m) => m.id === selectedNodeId) ??
    filteredMemories[0];

  const activeRelationships = useMemo(() => {
    if (!activeMemory) return [];
    return visibleRels.filter(
      (r) =>
        r.sourceMemoryId === activeMemory.id ||
        r.targetMemoryId === activeMemory.id
    );
  }, [activeMemory, visibleRels]);

  return (
    <section className="mx-auto w-full max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      {onBackToCastle && (
        <button
          type="button"
          onClick={onBackToCastle}
          className="mb-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/12 bg-[#131723] px-3.5 py-1.5 text-xs font-medium text-[#F5EFE2] hover:border-[#D4A353]/60"
        >
          <ArrowLeft className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
          <span>Return to Castle</span>
        </button>
      )}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#F5EFE2] sm:text-4xl">
            Memory Constellation
          </h1>
          <p className="mt-1 text-sm text-[#B4B9C9]">
            Explore how concepts, ongoing projects, speakers, and decisions
            interconnect across castle wings.
          </p>
        </div>

        {(filterOptions.projects.length > 0 ||
          filterOptions.speakers.length > 0) && (
          <div>
            <label className="sr-only" htmlFor="constellation-filter">
              Filter Constellation by Project or Speaker
            </label>
            <select
              id="constellation-filter"
              value={filterValue}
              onChange={(e) => setFilterValue(e.target.value)}
              className="min-h-[40px] rounded-xl border border-white/15 bg-[#131723] px-3.5 py-2 text-xs text-[#F5EFE2]"
            >
              <option value="all">All Connected Memories</option>
              {filterOptions.projects.map((p) => (
                <option key={`proj_${p}`} value={`project:${p}`}>
                  Project · {p}
                </option>
              ))}
              {filterOptions.speakers.map((s) => (
                <option key={`sp_${s.id}`} value={`speaker:${s.id}`}>
                  Speaker · {s.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* SVG Network Graph */}
        <div className="overflow-hidden rounded-2xl border border-[#262B3D] bg-[#121520] lg:col-span-2">
          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              className="min-w-[600px] w-full h-auto"
              role="img"
              aria-label="Interactive memory relationship graph"
            >
              <defs>
                <radialGradient id="castleGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#D4A353" stopOpacity="0.12" />
                  <stop offset="100%" stopColor="#0D0F17" stopOpacity="0" />
                </radialGradient>
              </defs>

              <rect
                width={layout.width}
                height={layout.height}
                fill="url(#castleGlow)"
              />

              {/* Relationship Edges */}
              {visibleRels.map((rel) => {
                const p1 = layout.positions.get(rel.sourceMemoryId);
                const p2 = layout.positions.get(rel.targetMemoryId);
                if (!p1 || !p2) return null;
                const isHighlighted =
                  activeMemory &&
                  (rel.sourceMemoryId === activeMemory.id ||
                    rel.targetMemoryId === activeMemory.id);

                return (
                  <line
                    key={rel.id}
                    x1={p1.x}
                    y1={p1.y}
                    x2={p2.x}
                    y2={p2.y}
                    stroke={isHighlighted ? "#D4A353" : "#39415C"}
                    strokeWidth={isHighlighted ? 2.2 : 1.2}
                    strokeDasharray={
                      rel.status === "suggested" ? "5 4" : undefined
                    }
                    opacity={isHighlighted ? 0.95 : 0.5}
                  />
                );
              })}

              {/* Memory Nodes */}
              {layout.displayMemories.map((mem) => {
                const pos = layout.positions.get(mem.id);
                if (!pos) return null;
                const room = ROOM_BY_ID[mem.room];
                const isSelected = activeMemory?.id === mem.id;

                return (
                  <g
                    key={mem.id}
                    transform={`translate(${pos.x}, ${pos.y})`}
                    onClick={() => setSelectedNodeId(mem.id)}
                    className="cursor-pointer"
                  >
                    <circle
                      r={isSelected ? 18 : 13}
                      fill="#151824"
                      stroke={room.accentHex}
                      strokeWidth={isSelected ? 3 : 1.8}
                    />
                    <circle
                      r={isSelected ? 6 : 4}
                      fill={room.accentHex}
                    />
                    <text
                      y={27}
                      textAnchor="middle"
                      fill={isSelected ? "#F5EFE2" : "#B4B9C9"}
                      fontSize="11"
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {mem.title.length > 22
                        ? `${mem.title.slice(0, 20)}…`
                        : mem.title}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Selected Node Inspector */}
        <div className="rounded-2xl border border-[#262B3D] bg-[#151824] p-5">
          {activeMemory ? (
            <div>
              <div className="text-xs font-medium text-[#D4A353]">
                {ROOM_BY_ID[activeMemory.room].name}
              </div>
              <h2 className="mt-1 font-display text-2xl font-semibold text-[#F5EFE2]">
                {activeMemory.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#C9C4B8]">
                {activeMemory.content}
              </p>

              <button
                type="button"
                onClick={() => onSelectMemory(activeMemory)}
                className="mt-4 min-h-[42px] w-full rounded-lg bg-[#D4A353] px-4 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
              >
                Open Full Memory & Edit Links
              </button>

              <div className="mt-5 border-t border-white/10 pt-4">
                <h3 className="text-xs font-semibold tracking-wide text-[#9CA3B8]">
                  Connections ({activeRelationships.length})
                </h3>
                {activeRelationships.length === 0 ? (
                  <p className="mt-2 text-xs text-[#8E95A8]">
                    No connections for this memory yet.
                  </p>
                ) : (
                  <div className="mt-2 divide-y divide-white/10">
                    {activeRelationships.map((rel) => {
                      const otherId =
                        rel.sourceMemoryId === activeMemory.id
                          ? rel.targetMemoryId
                          : rel.sourceMemoryId;
                      const other = memories.find((m) => m.id === otherId);
                      if (!other) return null;

                      return (
                        <div key={rel.id} className="py-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-[#D4A353]">
                              {RELATIONSHIP_LABELS[rel.type]}
                            </span>
                            {rel.status === "suggested" && (
                              <button
                                type="button"
                                onClick={() => onAcceptRelationship(rel.id)}
                                className="rounded border border-emerald-500/40 px-2 py-0.5 text-[11px] text-emerald-200"
                              >
                                Accept Link
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setSelectedNodeId(other.id)}
                            className="mt-1 block text-left font-medium text-[#F5EFE2] hover:text-[#D4A353]"
                          >
                            {other.title}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <p className="text-sm text-[#9CA3B8]">
              Select any memory node to inspect its connections.
            </p>
          )}
        </div>
      </div>
    </section>
  );
};
