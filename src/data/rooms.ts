import { RoomDefinition } from "../types/brainCastle";

export const CASTLE_PALACE_IMAGE =
  "/src/assets/images/castle_palace_scene_1796315506965.jpg";

export const ROOM_DEFINITIONS: RoomDefinition[] = [
  {
    id: "knowledge_library",
    name: "Knowledge Library",
    shortName: "Library",
    subtitle: "West Spire · Bound Volumes & Scrolls",
    architecturalLore:
      "Towering oak shelves lit by brass reading lamps, holding science, mathematics, and hard-won technical truths.",
    storesDescription:
      "Scientific concepts, mathematics, technical knowledge, verified facts, explanations, and things learned.",
    objectMetaphor: "Bound Volume",
    imagePath: "/src/assets/images/room_knowledge_library_1796315508070.jpg",
    accentHex: "#D4A353",
    hotspot: { xPercent: 22, yPercent: 45 },
    isPermanent: true,
  },
  {
    id: "idea_workshop",
    name: "Idea Workshop",
    shortName: "Workshop",
    subtitle: "Gabled Loft · Blueprints & Brass",
    architecturalLore:
      "A timbered attic overlooking the mist where inventions, blueprints, and experiments evolve through numbered revisions.",
    storesDescription:
      "Inventions, project ideas, experiments, plans, technical prototypes, and unfinished designs.",
    objectMetaphor: "Blueprint Folio",
    imagePath: "/src/assets/images/room_idea_workshop_1796315508345.jpg",
    accentHex: "#E08B4F",
    hotspot: { xPercent: 37, yPercent: 35 },
    isPermanent: true,
  },
  {
    id: "experience_archive",
    name: "Experience Archive",
    shortName: "Archive",
    subtitle: "Cloister Wing · Chronicles & Maps",
    architecturalLore:
      "A serene stone gallery of leather journals where objective events stand clearly apart from later reflections.",
    storesDescription:
      "Important events, decisions, lessons, mistakes, useful experiences, and reflections.",
    objectMetaphor: "Chronicle Journal",
    imagePath: "/src/assets/images/room_experience_archive_1796315508360.jpg",
    accentHex: "#7FA896",
    hotspot: { xPercent: 52, yPercent: 54 },
    isPermanent: true,
  },
  {
    id: "identity_chamber",
    name: "Identity Chamber",
    shortName: "Identity",
    subtitle: "High Keep · Hearth & Compass",
    architecturalLore:
      "A quiet tower sanctuary guarding only user-confirmed long-term goals, values, and enduring interests.",
    storesDescription:
      "User-confirmed long-term goals, preferences, recurring interests, and important personal context.",
    objectMetaphor: "Sealed Ledger",
    imagePath: "/src/assets/images/room_identity_chamber_1796315508442.jpg",
    accentHex: "#8F9ED9",
    hotspot: { xPercent: 59, yPercent: 28 },
    isPermanent: true,
  },
  {
    id: "unsorted_hall",
    name: "Unsorted Hall",
    shortName: "Unsorted",
    subtitle: "Great Gatehouse · Pending Review",
    architecturalLore:
      "Lantern-lit vaulted pillars holding uncertain inferences, possible duplicates, and memories awaiting your judgment.",
    storesDescription:
      "Uncertain memories, incomplete thoughts, possible duplicates, conflicting facts, and unconfirmed proposals.",
    objectMetaphor: "Unsealed Scroll",
    imagePath: "/src/assets/images/room_unsorted_hall_1796315509677.jpg",
    accentHex: "#C7836B",
    hotspot: { xPercent: 87, yPercent: 48 },
    isPermanent: true,
  },
  {
    id: "temporary_storage",
    name: "Temporary Storage",
    shortName: "Temp Vault",
    subtitle: "Lower Vault · Transient Audio Buffer",
    architecturalLore:
      "A guarded transit stone vault. Raw audio chunks and transcripts rest here only until permanent memories are verified saved.",
    storesDescription:
      "Temporary local audio chunks, offline capture queues, and processing jobs awaiting verification and safe deletion.",
    objectMetaphor: "Transit Vessel",
    imagePath: null,
    accentHex: "#8E95A8",
    hotspot: { xPercent: 87, yPercent: 84 },
    isPermanent: false,
  },
];

export const ROOM_BY_ID = Object.fromEntries(
  ROOM_DEFINITIONS.map((room) => [room.id, room])
) as Record<RoomDefinition["id"], RoomDefinition>;
