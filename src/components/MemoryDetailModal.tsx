import React, { useEffect, useState } from "react";
import {
  Archive,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  GitMerge,
  Link2,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Share2,
  Star,
  Trash2,
  X,
} from "lucide-react";
import { ROOM_BY_ID, ROOM_DEFINITIONS } from "../data/rooms";
import { findDrawerForLegacyArea } from "../services/castleWorldPlanner";
import {
  getConnectedMemories,
  RELATIONSHIP_LABELS,
} from "../services/relationshipEngine";
import {
  OBJECT_TYPE_LABELS,
  ROOM_AREAS,
} from "../services/spatialPlacement";
import {
  ContextEntity,
  ConversationRecord,
  EpistemicStatus,
  IdeaStatus,
  Memory,
  MemoryObjectType,
  MemoryRelationship,
  PermanentRoomId,
  RelationshipType,
  SpeakerProfile,
} from "../types/brainCastle";

interface MemoryDetailModalProps {
  memory: Memory;
  allMemories: Memory[];
  relationships: MemoryRelationship[];
  conversation?: ConversationRecord;
  allConversations?: ConversationRecord[];
  contextEntities?: ContextEntity[];
  speakerProfiles?: SpeakerProfile[];
  isSignedIn: boolean;
  onClose: () => void;
  onSave: (updated: Memory) => void;
  onDelete: (memoryId: string) => void;
  onSelectConnectedMemory: (memory: Memory) => void;
  onAcceptRelationship: (relId: string) => void;
  onRejectRelationship: (relId: string) => void;
  onAddRelationship: (
    sourceId: string,
    targetId: string,
    type: RelationshipType,
    rationale: string
  ) => void;
  onMergeIntoTarget: (duplicateId: string, targetId: string) => void;
  onTakeMeThere?: (memory: Memory) => void;
  onRestoreOriginalLocation?: (memoryId: string) => Promise<void>;
  onShareMemory?: (memory: Memory) => Promise<void>;
  onUnshareMemory?: (memory: Memory) => Promise<void>;
  onOpenSpeakerManager?: (focusSpeakerId?: string) => void;
  onConfirmSegmentMatch?: (
    conversationId: string,
    segmentId: string
  ) => Promise<void>;
  onMarkSegmentDifferentPerson?: (
    conversationId: string,
    segmentId: string
  ) => Promise<void>;
}

export const MemoryDetailModal: React.FC<MemoryDetailModalProps> = ({
  memory,
  allMemories,
  relationships,
  conversation,
  allConversations = [],
  contextEntities = [],
  speakerProfiles = [],
  isSignedIn,
  onClose,
  onSave,
  onDelete,
  onSelectConnectedMemory,
  onAcceptRelationship,
  onRejectRelationship,
  onAddRelationship,
  onMergeIntoTarget,
  onTakeMeThere,
  onRestoreOriginalLocation,
  onShareMemory,
  onUnshareMemory,
  onOpenSpeakerManager,
  onConfirmSegmentMatch,
  onMarkSegmentDifferentPerson,
}) => {
  const [editing, setEditing] = useState(false);
  const [showProvenance, setShowProvenance] = useState(false);
  const [title, setTitle] = useState(memory.title);
  const [content, setContent] = useState(memory.content);
  const [room, setRoom] = useState<PermanentRoomId>(memory.room);
  const [subject, setSubject] = useState(memory.subject ?? "");
  const [project, setProject] = useState(memory.project ?? "");
  const [tagsInput, setTagsInput] = useState(memory.tags.join(", "));
  const [epistemicStatus, setEpistemicStatus] = useState<EpistemicStatus>(
    memory.epistemicStatus
  );
  const [ideaStatus, setIdeaStatus] = useState<IdeaStatus>(
    memory.ideaStatus ?? "new"
  );
  const [revisionNote, setRevisionNote] = useState("");
  const [actualEvent, setActualEvent] = useState(memory.actualEvent ?? "");
  const [aiInterpretation, setAiInterpretation] = useState(
    memory.aiInterpretation ?? ""
  );

  // Spatial placement overrides
  const initialAreas = ROOM_AREAS[memory.room];
  const [areaId, setAreaId] = useState(
    memory.location?.areaId || initialAreas[0].id
  );
  const [shelfId, setShelfId] = useState(
    memory.location?.shelfId || initialAreas[0].shelves[0].id
  );
  const [objectType, setObjectType] = useState<MemoryObjectType>(
    memory.location?.objectType || "book"
  );

  // Sync local form state when navigating between connected memories inside drawer
  useEffect(() => {
    const areas = ROOM_AREAS[memory.room];
    setEditing(false);
    setConfirmDelete(false);
    setTitle(memory.title);
    setContent(memory.content);
    setRoom(memory.room);
    setSubject(memory.subject ?? "");
    setProject(memory.project ?? "");
    setTagsInput(memory.tags.join(", "));
    setEpistemicStatus(memory.epistemicStatus);
    setIdeaStatus(memory.ideaStatus ?? "new");
    setActualEvent(memory.actualEvent ?? "");
    setAiInterpretation(memory.aiInterpretation ?? "");
    setAreaId(memory.location?.areaId || areas[0].id);
    setShelfId(memory.location?.shelfId || areas[0].shelves[0].id);
    setObjectType(memory.location?.objectType || "book");
  }, [memory]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !editing) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [editing, onClose]);

  const [showAddLink, setShowAddLink] = useState(false);
  const [linkTargetId, setLinkTargetId] = useState("");
  const [linkType, setLinkType] = useState<RelationshipType>("related_to");
  const [linkRationale, setLinkRationale] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [shareBusy, setShareBusy] = useState(false);
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const currentAreas = ROOM_AREAS[room];
  const activeArea =
    currentAreas.find((a) => a.id === areaId) ?? currentAreas[0];
  const activeShelf =
    activeArea.shelves.find((s) => s.id === shelfId) ?? activeArea.shelves[0];

  const handleRoomChange = (nextRoom: PermanentRoomId) => {
    setRoom(nextRoom);
    const nextArea = ROOM_AREAS[nextRoom][0];
    setAreaId(nextArea.id);
    setShelfId(nextArea.shelves[0].id);
  };

  const handleAreaChange = (nextAreaId: string) => {
    setAreaId(nextAreaId);
    const found = ROOM_AREAS[room].find((a) => a.id === nextAreaId);
    if (found) {
      setShelfId(found.shelves[0].id);
    }
  };

  const connectedNodes = getConnectedMemories(
    memory.id,
    allMemories,
    relationships
  );
  const candidateTargets = allMemories.filter((m) => m.id !== memory.id);
  const duplicateTarget = memory.possibleDuplicateOfId
    ? allMemories.find((m) => m.id === memory.possibleDuplicateOfId)
    : undefined;

  // Real database-backed Project & Person ecosystem links
  const projectKey = memory.project?.trim().toLowerCase() || "";
  const projectMemories = projectKey
    ? allMemories.filter(
        (m) =>
          m.id !== memory.id &&
          !m.isArchived &&
          m.confirmationStatus !== "rejected" &&
          m.project?.trim().toLowerCase() === projectKey
      )
    : [];
  const knowledgeConcepts = projectMemories.filter(
    (m) => m.room === "knowledge_library"
  );
  const experienceDecisions = projectMemories.filter(
    (m) => m.room === "experience_archive"
  );
  const projectConvIds = new Set<string>([
    ...(memory.conversationId ? [memory.conversationId] : []),
    ...projectMemories
      .map((m) => m.conversationId)
      .filter((x): x is string => Boolean(x)),
  ]);
  const projectEntity = projectKey
    ? contextEntities.find(
        (e) => e.type === "project" && e.name.trim().toLowerCase() === projectKey
      )
    : undefined;
  projectEntity?.conversationIds.forEach((cid) => projectConvIds.add(cid));
  const projectConversations = allConversations.filter((c) =>
    projectConvIds.has(c.id)
  );
  const involvedSpeakerIds = new Set<string>([
    ...(memory.speakerIds ?? []),
    ...projectMemories.flatMap((m) => m.speakerIds ?? []),
    ...projectConversations.flatMap((c) => c.speakerIds),
  ]);
  const involvedSpeakers = speakerProfiles.filter((p) =>
    involvedSpeakerIds.has(p.id)
  );

  const handleSaveEdits = (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    const parsedTags = tagsInput
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    let nextRevisions = memory.revisions ? [...memory.revisions] : [];
    if (
      room === "idea_workshop" &&
      (content !== memory.content || ideaStatus !== memory.ideaStatus)
    ) {
      nextRevisions.push({
        version: (nextRevisions.at(-1)?.version ?? memory.version) + 1,
        timestamp: now,
        content,
        status: ideaStatus,
        note: revisionNote.trim() || "Updated in Idea Workshop",
      });
    }

    const customPlacementChanged =
      room !== memory.room ||
      activeArea.id !== memory.location?.areaId ||
      activeShelf.id !== memory.location?.shelfId ||
      objectType !== memory.location?.objectType;

    const occupiedSlots = allMemories.filter(
      (m) =>
        m.id !== memory.id &&
        m.room === room &&
        m.location?.areaId === activeArea.id &&
        m.location?.shelfId === activeShelf.id
    ).length;

    const matchedDrawer = findDrawerForLegacyArea(room, activeArea.id, activeShelf.id);
    const originalBase =
      memory.location?.originalLocation ??
      (customPlacementChanged && memory.location
        ? (() => {
            const { originalLocation: _omitted, ...rest } = memory.location;
            return rest;
          })()
        : undefined);

    onSave({
      ...memory,
      title: title.trim() || memory.title,
      content: content.trim() || memory.content,
      room,
      subject: subject.trim() || undefined,
      project: project.trim() || undefined,
      tags: parsedTags,
      epistemicStatus,
      ideaStatus: room === "idea_workshop" ? ideaStatus : undefined,
      revisions: room === "idea_workshop" ? nextRevisions : memory.revisions,
      actualEvent:
        room === "experience_archive" ? actualEvent.trim() || undefined : undefined,
      aiInterpretation:
        room === "experience_archive"
          ? aiInterpretation.trim() || undefined
          : undefined,
      location: {
        roomId: room,
        areaId: activeArea.id,
        areaLabel: activeArea.label,
        shelfId: activeShelf.id,
        shelfLabel: activeShelf.label,
        objectType,
        placementIndex: customPlacementChanged
          ? occupiedSlots
          : memory.location?.placementIndex ?? occupiedSlots,
        customMoved: customPlacementChanged || memory.location?.customMoved,
        drawerId: matchedDrawer?.id ?? memory.location?.drawerId,
        drawerLabel: matchedDrawer?.label ?? memory.location?.drawerLabel,
        originalLocation: originalBase,
      },
      version: memory.version + 1,
      updatedAt: now,
    });
    setEditing(false);
  };

  const handleStatusChange = (status: "approved" | "rejected") => {
    onSave({
      ...memory,
      confirmationStatus: status,
      reviewReason: status === "approved" ? undefined : memory.reviewReason,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleFavorite = () => {
    onSave({
      ...memory,
      isFavorite: !memory.isFavorite,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleArchive = () => {
    onSave({
      ...memory,
      isArchived: !memory.isArchived,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleShareToggle = async () => {
    setShareMsg(null);
    setShareBusy(true);
    try {
      if (memory.shareId && onUnshareMemory) {
        await onUnshareMemory(memory);
        setShareMsg("Removed from shared vault.");
      } else if (onShareMemory) {
        await onShareMemory(memory);
        setShareMsg("Memory deliberately shared.");
      }
    } catch (err: unknown) {
      setShareMsg(err instanceof Error ? err.message : "Share action failed.");
    } finally {
      setShareBusy(false);
    }
  };

  const handleCreateLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkTargetId) return;
    onAddRelationship(
      memory.id,
      linkTargetId,
      linkType,
      linkRationale.trim() || "Connected in Brain Castle"
    );
    setLinkTargetId("");
    setLinkRationale("");
    setShowAddLink(false);
  };

  const roomMeta = ROOM_BY_ID[memory.room];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/55 sm:items-stretch"
      role="dialog"
      aria-modal="true"
      aria-labelledby="memory-detail-title"
      onClick={onClose}
    >
      {/* Focused Side Chronicle Drawer on Desktop / Bottom Sheet on Mobile */}
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[#2E354D] bg-[#101420] shadow-2xl sm:h-full sm:max-h-none sm:max-w-[520px] sm:rounded-none sm:border-l sm:border-t-0"
      >
        {/* Top Archival Header */}
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-6 py-5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9CA3B8]">
              <span style={{ color: roomMeta.accentHex }} className="font-semibold">
                {roomMeta.name}
              </span>
              <span aria-hidden="true">·</span>
              <span>{memory.captureDate}</span>
              {memory.primarySpeakerName && (
                <>
                  <span aria-hidden="true">·</span>
                  {onOpenSpeakerManager ? (
                    <button
                      type="button"
                      onClick={() => onOpenSpeakerManager(memory.speakerIds?.[0])}
                      className="text-[#D4A353] hover:underline"
                    >
                      {memory.primarySpeakerName}
                    </button>
                  ) : (
                    <span className="text-[#D4A353]">{memory.primarySpeakerName}</span>
                  )}
                </>
              )}
              {memory.project && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#C9C4B8]">{memory.project}</span>
                </>
              )}
              {memory.isArchived && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-300">Archived</span>
                </>
              )}
            </div>

            <h2
              id="memory-detail-title"
              className="mt-1.5 font-display text-3xl font-semibold leading-tight text-[#F7F1E3]"
            >
              {memory.title}
            </h2>

            {memory.location && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-[#D4A353]">
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {memory.location.areaLabel} · {memory.location.shelfLabel} (
                  {OBJECT_TYPE_LABELS[memory.location.objectType]})
                </span>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close memory panel"
            className="flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#171C2B] text-[#C9C4B8] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Calm Primary Action Strip */}
        <div className="flex flex-wrap items-center gap-2 border-b border-white/8 bg-[#131725] px-6 py-3">
          {onTakeMeThere && !memory.isArchived && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onTakeMeThere(memory);
              }}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#D4A353] px-3.5 py-1.5 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Locate in 3D</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleFavorite}
            className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              memory.isFavorite
                ? "border-[#D4A353]/70 bg-[#251F14] text-[#F2C572]"
                : "border-white/12 bg-[#181D2D] text-[#C9C4B8] hover:text-white"
            }`}
          >
            <Star
              className={`h-3.5 w-3.5 ${memory.isFavorite ? "fill-current" : ""}`}
              aria-hidden="true"
            />
            <span>{memory.isFavorite ? "Favorited" : "Favorite"}</span>
          </button>

          {!editing && (
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 bg-[#181D2D] px-3 py-1.5 text-xs font-medium text-[#EDE8DC] hover:bg-[#22293E]"
            >
              <Pencil className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
              <span>Edit & Shelf</span>
            </button>
          )}

          {onRestoreOriginalLocation &&
            memory.location?.customMoved &&
            memory.location?.originalLocation && (
              <button
                type="button"
                onClick={() => void onRestoreOriginalLocation(memory.id)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3 py-1.5 text-xs font-medium text-emerald-200 hover:bg-emerald-900/40"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Original Shelf</span>
              </button>
            )}

          {isSignedIn && (
            <button
              type="button"
              disabled={shareBusy}
              onClick={handleShareToggle}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                memory.shareId
                  ? "border-indigo-400/60 bg-indigo-950/40 text-indigo-200"
                  : "border-white/12 bg-[#181D2D] text-[#C9C4B8] hover:text-white"
              }`}
            >
              <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {shareBusy ? "..." : memory.shareId ? "Shared" : "Share"}
              </span>
            </button>
          )}
        </div>

        {/* Scrollable Chronicle Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-6">
          {shareMsg && (
            <div className="rounded-xl border border-indigo-400/35 bg-indigo-950/25 p-3 text-xs text-indigo-100">
              {shareMsg}
            </div>
          )}

          {(memory.confirmationStatus === "pending" || duplicateTarget) && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-950/20 p-4 text-sm text-amber-100">
              <div className="font-medium text-[#F2C572]">
                Awaiting Confirmation
              </div>
              {memory.reviewReason && (
                <p className="mt-1 text-xs leading-relaxed text-amber-100/80">
                  {memory.reviewReason}
                </p>
              )}
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => handleStatusChange("approved")}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Approve</span>
                </button>
                {duplicateTarget && (
                  <button
                    type="button"
                    onClick={() => onMergeIntoTarget(memory.id, duplicateTarget.id)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-400/40 bg-[#202436] px-3 py-1.5 text-xs font-medium text-[#F5EFE2]"
                  >
                    <GitMerge className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Merge into "{duplicateTarget.title}"</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleStatusChange("rejected")}
                  className="min-h-[38px] rounded-lg border border-white/12 px-3 py-1.5 text-xs text-[#D6D0C4] hover:bg-white/5"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {editing ? (
            <form onSubmit={handleSaveEdits} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#9CA3B8]">
                  Title
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3.5 py-2.5 text-sm text-[#F5EFE2] focus:border-[#D4A353] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#9CA3B8]">
                  Memory Chronicle
                </label>
                <textarea
                  rows={5}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3.5 py-2.5 text-sm leading-relaxed text-[#F5EFE2] focus:border-[#D4A353] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#9CA3B8]">
                    Castle Wing
                  </label>
                  <select
                    value={room}
                    onChange={(e) =>
                      handleRoomChange(e.target.value as PermanentRoomId)
                    }
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2.5 text-xs text-[#F5EFE2]"
                  >
                    {ROOM_DEFINITIONS.filter((r) => r.isPermanent).map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#9CA3B8]">
                    Epistemic Certainty
                  </label>
                  <select
                    value={epistemicStatus}
                    onChange={(e) =>
                      setEpistemicStatus(e.target.value as EpistemicStatus)
                    }
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2.5 text-xs text-[#F5EFE2]"
                  >
                    <option value="directly_stated">Directly Stated</option>
                    <option value="reasonable_inference">Reasonable Inference</option>
                    <option value="uncertain_interpretation">
                      Uncertain Interpretation
                    </option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-white/10 pt-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] text-[#9CA3B8]">
                    Bay / Alcove
                  </label>
                  <select
                    value={activeArea.id}
                    onChange={(e) => handleAreaChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-2.5 py-2 text-xs text-[#F5EFE2]"
                  >
                    {currentAreas.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3B8]">
                    Shelf
                  </label>
                  <select
                    value={activeShelf.id}
                    onChange={(e) => setShelfId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-2.5 py-2 text-xs text-[#F5EFE2]"
                  >
                    {activeArea.shelves.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-[#9CA3B8]">
                    3D Object
                  </label>
                  <select
                    value={objectType}
                    onChange={(e) =>
                      setObjectType(e.target.value as MemoryObjectType)
                    }
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-2.5 py-2 text-xs text-[#F5EFE2]"
                  >
                    {Object.entries(OBJECT_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {room === "idea_workshop" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#9CA3B8]">
                      Idea Stage
                    </label>
                    <select
                      value={ideaStatus}
                      onChange={(e) => setIdeaStatus(e.target.value as IdeaStatus)}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2 text-xs text-[#F5EFE2]"
                    >
                      <option value="new">New</option>
                      <option value="exploring">Exploring</option>
                      <option value="active">Active</option>
                      <option value="paused">Paused</option>
                      <option value="completed">Completed</option>
                      <option value="abandoned">Abandoned</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#9CA3B8]">
                      Revision Note
                    </label>
                    <input
                      type="text"
                      value={revisionNote}
                      onChange={(e) => setRevisionNote(e.target.value)}
                      placeholder="Why did this idea evolve?"
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2 text-xs text-[#F5EFE2]"
                    />
                  </div>
                </div>
              )}

              {room === "experience_archive" && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-medium text-[#9CA3B8]">
                      Recorded Event
                    </label>
                    <textarea
                      rows={2}
                      value={actualEvent}
                      onChange={(e) => setActualEvent(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2 text-xs text-[#F5EFE2]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#9CA3B8]">
                      Reflection / Interpretation
                    </label>
                    <textarea
                      rows={2}
                      value={aiInterpretation}
                      onChange={(e) => setAiInterpretation(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2 text-xs text-[#F5EFE2]"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs text-[#9CA3B8]">Subject</label>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2 text-xs text-[#F5EFE2]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9CA3B8]">Project</label>
                  <input
                    type="text"
                    value={project}
                    onChange={(e) => setProject(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2 text-xs text-[#F5EFE2]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#9CA3B8]">Tags</label>
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-white/15 bg-[#171B2A] px-3 py-2 text-xs text-[#F5EFE2]"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="submit"
                  className="min-h-[42px] rounded-xl bg-[#D4A353] px-5 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                >
                  Save Chronicle
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="min-h-[42px] rounded-xl border border-white/12 px-4 py-2 text-xs text-[#C9C4B8]"
                >
                  Cancel
                </button>
              </div>
            </form>
          ) : (
            <>
              {/* Clean Reading Prose */}
              <div className="text-base leading-relaxed text-[#EDE7D9] whitespace-pre-line">
                {memory.content}
              </div>

              {(memory.actualEvent || memory.aiInterpretation) && (
                <div className="space-y-3 border-l-2 border-[#7FA896]/50 pl-4 text-sm">
                  {memory.actualEvent && (
                    <div>
                      <div className="text-xs font-medium text-[#7FA896]">
                        What Actually Happened
                      </div>
                      <p className="mt-0.5 text-[#DDD6C6]">{memory.actualEvent}</p>
                    </div>
                  )}
                  {memory.aiInterpretation && (
                    <div>
                      <div className="text-xs font-medium text-[#9CA3B8]">
                        Later Reflection
                      </div>
                      <p className="mt-0.5 text-[#C4BEB2]">
                        {memory.aiInterpretation}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Connected Memories Threading */}
              <div className="border-t border-white/10 pt-5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-display text-xl font-semibold text-[#F5EFE2]">
                    <Link2 className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                    <span>Connected Threads ({connectedNodes.length})</span>
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAddLink((v) => !v)}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-white/12 bg-[#161B2A] px-2.5 py-1 text-xs text-[#EDE8DC] hover:border-[#D4A353]/50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Connect</span>
                  </button>
                </div>

                {showAddLink && (
                  <form
                    onSubmit={handleCreateLink}
                    className="mt-3 space-y-2.5 rounded-xl border border-white/10 bg-[#151A28] p-3"
                  >
                    <select
                      value={linkTargetId}
                      onChange={(e) => setLinkTargetId(e.target.value)}
                      required
                      className="w-full rounded-lg border border-white/15 bg-[#101420] px-3 py-2 text-xs text-[#F5EFE2]"
                    >
                      <option value="">Choose memory to connect...</option>
                      {candidateTargets.map((m) => (
                        <option key={m.id} value={m.id}>
                          [{ROOM_BY_ID[m.room].shortName}] {m.title}
                        </option>
                      ))}
                    </select>
                    <select
                      value={linkType}
                      onChange={(e) =>
                        setLinkType(e.target.value as RelationshipType)
                      }
                      className="w-full rounded-lg border border-white/15 bg-[#101420] px-3 py-2 text-xs text-[#F5EFE2]"
                    >
                      {Object.entries(RELATIONSHIP_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={linkRationale}
                      onChange={(e) => setLinkRationale(e.target.value)}
                      placeholder="Brief connection note..."
                      className="w-full rounded-lg border border-white/15 bg-[#101420] px-3 py-2 text-xs text-[#F5EFE2]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        className="min-h-[34px] rounded-lg bg-[#D4A353] px-3.5 py-1 text-xs font-semibold text-[#11131C]"
                      >
                        Link
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddLink(false)}
                        className="min-h-[34px] rounded-lg px-3 py-1 text-xs text-[#9CA3B8]"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                {connectedNodes.length > 0 ? (
                  <div className="mt-3 divide-y divide-white/8">
                    {connectedNodes.map(({ relationship, connectedMemory }) => (
                      <div
                        key={relationship.id}
                        className="flex items-center justify-between gap-3 py-2.5"
                      >
                        <button
                          type="button"
                          onClick={() => onSelectConnectedMemory(connectedMemory)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="text-[11px] text-[#D4A353]">
                            {RELATIONSHIP_LABELS[relationship.type]} ·{" "}
                            <span className="text-[#8E95A8]">
                              {ROOM_BY_ID[connectedMemory.room].shortName}
                            </span>
                          </div>
                          <div className="mt-0.5 text-sm font-medium text-[#F5EFE2] hover:text-[#D4A353]">
                            {connectedMemory.title}
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {relationship.status === "suggested" && (
                            <button
                              type="button"
                              onClick={() => onAcceptRelationship(relationship.id)}
                              className="min-h-[32px] rounded-md border border-emerald-500/35 px-2 py-1 text-[11px] text-emerald-200"
                            >
                              Accept
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRejectRelationship(relationship.id)}
                            className="min-h-[32px] px-2 py-1 text-[11px] text-[#8E95A8] hover:text-rose-300"
                          >
                            Unlink
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-[#8E95A8]">
                    No connected memories yet.
                  </p>
                )}
              </div>

              {/* Project & People Cross-Wing Context (Idea Workshop <-> Knowledge Library <-> Experience Archive) */}
              {(memory.project || involvedSpeakers.length > 0 || projectConversations.length > 0) &&
                (involvedSpeakers.length > 0 ||
                  projectConversations.length > 0 ||
                  knowledgeConcepts.length > 0 ||
                  experienceDecisions.length > 0) && (
                  <div className="space-y-3 border-t border-white/10 pt-5 text-xs">
                    <div className="font-medium text-[#D4A353]">
                      {memory.project
                        ? `Project Context · ${memory.project}`
                        : "People & Conversation Context"}
                    </div>

                    {involvedSpeakers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[#8E95A8]">People:</span>
                        {involvedSpeakers.map((sp) => (
                          <button
                            key={sp.id}
                            type="button"
                            onClick={() => onOpenSpeakerManager?.(sp.id)}
                            className="rounded-lg border border-white/12 bg-[#161B29] px-2.5 py-1 text-[#F5EFE2] hover:border-[#D4A353]/60"
                          >
                            {sp.displayName}
                          </button>
                        ))}
                      </div>
                    )}

                    {projectConversations.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[#8E95A8]">
                          Discussed in ({projectConversations.length}):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {projectConversations.slice(0, 5).map((conv) => (
                            <span
                              key={conv.id}
                              className="rounded-lg border border-white/10 bg-[#141825] px-2.5 py-1 text-[#C9C4B8]"
                            >
                              {conv.title} · {conv.capturedAt.slice(0, 10)}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {knowledgeConcepts.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[#8E95A8]">
                          Knowledge Library Concepts:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {knowledgeConcepts.slice(0, 4).map((km) => (
                            <button
                              key={km.id}
                              type="button"
                              onClick={() => onSelectConnectedMemory(km)}
                              className="rounded-lg border border-[#D4A353]/30 bg-[#151A28] px-2.5 py-1 text-left text-[#F5EFE2] hover:border-[#D4A353]"
                            >
                              {km.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {experienceDecisions.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[#8E95A8]">
                          Experience Archive Decisions &amp; Lessons:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {experienceDecisions.slice(0, 4).map((em) => (
                            <button
                              key={em.id}
                              type="button"
                              onClick={() => onSelectConnectedMemory(em)}
                              className="rounded-lg border border-[#7FA896]/35 bg-[#141A24] px-2.5 py-1 text-left text-[#EDE8DC] hover:border-[#7FA896]"
                            >
                              {em.title}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

              {/* Progressive Disclosure: Source Evidence, Tags & Revision Lineage */}
              <div className="border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setShowProvenance((v) => !v)}
                  className="flex w-full items-center justify-between py-1 text-xs font-medium text-[#9CA3B8] hover:text-[#EDE8DC]"
                >
                  <span>Source Evidence & Archival Details</span>
                  {showProvenance ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>

                {showProvenance && (
                  <div className="mt-3 space-y-3 rounded-xl border border-white/8 bg-[#141825] p-4 text-xs text-[#9CA3B8]">
                    <div className="flex flex-wrap justify-between gap-2 tabular-nums">
                      <span>
                        Basis:{" "}
                        <strong className="capitalize text-[#EDE8DC]">
                          {memory.epistemicStatus.replace(/_/g, " ")}
                        </strong>
                      </span>
                      <span>
                        v{memory.version} · {Math.round(memory.confidence * 100)}%
                        confidence
                      </span>
                    </div>

                    {memory.evidence && (
                      <blockquote className="italic leading-relaxed text-[#B4B9C9]">
                        "{memory.evidence}"
                      </blockquote>
                    )}

                    {(memory.subject || memory.project || memory.tags.length > 0) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[#A8AEBE]">
                        {memory.subject && <span>Subject: {memory.subject}</span>}
                        {memory.project && <span>Project: {memory.project}</span>}
                        {memory.tags.length > 0 && (
                          <span>Tags: {memory.tags.join(" · ")}</span>
                        )}
                      </div>
                    )}

                    {memory.decisionHistory && memory.decisionHistory.length > 0 && (
                      <div className="border-t border-white/10 pt-3">
                        <div className="mb-1.5 font-medium text-[#EDE8DC]">
                          Evolution &amp; Conflict History
                        </div>
                        <div className="space-y-2">
                          {memory.decisionHistory.map((h, i) => (
                            <div key={`${h.timestamp}_${i}`}>
                              <div className="text-[#D4A353] tabular-nums">
                                {h.status === "contradicted" ? "Contradiction" : "Update"} ·{" "}
                                {new Date(h.timestamp).toLocaleDateString()}
                              </div>
                              <p className="text-[#C9C4B8]">{h.summary}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {conversation && conversation.segments.length > 0 && (
                      <div className="border-t border-white/10 pt-3">
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                          <span className="font-medium text-[#EDE8DC]">
                            Conversation Turns ({conversation.title})
                          </span>
                          {onOpenSpeakerManager && (
                            <button
                              type="button"
                              onClick={() => onOpenSpeakerManager(memory.speakerIds?.[0])}
                              className="text-[11px] text-[#D4A353] hover:underline"
                            >
                              Manage Speakers
                            </button>
                          )}
                        </div>
                        <div className="space-y-2">
                          {conversation.segments.map((seg) => (
                            <div
                              key={seg.id}
                              className="rounded-lg border border-white/8 bg-[#101420] p-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-medium text-[#D4A353]">
                                  {seg.speakerDisplayName || seg.diarizationLabel}
                                  {seg.needsConfirmation ? " (Review needed)" : ""}
                                </span>
                                <div className="flex items-center gap-2.5">
                                  {seg.needsConfirmation &&
                                    seg.speakerId &&
                                    onConfirmSegmentMatch && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void onConfirmSegmentMatch(
                                            conversation.id,
                                            seg.id
                                          )
                                        }
                                        className="text-[11px] font-medium text-emerald-300 hover:underline"
                                      >
                                        Confirm match
                                      </button>
                                    )}
                                  {onMarkSegmentDifferentPerson && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void onMarkSegmentDifferentPerson(
                                          conversation.id,
                                          seg.id
                                        )
                                      }
                                      className="text-[11px] text-[#9CA3B8] hover:text-[#F5EFE2] hover:underline"
                                    >
                                      Different person?
                                    </button>
                                  )}
                                </div>
                              </div>
                              <p className="mt-1 text-[#C9C4B8]">{seg.text}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {memory.revisions && memory.revisions.length > 0 && (
                      <div className="border-t border-white/10 pt-3">
                        <div className="mb-1.5 font-medium text-[#EDE8DC]">
                          Revision History
                        </div>
                        <div className="space-y-2">
                          {memory.revisions.map((rev) => (
                            <div key={rev.version}>
                              <div className="text-[#D4A353] tabular-nums">
                                v{rev.version} · {rev.status} ·{" "}
                                {new Date(rev.timestamp).toLocaleDateString()}
                              </div>
                              <p className="text-[#C9C4B8]">{rev.content}</p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Quiet Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-[#0D101A] px-6 py-3.5">
          {!confirmDelete ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleToggleArchive}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/12 px-3 py-1.5 text-xs text-[#C9C4B8] hover:text-white"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{memory.isArchived ? "Restore" : "Archive"}</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-rose-300/80 hover:bg-rose-950/30 hover:text-rose-200"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete</span>
              </button>
            </div>
          ) : (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-rose-200">
                Delete this memory permanently?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onDelete(memory.id)}
                  className="min-h-[36px] rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[36px] rounded-lg border border-white/12 px-3 py-1.5 text-xs text-[#C9C4B8]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
