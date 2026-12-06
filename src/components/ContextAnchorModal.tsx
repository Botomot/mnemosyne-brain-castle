import React from "react";
import { ArrowRight, Compass, FolderKanban, User, X } from "lucide-react";
import { ROOM_BY_ID } from "../data/rooms";
import {
  ContextEntity,
  ConversationRecord,
  Memory,
  RoomId,
} from "../types/brainCastle";

interface ContextAnchorModalProps {
  entity: ContextEntity;
  memories: Memory[];
  conversations: ConversationRecord[];
  onClose: () => void;
  onWalkToRoom: (roomId: RoomId) => void;
  onInspectMemory: (memory: Memory) => void;
  onOpenSpeakerManager?: (speakerId?: string) => void;
}

export const ContextAnchorModal: React.FC<ContextAnchorModalProps> = ({
  entity,
  memories,
  conversations,
  onClose,
  onWalkToRoom,
  onInspectMemory,
  onOpenSpeakerManager,
}) => {
  const linkedMemories = memories.filter(
    (m) => !m.isArchived && entity.relatedMemoryIds.includes(m.id)
  );
  const linkedConversations = conversations.filter((c) =>
    entity.conversationIds.includes(c.id)
  );
  const connectedRooms = Array.from(new Set(linkedMemories.map((m) => m.room)));

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ctx-anchor-title"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-2xl border border-[#2E3650] bg-[#101420] shadow-2xl sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-xs text-[#D4A353]">
              {entity.type === "project" ? (
                <FolderKanban className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <User className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="uppercase tracking-wider">
                {entity.type} Context Anchor
              </span>
            </div>
            <h2
              id="ctx-anchor-title"
              className="mt-1 font-display text-3xl font-semibold text-[#F7F1E3]"
            >
              {entity.name}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#C9C4B8]">
              {entity.summary}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close context anchor"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-white/12 bg-[#161B2B] text-[#C9C4B8] hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {entity.linkedSpeakerId && onOpenSpeakerManager && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSpeakerManager(entity.linkedSpeakerId);
              }}
              className="flex w-full items-center justify-between rounded-xl border border-[#D4A353]/40 bg-[#171C2D] px-4 py-3 text-left text-xs font-medium text-[#F5EFE2] hover:border-[#D4A353]"
            >
              <span>Open Speaker Profile &amp; Voice Dossier</span>
              <ArrowRight className="h-4 w-4 text-[#D4A353]" />
            </button>
          )}

          {connectedRooms.length > 0 && (
            <div>
              <div className="text-xs font-medium text-[#9CA3B8]">
                Connected Castle Wings ({connectedRooms.length})
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {connectedRooms.map((rId) => (
                  <button
                    key={rId}
                    type="button"
                    onClick={() => {
                      onClose();
                      onWalkToRoom(rId);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-white/12 bg-[#161B29] px-3 py-1.5 text-xs font-medium text-[#F5EFE2] hover:border-[#D4A353]"
                  >
                    <Compass
                      className="h-3.5 w-3.5"
                      style={{ color: ROOM_BY_ID[rId].accentHex }}
                    />
                    <span>Walk to {ROOM_BY_ID[rId].name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div>
            <div className="text-xs font-medium text-[#9CA3B8]">
              Stored Memories ({linkedMemories.length})
            </div>
            {linkedMemories.length === 0 ? (
              <p className="mt-1.5 text-xs text-[#7B8399]">
                No archived memories linked yet.
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {linkedMemories.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onInspectMemory(m);
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#151A28] px-3.5 py-2.5 text-left hover:border-[#D4A353]/50"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] text-[#D4A353]">
                        {ROOM_BY_ID[m.room].shortName} · {m.captureDate}
                      </div>
                      <div className="truncate text-sm font-medium text-[#F5EFE2]">
                        {m.title}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#8E95A8]" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {linkedConversations.length > 0 && (
            <div>
              <div className="text-xs font-medium text-[#9CA3B8]">
                Source Conversations ({linkedConversations.length})
              </div>
              <div className="mt-2 space-y-1.5">
                {linkedConversations.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-lg border border-white/8 bg-[#141825] px-3 py-2 text-xs text-[#C9C4B8]"
                  >
                    <div className="font-medium text-[#EDE8DC]">{c.title}</div>
                    <div className="text-[11px] text-[#8E95A8]">
                      {c.capturedAt.slice(0, 10)} · {c.summary}
                    </div>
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
