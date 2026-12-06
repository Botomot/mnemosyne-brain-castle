import {
  Memory,
  MemoryLocation,
  MemoryObjectType,
  PermanentRoomId,
} from "../types/brainCastle";

export interface RoomShelfDefinition {
  id: string;
  label: string;
  capacity: number;
}

export interface RoomAreaDefinition {
  id: string;
  label: string;
  keywords: string[];
  shelves: RoomShelfDefinition[];
}

export const ROOM_AREAS: Record<PermanentRoomId, RoomAreaDefinition[]> = {
  knowledge_library: [
    {
      id: "science_bay",
      label: "Science & Physics Alcove",
      keywords: ["physics", "entropy", "math", "science", "chemistry", "thermodynamics", "biology", "theory"],
      shelves: [
        { id: "upper_oak_shelf", label: "Upper Oak Shelf", capacity: 10 },
        { id: "reading_desk", label: "Oak Reading Desk", capacity: 6 },
      ],
    },
    {
      id: "systems_bay",
      label: "Systems & Engineering Tier",
      keywords: ["linux", "sqlite", "database", "embedded", "hardware", "electronics", "python", "android", "code", "network", "mqtt"],
      shelves: [
        { id: "walnut_folio_rack", label: "Walnut Folio Rack", capacity: 10 },
        { id: "study_lectern", label: "Brass Study Lectern", capacity: 6 },
      ],
    },
    {
      id: "reference_gallery",
      label: "Reference & Manuals Gallery",
      keywords: [],
      shelves: [
        { id: "east_archive_shelf", label: "East Archive Shelf", capacity: 12 },
        { id: "gallery_table", label: "Long Gallery Table", capacity: 8 },
      ],
    },
  ],
  idea_workshop: [
    {
      id: "drafting_north",
      label: "Northern Drafting Bench",
      keywords: ["app", "software", "architecture", "design", "plan", "system", "android", "cloud", "ui"],
      shelves: [
        { id: "blueprint_rack", label: "Blueprint Folio Rack", capacity: 10 },
        { id: "brass_tabletop", label: "Brass Drafting Tabletop", capacity: 6 },
      ],
    },
    {
      id: "prototype_south",
      label: "Prototype & Gear Forge",
      keywords: ["sensor", "iot", "hardware", "solar", "battery", "robot", "greenhouse", "raspberry", "circuit"],
      shelves: [
        { id: "copper_pedestal", label: "Copper Prototype Bench", capacity: 10 },
        { id: "testing_stand", label: "Gear Testing Stand", capacity: 6 },
      ],
    },
  ],
  experience_archive: [
    {
      id: "chronicle_alcove",
      label: "Chronicle Journals Alcove",
      keywords: ["debug", "hardware", "project", "lesson", "mistake", "build", "work", "data"],
      shelves: [
        { id: "leather_cabinet", label: "Leather Journal Cabinet", capacity: 10 },
        { id: "lectern_display", label: "Chronicle Lectern", capacity: 6 },
      ],
    },
    {
      id: "reflection_gallery",
      label: "Memory Frames & Reflections",
      keywords: [],
      shelves: [
        { id: "frame_ledge", label: "Stone Frame Ledge", capacity: 10 },
        { id: "cloister_pedestal", label: "Cloister Pedestal", capacity: 8 },
      ],
    },
  ],
  identity_chamber: [
    {
      id: "hearth_mantel",
      label: "Hearth & Principles Mantel",
      keywords: ["privacy", "local", "ownership", "value", "principle", "habit", "mindset"],
      shelves: [
        { id: "sealed_case", label: "Sealed Glass Case", capacity: 8 },
        { id: "hearth_ledge", label: "Carved Hearth Ledge", capacity: 6 },
      ],
    },
    {
      id: "compass_alcove",
      label: "Goals & Compass Alcove",
      keywords: ["goal", "study", "focus", "year", "learning", "career", "health"],
      shelves: [
        { id: "oak_pedestal", label: "Keep Oak Pedestal", capacity: 8 },
        { id: "velvet_tray", label: "Navigator Velvet Tray", capacity: 6 },
      ],
    },
  ],
  unsorted_hall: [
    {
      id: "gatehouse_desk",
      label: "Gatehouse Review Desk",
      keywords: [],
      shelves: [
        { id: "unsealed_tray", label: "Unsealed Folio Tray", capacity: 12 },
        { id: "review_table", label: "Gatehouse Sorting Table", capacity: 10 },
      ],
    },
    {
      id: "quarantine_crates",
      label: "Duplicate & Verify Crates",
      keywords: ["duplicate", "uncertain", "check", "verify", "conflict"],
      shelves: [
        { id: "crate_alpha", label: "Timber Crate Alpha", capacity: 10 },
        { id: "crate_beta", label: "Timber Crate Beta", capacity: 10 },
      ],
    },
  ],
};

export const OBJECT_TYPE_LABELS: Record<MemoryObjectType, string> = {
  book: "Bound Book",
  manual: "Technical Manual",
  blueprint: "Blueprint Scroll",
  prototype: "Glowing Prototype",
  journal: "Chronicle Journal",
  framed_memory: "Framed Memory",
  artifact: "Sealed Artifact",
  review_folio: "Unsealed Folio",
};

export function inferMemoryObjectType(
  memory: Pick<Memory, "room" | "category" | "ideaStatus" | "actualEvent" | "tags">
): MemoryObjectType {
  const cat = (memory.category || "").toLowerCase();
  const tags = memory.tags.join(" ").toLowerCase();

  switch (memory.room) {
    case "knowledge_library":
      if (
        cat.includes("technical") ||
        cat.includes("manual") ||
        cat.includes("guide") ||
        tags.includes("linux") ||
        tags.includes("sqlite") ||
        tags.includes("hardware")
      ) {
        return "manual";
      }
      return "book";

    case "idea_workshop":
      if (
        memory.ideaStatus === "active" ||
        memory.ideaStatus === "completed" ||
        cat.includes("prototype") ||
        tags.includes("iot") ||
        tags.includes("hardware")
      ) {
        return "prototype";
      }
      return "blueprint";

    case "experience_archive":
      if (memory.actualEvent || cat.includes("event")) {
        return "framed_memory";
      }
      return "journal";

    case "identity_chamber":
      if (cat.includes("goal") || cat.includes("principle")) {
        return "artifact";
      }
      return "framed_memory";

    case "unsorted_hall":
    default:
      return "review_folio";
  }
}

function chooseBestArea(memory: Memory): RoomAreaDefinition {
  const areas = ROOM_AREAS[memory.room] ?? ROOM_AREAS.unsorted_hall;
  const tags = Array.isArray(memory.tags) ? memory.tags : [];
  const haystack = `${memory.title} ${memory.subject ?? ""} ${memory.project ?? ""} ${memory.category} ${tags.join(" ")}`.toLowerCase();

  if (memory.possibleDuplicateOfId && memory.room === "unsorted_hall") {
    return areas[1] ?? areas[0];
  }

  let bestArea = areas[areas.length - 1];
  let bestScore = -1;

  for (const area of areas) {
    let score = 0;
    for (const kw of area.keywords) {
      if (haystack.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestArea = area;
    }
  }

  return bestArea;
}

export function assignSpatialLocation(
  memory: Memory,
  existingMemories: Memory[],
  forceRecluster = false
): MemoryLocation {
  // Preserve manual placement unless forced or room changed
  if (
    !forceRecluster &&
    memory.location &&
    memory.location.roomId === memory.room &&
    memory.location.areaId &&
    memory.location.shelfId &&
    (memory.location.customMoved || memory.location.placementIndex >= 0)
  ) {
    return {
      ...memory.location,
      objectType:
        memory.location.objectType || inferMemoryObjectType(memory),
    };
  }

  const othersInRoom = existingMemories.filter(
    (m) => m.id !== memory.id && m.room === memory.room && !m.isArchived
  );

  // Cluster near sibling memory sharing project, subject, or primary tag
  let chosenArea = chooseBestArea(memory);
  let preferredShelf = chosenArea.shelves[0];

  const memTags = Array.isArray(memory.tags) ? memory.tags : [];
  const sibling = othersInRoom.find((other) => {
    if (!other.location) return false;
    if (memory.project && other.project && memory.project.toLowerCase() === other.project.toLowerCase()) {
      return true;
    }
    if (memory.subject && other.subject && memory.subject.toLowerCase() === other.subject.toLowerCase()) {
      return true;
    }
    const otherTags = Array.isArray(other.tags) ? other.tags : [];
    return memTags.some((t) => otherTags.includes(t));
  });

  if (sibling?.location) {
    const matchedArea = (ROOM_AREAS[memory.room] ?? ROOM_AREAS.unsorted_hall).find(
      (a) => a.id === sibling.location!.areaId
    );
    if (matchedArea) {
      chosenArea = matchedArea;
      const matchedShelf = matchedArea.shelves.find(
        (s) => s.id === sibling.location!.shelfId
      );
      if (matchedShelf) {
        preferredShelf = matchedShelf;
      }
    }
  }

  // Pick shelf with available capacity
  let selectedShelf = preferredShelf;
  const usedInPreferred = othersInRoom.filter(
    (m) =>
      m.location?.areaId === chosenArea.id &&
      m.location?.shelfId === preferredShelf.id
  );
  if (usedInPreferred.length >= preferredShelf.capacity) {
    const alternate = chosenArea.shelves.find((s) => {
      const count = othersInRoom.filter(
        (m) => m.location?.areaId === chosenArea.id && m.location?.shelfId === s.id
      ).length;
      return count < s.capacity;
    });
    if (alternate) {
      selectedShelf = alternate;
    }
  }

  // Lowest free slot index on this shelf
  const occupiedIndices = new Set(
    othersInRoom
      .filter(
        (m) =>
          m.location?.areaId === chosenArea.id &&
          m.location?.shelfId === selectedShelf.id
      )
      .map((m) => m.location?.placementIndex ?? 0)
  );

  let placementIndex = 0;
  while (occupiedIndices.has(placementIndex)) {
    placementIndex += 1;
  }

  return {
    roomId: memory.room,
    areaId: chosenArea.id,
    areaLabel: chosenArea.label,
    shelfId: selectedShelf.id,
    shelfLabel: selectedShelf.label,
    objectType: inferMemoryObjectType(memory),
    placementIndex,
    customMoved: false,
    drawerId: memory.location?.drawerId,
    drawerLabel: memory.location?.drawerLabel,
    sectionIndex: Math.floor(placementIndex / 12),
    originalLocation: memory.location?.originalLocation,
  };
}

export function clusterAllMemoriesSpatially(
  memories: Memory[],
  forceRecluster = false
): Memory[] {
  const result: Memory[] = [];
  for (const mem of memories) {
    const location = assignSpatialLocation(mem, result, forceRecluster);
    result.push({
      ...mem,
      location,
    });
  }
  return result;
}
