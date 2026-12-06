import {
  ContextEntityType,
  EpistemicStatus,
  IdeaStatus,
  Memory,
  PermanentRoomId,
  RelationshipType,
  UserSettings,
} from "../types/brainCastle";

export interface ExtractedContextEntityPayload {
  type: ContextEntityType;
  name: string;
  summary: string;
  status?: "active" | "open" | "resolved" | "superseded" | "decided";
}

export interface ExtractedMemoryPayload {
  title: string;
  content: string;
  room: PermanentRoomId;
  category: string;
  subject?: string;
  project?: string;
  speakerLabel?: string;
  tags: string[];
  epistemicStatus: EpistemicStatus;
  confidence: number;
  evidence: string;
  actualEvent?: string;
  aiInterpretation?: string;
  ideaStatus?: IdeaStatus;
  reviewReason?: string;
  possibleDuplicateOfId?: string;
  suggestedRelationships?: Array<{
    targetMemoryId: string;
    type: RelationshipType;
    rationale: string;
  }>;
}

export interface ProviderHealth {
  providerId: string;
  displayName: string;
  online: boolean;
  configured: boolean;
  textModels: string[];
  transcribeModels: string[];
  embeddingModel: string;
}

export interface TranscribeRequest {
  base64Audio: string;
  mimeType: string;
  model: string;
  whisperMode: boolean;
  languageHint?: string;
}

export interface TranscribeResponse {
  transcript: string;
  model: string;
}

export interface ExtractMemoriesRequest {
  transcript: string;
  existingMemories: Pick<Memory, "id" | "title" | "room" | "tags">[];
  model: string;
  includeActionItems: boolean;
  sessionContext: string;
  retrievedContext?: string;
  escalationReason?: string;
}

export interface ExtractMemoriesResponse {
  summary: string;
  discardedLowValueCount: number;
  memories: ExtractedMemoryPayload[];
  contextEntities?: ExtractedContextEntityPayload[];
  model: string;
  usedDemoFallback?: boolean;
}

/**
 * Pluggable AI provider interface so Brain Castle's memory extraction,
 * transcription, and embedding pipeline can swap Gemini for local or alternative
 * providers without changing core storage, castle rooms, or verification logic.
 */
export interface AiMemoryProvider {
  readonly id: string;
  readonly displayName: string;
  checkHealth(): Promise<ProviderHealth>;
  transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse>;
  extractMemories(req: ExtractMemoriesRequest): Promise<ExtractMemoriesResponse>;
  embedTexts(texts: string[]): Promise<number[][] | null>;
}

export class GeminiServerProvider implements AiMemoryProvider {
  readonly id = "gemini_server_proxy";
  readonly displayName = "Google Gemini (Server Proxy)";

  async checkHealth(): Promise<ProviderHealth> {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return {
        providerId: this.id,
        displayName: this.displayName,
        online: false,
        configured: false,
        textModels: ["gemini-4-hydrogen", "gemini-3.1-flash-lite"],
        transcribeModels: ["gemini-3.5-transcribe"],
        embeddingModel: "gemini-embedding-2",
      };
    }
    try {
      const res = await fetch("/api/ai/health");
      if (!res.ok) throw new Error("Health endpoint failed");
      const data = await res.json();
      return {
        providerId: this.id,
        displayName: this.displayName,
        online: true,
        configured: Boolean(data.configured),
        textModels: data.textModels ?? [
          "gemini-4-hydrogen",
          "gemini-3.1-flash-lite",
        ],
        transcribeModels: data.transcribeModels ?? ["gemini-3.5-transcribe"],
        embeddingModel: data.embeddingModel ?? "gemini-embedding-2",
      };
    } catch {
      return {
        providerId: this.id,
        displayName: this.displayName,
        online: false,
        configured: false,
        textModels: ["gemini-4-hydrogen", "gemini-3.1-flash-lite"],
        transcribeModels: ["gemini-3.5-transcribe"],
        embeddingModel: "gemini-embedding-2",
      };
    }
  }

  async transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse> {
    const cleanedBase64 = req.base64Audio.replace(/^data:[^;]+;base64,/i, "").trim();
    if (cleanedBase64.length < 16) {
      const err = new Error("Audio payload was empty before transcription request.");
      (err as Error & { httpStatus?: number }).httpStatus = 400;
      throw err;
    }

    const res = await fetch("/api/ai/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        base64Audio: cleanedBase64,
        mimeType: req.mimeType,
        model: req.model,
        whisperMode: req.whisperMode,
        languageHint: req.languageHint,
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      const err = new Error(
        data?.error || `Audio transcription failed with HTTP ${res.status}.`
      );
      (err as Error & { httpStatus?: number }).httpStatus = res.status;
      throw err;
    }

    const transcript = String(data?.transcript ?? "").trim();
    if (!transcript) {
      const err = new Error(
        "Transcription server returned HTTP 200 with empty transcript text."
      );
      (err as Error & { httpStatus?: number }).httpStatus = 422;
      throw err;
    }

    return {
      transcript,
      model: String(data?.model ?? req.model),
    };
  }

  async extractMemories(
    req: ExtractMemoriesRequest
  ): Promise<ExtractMemoriesResponse> {
    const res = await fetch("/api/ai/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: req.transcript,
        existingMemories: req.existingMemories,
        model: req.model,
        includeActionItems: req.includeActionItems,
        sessionContext: req.sessionContext,
        retrievedContext: req.retrievedContext,
        escalationReason: req.escalationReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(
        data?.error || `Memory extraction failed with HTTP ${res.status}.`
      );
    }
    return {
      summary: String(data.summary ?? ""),
      discardedLowValueCount: Number(data.discardedLowValueCount ?? 0),
      memories: Array.isArray(data.memories) ? data.memories : [],
      contextEntities: Array.isArray(data.contextEntities)
        ? data.contextEntities
        : [],
      model: String(data.model ?? req.model),
      usedDemoFallback: false,
    };
  }

  async embedTexts(texts: string[]): Promise<number[][] | null> {
    if (
      texts.length === 0 ||
      (typeof navigator !== "undefined" && !navigator.onLine)
    ) {
      return null;
    }
    try {
      const res = await fetch("/api/ai/embed", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return Array.isArray(data.embeddings) ? data.embeddings : null;
    } catch {
      return null;
    }
  }
}

export function buildDemoSampleExtraction(
  transcript: string
): ExtractMemoriesResponse {
  const lower = transcript.toLowerCase();

  if (lower.includes("raspberry pi")) {
    return {
      model: "sample-demo-preview",
      usedDemoFallback: true,
      summary:
        "[Demo Mode Preview] Extracted Linux Wi-Fi fix, greenhouse Python idea, and electronics study goal while filtering weather/coffee chatter.",
      discardedLowValueCount: 2,
      memories: [
        {
          title: "Disable wlan0 Power Management on Raspberry Pi",
          content:
            "In Linux systemd on Raspberry Pi Zero 2 W, disabling wlan0 power management via iwconfig prevents overnight Wi-Fi drops and keeps MQTT telemetry alive.",
          room: "knowledge_library",
          category: "technical_knowledge",
          subject: "Embedded Linux",
          tags: ["raspberry-pi", "linux", "wifi", "mqtt"],
          epistemicStatus: "directly_stated",
          confidence: 0.94,
          evidence:
            "disabling power management on wlan0 with iwconfig keeps the MQTT telemetry bridge alive",
        },
        {
          title: "Async Python Greenhouse Monitor with Local SQLite",
          content:
            "Switch the greenhouse sensor polling loop to Python asyncio and buffer readings locally in SQLite before cloud synchronization.",
          room: "idea_workshop",
          category: "project_idea",
          subject: "IoT & Python",
          tags: ["python", "asyncio", "sqlite", "raspberry-pi"],
          epistemicStatus: "directly_stated",
          confidence: 0.91,
          ideaStatus: "exploring",
          evidence:
            "switch the Python sensor polling loop to async asyncio and log readings to SQLite locally",
          suggestedRelationships: [
            {
              targetMemoryId: "mem_seed_sqlite_wal",
              type: "supports",
              rationale:
                "Local SQLite buffering pairs naturally with WAL mode for resilient sensor writes.",
            },
          ],
        },
        {
          title: "Weekend Study Focus: Embedded Linux & Low-Power Electronics",
          content:
            "Declared intention to focus weekend study sessions on embedded Linux and low-power electronics this year.",
          room: "identity_chamber",
          category: "goal",
          subject: "Learning Goals",
          tags: ["embedded-linux", "electronics", "study-goal"],
          epistemicStatus: "directly_stated",
          confidence: 0.86,
          evidence:
            "I want to focus my weekend study on embedded Linux and low-power electronics this year",
        },
      ],
    };
  }

  if (lower.includes("shannon entropy")) {
    return {
      model: "sample-demo-preview",
      usedDemoFallback: true,
      summary:
        "[Demo Mode Preview] Extracted entropy concept and UART common-ground debugging lesson.",
      discardedLowValueCount: 1,
      memories: [
        {
          title: "Shannon and Thermodynamic Entropy Measure Missing State Info",
          content:
            "Both Shannon information entropy and statistical thermodynamic entropy share the same mathematical form because each quantifies missing microscopic state information under a macroscopic constraint.",
          room: "knowledge_library",
          category: "scientific_concept",
          subject: "Physics & Information Theory",
          tags: ["entropy", "thermodynamics", "physics", "information-theory"],
          epistemicStatus: "directly_stated",
          confidence: 0.95,
          evidence:
            "both measure missing microscopic state information given a macroscopic constraint",
        },
        {
          title: "Verify Common Ground Before Debugging UART Firmware",
          content:
            "Always check common ground continuity and voltage levels with a multimeter before debugging serial UART firmware.",
          room: "experience_archive",
          category: "lesson",
          subject: "Hardware Debugging",
          tags: ["uart", "debugging", "electronics", "lesson"],
          epistemicStatus: "directly_stated",
          confidence: 0.96,
          actualEvent:
            "Spent two hours debugging a serial UART issue caused by missing a common ground wire between two boards.",
          aiInterpretation:
            "Checking physical layer prerequisites first saves substantial firmware debugging time.",
          evidence:
            "always verify common ground and voltage levels with a multimeter before touching firmware",
        },
      ],
    };
  }

  return {
    model: "sample-demo-preview",
    usedDemoFallback: true,
    summary:
      "[Demo Mode Preview] Placed uncertain battery voltage note and temporary mood remark into Unsorted Hall for manual review.",
    discardedLowValueCount: 1,
    memories: [
      {
        title: "Verify LiFePO4 Cell Charge Voltage Before Solar Build",
        content:
          "Uncertain recall of 3.65V vs 4.2V charge cutoff for LiFePO4 cells; needs datasheet confirmation before wiring solar charger.",
        room: "unsorted_hall",
        category: "uncertain",
        subject: "Battery Electronics",
        tags: ["lifepo4", "solar", "battery", "needs-review"],
        epistemicStatus: "uncertain_interpretation",
        confidence: 0.55,
        evidence:
          "I think LiFePO4 cells charge to 3.65V or maybe 4.2V per cell—wait, double check that",
        reviewReason:
          "Speaker explicitly asked to double-check conflicting voltage values (3.65V vs 4.2V) and possible duplicate with existing battery note.",
        possibleDuplicateOfId: "mem_seed_unsorted_example",
      },
    ],
  };
}

let activeProvider: AiMemoryProvider = new GeminiServerProvider();

export function getActiveAiProvider(): AiMemoryProvider {
  return activeProvider;
}

export function setActiveAiProvider(provider: AiMemoryProvider): void {
  activeProvider = provider;
}

export function isWhisperSensitivity(settings: UserSettings): boolean {
  return (
    settings.micSensitivityMode === "whisper_boost" ||
    settings.micSensitivityMode === "high"
  );
}
