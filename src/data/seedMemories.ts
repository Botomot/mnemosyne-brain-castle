import { Memory, MemoryRelationship } from "../types/brainCastle";

export const SAMPLE_VOICE_TRANSCRIPTS = [
  {
    id: "sample_raspberry_pi",
    title: "Edge Sensor Node & Linux Wake Notes",
    context: "Spoken workshop memo",
    transcript:
      "Hey, just grabbing a quick coffee first... okay, so I finally figured out why the Raspberry Pi Zero 2 W was dropping Wi-Fi overnight. In Linux systemd, disabling power management on wlan0 with iwconfig keeps the MQTT telemetry bridge alive. For my greenhouse monitor project, let's switch the Python sensor polling loop to async asyncio and log readings to SQLite locally before syncing. Also, remind me I want to focus my weekend study on embedded Linux and low-power electronics this year. Oh, never mind the weather outside, it looks cloudy.",
  },
  {
    id: "sample_physics_reflection",
    title: "Thermodynamics Study & Debugging Mistake",
    context: "Evening study reflection",
    transcript:
      "Alright, wrapping up today's study session. The key intuition behind Shannon entropy and thermodynamic entropy sharing the same mathematical form is that both measure missing microscopic state information given a macroscopic constraint. On a personal note, earlier today I spent two hours debugging a serial UART bug only to realize I forgot to tie the two boards to a common ground wire. Lesson learned: always verify common ground and voltage levels with a multimeter before touching firmware.",
  },
  {
    id: "sample_uncertain_conflict",
    title: "Quick Note on Battery Capacity & Mood",
    context: "Walking thought",
    transcript:
      "Hmm, I feel kinda tired today so maybe I hate morning coding? Actually no, I just slept late. Also I think LiFePO4 cells charge to 3.65V or maybe 4.2V per cell—wait, double check that before building the solar charger.",
  },
];

export function createStarterMemories(): {
  memories: Memory[];
  relationships: MemoryRelationship[];
} {
  const now = new Date("2026-12-01T18:30:00.000Z").toISOString();

  const memories: Memory[] = [
    {
      id: "mem_seed_sqlite_wal",
      title: "SQLite WAL Mode for Mobile Reliability",
      content:
        "Enabling Write-Ahead Logging (PRAGMA journal_mode=WAL) in SQLite allows concurrent reads during writes and protects local mobile databases against corruption during unexpected power loss.",
      room: "knowledge_library",
      category: "technical_knowledge",
      subject: "Systems Engineering",
      tags: ["sqlite", "android", "database", "reliability"],
      captureDate: "2026-11-28",
      confidence: 0.96,
      evidence:
        "Starter archive example: SQLite WAL mode keeps local mobile writes atomic and resilient.",
      epistemicStatus: "directly_stated",
      confirmationStatus: "approved",
      relatedMemoryIds: ["mem_seed_brain_castle_android"],
      fingerprint: "knowledge_library:sqlite-wal-mode-for-mobile-reliability",
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "mem_seed_brain_castle_android",
      title: "Native Android Foreground Capture Companion",
      content:
        "Build a lightweight Kotlin Foreground Service with FOREGROUND_SERVICE_MICROPHONE and a persistent notification so consented voice capture survives screen-off on Android 12.",
      room: "idea_workshop",
      category: "project_idea",
      subject: "Android Architecture",
      tags: ["android", "kotlin", "audio", "foreground-service"],
      captureDate: "2026-11-29",
      confidence: 0.92,
      evidence:
        "Starter archive example: Browser pages pause capture when backgrounded; Android 12 requires a foreground service.",
      epistemicStatus: "directly_stated",
      confirmationStatus: "approved",
      ideaStatus: "exploring",
      revisions: [
        {
          version: 1,
          timestamp: now,
          status: "new",
          content: "Initial idea: capture thoughts continuously on Android.",
          note: "Original capture",
        },
        {
          version: 2,
          timestamp: now,
          status: "exploring",
          content:
            "Build a lightweight Kotlin Foreground Service with FOREGROUND_SERVICE_MICROPHONE and a persistent notification so consented voice capture survives screen-off on Android 12.",
          note: "Refined for Android 12 privacy compliance",
        },
      ],
      relatedMemoryIds: ["mem_seed_sqlite_wal"],
      fingerprint: "idea_workshop:native-android-foreground-capture-companion",
      version: 2,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "mem_seed_chunked_deletion",
      title: "Verify Database Writes Before Purging Audio",
      content:
        "Never delete raw audio chunks immediately after an AI API response returns. First commit extracted memories to persistent storage, read them back to verify integrity, and only then clear temporary audio.",
      room: "experience_archive",
      category: "lesson",
      subject: "Data Safety",
      tags: ["data-safety", "offline-first", "audio", "lesson"],
      captureDate: "2026-11-30",
      confidence: 0.95,
      evidence:
        "Starter archive example: Verify saved records before removing source audio.",
      epistemicStatus: "directly_stated",
      confirmationStatus: "approved",
      actualEvent:
        "Designed a two-phase commit verification step for temporary audio cleanup.",
      aiInterpretation:
        "Reflects a strong preference for zero data loss over aggressive storage cleanup.",
      relatedMemoryIds: ["mem_seed_sqlite_wal"],
      fingerprint: "experience_archive:verify-database-writes-before-purging-audio",
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "mem_seed_goal_local_ownership",
      title: "Own Personal Knowledge in Open Local Formats",
      content:
        "Long-term goal: keep personal notes and memories stored locally in portable formats that remain accessible offline without vendor lock-in.",
      room: "identity_chamber",
      category: "goal",
      subject: "Personal Principles",
      tags: ["local-first", "privacy", "ownership", "goal"],
      captureDate: "2026-11-30",
      confidence: 0.94,
      evidence:
        "User-confirmed principle: the user owns their memories and controls what is retained.",
      epistemicStatus: "directly_stated",
      confirmationStatus: "approved",
      relatedMemoryIds: ["mem_seed_chunked_deletion"],
      fingerprint: "identity_chamber:own-personal-knowledge-in-open-local-formats",
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "mem_seed_unsorted_example",
      title: "Verify LiFePO4 vs Li-ion Charge Cutoff Voltage",
      content:
        "Note mentions checking whether LiFePO4 cells charge to 3.65V or 4.2V per cell before wiring a solar battery charger.",
      room: "unsorted_hall",
      category: "uncertain",
      subject: "Electronics",
      tags: ["battery", "electronics", "verification-needed"],
      captureDate: "2026-12-01",
      confidence: 0.58,
      evidence:
        "Speaker explicitly expressed uncertainty between 3.65V and 4.2V.",
      epistemicStatus: "uncertain_interpretation",
      confirmationStatus: "pending",
      reviewReason:
        "Speaker expressed uncertainty about exact cell chemistry voltage (LiFePO4 nominal max is 3.65V, whereas standard Li-ion is 4.2V). Confirm before moving to Knowledge Library.",
      relatedMemoryIds: [],
      fingerprint: "unsorted_hall:verify-lifepo4-vs-li-ion-charge-cutoff-voltage",
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const relationships: MemoryRelationship[] = [
    {
      id: "rel_seed_1",
      sourceMemoryId: "mem_seed_brain_castle_android",
      targetMemoryId: "mem_seed_sqlite_wal",
      type: "supports",
      status: "accepted",
      rationale:
        "Android background audio chunks depend on resilient SQLite WAL persistence.",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "rel_seed_2",
      sourceMemoryId: "mem_seed_chunked_deletion",
      targetMemoryId: "mem_seed_sqlite_wal",
      type: "related_to",
      status: "accepted",
      rationale: "Both protect local records against interrupted writes.",
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "rel_seed_3",
      sourceMemoryId: "mem_seed_goal_local_ownership",
      targetMemoryId: "mem_seed_chunked_deletion",
      type: "derived_from",
      status: "accepted",
      rationale:
        "Safe deletion after local verification implements the local ownership principle.",
      createdAt: now,
      updatedAt: now,
    },
  ];

  return { memories, relationships };
}
