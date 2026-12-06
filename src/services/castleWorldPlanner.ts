import {
  AudioSession,
  CastleZoneId,
  ContextEntity,
  Memory,
  MemoryLocation,
  MemoryRelationship,
  PermanentRoomId,
  ProcessingJob,
  RoomId,
} from "../types/brainCastle";
import { ROOM_AREAS } from "./spatialPlacement";

export interface DrawerDefinition {
  id: string;
  roomId: RoomId;
  label: string;
  subtitle: string;
  legacyAreaId: string;
  legacyShelfId: string;
  /** Local offset inside the wing's base frame */
  localPosition: [number, number, number];
  /** Local yaw rotation */
  localYaw: number;
  keywords: string[];
}

export interface DoorSpec {
  id: string;
  roomId: RoomId;
  label: string;
  /** World position of the door frame center on floor */
  position: [number, number, number];
  /** Angle around Y axis so door plane aligns across doorway */
  yaw: number;
  width: number;
  height: number;
}

export interface StairSpec {
  id: string;
  label: string;
  fromRoom: CastleZoneId;
  toRoom: CastleZoneId;
  /** Start at higher/entry end, end at lower/upper end */
  start: [number, number, number];
  end: [number, number, number];
  width: number;
  steps: number;
}

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  /** Optional: if set, collision only applies when doorId is NOT open */
  doorId?: string;
}

export type WorldCollider =
  | {
      kind: "obb";
      id: string;
      cx: number;
      cz: number;
      halfW: number;
      halfD: number;
      yaw: number;
      minY: number;
      maxY: number;
      doorId?: string;
      /** If true, collider is active ONLY when doorId IS open (swung door leaf) */
      onlyWhenDoorOpen?: boolean;
      category: "wall" | "door" | "furniture" | "pillar" | "railing";
    }
  | {
      kind: "cylinder";
      id: string;
      cx: number;
      cz: number;
      radius: number;
      minY: number;
      maxY: number;
      category: "pillar" | "furniture" | "railing";
    };

export interface LibraryDisciplineMetrics {
  physics: number;
  chemistry: number;
  mathematics: number;
  biology: number;
  technology: number;
  systems: number;
}

export interface CastleKnowledgeMetrics {
  library: LibraryDisciplineMetrics;
  workshop: {
    activeProjects: number;
    exploringDesigns: number;
    experiments: number;
    abandonedOrPaused: number;
  };
  archive: {
    events: number;
    decisions: number;
    lessons: number;
    conversations: number;
  };
  identity: {
    confirmedCount: number;
    pendingUnestablishedCount: number;
    confirmedGoals: number;
    confirmedPreferences: number;
    confirmedInterests: number;
    confirmedContext: number;
  };
  unsorted: {
    unknown: number;
    contradictions: number;
    pendingReview: number;
  };
  vault: {
    pendingAudio: number;
    queuedJobs: number;
    failedJobs: number;
    retainedRecords: number;
  };
}

export type WingArchShape =
  | "cathedral_cross"
  | "foundry_octagon"
  | "gallery_nave"
  | "rotunda"
  | "labyrinth"
  | "vault_dome";

export interface WalkableDeckSpec {
  id: string;
  roomId: RoomId;
  /** Local wing X/Z bounds */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  groundY: number;
  floor: number;
  /** Minimum currentGroundY required to step/remain on this deck so players walk beneath bridges on ground floor */
  minCurrentGroundY: number;
}

export interface SpiralStairSpec {
  id: string;
  label: string;
  roomId: RoomId;
  /** World center of the spiral column base [x, groundY, z] */
  center: [number, number, number];
  /** Wing portalYaw orientation so angle=0 faces entrance (+Z local) */
  baseYaw: number;
  innerRadius: number;
  outerRadius: number;
  startAngle: number;
  endAngle: number;
  startY: number;
  endY: number;
  steps: number;
}

export interface WingGeometrySpec {
  id: RoomId;
  name: string;
  shortName: string;
  shape: WingArchShape;
  radius?: number;
  center: [number, number, number];
  width: number;
  depth: number;
  height: number;
  /** Facing angle toward Courtyard */
  portalYaw: number;
  corridorStart: [number, number, number];
  corridorEnd: [number, number, number];
  door: DoorSpec;
  floorLevel: number;
  expansionSections: number;
  hasMezzanine: boolean;
  upperDecks: WalkableDeckSpec[];
  outwardDir: [number, number];
}

export interface CrossWingLinkSpec {
  id: string;
  relationshipId: string;
  sourceMemoryId: string;
  targetMemoryId: string;
  fromRoom: RoomId;
  toRoom: RoomId;
  fromPos: [number, number, number];
  toPos: [number, number, number];
  isConfirmed: boolean;
  type: MemoryRelationship["type"];
  rationale: string;
}

export interface ContextAnchorSpec {
  id: string;
  entity: ContextEntity;
  roomId: PermanentRoomId;
  worldPosition: [number, number, number];
  connectedRooms: PermanentRoomId[];
}

export interface CastleWorldPlan {
  courtyardCenter: [number, number, number];
  courtyardRadius: number;
  wings: Record<RoomId, WingGeometrySpec>;
  stairs: StairSpec[];
  spiralStairs: SpiralStairSpec[];
  drawers: DrawerDefinition[];
  colliders: ColliderBox[];
  worldColliders: WorldCollider[];
  knowledgeMetrics: CastleKnowledgeMetrics;
  memoryPositions: Map<string, [number, number, number]>;
  memoryDrawerMap: Map<string, string>;
  crossWingLinks: CrossWingLinkSpec[];
  contextAnchors: ContextAnchorSpec[];
  roomExpansions: Record<RoomId, number>;
}

export const SECTION_CAPACITY = 12;

export const WING_CENTERS: Record<CastleZoneId, [number, number, number]> = {
  courtyard: [0, 0, 0],
  knowledge_library: [-24, 0, -15],
  idea_workshop: [0, 0, -30],
  experience_archive: [24, 0, -15],
  identity_chamber: [26, 0.3, 13],
  unsorted_hall: [0, 0, 28],
  temporary_storage: [-22, -4.2, 15],
};

export const ROOM_DRAWER_DEFINITIONS: DrawerDefinition[] = [
  // Knowledge Library: The Cathedral of Knowledge (Subject-specific bays around Nave & Apse)
  {
    id: "lib_physics",
    roomId: "knowledge_library",
    label: "Physics",
    subtitle: "Mechanics, optics, thermodynamics & electromagnetism",
    legacyAreaId: "science_bay",
    legacyShelfId: "upper_oak_shelf",
    localPosition: [-5.5, 0, -5.0],
    localYaw: 0,
    keywords: ["physics", "entropy", "thermodynamics", "quantum", "mechanics", "gravity", "optics", "electromagnet", "energy"],
  },
  {
    id: "lib_chemistry",
    roomId: "knowledge_library",
    label: "Chemistry",
    subtitle: "Molecular structures, reactions, elements & bonds",
    legacyAreaId: "science_bay",
    legacyShelfId: "reading_desk",
    localPosition: [-2.1, 0, -5.8],
    localYaw: 0,
    keywords: ["chemistry", "chemical", "molecule", "molecular", "atom", "periodic", "reaction", "compound", "battery", "electrolyte"],
  },
  {
    id: "lib_math",
    roomId: "knowledge_library",
    label: "Mathematics",
    subtitle: "Geometric solids, proofs, calculus & probability",
    legacyAreaId: "reference_gallery",
    legacyShelfId: "east_archive_shelf",
    localPosition: [2.1, 0, -5.8],
    localYaw: 0,
    keywords: ["math", "mathematics", "geometry", "equation", "calculus", "algebra", "matrix", "vector", "probability", "theorem"],
  },
  {
    id: "lib_biology",
    roomId: "knowledge_library",
    label: "Biology",
    subtitle: "Botanical specimens, anatomy, cells & ecosystems",
    legacyAreaId: "reference_gallery",
    legacyShelfId: "gallery_table",
    localPosition: [5.5, 0, -5.0],
    localYaw: 0,
    keywords: ["biology", "botany", "botanical", "anatomy", "anatomical", "cell", "dna", "genetics", "organism", "specimen", "neuroscience", "ecology"],
  },
  {
    id: "lib_technology",
    roomId: "knowledge_library",
    label: "Technology",
    subtitle: "Circuits, software, AI models, web & Android systems",
    legacyAreaId: "systems_bay",
    legacyShelfId: "study_lectern",
    localPosition: [-6.1, 0, 1.8],
    localYaw: Math.PI / 2,
    keywords: ["software", "code", "android", "python", "ai", "model", "llm", "whisper", "circuit", "technology", "mechanical", "app", "cloud"],
  },
  {
    id: "lib_systems",
    roomId: "knowledge_library",
    label: "Systems",
    subtitle: "Linux, databases, embedded hardware & architecture",
    legacyAreaId: "systems_bay",
    legacyShelfId: "walnut_folio_rack",
    localPosition: [6.1, 0, 1.8],
    localYaw: -Math.PI / 2,
    keywords: ["linux", "sqlite", "database", "embedded", "hardware", "electronics", "mqtt", "kernel", "network", "system"],
  },

  // Idea Workshop: The Mechanical Foundry (Asymmetric workbenches around Central Machine)
  {
    id: "shop_projects",
    roomId: "idea_workshop",
    label: "Projects",
    subtitle: "Active initiatives, milestones & prototypes",
    legacyAreaId: "drafting_north",
    legacyShelfId: "blueprint_rack",
    localPosition: [-5.3, 0, 0.2],
    localYaw: Math.PI * 0.45,
    keywords: ["project", "castle", "roadmap", "build", "launcher", "milestone", "mvp"],
  },
  {
    id: "shop_experiments",
    roomId: "idea_workshop",
    label: "Experiments",
    subtitle: "Bench trials, sensor tests & hypotheses",
    legacyAreaId: "prototype_south",
    legacyShelfId: "copper_pedestal",
    localPosition: [5.3, 0, 0.2],
    localYaw: -Math.PI * 0.45,
    keywords: ["experiment", "test", "trial", "iot", "sensor", "solar", "benchmark", "prototype"],
  },
  {
    id: "shop_designs",
    roomId: "idea_workshop",
    label: "Designs",
    subtitle: "Blueprints, schemas, interfaces & mechanisms",
    legacyAreaId: "drafting_north",
    legacyShelfId: "brass_tabletop",
    localPosition: [3.5, 0, -5.1],
    localYaw: -Math.PI * 0.18,
    keywords: ["design", "architecture", "ui", "ux", "layout", "schema", "diagram", "blueprint"],
  },
  {
    id: "shop_abandoned",
    roomId: "idea_workshop",
    label: "Abandoned Ideas",
    subtitle: "Paused or retired concepts preserved for reference",
    legacyAreaId: "prototype_south",
    legacyShelfId: "testing_stand",
    localPosition: [-4.4, 0, 4.1],
    localYaw: Math.PI * 0.72,
    keywords: ["abandoned", "paused", "retired", "shelved", "later", "old"],
  },

  // Experience Archive: The Hall of Ages (Progressive chronological era bays along twin colonnades)
  {
    id: "arch_events",
    roomId: "experience_archive",
    label: "Events",
    subtitle: "Observed moments, meetings & milestones",
    legacyAreaId: "reflection_gallery",
    legacyShelfId: "frame_ledge",
    localPosition: [-4.1, 0, 3.8],
    localYaw: Math.PI * 0.5,
    keywords: ["event", "meeting", "happened", "visited", "session", "incident", "day"],
  },
  {
    id: "arch_conversations",
    roomId: "experience_archive",
    label: "Conversations",
    subtitle: "Multi-speaker discussions & spoken context",
    legacyAreaId: "reflection_gallery",
    legacyShelfId: "cloister_pedestal",
    localPosition: [4.1, 0, 3.8],
    localYaw: -Math.PI * 0.5,
    keywords: ["conversation", "discussed", "talked", "said", "explained", "speaker"],
  },
  {
    id: "arch_decisions",
    roomId: "experience_archive",
    label: "Decisions",
    subtitle: "Chosen paths, trade-offs & updates over time",
    legacyAreaId: "chronicle_alcove",
    legacyShelfId: "leather_cabinet",
    localPosition: [-4.1, 0, -3.2],
    localYaw: Math.PI * 0.5,
    keywords: ["decision", "decided", "chose", "choose", "switch", "committed", "plan"],
  },
  {
    id: "arch_lessons",
    roomId: "experience_archive",
    label: "Lessons",
    subtitle: "Debugging discoveries & practical takeaways",
    legacyAreaId: "chronicle_alcove",
    legacyShelfId: "lectern_display",
    localPosition: [4.1, 0, -3.2],
    localYaw: -Math.PI * 0.5,
    keywords: ["lesson", "mistake", "learned", "debug", "fix", "avoid", "insight"],
  },

  // Identity Chamber: The Celestial Observatory (Radial arc around Central Orrery)
  {
    id: "id_goals",
    roomId: "identity_chamber",
    label: "Goals",
    subtitle: "Long-term aims, study targets & milestones",
    legacyAreaId: "compass_alcove",
    legacyShelfId: "oak_pedestal",
    localPosition: [-4.1, 0, -3.1],
    localYaw: Math.atan2(4.1, 3.1),
    keywords: ["goal", "target", "aim", "year", "career", "study", "achieve"],
  },
  {
    id: "id_preferences",
    roomId: "identity_chamber",
    label: "Preferences",
    subtitle: "Workflow choices, aesthetics & habits",
    legacyAreaId: "hearth_mantel",
    legacyShelfId: "hearth_ledge",
    localPosition: [-1.8, 0, -4.8],
    localYaw: Math.atan2(1.8, 4.8),
    keywords: ["prefer", "preference", "favorite", "workflow", "habit", "minimal", "offline"],
  },
  {
    id: "id_interests",
    roomId: "identity_chamber",
    label: "Confirmed Interests",
    subtitle: "Verified curiosities & enduring topics",
    legacyAreaId: "compass_alcove",
    legacyShelfId: "velvet_tray",
    localPosition: [1.8, 0, -4.8],
    localYaw: Math.atan2(-1.8, 4.8),
    keywords: ["interest", "curious", "research", "explore", "robotics", "astronomy"],
  },
  {
    id: "id_personal_context",
    roomId: "identity_chamber",
    label: "Personal Context",
    subtitle: "Core values, principles & local ownership ethos",
    legacyAreaId: "hearth_mantel",
    legacyShelfId: "sealed_case",
    localPosition: [4.1, 0, -3.1],
    localYaw: Math.atan2(-4.1, 3.1),
    keywords: ["privacy", "local", "ownership", "principle", "value", "personal", "identity"],
  },

  // Unsorted Hall: The Labyrinth of Questions (Separated Uncertain, Conflicting & Pending zones)
  {
    id: "uns_unknown",
    roomId: "unsorted_hall",
    label: "Unknown Context",
    subtitle: "Fragments needing clearer background or project link",
    legacyAreaId: "gatehouse_desk",
    legacyShelfId: "unsealed_tray",
    localPosition: [-5.0, 0, -3.8],
    localYaw: Math.PI * 0.22,
    keywords: ["unknown", "uncertain", "ambiguous", "fragment", "context"],
  },
  {
    id: "uns_contradictions",
    roomId: "unsorted_hall",
    label: "Contradictions",
    subtitle: "Conflicting statements or duplicate claims to reconcile",
    legacyAreaId: "quarantine_crates",
    legacyShelfId: "crate_alpha",
    localPosition: [0, 0, -4.6],
    localYaw: 0,
    keywords: ["contradict", "conflict", "duplicate", "superseded", "mismatch"],
  },
  {
    id: "uns_pending",
    roomId: "unsorted_hall",
    label: "Pending Review",
    subtitle: "Unconfirmed memories awaiting your verdict",
    legacyAreaId: "gatehouse_desk",
    legacyShelfId: "review_table",
    localPosition: [5.0, 0, -3.8],
    localYaw: -Math.PI * 0.22,
    keywords: ["pending", "review", "verify", "check"],
  },

  // Temporary Storage Vault: The Deep Archive (Recessed radial alcove bays around Great Acoustic Condenser)
  {
    id: "temp_pending_audio",
    roomId: "temporary_storage",
    label: "Pending Audio",
    subtitle: "Recorded local audio chunks waiting before extraction",
    legacyAreaId: "vault_audio",
    legacyShelfId: "canister_rack_a",
    localPosition: [-3.9, 0, -2.9],
    localYaw: Math.atan2(3.9, 2.9),
    keywords: [],
  },
  {
    id: "temp_transcription_queue",
    roomId: "temporary_storage",
    label: "Transcription Queue",
    subtitle: "Queued local speech & optional cloud refinement jobs",
    legacyAreaId: "vault_queue",
    legacyShelfId: "condenser_desk",
    localPosition: [-1.7, 0, -4.5],
    localYaw: Math.atan2(1.7, 4.5),
    keywords: [],
  },
  {
    id: "temp_failed_jobs",
    roomId: "temporary_storage",
    label: "Failed Jobs",
    subtitle: "Interrupted jobs preserving source audio safely for retry",
    legacyAreaId: "vault_failed",
    legacyShelfId: "recovery_locker",
    localPosition: [1.7, 0, -4.5],
    localYaw: Math.atan2(-1.7, 4.5),
    keywords: [],
  },
  {
    id: "temp_records",
    roomId: "temporary_storage",
    label: "Temporary Records",
    subtitle: "Retained session logs & audio metadata in transit",
    legacyAreaId: "vault_records",
    legacyShelfId: "transit_ledger",
    localPosition: [3.9, 0, -2.9],
    localYaw: Math.atan2(-3.9, 2.9),
    keywords: [],
  },
];

export function getDrawersForRoom(roomId: RoomId): DrawerDefinition[] {
  return ROOM_DRAWER_DEFINITIONS.filter((d) => d.roomId === roomId);
}

export function resolveMemoryDrawer(memory: Memory): DrawerDefinition {
  const roomDrawers = getDrawersForRoom(memory.room);
  if (memory.location?.drawerId) {
    const exact = roomDrawers.find((d) => d.id === memory.location!.drawerId);
    if (exact) return exact;
  }

  // Room-specific structural classification matching real Memory metadata
  if (memory.room === "idea_workshop") {
    if (memory.ideaStatus === "abandoned" || memory.ideaStatus === "paused") {
      return roomDrawers.find((d) => d.id === "shop_abandoned")!;
    }
    if (memory.project || memory.ideaStatus === "active") {
      return roomDrawers.find((d) => d.id === "shop_projects")!;
    }
  }
  if (memory.room === "experience_archive") {
    if (memory.actualEvent) {
      return roomDrawers.find((d) => d.id === "arch_events")!;
    }
    if (memory.decisionHistory && memory.decisionHistory.length > 0) {
      return roomDrawers.find((d) => d.id === "arch_decisions")!;
    }
    if (memory.conversationId) {
      return roomDrawers.find((d) => d.id === "arch_conversations")!;
    }
  }
  if (memory.room === "unsorted_hall") {
    if (
      memory.possibleDuplicateOfId ||
      memory.supersedesMemoryId ||
      memory.decisionHistory?.some((h) => h.status === "contradicted")
    ) {
      return roomDrawers.find((d) => d.id === "uns_contradictions")!;
    }
    if (memory.confirmationStatus === "pending") {
      return roomDrawers.find((d) => d.id === "uns_pending")!;
    }
    return roomDrawers.find((d) => d.id === "uns_unknown")!;
  }

  const hay = `${memory.title} ${memory.subject ?? ""} ${memory.project ?? ""} ${memory.category} ${memory.tags.join(" ")}`.toLowerCase();
  let best = roomDrawers[0];
  let bestScore = -1;
  for (const d of roomDrawers) {
    let score = 0;
    for (const kw of d.keywords) {
      if (hay.includes(kw)) score += 2;
    }
    if (
      memory.location?.areaId === d.legacyAreaId &&
      memory.location?.shelfId === d.legacyShelfId
    ) {
      score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best ?? roomDrawers[roomDrawers.length - 1];
}

export function getMemoriesInDrawer(
  drawerId: string,
  memories: Memory[]
): Memory[] {
  return memories.filter((m) => {
    if (m.isArchived) return false;
    return resolveMemoryDrawer(m).id === drawerId;
  });
}

export function getVaultItemsInDrawer(
  drawerId: string,
  sessions: AudioSession[],
  jobs: ProcessingJob[]
): Array<{ session: AudioSession; job?: ProcessingJob }> {
  const activeSessions = sessions.filter((s) => s.status !== "deleted");
  return activeSessions
    .map((session) => ({
      session,
      job: jobs.find((j) => j.sessionId === session.id),
    }))
    .filter(({ session, job }) => {
      if (drawerId === "temp_failed_jobs") {
        return job?.status === "failed" || session.status === "failed";
      }
      if (drawerId === "temp_pending_audio") {
        return (
          session.chunkIds.length > 0 &&
          (!job || job.status === "pending")
        );
      }
      if (drawerId === "temp_transcription_queue") {
        return Boolean(
          job &&
            (job.status === "pending" ||
              job.status === "transcribing" ||
              job.status === "extracting" ||
              job.status === "saving" ||
              job.status === "verifying" ||
              job.pendingCloudEscalation)
        );
      }
      // temp_records
      return (
        job?.status === "completed" ||
        (session.chunkIds.length === 0 && !job)
      );
    });
}

export function computeRoomExpansionTiers(options: {
  memories: Memory[];
  sessions: AudioSession[];
  jobs: ProcessingJob[];
}): Record<RoomId, number> {
  const counts: Record<RoomId, number> = {
    knowledge_library: 0,
    idea_workshop: 0,
    experience_archive: 0,
    identity_chamber: 0,
    unsorted_hall: 0,
    temporary_storage: 0,
  };

  for (const m of options.memories) {
    if (!m.isArchived) {
      counts[m.room] = (counts[m.room] || 0) + 1;
    }
  }
  counts.temporary_storage = options.sessions.filter(
    (s) => s.status !== "deleted"
  ).length + options.jobs.filter((j) => j.status !== "completed").length;

  return {
    knowledge_library: Math.min(4, Math.max(1, Math.ceil(counts.knowledge_library / SECTION_CAPACITY) || 1)),
    idea_workshop: Math.min(4, Math.max(1, Math.ceil(counts.idea_workshop / SECTION_CAPACITY) || 1)),
    experience_archive: Math.min(4, Math.max(1, Math.ceil(counts.experience_archive / SECTION_CAPACITY) || 1)),
    identity_chamber: Math.min(3, Math.max(1, Math.ceil(counts.identity_chamber / SECTION_CAPACITY) || 1)),
    unsorted_hall: Math.min(3, Math.max(1, Math.ceil(counts.unsorted_hall / SECTION_CAPACITY) || 1)),
    temporary_storage: Math.min(3, Math.max(1, Math.ceil(counts.temporary_storage / SECTION_CAPACITY) || 1)),
  };
}

function makeDoorSpec(
  roomId: RoomId,
  label: string,
  wingCenter: [number, number, number],
  frontDist: number,
  portalYaw: number
): DoorSpec {
  // Door sits cleanly on the wing's front entrance opening facing Courtyard
  const forwardX = Math.sin(portalYaw);
  const forwardZ = Math.cos(portalYaw);
  return {
    id: `door_${roomId}`,
    roomId,
    label,
    position: [
      wingCenter[0] + forwardX * frontDist,
      wingCenter[1],
      wingCenter[2] + forwardZ * frontDist,
    ],
    yaw: portalYaw,
    width: 2.8,
    height: 3.4,
  };
}

function rotateLocalToWorld(
  center: [number, number, number],
  yaw: number,
  lx: number,
  ly: number,
  lz: number
): [number, number, number] {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return [
    center[0] + lx * cos + lz * sin,
    center[1] + ly,
    center[2] - lx * sin + lz * cos,
  ];
}

function distPointToSeg2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  return Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
}

export function buildCastleWorldPlan(options: {
  memories: Memory[];
  relationships: MemoryRelationship[];
  contextEntities: ContextEntity[];
  sessions: AudioSession[];
  jobs: ProcessingJob[];
}): CastleWorldPlan {
  const roomExpansions = computeRoomExpansionTiers({
    memories: options.memories,
    sessions: options.sessions,
    jobs: options.jobs,
  });

  const courtyardCenter: [number, number, number] = [0, 0, 0];
  const courtyardRadius = 12.6;

  // Base wing descriptors (portalYaw rotates local +Z toward courtyard)
  const wingConfigs: Array<{
    id: RoomId;
    name: string;
    shortName: string;
    shape: WingArchShape;
    radius?: number;
    baseFrontDist: number;
    width: number;
    depth: number;
    height: number;
    portalYaw: number;
    floorLevel: number;
    corridorStart: [number, number, number];
  }> = [
    {
      id: "knowledge_library",
      name: "Knowledge Library",
      shortName: "Library",
      shape: "cathedral_cross",
      baseFrontDist: 7.8,
      width: 16.0,
      depth: 15.6 + (roomExpansions.knowledge_library - 1) * 4.0,
      height: 11.4,
      portalYaw: Math.atan2(24, 15),
      floorLevel: 0,
      corridorStart: [-9.2, 0, -5.8],
    },
    {
      id: "idea_workshop",
      name: "Idea Workshop",
      shortName: "Workshop",
      shape: "foundry_octagon",
      radius: 8.6 + (roomExpansions.idea_workshop - 1) * 1.4,
      baseFrontDist: 8.6,
      width: 17.2 + (roomExpansions.idea_workshop - 1) * 2.8,
      depth: 17.2 + (roomExpansions.idea_workshop - 1) * 2.8,
      height: 8.2,
      portalYaw: 0,
      floorLevel: 0,
      corridorStart: [0, 0, -11.5],
    },
    {
      id: "experience_archive",
      name: "Experience Archive",
      shortName: "Archive",
      shape: "gallery_nave",
      baseFrontDist: 11.0,
      width: 11.4,
      depth: 22.0 + (roomExpansions.experience_archive - 1) * 4.0,
      height: 9.0,
      portalYaw: Math.atan2(-24, 15),
      floorLevel: 0,
      corridorStart: [9.2, 0, -5.8],
    },
    {
      id: "identity_chamber",
      name: "Identity Chamber",
      shortName: "Sanctuary",
      shape: "rotunda",
      radius: 7.4 + (roomExpansions.identity_chamber - 1) * 1.1,
      baseFrontDist: 7.4,
      width: 14.8 + (roomExpansions.identity_chamber - 1) * 2.2,
      depth: 14.8 + (roomExpansions.identity_chamber - 1) * 2.2,
      height: 9.8,
      portalYaw: Math.atan2(-26, -13),
      floorLevel: 0,
      corridorStart: [10.4, 0, 5.2],
    },
    {
      id: "unsorted_hall",
      name: "Unsorted Hall",
      shortName: "Unsorted",
      shape: "labyrinth",
      baseFrontDist: 7.2,
      width: 14.8,
      depth: 14.4 + (roomExpansions.unsorted_hall - 1) * 3.6,
      height: 6.8,
      portalYaw: Math.PI,
      floorLevel: 0,
      corridorStart: [0, 0, 11.5],
    },
    {
      id: "temporary_storage",
      name: "Temporary Vault",
      shortName: "Temp Vault",
      shape: "vault_dome",
      radius: 7.0 + (roomExpansions.temporary_storage - 1) * 1.1,
      baseFrontDist: 7.0,
      width: 14.0 + (roomExpansions.temporary_storage - 1) * 2.2,
      depth: 14.0 + (roomExpansions.temporary_storage - 1) * 2.2,
      height: 6.0,
      portalYaw: Math.atan2(22, -15),
      floorLevel: -1,
      corridorStart: [-15.2, -4.2, 10.6],
    },
  ];

  const wings = {} as Record<RoomId, WingGeometrySpec>;
  const colliders: ColliderBox[] = [];

  for (const cfg of wingConfigs) {
    const baseCenter = WING_CENTERS[cfg.id];
    const fX = Math.sin(cfg.portalYaw);
    const fZ = Math.cos(cfg.portalYaw);
    const doorDist = cfg.radius ?? cfg.depth / 2;
    const growthShift = Math.max(0, doorDist - cfg.baseFrontDist);
    // Anchor doorways/corridors fixed to courtyard while rooms expand outward away from center
    const center: [number, number, number] = [
      baseCenter[0] - fX * growthShift,
      baseCenter[1],
      baseCenter[2] - fZ * growthShift,
    ];
    const door = makeDoorSpec(cfg.id, `${cfg.shortName} Door`, center, doorDist, cfg.portalYaw);

    const upperDecks: WalkableDeckSpec[] = [];
    if (cfg.id === "knowledge_library") {
      const hdLib = cfg.depth / 2;
      upperDecks.push(
        {
          id: "lib_deck_west",
          roomId: "knowledge_library",
          minX: -7.5,
          maxX: -1.4,
          minZ: -hdLib + 0.5,
          maxZ: 2.6,
          groundY: 4.2,
          floor: 1,
          minCurrentGroundY: 2.8,
        },
        {
          id: "lib_deck_north_bridge",
          roomId: "knowledge_library",
          minX: -7.5,
          maxX: 7.5,
          minZ: -hdLib + 0.5,
          maxZ: -3.1,
          groundY: 4.2,
          floor: 1,
          minCurrentGroundY: 2.8,
        },
        {
          id: "lib_deck_east",
          roomId: "knowledge_library",
          minX: 1.4,
          maxX: 7.5,
          minZ: -hdLib + 0.5,
          maxZ: 2.6,
          groundY: 4.2,
          floor: 1,
          minCurrentGroundY: 2.8,
        }
      );
    } else if (cfg.id === "idea_workshop") {
      upperDecks.push({
        id: "shop_drafting_loft",
        roomId: "idea_workshop",
        minX: -5.4,
        maxX: 0.2,
        minZ: -7.5,
        maxZ: -4.4,
        groundY: 1.8,
        floor: 1,
        minCurrentGroundY: 1.0,
      });
    } else if (cfg.id === "unsorted_hall") {
      upperDecks.push({
        id: "uns_broken_bridge",
        roomId: "unsorted_hall",
        minX: 4.8,
        maxX: 7.0,
        minZ: -1.6,
        maxZ: 1.0,
        groundY: 1.4,
        floor: 1,
        minCurrentGroundY: 0.85,
      });
    }

    wings[cfg.id] = {
      id: cfg.id,
      name: cfg.name,
      shortName: cfg.shortName,
      shape: cfg.shape,
      radius: cfg.radius,
      center,
      width: cfg.width,
      depth: cfg.depth,
      height: cfg.height,
      portalYaw: cfg.portalYaw,
      corridorStart: cfg.corridorStart,
      corridorEnd: door.position,
      door,
      floorLevel: cfg.floorLevel,
      expansionSections: roomExpansions[cfg.id],
      hasMezzanine: cfg.id === "knowledge_library" || upperDecks.length > 0,
      upperDecks,
      outwardDir: [-fX, -fZ],
    };

    // Closed-door collision blocker
    colliders.push({
      id: `col_${door.id}`,
      doorId: door.id,
      minX: door.position[0] - 1.4,
      maxX: door.position[0] + 1.4,
      minY: center[1] - 0.5,
      maxY: center[1] + 3.4,
      minZ: door.position[2] - 1.4,
      maxZ: door.position[2] + 1.4,
    });
  }

  // Align elevated Sanctuary and Underground Vault landings directly in front of their doors
  const idWing = wings.identity_chamber;
  const idLanding: [number, number, number] = [
    idWing.door.position[0] + Math.sin(idWing.portalYaw) * 1.6,
    idWing.center[1],
    idWing.door.position[2] + Math.cos(idWing.portalYaw) * 1.6,
  ];
  idWing.corridorStart = idLanding;

  const vaultWing = wings.temporary_storage;
  const vaultLanding: [number, number, number] = [
    vaultWing.door.position[0] + Math.sin(vaultWing.portalYaw) * 1.8,
    vaultWing.center[1],
    vaultWing.door.position[2] + Math.cos(vaultWing.portalYaw) * 1.8,
  ];
  vaultWing.corridorStart = vaultLanding;

  const shopWing = wings.idea_workshop;
  const shopStairStart = rotateLocalToWorld(shopWing.center, shopWing.portalYaw, 1.8, 0, -5.8);
  const shopStairEnd = rotateLocalToWorld(shopWing.center, shopWing.portalYaw, -0.1, 1.8, -5.8);

  const unsWing = wings.unsorted_hall;
  const unsStairStart = rotateLocalToWorld(unsWing.center, unsWing.portalYaw, 2.8, 0, -0.2);
  const unsStairEnd = rotateLocalToWorld(unsWing.center, unsWing.portalYaw, 4.9, 1.4, -0.2);

  // Stairs: Courtyard -> Vault, Sanctuary steps, Workshop Loft, Labyrinth broken bridge ramp
  const stairs: StairSpec[] = [
    {
      id: "stair_temp_vault",
      label: "Vault Descent Stairs",
      fromRoom: "courtyard",
      toRoom: "temporary_storage",
      start: [-8.6, 0, 6.0],
      end: vaultLanding,
      width: 3.1,
      steps: 16,
    },
    {
      id: "stair_identity_keep",
      label: "Sanctuary Steps",
      fromRoom: "courtyard",
      toRoom: "identity_chamber",
      start: [10.4, 0, 5.2],
      end: idLanding,
      width: 3.0,
      steps: 5,
    },
    {
      id: "stair_workshop_loft",
      label: "Foundry Drafting Loft Stairs",
      fromRoom: "idea_workshop",
      toRoom: "idea_workshop",
      start: shopStairStart,
      end: shopStairEnd,
      width: 1.8,
      steps: 8,
    },
    {
      id: "stair_labyrinth_bridge",
      label: "Broken Scaffolding Ramp",
      fromRoom: "unsorted_hall",
      toRoom: "unsorted_hall",
      start: unsStairStart,
      end: unsStairEnd,
      width: 1.6,
      steps: 7,
    },
  ];

  // Cathedral of Knowledge: Grand Central Spiral Staircase ascending to Upper Balconies & Bridge
  const libWing = wings.knowledge_library;
  const spiralCenter = rotateLocalToWorld(libWing.center, libWing.portalYaw, 0, 0, 1.8);
  const spiralStairs: SpiralStairSpec[] = [
    {
      id: "spiral_cathedral_library",
      label: "Cathedral Spiral Staircase",
      roomId: "knowledge_library",
      center: spiralCenter,
      baseYaw: libWing.portalYaw,
      innerRadius: 0.72,
      outerRadius: 2.38,
      startAngle: 0,
      endAngle: Math.PI * 1.5,
      startY: 0,
      endY: 4.2,
      steps: 20,
    },
  ];

  // Compute deterministic world slots for every active memory
  const memoryPositions = new Map<string, [number, number, number]>();
  const memoryDrawerMap = new Map<string, string>();
  const visibleMemories = options.memories.filter((m) => !m.isArchived);
  const slotCounterByDrawer = new Map<string, number>();

  for (const mem of visibleMemories) {
    const drawer = resolveMemoryDrawer(mem);
    memoryDrawerMap.set(mem.id, drawer.id);

    const wing = wings[mem.room];
    const slotIdx = slotCounterByDrawer.get(drawer.id) ?? 0;
    slotCounterByDrawer.set(drawer.id, slotIdx + 1);

    // First 8 fit cleanly along drawer front/counter rotated by drawer.localYaw; extra items overflow neatly
    const tier = Math.floor(slotIdx / 4);
    const col = slotIdx % 4;
    const localOffX = (col - 1.5) * 0.48;
    const localOffZ = 0.34;
    const dCos = Math.cos(drawer.localYaw);
    const dSin = Math.sin(drawer.localYaw);

    let lx = drawer.localPosition[0] + localOffX * dCos + localOffZ * dSin;
    let ly = 1.24 + (tier % 2) * 0.82;
    let lz = drawer.localPosition[2] - localOffX * dSin + localOffZ * dCos;

    if (slotIdx >= 8) {
      const overflowIdx = slotIdx - 8;
      if (wing.id === "knowledge_library") {
        lx = -4.2 + (overflowIdx % 8) * 1.1;
        ly = 4.95 + (Math.floor(overflowIdx / 8) % 2) * 0.75;
        lz = -6.75;
      } else if (wing.hasMezzanine) {
        lx = -4.2 + (overflowIdx % 8) * 1.1;
        ly = 3.55 + (Math.floor(overflowIdx / 8) % 2) * 0.8;
        lz = -4.2;
      } else if (wing.radius !== undefined) {
        const arcAngle = (((overflowIdx % 8) - 3.5) / 8) * Math.PI * 0.72;
        const ringR = Math.max(3.2, wing.radius - 1.75 - Math.floor(overflowIdx / 8) * 0.55);
        lx = Math.sin(arcAngle) * ringR;
        ly = 1.25;
        lz = -Math.cos(arcAngle) * ringR;
      } else {
        // Place along expansion alcove bay further back
        const sectionRow = Math.floor(overflowIdx / 6) + 1;
        lx = -4.5 + (overflowIdx % 6) * 1.8;
        ly = 1.25;
        lz = -wing.depth / 2 + 1.8 + sectionRow * 0.8;
      }
    }

    const worldPos = rotateLocalToWorld(wing.center, wing.portalYaw, lx, ly, lz);
    memoryPositions.set(mem.id, worldPos);
  }

  // Cross-wing contextual links from real MemoryRelationship records
  const crossWingLinks: CrossWingLinkSpec[] = [];
  const memById = new Map(visibleMemories.map((m) => [m.id, m]));
  for (const rel of options.relationships) {
    if (rel.status === "rejected") continue;
    const src = memById.get(rel.sourceMemoryId);
    const dst = memById.get(rel.targetMemoryId);
    if (!src || !dst || src.room === dst.room) continue;
    const p1 = memoryPositions.get(src.id);
    const p2 = memoryPositions.get(dst.id);
    if (!p1 || !p2) continue;
    crossWingLinks.push({
      id: `link_${rel.id}`,
      relationshipId: rel.id,
      sourceMemoryId: src.id,
      targetMemoryId: dst.id,
      fromRoom: src.room,
      toRoom: dst.room,
      fromPos: p1,
      toPos: p2,
      isConfirmed: rel.status === "accepted",
      type: rel.type,
      rationale: rel.rationale,
    });
  }

  // Contextual anchors for real Person & Project entities placed in clear floor aisles (never inside central landmarks)
  const contextAnchors: ContextAnchorSpec[] = [];
  const defaultAisleSlots: Array<[number, number]> = [
    [-3.6, 3.6],
    [3.6, 3.6],
    [-2.5, 4.1],
    [2.5, 4.1],
    [-3.1, -1.8],
    [2.3, -1.8],
    [-2.0, -2.2],
    [3.4, -2.0],
  ];
  const workshopAisleSlots: Array<[number, number]> = [
    [-2.6, 2.3],
    [2.6, 2.3],
    [-2.6, -2.3],
    [2.6, -2.3],
    [-2.1, 5.2],
    [2.1, 5.2],
  ];
  const archiveAisleSlots: Array<[number, number]> = [
    [-2.1, 6.2],
    [2.1, 6.2],
    [-2.1, 0.2],
    [2.1, 0.2],
    [-2.1, -6.4],
    [2.1, -6.4],
  ];
  const observatoryAisleSlots: Array<[number, number]> = [
    [-2.7, 2.1],
    [2.7, 2.1],
    [-2.7, -1.7],
    [2.7, -1.7],
    [0, 3.4],
  ];
  const labyrinthAisleSlots: Array<[number, number]> = [
    [-4.8, 0.2],
    [-4.8, 4.4],
    [0, 0.2],
    [0, -1.8],
  ];
  const slotCursorByRoom = new Map<PermanentRoomId, number>();
  const topEntities = options.contextEntities
    .filter((e) => e.type === "project" || e.type === "person")
    .slice(0, 8);
  topEntities.forEach((ent) => {
    const linkedRooms = Array.from(
      new Set(
        ent.relatedMemoryIds
          .map((mid) => memById.get(mid)?.room)
          .filter((r): r is PermanentRoomId => Boolean(r))
      )
    );
    const homeRoom: PermanentRoomId =
      ent.type === "project"
        ? "idea_workshop"
        : linkedRooms[0] ?? "experience_archive";
    const wing = wings[homeRoom];
    const roomIdx = slotCursorByRoom.get(homeRoom) ?? 0;
    slotCursorByRoom.set(homeRoom, roomIdx + 1);
    const slots =
      homeRoom === "idea_workshop"
        ? workshopAisleSlots
        : homeRoom === "experience_archive"
        ? archiveAisleSlots
        : homeRoom === "identity_chamber"
        ? observatoryAisleSlots
        : homeRoom === "unsorted_hall"
        ? labyrinthAisleSlots
        : defaultAisleSlots;
    const [lx, lz] = slots[roomIdx % slots.length];
    const pos = rotateLocalToWorld(wing.center, wing.portalYaw, lx, 1.15, lz);
    contextAnchors.push({
      id: `ctx_${ent.id}`,
      entity: ent,
      roomId: homeRoom,
      worldPosition: pos,
      connectedRooms: linkedRooms,
    });
  });

  // Add perimeter walls, doors, stair railings, corridors, courtyard piers & furniture OBB/cylinder colliders
  const worldColliders: WorldCollider[] = [];

  // Central courtyard astrolabe pedestal cylinder
  worldColliders.push({
    kind: "cylinder",
    id: "col_courtyard_astrolabe",
    cx: 0,
    cz: 0,
    radius: 1.15,
    minY: -0.5,
    maxY: 3.5,
    category: "pillar",
  });

  // 12 courtyard perimeter arcade piers & enclosed perimeter bay walls (open ONLY at 6 corridor/stair mouths)
  const courtyardPassages = [
    ...Object.values(wings).map((w) => ({ a: w.corridorStart, b: w.corridorEnd })),
    ...stairs
      .filter((s) => s.fromRoom === "courtyard")
      .map((s) => ({ a: s.start, b: s.end })),
  ];
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const px = Math.sin(angle) * 12.3;
    const pz = Math.cos(angle) * 12.3;
    const blocksPassage = courtyardPassages.some(
      (p) => distPointToSeg2D(px, pz, p.a[0], p.a[2], p.b[0], p.b[2]) < 2.6
    );
    if (!blocksPassage) {
      worldColliders.push({
        kind: "cylinder",
        id: `col_courtyard_pier_${i}`,
        cx: px,
        cz: pz,
        radius: 0.48,
        minY: -0.5,
        maxY: 6.4,
        category: "pillar",
      });
    }

    const midA = (i / 12) * Math.PI * 2;
    const mx = Math.sin(midA) * 12.65;
    const mz = Math.cos(midA) * 12.65;
    let bayBlocksCorridor = false;
    for (let s = -3.3; s <= 3.31; s += 0.66) {
      const bx = mx + Math.cos(midA) * s;
      const bz = mz - Math.sin(midA) * s;
      if (
        courtyardPassages.some(
          (p) => distPointToSeg2D(bx, bz, p.a[0], p.a[2], p.b[0], p.b[2]) < 1.95
        )
      ) {
        bayBlocksCorridor = true;
        break;
      }
    }
    if (!bayBlocksCorridor) {
      worldColliders.push({
        kind: "obb",
        id: `wcol_courtyard_bay_${i}`,
        cx: mx,
        cz: mz,
        halfW: 3.3,
        halfD: 0.3,
        yaw: midA,
        minY: -0.5,
        maxY: 6.4,
        category: "wall",
      });
    }
  }

  // Wing perimeter walls, doorway leaves, corridor enclosing walls & corner pillars
  for (const wing of Object.values(wings)) {
    const wy = wing.center[1];
    const openW = wing.door.width;
    const frontZ = wing.radius ?? wing.depth / 2;

    if (wing.radius !== undefined) {
      // Polygonal / Circular radial perimeter walls (8 for octagon, 16 for rotunda, 12 for vault dome)
      const sides =
        wing.shape === "foundry_octagon" ? 8 : wing.shape === "rotunda" ? 16 : 12;
      const sideLen = 2 * wing.radius * Math.tan(Math.PI / sides);
      for (let k = 1; k < sides; k++) {
        const angle = (k / sides) * Math.PI * 2;
        const p = rotateLocalToWorld(
          wing.center,
          wing.portalYaw,
          Math.sin(angle) * wing.radius,
          0,
          Math.cos(angle) * wing.radius
        );
        worldColliders.push({
          kind: "obb",
          id: `wcol_radial_${wing.id}_${k}`,
          cx: p[0],
          cz: p[2],
          halfW: sideLen * 0.5 + 0.18,
          halfD: 0.34,
          yaw: wing.portalYaw + angle,
          minY: wy - 0.5,
          maxY: wy + wing.height + 0.4,
          category: "wall",
        });
      }
      // Front entrance face (k=0) split left & right around open doorway
      const frontSegW = Math.max(0.6, (sideLen - openW) / 2);
      for (const side of [-1, 1]) {
        const fLocalX = side * (openW / 2 + frontSegW / 2);
        const frontP = rotateLocalToWorld(wing.center, wing.portalYaw, fLocalX, 0, frontZ);
        worldColliders.push({
          kind: "obb",
          id: `wcol_front_${side > 0 ? "r" : "l"}_${wing.id}`,
          cx: frontP[0],
          cz: frontP[2],
          halfW: frontSegW / 2 + 0.14,
          halfD: 0.34,
          yaw: wing.portalYaw,
          minY: wy - 0.5,
          maxY: wy + wing.height + 0.4,
          category: "wall",
        });
      }
    } else {
      const hw = wing.width / 2;
      const hd = wing.depth / 2;
      const frontSegW = (wing.width - openW) / 2;

      // Back wall (local -hd)
      const backP = rotateLocalToWorld(wing.center, wing.portalYaw, 0, 0, -hd);
      worldColliders.push({
        kind: "obb",
        id: `wcol_back_${wing.id}`,
        cx: backP[0],
        cz: backP[2],
        halfW: hw + 0.3,
        halfD: 0.34,
        yaw: wing.portalYaw,
        minY: wy - 0.5,
        maxY: wy + wing.height + 0.4,
        category: "wall",
      });

      // Left & right enclosing walls
      for (const side of [-1, 1]) {
        const sideP = rotateLocalToWorld(wing.center, wing.portalYaw, side * hw, 0, 0);
        worldColliders.push({
          kind: "obb",
          id: `wcol_side_${side > 0 ? "r" : "l"}_${wing.id}`,
          cx: sideP[0],
          cz: sideP[2],
          halfW: 0.34,
          halfD: hd + 0.3,
          yaw: wing.portalYaw,
          minY: wy - 0.5,
          maxY: wy + wing.height + 0.4,
          category: "wall",
        });
      }

      // Front wall left & right of doorway gap
      for (const side of [-1, 1]) {
        const fLocalX = side * (openW / 2 + frontSegW / 2);
        const frontP = rotateLocalToWorld(wing.center, wing.portalYaw, fLocalX, 0, hd);
        worldColliders.push({
          kind: "obb",
          id: `wcol_front_${side > 0 ? "r" : "l"}_${wing.id}`,
          cx: frontP[0],
          cz: frontP[2],
          halfW: frontSegW / 2 + 0.12,
          halfD: 0.34,
          yaw: wing.portalYaw,
          minY: wy - 0.5,
          maxY: wy + wing.height + 0.4,
          category: "wall",
        });
      }
    }

    // Closed-door collision blocker (blocks doorway ONLY while door is closed)
    worldColliders.push({
      kind: "obb",
      id: `wcol_door_${wing.id}`,
      cx: wing.door.position[0],
      cz: wing.door.position[2],
      halfW: openW / 2 + 0.08,
      halfD: 0.24,
      yaw: wing.portalYaw,
      minY: wy - 0.3,
      maxY: wy + wing.door.height + 0.2,
      doorId: wing.door.id,
      category: "door",
    });

    // Swung-open door leaf collider tucked along left jamb when open
    const openLeafPos = rotateLocalToWorld(
      wing.center,
      wing.portalYaw,
      -openW / 2 + 0.12,
      0,
      frontZ - openW * 0.46
    );
    worldColliders.push({
      kind: "obb",
      id: `wcol_door_open_${wing.id}`,
      cx: openLeafPos[0],
      cz: openLeafPos[2],
      halfW: 0.2,
      halfD: openW * 0.46,
      yaw: wing.portalYaw,
      minY: wy - 0.3,
      maxY: wy + wing.door.height,
      doorId: wing.door.id,
      onlyWhenDoorOpen: true,
      category: "door",
    });

    // Corridor enclosing side walls (3.2m clear interior corridor width -> walls at +-1.76m)
    const cDx = wing.corridorEnd[0] - wing.corridorStart[0];
    const cDz = wing.corridorEnd[2] - wing.corridorStart[2];
    const cLen = Math.hypot(cDx, cDz);
    if (cLen > 0.6) {
      const cYaw = Math.atan2(cDx, cDz);
      const midCx = (wing.corridorStart[0] + wing.corridorEnd[0]) * 0.5;
      const midCz = (wing.corridorStart[2] + wing.corridorEnd[2]) * 0.5;
      const nx = Math.cos(cYaw) * 1.76;
      const nz = -Math.sin(cYaw) * 1.76;
      for (const side of [-1, 1]) {
        worldColliders.push({
          kind: "obb",
          id: `wcol_corr_${side > 0 ? "r" : "l"}_${wing.id}`,
          cx: midCx + nx * side,
          cz: midCz + nz * side,
          halfW: 0.22,
          halfD: cLen * 0.5 + 0.2,
          yaw: cYaw,
          minY: Math.min(wing.corridorStart[1], wing.corridorEnd[1]) - 0.5,
          maxY: Math.max(wing.corridorStart[1], wing.corridorEnd[1]) + 4.4,
          category: "wall",
        });
      }
    }

    // Legacy back-wall AABB retained for compatibility
    const legHw = wing.width / 2;
    const legHd = wing.radius ?? wing.depth / 2;
    const backCenter = rotateLocalToWorld(wing.center, wing.portalYaw, 0, 0, -legHd);
    colliders.push({
      id: `wall_back_${wing.id}`,
      minX: backCenter[0] - legHw,
      maxX: backCenter[0] + legHw,
      minY: wing.center[1] - 0.5,
      maxY: wing.center[1] + wing.height,
      minZ: backCenter[2] - 0.55,
      maxZ: backCenter[2] + 0.55,
    });
  }

  // Stairway side banisters / walls so player never falls off open stair edges
  for (const stair of stairs) {
    const sDx = stair.end[0] - stair.start[0];
    const sDz = stair.end[2] - stair.start[2];
    const sLen = Math.hypot(sDx, sDz);
    if (sLen < 0.5) continue;
    const sYaw = Math.atan2(sDx, sDz);
    const midSx = (stair.start[0] + stair.end[0]) * 0.5;
    const midSz = (stair.start[2] + stair.end[2]) * 0.5;
    const minSy = Math.min(stair.start[1], stair.end[1]) - 0.5;
    const maxSy = Math.max(stair.start[1], stair.end[1]) + 4.2;
    const offset = stair.width * 0.5 + 0.16;
    const nx = Math.cos(sYaw) * offset;
    const nz = -Math.sin(sYaw) * offset;
    for (const side of [-1, 1]) {
      worldColliders.push({
        kind: "obb",
        id: `wcol_stair_${stair.id}_${side > 0 ? "r" : "l"}`,
        cx: midSx + nx * side,
        cz: midSz + nz * side,
        halfW: 0.18,
        halfD: sLen * 0.5 + 0.15,
        yaw: sYaw,
        minY: minSy,
        maxY: maxSy,
        category: "railing",
      });
    }
  }

  // All interactive cabinet drawers block walking cleanly (2.34m x 1.0m)
  for (const d of ROOM_DRAWER_DEFINITIONS) {
    const wing = wings[d.roomId];
    const worldPos = rotateLocalToWorld(
      wing.center,
      wing.portalYaw,
      d.localPosition[0],
      d.localPosition[1],
      d.localPosition[2]
    );
    worldColliders.push({
      kind: "obb",
      id: `wcol_drawer_${d.id}`,
      cx: worldPos[0],
      cz: worldPos[2],
      halfW: 1.18,
      halfD: 0.52,
      yaw: wing.portalYaw + d.localYaw,
      minY: wing.center[1] - 0.2,
      maxY: wing.center[1] + 1.8,
      category: "furniture",
    });
  }

  // Compute real DB-driven knowledge metrics (never inventing memories)
  const libMetrics: LibraryDisciplineMetrics = {
    physics: 0,
    chemistry: 0,
    mathematics: 0,
    biology: 0,
    technology: 0,
    systems: 0,
  };
  let workshopActiveProjects = 0;
  let workshopExploringDesigns = 0;
  let workshopExperiments = 0;
  let workshopAbandoned = 0;
  let archiveEvents = 0;
  let archiveDecisions = 0;
  let archiveLessons = 0;
  let archiveConversations = 0;
  let idConfirmedGoals = 0;
  let idConfirmedPrefs = 0;
  let idConfirmedInterests = 0;
  let idConfirmedContext = 0;
  let idPendingUnestablished = 0;
  let unsUnknown = 0;
  let unsContradictions = 0;
  let unsPending = 0;

  for (const mem of visibleMemories) {
    const d = resolveMemoryDrawer(mem);
    if (mem.room === "knowledge_library") {
      if (d.id === "lib_physics") libMetrics.physics++;
      else if (d.id === "lib_chemistry") libMetrics.chemistry++;
      else if (d.id === "lib_math") libMetrics.mathematics++;
      else if (d.id === "lib_biology") libMetrics.biology++;
      else if (d.id === "lib_technology") libMetrics.technology++;
      else libMetrics.systems++;
    } else if (mem.room === "idea_workshop") {
      if (mem.ideaStatus === "abandoned" || mem.ideaStatus === "paused") workshopAbandoned++;
      else if (d.id === "shop_experiments") workshopExperiments++;
      else if (mem.ideaStatus === "active" || mem.ideaStatus === "completed" || d.id === "shop_projects") workshopActiveProjects++;
      else workshopExploringDesigns++;
    } else if (mem.room === "experience_archive") {
      if (d.id === "arch_events") archiveEvents++;
      else if (d.id === "arch_decisions") archiveDecisions++;
      else if (d.id === "arch_conversations") archiveConversations++;
      else archiveLessons++;
    } else if (mem.room === "identity_chamber") {
      // Only confirmed, non-superseded records establish long-term identity displays
      if (mem.confirmationStatus === "approved" && !mem.supersededByMemoryId) {
        if (d.id === "id_goals") idConfirmedGoals++;
        else if (d.id === "id_preferences") idConfirmedPrefs++;
        else if (d.id === "id_interests") idConfirmedInterests++;
        else idConfirmedContext++;
      } else {
        idPendingUnestablished++;
      }
    } else if (mem.room === "unsorted_hall") {
      if (d.id === "uns_contradictions") unsContradictions++;
      else if (d.id === "uns_pending") unsPending++;
      else unsUnknown++;
    }
  }

  const knowledgeMetrics: CastleKnowledgeMetrics = {
    library: libMetrics,
    workshop: {
      activeProjects: workshopActiveProjects,
      exploringDesigns: workshopExploringDesigns,
      experiments: workshopExperiments,
      abandonedOrPaused: workshopAbandoned,
    },
    archive: {
      events: archiveEvents,
      decisions: archiveDecisions,
      lessons: archiveLessons,
      conversations: archiveConversations,
    },
    identity: {
      confirmedCount: idConfirmedGoals + idConfirmedPrefs + idConfirmedInterests + idConfirmedContext,
      pendingUnestablishedCount: idPendingUnestablished,
      confirmedGoals: idConfirmedGoals,
      confirmedPreferences: idConfirmedPrefs,
      confirmedInterests: idConfirmedInterests,
      confirmedContext: idConfirmedContext,
    },
    unsorted: {
      unknown: unsUnknown,
      contradictions: unsContradictions,
      pendingReview: unsPending,
    },
    vault: {
      pendingAudio: getVaultItemsInDrawer("temp_pending_audio", options.sessions, options.jobs).length,
      queuedJobs: getVaultItemsInDrawer("temp_transcription_queue", options.sessions, options.jobs).length,
      failedJobs: getVaultItemsInDrawer("temp_failed_jobs", options.sessions, options.jobs).length,
      retainedRecords: getVaultItemsInDrawer("temp_records", options.sessions, options.jobs).length,
    },
  };

  // Room-interior solid furniture & pillar colliders matching visual layouts
  const addLocalWingBoxCollider = (
    roomId: RoomId,
    id: string,
    lx: number,
    lz: number,
    halfW: number,
    halfD: number,
    height = 2.5,
    minYOffset = -0.2
  ) => {
    const wing = wings[roomId];
    const p = rotateLocalToWorld(wing.center, wing.portalYaw, lx, 0, lz);
    worldColliders.push({
      kind: "obb",
      id,
      cx: p[0],
      cz: p[2],
      halfW,
      halfD,
      yaw: wing.portalYaw,
      minY: wing.center[1] + minYOffset,
      maxY: wing.center[1] + height,
      category: "furniture",
    });
  };

  // Knowledge Library interior colliders: spiral core column + bookcases + upper U-shaped balcony railings
  worldColliders.push({
    kind: "cylinder",
    id: "wcol_lib_spiral_core",
    cx: spiralCenter[0],
    cz: spiralCenter[2],
    radius: 0.74,
    minY: -0.2,
    maxY: 11.0,
    category: "pillar",
  });
  // Step-height outer spiral stair balustrade & lower masonry support (allows walking underneath upper flight on ground floor!)
  for (const spiral of spiralStairs) {
    const segCount = 8;
    for (let i = 1; i < segCount; i++) {
      const t = i / segCount;
      const angle = spiral.startAngle + (spiral.endAngle - spiral.startAngle) * t;
      const stepY = spiral.startY + (spiral.endY - spiral.startY) * t;
      const rRail = spiral.outerRadius + 0.1;
      const lx = Math.sin(angle) * rRail;
      const lz = 1.8 + Math.cos(angle) * rRail;
      const wp = rotateLocalToWorld(libWing.center, libWing.portalYaw, lx, 0, lz);
      worldColliders.push({
        kind: "cylinder",
        id: `wcol_lib_spiral_rail_${i}`,
        cx: wp[0],
        cz: wp[2],
        radius: 0.24,
        minY: t < 0.42 ? -0.2 : stepY - 0.15,
        maxY: stepY + 1.15,
        category: "railing",
      });
    }
  }
  addLocalWingBoxCollider("knowledge_library", "wcol_lib_shelf_l", -wings.knowledge_library.width / 2 + 0.62, -1.6, 0.36, 2.5, 6.4);
  addLocalWingBoxCollider("knowledge_library", "wcol_lib_shelf_r", wings.knowledge_library.width / 2 - 0.62, -1.6, 0.36, 2.5, 6.4);
  // Upper balcony railings (active only at balcony height y >= 4.2m, leaving West spiral exit [-0.3..+2.6] open)
  addLocalWingBoxCollider("knowledge_library", "wcol_lib_balc_rail_w", -1.4, -1.7, 0.14, 1.4, 5.4, 4.1);
  addLocalWingBoxCollider("knowledge_library", "wcol_lib_balc_rail_n", 0, -3.1, 1.45, 0.14, 5.4, 4.1);
  addLocalWingBoxCollider("knowledge_library", "wcol_lib_balc_rail_e", 1.4, -0.25, 0.14, 2.85, 5.4, 4.1);
  addLocalWingBoxCollider("knowledge_library", "wcol_lib_balc_rail_ws", -4.45, 2.6, 3.05, 0.14, 5.4, 4.1);
  addLocalWingBoxCollider("knowledge_library", "wcol_lib_balc_rail_es", 4.45, 2.6, 3.05, 0.14, 5.4, 4.1);

  // Idea Workshop: Monumental Central Clockwork Apparatus + Blacksmith Forge + Raised North-West Drafting Loft
  const shopCorePos = rotateLocalToWorld(shopWing.center, shopWing.portalYaw, 0, 0, 0.2);
  worldColliders.push({
    kind: "cylinder",
    id: "wcol_shop_core",
    cx: shopCorePos[0],
    cz: shopCorePos[2],
    radius: 1.52,
    minY: -0.2,
    maxY: 8.0,
    category: "furniture",
  });
  addLocalWingBoxCollider("idea_workshop", "wcol_shop_forge", 4.6, 4.0, 0.92, 0.92, 2.8);
  addLocalWingBoxCollider("idea_workshop", "wcol_shop_loft_under", -2.95, -5.95, 2.45, 1.52, 1.85);
  addLocalWingBoxCollider("idea_workshop", "wcol_shop_loft_rail_s", -2.6, -4.4, 2.8, 0.14, 3.0, 1.75);
  addLocalWingBoxCollider("idea_workshop", "wcol_shop_loft_rail_w", -5.4, -5.95, 0.14, 1.55, 3.0, 1.75);
  addLocalWingBoxCollider("idea_workshop", "wcol_shop_loft_rail_e", 0.2, -6.9, 0.14, 0.65, 3.0, 1.75);

  // Experience Archive: Longitudinal Central Timeline Spine + North Apse Era Shrine
  addLocalWingBoxCollider("experience_archive", "wcol_arch_plinth", 0, -0.8, 0.68, 5.2, 2.2);
  addLocalWingBoxCollider("experience_archive", "wcol_arch_apse", 0, -wings.experience_archive.depth / 2 + 1.25, 1.4, 0.7, 3.0);

  // Identity Chamber: Central Brass & Crystal Orrery Dais on Circular Rotunda
  const orreryPos = rotateLocalToWorld(idWing.center, idWing.portalYaw, 0, 0, 0);
  worldColliders.push({
    kind: "cylinder",
    id: "wcol_id_orrery",
    cx: orreryPos[0],
    cz: orreryPos[2],
    radius: 1.48,
    minY: idWing.center[1] - 0.2,
    maxY: idWing.center[1] + 3.2,
    category: "furniture",
  });

  // Unsorted Hall: Partitioned Maze Divider Walls, Quarantine Crates & Broken Bridge Barricades
  addLocalWingBoxCollider("unsorted_hall", "wcol_uns_div_w", -2.4, 2.4, 0.28, 1.45, 3.6);
  addLocalWingBoxCollider("unsorted_hall", "wcol_uns_div_e", 2.4, 2.4, 0.28, 1.45, 3.6);
  addLocalWingBoxCollider("unsorted_hall", "wcol_uns_crate_l", -4.8, -1.5, 0.72, 0.62, 1.4);
  addLocalWingBoxCollider("unsorted_hall", "wcol_uns_bridge_under", 6.15, -0.3, 0.85, 1.25, 1.38);
  addLocalWingBoxCollider("unsorted_hall", "wcol_uns_bridge_barricade_n", 5.9, -1.6, 1.15, 0.14, 2.6, 1.35);
  addLocalWingBoxCollider("unsorted_hall", "wcol_uns_bridge_barricade_s", 5.9, 1.0, 1.15, 0.14, 2.6, 1.35);
  addLocalWingBoxCollider("unsorted_hall", "wcol_uns_bridge_barricade_e", 7.0, -0.3, 0.14, 1.32, 2.6, 1.35);

  // Temporary Vault: Great Acoustic Condenser Core centered inside Vault Dome
  const vaultCorePos = rotateLocalToWorld(vaultWing.center, vaultWing.portalYaw, 0, 0, 0);
  worldColliders.push({
    kind: "cylinder",
    id: "wcol_vault_condenser",
    cx: vaultCorePos[0],
    cz: vaultCorePos[2],
    radius: 1.42,
    minY: vaultWing.center[1] - 0.2,
    maxY: vaultWing.center[1] + 5.8,
    category: "furniture",
  });

  // Context Entity pedestals (People & Projects)
  for (const anchor of contextAnchors) {
    worldColliders.push({
      kind: "cylinder",
      id: `wcol_ctx_${anchor.entity.id}`,
      cx: anchor.worldPosition[0],
      cz: anchor.worldPosition[2],
      radius: 0.45,
      minY: anchor.worldPosition[1] - 1.2,
      maxY: anchor.worldPosition[1] + 1.2,
      category: "furniture",
    });
  }

  return {
    courtyardCenter,
    courtyardRadius,
    wings,
    stairs,
    spiralStairs,
    drawers: ROOM_DRAWER_DEFINITIONS,
    colliders,
    worldColliders,
    knowledgeMetrics,
    memoryPositions,
    memoryDrawerMap,
    crossWingLinks,
    contextAnchors,
    roomExpansions,
  };
}

/** Convenience helper converting legacy area/shelf selectors into matching DrawerDefinition */
export function findDrawerForLegacyArea(
  roomId: PermanentRoomId,
  areaId: string,
  shelfId: string
): DrawerDefinition | undefined {
  const exact = ROOM_DRAWER_DEFINITIONS.find(
    (d) =>
      d.roomId === roomId &&
      d.legacyAreaId === areaId &&
      d.legacyShelfId === shelfId
  );
  if (exact) return exact;
  return ROOM_DRAWER_DEFINITIONS.find(
    (d) => d.roomId === roomId && d.legacyAreaId === areaId
  );
}

export function getRoomDrawerAreaOptions(roomId: PermanentRoomId): Array<{
  drawer: DrawerDefinition;
  areaLabel: string;
  shelfLabel: string;
}> {
  const roomDrawers = getDrawersForRoom(roomId);
  const areas = ROOM_AREAS[roomId];
  return roomDrawers.map((d) => {
    const area = areas.find((a) => a.id === d.legacyAreaId) ?? areas[0];
    const shelf =
      area.shelves.find((s) => s.id === d.legacyShelfId) ?? area.shelves[0];
    return {
      drawer: d,
      areaLabel: area.label,
      shelfLabel: shelf.label,
    };
  });
}

export function getLegacyDefaultsForLocation(loc: MemoryLocation): {
  drawerId: string;
  drawerLabel: string;
} {
  const found = findDrawerForLegacyArea(loc.roomId, loc.areaId, loc.shelfId);
  return {
    drawerId: loc.drawerId || found?.id || getDrawersForRoom(loc.roomId)[0]?.id || "uns_unknown",
    drawerLabel: loc.drawerLabel || found?.label || loc.shelfLabel,
  };
}
