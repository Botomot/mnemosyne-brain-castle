import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Compass,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import { ROOM_BY_ID, ROOM_DEFINITIONS } from "../data/rooms";
import {
  fetchQueryEmbedding,
  searchMemoriesLocal,
} from "../services/searchEngine";
import { OBJECT_TYPE_LABELS } from "../services/spatialPlacement";
import {
  EpistemicStatus,
  Memory,
  PermanentRoomId,
} from "../types/brainCastle";

interface SearchViewProps {
  memories: Memory[];
  semanticEnabled: boolean;
  isOnline: boolean;
  aiConfigured: boolean;
  onClose?: () => void;
  onSelectMemory: (memory: Memory) => void;
  onTakeMeThere: (memory: Memory) => void;
}

export const SearchView: React.FC<SearchViewProps> = ({
  memories,
  semanticEnabled,
  isOnline,
  aiConfigured,
  onClose,
  onSelectMemory,
  onTakeMeThere,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [queryText, setQueryText] = useState("");
  const [showFilters, setShowFilters] = useState(false);

  const [roomFilter, setRoomFilter] = useState<PermanentRoomId | "all">("all");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [projectFilter, setProjectFilter] = useState("");
  const [epistemicFilter, setEpistemicFilter] = useState<
    EpistemicStatus | "all"
  >("all");
  const [minConfidence, setMinConfidence] = useState(0);
  const [tagFilter, setTagFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [queryEmbedding, setQueryEmbedding] = useState<number[] | undefined>(
    undefined
  );
  const [embeddingBusy, setEmbeddingBusy] = useState(false);

  useEffect(() => {
    inputRef.current?.focus();
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const allTags = useMemo(() => {
    const set = new Set<string>();
    memories.forEach((m) => m.tags.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [memories]);

  const allCategories = useMemo(() => {
    const set = new Set<string>();
    memories.forEach((m) => {
      if (m.category) set.add(m.category);
    });
    return Array.from(set).sort();
  }, [memories]);

  const allProjects = useMemo(() => {
    const set = new Set<string>();
    memories.forEach((m) => {
      const p = m.project || m.subject;
      if (p) set.add(p);
    });
    return Array.from(set).sort();
  }, [memories]);

  useEffect(() => {
    let cancelled = false;
    if (
      !semanticEnabled ||
      !isOnline ||
      !aiConfigured ||
      queryText.trim().length < 4
    ) {
      setQueryEmbedding(undefined);
      return;
    }

    const timer = setTimeout(async () => {
      setEmbeddingBusy(true);
      const vec = await fetchQueryEmbedding(queryText);
      if (!cancelled) {
        setQueryEmbedding(vec ?? undefined);
        setEmbeddingBusy(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [queryText, semanticEnabled, isOnline, aiConfigured]);

  const results = useMemo(() => {
    return searchMemoriesLocal(memories, {
      text: queryText,
      room: roomFilter,
      category: categoryFilter || undefined,
      project: projectFilter || undefined,
      epistemicStatus: epistemicFilter,
      minConfidence: minConfidence > 0 ? minConfidence : undefined,
      includeArchived,
      tag: tagFilter || undefined,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      queryEmbedding,
    });
  }, [
    memories,
    queryText,
    roomFilter,
    categoryFilter,
    projectFilter,
    epistemicFilter,
    minConfidence,
    includeArchived,
    tagFilter,
    dateFrom,
    dateTo,
    queryEmbedding,
  ]);

  const hasActiveFilter =
    roomFilter !== "all" ||
    Boolean(categoryFilter) ||
    Boolean(projectFilter) ||
    epistemicFilter !== "all" ||
    minConfidence > 0 ||
    Boolean(tagFilter) ||
    Boolean(dateFrom) ||
    Boolean(dateTo) ||
    includeArchived;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 p-3 pt-8 sm:p-6 sm:pt-14"
      role="dialog"
      aria-modal="true"
      aria-label="Search Brain Castle"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#2D344C] bg-[#101420] shadow-2xl"
      >
        {/* Spotlight Search Bar */}
        <div className="flex items-center gap-2 border-b border-white/10 px-4 py-3 sm:px-5">
          <Search
            className="h-4.5 w-4.5 shrink-0 text-[#D4A353]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Search memories, rooms, shelves, or topics..."
            aria-label="Search memories"
            className="min-h-[44px] flex-1 bg-transparent text-sm text-[#F5EFE2] placeholder:text-[#788096] focus:outline-none sm:text-base"
          />

          {embeddingBusy && (
            <Sparkles
              className="h-4 w-4 shrink-0 text-[#D4A353]"
              aria-label="Calculating semantic match"
            />
          )}

          <button
            type="button"
            onClick={() => setShowFilters((v) => !v)}
            aria-expanded={showFilters}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              showFilters || hasActiveFilter
                ? "border-[#D4A353]/60 bg-[#1D2234] text-[#F2C572]"
                : "border-white/12 bg-[#161B29] text-[#B4B9C9] hover:text-white"
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Refine</span>
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close search"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#9CA3B8] hover:bg-white/5 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Optional Collapsible Filters */}
        {showFilters && (
          <div className="border-b border-white/10 bg-[#131724] px-4 py-4 sm:px-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="block text-[11px] text-[#9CA3B8]">Wing</label>
                <select
                  value={roomFilter}
                  onChange={(e) =>
                    setRoomFilter(e.target.value as PermanentRoomId | "all")
                  }
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2.5 text-xs text-[#F5EFE2]"
                >
                  <option value="all">All Wings</option>
                  {ROOM_DEFINITIONS.filter((r) => r.isPermanent).map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#9CA3B8]">
                  Subject / Project
                </label>
                <select
                  value={projectFilter}
                  onChange={(e) => setProjectFilter(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2.5 text-xs text-[#F5EFE2]"
                >
                  <option value="">All Topics</option>
                  {allProjects.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#9CA3B8]">Tag</label>
                <select
                  value={tagFilter}
                  onChange={(e) => setTagFilter(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2.5 text-xs text-[#F5EFE2]"
                >
                  <option value="">All Tags</option>
                  {allTags.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#9CA3B8]">
                  Category
                </label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2.5 text-xs text-[#F5EFE2]"
                >
                  <option value="">All Categories</option>
                  {allCategories.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#9CA3B8]">
                  Certainty
                </label>
                <select
                  value={epistemicFilter}
                  onChange={(e) =>
                    setEpistemicFilter(e.target.value as EpistemicStatus | "all")
                  }
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2.5 text-xs text-[#F5EFE2]"
                >
                  <option value="all">Any Certainty</option>
                  <option value="directly_stated">Directly Stated</option>
                  <option value="reasonable_inference">Reasonable Inference</option>
                  <option value="uncertain_interpretation">Uncertain</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#9CA3B8]">
                  Min Confidence
                </label>
                <select
                  value={minConfidence}
                  onChange={(e) => setMinConfidence(Number(e.target.value))}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2.5 text-xs text-[#F5EFE2]"
                >
                  <option value={0}>Any</option>
                  <option value={0.6}>60%+</option>
                  <option value={0.8}>80%+</option>
                  <option value={0.9}>90%+</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] text-[#9CA3B8]">From</label>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2 text-xs text-[#F5EFE2]"
                />
              </div>

              <div>
                <label className="block text-[11px] text-[#9CA3B8]">To</label>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="mt-1 min-h-[38px] w-full rounded-lg border border-white/12 bg-[#181D2D] px-2 text-xs text-[#F5EFE2]"
                />
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#9CA3B8]">
              <label className="inline-flex cursor-pointer items-center gap-2 text-[#C9C4B8]">
                <input
                  type="checkbox"
                  checked={includeArchived}
                  onChange={(e) => setIncludeArchived(e.target.checked)}
                  className="h-4 w-4 accent-[#D4A353]"
                />
                <span>Include archived volumes</span>
              </label>

              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setRoomFilter("all");
                    setCategoryFilter("");
                    setProjectFilter("");
                    setEpistemicFilter("all");
                    setMinConfidence(0);
                    setTagFilter("");
                    setDateFrom("");
                    setDateTo("");
                    setIncludeArchived(false);
                  }}
                  className="text-xs text-[#D4A353] hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          </div>
        )}

        {/* Quiet Results List */}
        <div className="flex-1 divide-y divide-white/8 overflow-y-auto">
          {results.length === 0 ? (
            <div className="px-6 py-12 text-center text-sm text-[#9CA3B8]">
              No castle memories match your search.
            </div>
          ) : (
            results.map(({ memory }) => {
              const room = ROOM_BY_ID[memory.room];
              return (
                <div
                  key={memory.id}
                  className="flex flex-col justify-between gap-3 px-4 py-4 transition-colors hover:bg-[#161B2A] sm:flex-row sm:items-center sm:px-5"
                >
                  <button
                    type="button"
                    onClick={() => {
                      if (onClose) onClose();
                      onSelectMemory(memory);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3B8]">
                      <span
                        style={{ color: room.accentHex }}
                        className="font-semibold"
                      >
                        {room.name}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{memory.captureDate}</span>
                    </div>

                    <h3 className="mt-1 font-display text-xl font-semibold text-[#F5EFE2]">
                      {memory.title}
                    </h3>

                    {memory.location && (
                      <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#D4A353]">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          {memory.location.areaLabel} ·{" "}
                          {memory.location.shelfLabel} (
                          {OBJECT_TYPE_LABELS[memory.location.objectType]})
                        </span>
                      </div>
                    )}

                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#B4B9C9]">
                      {memory.content}
                    </p>
                  </button>

                  <div className="flex shrink-0 items-center gap-2">
                    {!memory.isArchived && (
                      <button
                        type="button"
                        onClick={() => {
                          if (onClose) onClose();
                          onTakeMeThere(memory);
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#D4A353] px-3 py-1.5 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                      >
                        <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Locate in 3D</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (onClose) onClose();
                        onSelectMemory(memory);
                      }}
                      className="min-h-[38px] rounded-lg border border-white/12 bg-[#171C2B] px-3 py-1.5 text-xs font-medium text-[#F5EFE2] hover:bg-[#22293E]"
                    >
                      Read
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
