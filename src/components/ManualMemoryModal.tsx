import React, { useState } from "react";
import { X } from "lucide-react";
import { ROOM_DEFINITIONS } from "../data/rooms";
import { computeMemoryFingerprint } from "../db/indexedDb";
import {
  IdeaStatus,
  Memory,
  PermanentRoomId,
} from "../types/brainCastle";

interface ManualMemoryModalProps {
  initialRoom: PermanentRoomId;
  onClose: () => void;
  onCreate: (memory: Memory) => Promise<void>;
}

export const ManualMemoryModal: React.FC<ManualMemoryModalProps> = ({
  initialRoom,
  onClose,
  onCreate,
}) => {
  const [room, setRoom] = useState<PermanentRoomId>(initialRoom);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [subject, setSubject] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [ideaStatus, setIdeaStatus] = useState<IdeaStatus>("new");
  const [actualEvent, setActualEvent] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const now = new Date().toISOString();
    const tags = tagsInput
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean);

    const memory: Memory = {
      id: `mem_${crypto.randomUUID()}`,
      title: title.trim(),
      content: content.trim(),
      room,
      category:
        room === "idea_workshop"
          ? "project_idea"
          : room === "knowledge_library"
          ? "concept"
          : room === "experience_archive"
          ? "experience"
          : room === "identity_chamber"
          ? "goal"
          : "note",
      subject: subject.trim() || undefined,
      tags,
      captureDate: now.slice(0, 10),
      confidence: 1.0,
      evidence: "Entered directly by user",
      epistemicStatus: "directly_stated",
      confirmationStatus: "approved",
      actualEvent:
        room === "experience_archive" ? actualEvent.trim() || undefined : undefined,
      ideaStatus: room === "idea_workshop" ? ideaStatus : undefined,
      revisions:
        room === "idea_workshop"
          ? [
              {
                version: 1,
                timestamp: now,
                content: content.trim(),
                status: ideaStatus,
                note: "Created manually",
              },
            ]
          : undefined,
      relatedMemoryIds: [],
      fingerprint: computeMemoryFingerprint(room, title.trim()),
      version: 1,
      createdAt: now,
      updatedAt: now,
    };

    await onCreate(memory);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manual-memory-title"
    >
      <div className="w-full max-w-xl overflow-hidden rounded-t-2xl border border-[#2C334A] bg-[#121520] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <h2
            id="manual-memory-title"
            className="font-display text-2xl font-semibold text-[#F5EFE2]"
          >
            Inscribe New Memory
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new memory dialog"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-white/10 bg-[#1A1E2D] text-[#C9C4B8]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#9CA3B8]">
                Destination Room
              </label>
              <select
                value={room}
                onChange={(e) => setRoom(e.target.value as PermanentRoomId)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#191D2B] px-3 text-sm text-[#F5EFE2]"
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
                Subject
              </label>
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Mathematics, Robotics"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#191D2B] px-3 text-sm text-[#F5EFE2]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9CA3B8]">
              Title
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder="Concise title for this memory"
              className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#191D2B] px-3 text-sm text-[#F5EFE2]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#9CA3B8]">
              Content / Explanation
            </label>
            <textarea
              rows={4}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              required
              placeholder="Write the insight, concept, idea, or lesson clearly..."
              className="mt-1 w-full rounded-lg border border-white/15 bg-[#191D2B] px-3 py-2.5 text-sm text-[#F5EFE2]"
            />
          </div>

          {room === "idea_workshop" && (
            <div>
              <label className="block text-xs font-medium text-[#9CA3B8]">
                Initial Idea Status
              </label>
              <select
                value={ideaStatus}
                onChange={(e) => setIdeaStatus(e.target.value as IdeaStatus)}
                className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#191D2B] px-3 text-sm text-[#F5EFE2]"
              >
                <option value="new">New</option>
                <option value="exploring">Exploring</option>
                <option value="active">Active</option>
                <option value="paused">Paused</option>
                <option value="completed">Completed</option>
                <option value="abandoned">Abandoned</option>
              </select>
            </div>
          )}

          {room === "experience_archive" && (
            <div>
              <label className="block text-xs font-medium text-[#9CA3B8]">
                Recorded Event (optional)
              </label>
              <input
                type="text"
                value={actualEvent}
                onChange={(e) => setActualEvent(e.target.value)}
                placeholder="What objectively happened?"
                className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#191D2B] px-3 text-sm text-[#F5EFE2]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[#9CA3B8]">
              Tags (comma-separated)
            </label>
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="linux, solar, notes"
              className="mt-1 min-h-[42px] w-full rounded-lg border border-white/15 bg-[#191D2B] px-3 text-sm text-[#F5EFE2]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-white/15 px-4 py-2 text-xs font-medium text-[#C9C4B8]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-[#D4A353] px-5 py-2 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
            >
              Save Memory
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
