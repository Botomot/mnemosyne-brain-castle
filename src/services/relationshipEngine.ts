import {
  Memory,
  MemoryRelationship,
  RelationshipType,
} from "../types/brainCastle";

export const RELATIONSHIP_LABELS: Record<RelationshipType, string> = {
  related_to: "Related to",
  supports: "Supports",
  contradicts: "Contradicts",
  updates: "Updates",
  derived_from: "Derived from",
  part_of: "Part of",
  follow_up_to: "Follow-up to",
  discussed_by: "Discussed by",
  mentioned_in: "Mentioned in",
};

export interface ConnectedMemoryNode {
  relationship: MemoryRelationship;
  connectedMemory: Memory;
  direction: "outgoing" | "incoming";
}

export function getConnectedMemories(
  memoryId: string,
  allMemories: Memory[],
  allRelationships: MemoryRelationship[]
): ConnectedMemoryNode[] {
  const byId = new Map(allMemories.map((m) => [m.id, m]));
  const nodes: ConnectedMemoryNode[] = [];

  for (const rel of allRelationships) {
    if (rel.status === "rejected") continue;

    if (rel.sourceMemoryId === memoryId) {
      const target = byId.get(rel.targetMemoryId);
      if (target) {
        nodes.push({
          relationship: rel,
          connectedMemory: target,
          direction: "outgoing",
        });
      }
    } else if (rel.targetMemoryId === memoryId) {
      const source = byId.get(rel.sourceMemoryId);
      if (source) {
        nodes.push({
          relationship: rel,
          connectedMemory: source,
          direction: "incoming",
        });
      }
    }
  }

  return nodes;
}

export function createRelationshipRecord(
  sourceMemoryId: string,
  targetMemoryId: string,
  type: RelationshipType,
  rationale: string,
  status: "suggested" | "accepted" = "accepted"
): MemoryRelationship {
  const now = new Date().toISOString();
  return {
    id: `rel_${crypto.randomUUID()}`,
    sourceMemoryId,
    targetMemoryId,
    type,
    status,
    rationale,
    createdAt: now,
    updatedAt: now,
  };
}
