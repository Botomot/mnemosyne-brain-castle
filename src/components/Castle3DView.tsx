import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  DoorOpen,
  FileText,
  FolderOpen,
  Layers,
  Link2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Menu,
  Mic,
  Minimize2,
  Network,
  Pause,
  Play,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Square,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  CASTLE_PALACE_IMAGE,
  ROOM_BY_ID,
  ROOM_DEFINITIONS,
} from "../data/rooms";
import { CastleAmbientAudio } from "../services/castleAmbientAudio";
import {
  CastleWorldPlan,
  DrawerDefinition,
  WING_CENTERS,
  buildCastleWorldPlan,
} from "../services/castleWorldPlanner";
import { OBJECT_TYPE_LABELS } from "../services/spatialPlacement";
import {
  BuiltCastleWorld,
  buildLivingCastleArchitecture,
  updateWingStreamingVisibility,
} from "../three/castleEnvironments";
import {
  applyCastleEnvironment,
  createCastleMaterials,
  detectSoftwareGl,
  disposeObjectTree,
} from "../three/castleMaterials";
import {
  EYE_HEIGHT,
  FirstPersonController,
  getCourtyardFacingDoorStandpoint,
} from "../three/firstPersonController";
import { buildMemoryObjectsGroup } from "../three/memoryObjects";
import {
  AudioSession,
  CastleWorldState,
  CastleZoneId,
  ContextEntity,
  ConversationRecord,
  GraphicsPreset,
  Memory,
  MemoryRelationship,
  PermanentRoomId,
  ProcessingJob,
  RoomId,
  SpeakerProfile,
} from "../types/brainCastle";
import { ContextAnchorModal } from "./ContextAnchorModal";
import { DrawerContentsModal } from "./DrawerContentsModal";

interface Castle3DViewProps {
  hasEnteredCastle: boolean;
  memories: Memory[];
  relationships: MemoryRelationship[];
  sessions: AudioSession[];
  jobs: ProcessingJob[];
  conversations: ConversationRecord[];
  contextEntities: ContextEntity[];
  speakerProfiles: SpeakerProfile[];
  worldState: CastleWorldState;
  tempSessionCount: number;
  reducedMotion: boolean;
  lowPerformanceMode: boolean;
  launcherMode?: boolean;
  isNativeAndroidHost?: boolean;
  isRecording?: boolean;
  isRecordingPaused?: boolean;
  supportsPause?: boolean;
  recordingElapsedText?: string;
  recordingChunks?: number;
  liveTranscript?: string;
  liveTranscribeStatus?: string;
  focusTarget: {
    roomId: RoomId | "courtyard";
    memoryId?: string;
    nonce: number;
  } | null;
  onEnterCastle: () => void;
  onEnterRoom: (roomId: RoomId) => void;
  onSelectMemory: (memory: Memory) => void;
  onMoveMemory: (options: {
    memoryId: string;
    targetRoomId: PermanentRoomId;
    targetDrawer: DrawerDefinition;
  }) => Promise<void>;
  onRestoreOriginalLocation: (memoryId: string) => Promise<void>;
  onRetryJob: (jobId: string, useDemo?: boolean) => Promise<void>;
  onDeleteSessionAudio: (sessionId: string) => Promise<void>;
  onDeleteSessionAndJob: (sessionId: string, jobId?: string) => Promise<void>;
  onSaveWorldState: (next: CastleWorldState) => Promise<void>;
  onSwitchTo2D: () => void;
  onOpenConstellation: () => void;
  onReclusterMemories: () => Promise<void>;
  onOpenCapture: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenSpeakerManager?: (focusSpeakerId?: string) => void;
  onOpenTranscriptArchive?: () => void;
  onToggleLauncherMode?: () => void;
  onPauseRecording?: () => void;
  onResumeRecording?: () => void;
  onStopRecording?: () => void;
}

interface CrosshairTarget {
  kind: "door" | "drawer" | "memory" | "context_entity";
  label: string;
  doorId?: string;
  drawerId?: string;
  memoryId?: string;
  contextEntityId?: string;
  roomId?: RoomId;
}

const ZONE_DISPLAY_NAMES: Record<CastleZoneId, string> = {
  courtyard: "Castle Courtyard",
  knowledge_library: "Knowledge Library",
  idea_workshop: "Idea Workshop",
  experience_archive: "Experience Archive",
  identity_chamber: "Identity Chamber",
  unsorted_hall: "Unsorted Hall",
  temporary_storage: "Temporary Vault",
};

export const Castle3DView: React.FC<Castle3DViewProps> = ({
  hasEnteredCastle,
  memories,
  relationships,
  sessions,
  jobs,
  conversations,
  contextEntities,
  speakerProfiles,
  worldState,
  reducedMotion,
  lowPerformanceMode,
  launcherMode = false,
  isRecording = false,
  isRecordingPaused = false,
  supportsPause = false,
  recordingElapsedText = "00:00",
  recordingChunks = 0,
  liveTranscript = "",
  liveTranscribeStatus = "",
  focusTarget,
  onEnterCastle,
  onEnterRoom,
  onSelectMemory,
  onMoveMemory,
  onRestoreOriginalLocation,
  onRetryJob,
  onDeleteSessionAudio,
  onDeleteSessionAndJob,
  onSaveWorldState,
  onSwitchTo2D,
  onOpenConstellation,
  onReclusterMemories,
  onOpenCapture,
  onOpenSearch,
  onOpenSettings,
  onOpenSpeakerManager,
  onOpenTranscriptArchive,
  onToggleLauncherMode,
  onPauseRecording,
  onResumeRecording,
  onStopRecording,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const minimapPlayerRef = useRef<SVGGElement | null>(null);

  const effectivePreset: GraphicsPreset = lowPerformanceMode
    ? "low"
    : worldState.graphicsPreset;

  const [activeZone, setActiveZone] = useState<CastleZoneId>(
    worldState.activeRoomId || "courtyard"
  );
  const [openDoorIds, setOpenDoorIds] = useState<string[]>(
    worldState.openDoorIds || []
  );
  const [showRelationships, setShowRelationships] = useState<boolean>(
    worldState.showRelationships ?? true
  );
  const [showMinimap, setShowMinimap] = useState<boolean>(
    worldState.showMinimap ?? true
  );
  const [ambientMuted, setAmbientMuted] = useState<boolean>(
    worldState.ambientAudioMuted ?? false
  );
  const [roomAudioMuteMap, setRoomAudioMuteMap] = useState<
    Record<string, boolean>
  >(worldState.audioMutedByRoom ?? {});
  const [menuOpen, setMenuOpen] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [selectedObjectMemoryId, setSelectedObjectMemoryId] = useState<
    string | null
  >(focusTarget?.memoryId ?? null);
  const [activeDrawerId, setActiveDrawerId] = useState<string | null>(null);
  const [activeContextEntityId, setActiveContextEntityId] = useState<
    string | null
  >(null);
  const [crosshairTarget, setCrosshairTarget] =
    useState<CrosshairTarget | null>(null);
  const [reclustering, setReclustering] = useState(false);

  // Virtual Joystick visual knob offset
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const joyOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(
    null
  );

  const hasEnteredRef = useRef(hasEnteredCastle);
  hasEnteredRef.current = hasEnteredCastle;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const openDoorSetRef = useRef<Set<string>>(new Set(openDoorIds));
  openDoorSetRef.current = new Set(openDoorIds);
  const worldStateRef = useRef(worldState);
  worldStateRef.current = worldState;
  const onSaveWorldStateRef = useRef(onSaveWorldState);
  onSaveWorldStateRef.current = onSaveWorldState;

  const ambientAudioRef = useRef<CastleAmbientAudio | null>(null);
  if (!ambientAudioRef.current) {
    ambientAudioRef.current = new CastleAmbientAudio();
  }

  // Deterministic procedural world plan driven directly by real IndexedDB records
  const worldPlan: CastleWorldPlan = useMemo(
    () =>
      buildCastleWorldPlan({
        memories,
        relationships,
        contextEntities,
        sessions,
        jobs,
      }),
    [memories, relationships, contextEntities, sessions, jobs]
  );

  const worldPlanRef = useRef(worldPlan);
  worldPlanRef.current = worldPlan;

  const controllerRef = useRef<FirstPersonController | null>(null);
  if (!controllerRef.current) {
    const ctrl = new FirstPersonController();
    ctrl.hydrate({
      position: worldState.playerPosition,
      yaw: worldState.playerYaw,
      pitch: worldState.playerPitch,
      activeZone: worldState.activeRoomId,
      activeFloor: worldState.activeFloor,
    });
    ctrl.ensureClearOfColliders(worldPlan, new Set(worldState.openDoorIds));
    controllerRef.current = ctrl;
  }

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    archGroup: THREE.Group;
    dynamicGroup: THREE.Group;
    builtWorld: BuiltCastleWorld | null;
    requestRender: () => void;
    renderer: THREE.WebGLRenderer;
  } | null>(null);

  const persistWorldProgress = useCallback(
    (overrides?: Partial<CastleWorldState>) => {
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      const nextState: CastleWorldState = {
        ...worldStateRef.current,
        playerPosition: [
          Number(ctrl.position.x.toFixed(2)),
          Number(ctrl.position.y.toFixed(2)),
          Number(ctrl.position.z.toFixed(2)),
        ],
        playerYaw: Number(ctrl.yaw.toFixed(3)),
        playerPitch: Number(ctrl.pitch.toFixed(3)),
        activeRoomId: ctrl.activeZone,
        activeFloor: ctrl.activeFloor,
        openDoorIds: Array.from(openDoorSetRef.current),
        roomExpansions: worldPlanRef.current.roomExpansions,
        ambientAudioMuted: ambientMuted,
        audioMutedByRoom: roomAudioMuteMap,
        showMinimap,
        showRelationships,
        ...overrides,
        updatedAt: new Date().toISOString(),
      };
      void onSaveWorldStateRef.current(nextState).catch(() => {});
    },
    [ambientMuted, roomAudioMuteMap, showMinimap, showRelationships]
  );

  const toggleDoor = useCallback(
    (doorId: string, forceOpen?: boolean) => {
      const next = new Set(openDoorSetRef.current);
      const willOpen = forceOpen !== undefined ? forceOpen : !next.has(doorId);
      if (willOpen) {
        next.add(doorId);
      } else {
        next.delete(doorId);
      }
      const arr = Array.from(next);
      setOpenDoorIds(arr);

      const refs = sceneRefs.current;
      const doorAnim = refs?.builtWorld?.doorRefs.get(doorId);
      if (doorAnim) {
        doorAnim.targetAngle = willOpen ? -Math.PI * 0.48 : 0;
        doorAnim.pivot.traverse((obj) => {
          obj.userData.occludesRay = !willOpen;
        });
        refs?.requestRender();
      }
      controllerRef.current?.ensureClearOfColliders(worldPlanRef.current, next);
      ambientAudioRef.current?.playInteractionChime("door");
      persistWorldProgress({ openDoorIds: arr });
    },
    [persistWorldProgress]
  );

  const openDrawerIn3D = useCallback((drawerId: string) => {
    const refs = sceneRefs.current;
    if (refs?.builtWorld) {
      for (const [id, dRef] of refs.builtWorld.drawerRefs.entries()) {
        dRef.isOpen = id === drawerId;
      }
      refs.requestRender();
    }
    ambientAudioRef.current?.playInteractionChime("drawer");
    setActiveDrawerId(drawerId);
  }, []);

  const walkToZone = useCallback(
    (zoneId: CastleZoneId, targetMemoryId?: string) => {
      const ctrl = controllerRef.current;
      const refs = sceneRefs.current;
      if (!ctrl || !refs) return;

      setMenuOpen(false);
      if (zoneId === "courtyard") {
        ctrl.glideToWorld([0, EYE_HEIGHT, 9.0], [0, 1.8, -2]);
        setActiveZone("courtyard");
        refs.requestRender();
        return;
      }

      const wing = worldPlanRef.current.wings[zoneId];
      if (!wing) return;

      // Ensure doorway is open so collision/navigation is completely clear
      if (!openDoorSetRef.current.has(wing.door.id)) {
        toggleDoor(wing.door.id, true);
      }

      if (targetMemoryId) {
        const slotPos = worldPlanRef.current.memoryPositions.get(targetMemoryId);
        if (slotPos) {
          const toCenterX = wing.center[0] - slotPos[0];
          const toCenterZ = wing.center[2] - slotPos[2];
          const len = Math.max(0.1, Math.hypot(toCenterX, toCenterZ));
          const standX = slotPos[0] + (toCenterX / len) * 2.1;
          const standZ = slotPos[2] + (toCenterZ / len) * 2.1;
          const isUpperDeck = slotPos[1] > wing.center[1] + 3.0;
          const standY = isUpperDeck
            ? wing.center[1] + 4.2 + EYE_HEIGHT
            : wing.center[1] + EYE_HEIGHT;
          ctrl.glideToWorld(
            [standX, standY, standZ],
            [slotPos[0], slotPos[1], slotPos[2]]
          );
          setActiveZone(zoneId);
          refs.requestRender();
          return;
        }
      }

      const stand = getCourtyardFacingDoorStandpoint(wing);
      ctrl.glideToWorld(stand.pos, stand.lookAt);
      setActiveZone(zoneId);
      refs.requestRender();
    },
    [toggleDoor]
  );

  // Sync ambient audio state with zone & mute settings
  useEffect(() => {
    ambientAudioRef.current?.setZone(activeZone);
    ambientAudioRef.current?.setMuted(ambientMuted, roomAudioMuteMap);
  }, [activeZone, ambientMuted, roomAudioMuteMap]);

  useEffect(() => {
    return () => {
      ambientAudioRef.current?.dispose();
    };
  }, []);

  // Respond to external Search -> "Locate in 3D"
  useEffect(() => {
    if (!focusTarget) return;
    if (focusTarget.memoryId) {
      setSelectedObjectMemoryId(focusTarget.memoryId);
    } else {
      setSelectedObjectMemoryId(null);
    }
    if (hasEnteredCastle) {
      walkToZone(focusTarget.roomId, focusTarget.memoryId);
    }
  }, [focusTarget, hasEnteredCastle, walkToZone]);

  // Execute interaction on a CrosshairTarget (shared by screen tap and HUD Interact button)
  const activateTarget = useCallback(
    (target: CrosshairTarget) => {
      ambientAudioRef.current?.start();
      if (target.kind === "door" && target.doorId) {
        toggleDoor(target.doorId);
        return;
      }
      if (target.kind === "drawer" && target.drawerId) {
        openDrawerIn3D(target.drawerId);
        return;
      }
      if (target.kind === "memory" && target.memoryId) {
        ambientAudioRef.current?.playInteractionChime("object");
        setSelectedObjectMemoryId(target.memoryId);
        return;
      }
      if (target.kind === "context_entity" && target.contextEntityId) {
        ambientAudioRef.current?.playInteractionChime("object");
        setActiveContextEntityId(target.contextEntityId);
      }
    },
    [openDrawerIn3D, toggleDoor]
  );

  const activateTargetRef = useRef(activateTarget);
  activateTargetRef.current = activateTarget;

  // Desktop keyboard movement + E/Escape bindings
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      if (e.key === "Escape") {
        setMenuOpen(false);
        setSelectedObjectMemoryId(null);
        setActiveDrawerId(null);
        setActiveContextEntityId(null);
        return;
      }
      if (!hasEnteredRef.current) return;
      if (e.code === "KeyE" && crosshairTarget) {
        activateTargetRef.current(crosshairTarget);
        return;
      }
      controllerRef.current?.handleKeyDown(e.code);
      sceneRefs.current?.requestRender();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      controllerRef.current?.handleKeyUp(e.code);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [crosshairTarget]);

  // Initialize Three.js WebGLRenderer & First-Person Loop
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl() || effectivePreset === "low";
    const width = Math.max(300, container.clientWidth);
    const height = Math.max(340, container.clientHeight);
    const aspect = width / height;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#0b0e18");
    scene.fog = new THREE.FogExp2("#0b0e18", effectivePreset === "low" ? 0.014 : 0.0088);

    const camera = new THREE.PerspectiveCamera(
      aspect < 0.85 ? 64 : 56,
      aspect,
      0.14,
      140
    );

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: isSoftwareGl ? "low-power" : "high-performance",
    });
    const maxDpr = effectivePreset === "high" ? 2 : effectivePreset === "medium" ? 1.5 : 1;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, maxDpr)
    );
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    const disposeEnv = applyCastleEnvironment(renderer, scene);
    const materials = createCastleMaterials();

    // Twilight hemisphere & moonlight key light
    const hemi = new THREE.HemisphereLight("#8299d6", "#1d1612", 0.78);
    scene.add(hemi);

    const moonLight = new THREE.DirectionalLight("#cddcff", 1.15);
    moonLight.position.set(-22, 36, 26);
    if (renderer.shadowMap.enabled) {
      moonLight.castShadow = true;
      moonLight.shadow.mapSize.set(1024, 1024);
      moonLight.shadow.camera.near = 4;
      moonLight.shadow.camera.far = 110;
      const d = 42;
      moonLight.shadow.camera.left = -d;
      moonLight.shadow.camera.right = d;
      moonLight.shadow.camera.top = d;
      moonLight.shadow.camera.bottom = -d;
      moonLight.shadow.bias = -0.0005;
    }
    scene.add(moonLight);

    const courtyardGlow = new THREE.PointLight("#ffb866", 1.7, 30, 1.5);
    courtyardGlow.position.set(0, 5.8, 0);
    scene.add(courtyardGlow);

    const archGroup = new THREE.Group();
    const dynamicGroup = new THREE.Group();
    scene.add(archGroup, dynamicGroup);

    let rafId = 0;
    let needsRender = true;
    const requestRender = () => {
      needsRender = true;
    };

    sceneRefs.current = {
      scene,
      camera,
      archGroup,
      dynamicGroup,
      builtWorld: null,
      requestRender,
      renderer,
    };

    // Dedicated Layer-1 Raycaster & Occlusion-Aware Target Selection
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const rayTargets = [dynamicGroup, archGroup];
    const pointerNdc = new THREE.Vector2();
    const centerNdc = new THREE.Vector2(0, 0);
    let lookPointerId: number | null = null;
    let lastLookX = 0;
    let lastLookY = 0;
    let downX = 0;
    let downY = 0;

    const extractTarget = (hits: THREE.Intersection[]): CrosshairTarget | null => {
      for (const h of hits) {
        if (h.distance > 7.5) return null;
        const ud = h.object.userData;
        if (ud?.occludesRay) {
          if (ud.interactKind === "door") {
            return {
              kind: "door",
              label: String(ud.interactLabel || "Interact"),
              doorId: ud.doorId,
              roomId: ud.roomId,
            };
          }
          // Solid wall/corridor/pillar blocks targeting objects behind it
          return null;
        }
        if (!ud || !ud.interactKind) continue;
        return {
          kind: ud.interactKind,
          label: String(ud.interactLabel || "Interact"),
          doorId: ud.doorId,
          drawerId: ud.drawerId,
          memoryId: ud.memoryId,
          contextEntityId: ud.contextEntityId,
          roomId: ud.roomId,
        };
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (!hasEnteredRef.current) return;
      ambientAudioRef.current?.start();
      if (lookPointerId === null) {
        lookPointerId = e.pointerId;
        lastLookX = e.clientX;
        lastLookY = e.clientY;
        downX = e.clientX;
        downY = e.clientY;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!hasEnteredRef.current || lookPointerId !== e.pointerId) return;
      const dx = e.clientX - lastLookX;
      const dy = e.clientY - lastLookY;
      lastLookX = e.clientX;
      lastLookY = e.clientY;
      controllerRef.current?.applyLookDelta(dx, dy);
      requestRender();
    };

    const onPointerUp = (e: PointerEvent) => {
      if (lookPointerId === e.pointerId) {
        lookPointerId = null;
      }
      if (!hasEnteredRef.current) return;
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (dist > 9) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(rayTargets, true);
      const target = extractTarget(hits);
      if (target) {
        activateTargetRef.current(target);
      }
    };

    const dom = renderer.domElement;
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerUp);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    dom.addEventListener("webglcontextlost", onContextLost);
    dom.addEventListener("webglcontextrestored", onContextRestored);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, entry.contentRect.width);
        const h = Math.max(340, entry.contentRect.height);
        const nextAspect = w / h;
        camera.fov = nextAspect < 0.85 ? 64 : 56;
        camera.aspect = nextAspect;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    resizeObserver.observe(container);

    let lastTime = performance.now();
    let frameAccum = 0;
    let crosshairAccum = 0;
    let saveAccum = 0;
    let lastReportedZone: CastleZoneId = activeZone;
    let lastCrosshairKey = "";

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const ctrl = controllerRef.current!;
      const built = sceneRefs.current?.builtWorld;

      if (isSoftwareGl && !ctrl.isMoving() && !needsRender) {
        frameAccum += dt;
        if (frameAccum < 0.1) return;
        frameAccum = 0;
      }

      if (!hasEnteredRef.current) {
        // Serene opening exterior vista over the living castle
        const t = reducedMotionRef.current ? 0 : now * 0.00018;
        camera.position.set(Math.sin(t) * 7.0, 13.5, 44 - Math.cos(t) * 1.5);
        camera.lookAt(0, 3.2, -6);
        needsRender = true;
      } else {
        const moved = ctrl.update(
          dt,
          camera,
          worldPlanRef.current,
          openDoorSetRef.current,
          reducedMotionRef.current
        );
        if (moved) {
          needsRender = true;
          saveAccum += dt;
          if (saveAccum > 1.8) {
            saveAccum = 0;
            persistWorldProgress();
          }
        }

        if (ctrl.activeZone !== lastReportedZone) {
          lastReportedZone = ctrl.activeZone;
          setActiveZone(ctrl.activeZone);
        }

        // Update minimap SVG player triangle directly without React re-renders
        if (minimapPlayerRef.current) {
          const mapX = 64 + ctrl.position.x * 1.55;
          const mapY = 64 + ctrl.position.z * 1.55;
          const deg = THREE.MathUtils.radToDeg(-ctrl.yaw);
          minimapPlayerRef.current.setAttribute(
            "transform",
            `translate(${mapX.toFixed(1)}, ${mapY.toFixed(1)}) rotate(${deg.toFixed(1)})`
          );
        }

        // Animate hinged doors & sliding drawers smoothly
        if (built) {
          for (const d of built.doorRefs.values()) {
            if (Math.abs(d.currentAngle - d.targetAngle) > 0.005) {
              d.currentAngle = THREE.MathUtils.damp(
                d.currentAngle,
                d.targetAngle,
                10,
                dt
              );
              d.pivot.rotation.y = d.currentAngle;
              needsRender = true;
            }
          }
          for (const dr of built.drawerRefs.values()) {
            const targetZ = dr.baseZ + (dr.isOpen ? 0.36 : 0);
            if (Math.abs(dr.slideGroup.position.z - targetZ) > 0.004) {
              dr.slideGroup.position.z = THREE.MathUtils.damp(
                dr.slideGroup.position.z,
                targetZ,
                12,
                dt
              );
              needsRender = true;
            }
          }

          // Distance-based wing LOD culling for mobile GPUs
          updateWingStreamingVisibility(
            built.wingHandles,
            ctrl.position,
            effectivePreset
          );

          if (!reducedMotionRef.current && !isSoftwareGl) {
            for (const item of built.animatedParts) {
              item.object.rotation[item.axis] += item.speed * dt;
            }
            needsRender = true;
          }
        }

        // Throttled center-screen crosshair raycast (10 Hz) using Layer 1 & wall occlusion
        crosshairAccum += dt;
        if (crosshairAccum >= 0.1) {
          crosshairAccum = 0;
          raycaster.setFromCamera(centerNdc, camera);
          const hits = raycaster.intersectObjects(rayTargets, true);
          const found = extractTarget(hits);
          const nextKey = found
            ? `${found.kind}:${found.doorId || found.drawerId || found.memoryId || found.contextEntityId}`
            : "";
          if (nextKey !== lastCrosshairKey) {
            lastCrosshairKey = nextKey;
            setCrosshairTarget(found);
          }
        }
      }

      if (needsRender) {
        renderer.render(scene, camera);
        needsRender = false;
      }
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerUp);
      dom.removeEventListener("webglcontextlost", onContextLost);
      dom.removeEventListener("webglcontextrestored", onContextRestored);
      disposeObjectTree(archGroup);
      disposeObjectTree(dynamicGroup);
      materials.dispose();
      disposeEnv();
      renderer.dispose();
      if (dom.parentNode === container) {
        container.removeChild(dom);
      }
      sceneRefs.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectivePreset, reducedMotion]);

  // Rebuild architecture smoothly when database thresholds expand rooms or speaker portraits update
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;
    const materials = createCastleMaterials();

    while (refs.archGroup.children.length > 0) {
      const child = refs.archGroup.children[0];
      refs.archGroup.remove(child);
      disposeObjectTree(child);
    }
    if (refs.builtWorld) {
      refs.builtWorld.disposableTextures.forEach((t) => t.dispose());
    }

    const built = buildLivingCastleArchitecture({
      plan: worldPlan,
      mat: materials,
      memories,
      sessions,
      jobs,
      speakerProfiles,
      openDoorIds,
      enableShadows: refs.renderer.shadowMap.enabled,
    });
    refs.builtWorld = built;
    refs.archGroup.add(built.castleGroup);
    refs.requestRender();

    return () => {
      materials.dispose();
      built.disposableTextures.forEach((t) => t.dispose());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [worldPlan, speakerProfiles]);

  // Synchronize real IndexedDB memory objects, vault canisters, context plaques & relationship links
  useEffect(() => {
    const refs = sceneRefs.current;
    if (!refs) return;

    while (refs.dynamicGroup.children.length > 0) {
      const child = refs.dynamicGroup.children[0];
      refs.dynamicGroup.remove(child);
      disposeObjectTree(child);
    }

    const { objectsGroup, threadsGroup } = buildMemoryObjectsGroup({
      plan: worldPlan,
      memories,
      relationships,
      sessions,
      jobs,
      highlightedMemoryId: selectedObjectMemoryId,
      showRelationships,
    });
    refs.dynamicGroup.add(objectsGroup, threadsGroup);
    refs.requestRender();
  }, [
    worldPlan,
    memories,
    relationships,
    sessions,
    jobs,
    selectedObjectMemoryId,
    showRelationships,
  ]);

  // Virtual thumbstick pointer handlers
  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    ambientAudioRef.current?.start();
    const rect = e.currentTarget.getBoundingClientRect();
    joyOriginRef.current = {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    updateJoyFromClient(e.clientX, e.clientY);
  };

  const updateJoyFromClient = (cx: number, cy: number) => {
    const origin = joyOriginRef.current;
    if (!origin) return;
    const maxR = 38;
    let dx = cx - origin.x;
    let dy = cy - origin.y;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    setJoyKnob({ x: dx, y: dy });
    controllerRef.current?.setJoystickInput(dx / maxR, dy / maxR);
    sceneRefs.current?.requestRender();
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyOriginRef.current?.pointerId !== e.pointerId) return;
    e.stopPropagation();
    updateJoyFromClient(e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyOriginRef.current?.pointerId !== e.pointerId) return;
    e.stopPropagation();
    joyOriginRef.current = null;
    setJoyKnob({ x: 0, y: 0 });
    controllerRef.current?.setJoystickInput(0, 0);
    persistWorldProgress();
  };

  const selectedObjectMemory = useMemo(
    () => memories.find((m) => m.id === selectedObjectMemoryId) ?? null,
    [memories, selectedObjectMemoryId]
  );

  const activeDrawer = useMemo(
    () => worldPlan.drawers.find((d) => d.id === activeDrawerId) ?? null,
    [worldPlan.drawers, activeDrawerId]
  );

  const activeContextEntity = useMemo(
    () => contextEntities.find((e) => e.id === activeContextEntityId) ?? null,
    [contextEntities, activeContextEntityId]
  );

  const handleRecluster = async () => {
    setReclustering(true);
    try {
      await onReclusterMemories();
    } finally {
      setReclustering(false);
      setMenuOpen(false);
    }
  };

  const cycleGraphicsPreset = () => {
    const order: GraphicsPreset[] = ["low", "medium", "high"];
    const next = order[(order.indexOf(effectivePreset) + 1) % order.length];
    persistWorldProgress({ graphicsPreset: next });
  };

  const toggleRoomAudioMute = () => {
    const cur = Boolean(roomAudioMuteMap[activeZone]);
    const nextMap = { ...roomAudioMuteMap, [activeZone]: !cur };
    setRoomAudioMuteMap(nextMap);
    persistWorldProgress({ audioMutedByRoom: nextMap });
  };

  const isCurrentRoomMuted = ambientMuted || Boolean(roomAudioMuteMap[activeZone]);

  return (
    <section
      className="relative h-dvh w-screen overflow-hidden bg-[#0B0E18] select-none"
      aria-label="Brain Castle 3D Memory World"
    >
      {/* Full-Viewport First-Person 3D World Canvas */}
      <div
        ref={containerRef}
        className="h-full w-full touch-none"
        aria-label="Interactive first-person medieval memory castle"
      />

      {/* WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#0B0E18]">
          <img
            src={CASTLE_PALACE_IMAGE}
            alt="Brain Castle illustration"
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
          <div className="relative z-10 max-w-sm px-6 text-center">
            <AlertTriangle className="mx-auto h-8 w-8 text-[#D4A353]" aria-hidden="true" />
            <p className="mt-3 font-display text-2xl font-semibold text-[#F5EFE2]">
              3D Renderer Paused
            </p>
            <p className="mt-1 text-xs text-[#C9C4B8]">
              Your memories remain safely preserved on this device.
            </p>
            {hasEnteredCastle && (
              <button
                type="button"
                onClick={onSwitchTo2D}
                className="mt-4 min-h-[44px] rounded-xl bg-[#D4A353] px-5 py-2 text-xs font-semibold text-[#11131C]"
              >
                Open 2D Castle Atlas
              </button>
            )}
          </div>
        </div>
      )}

      {/* OPENING COVER SCREEN */}
      {!hasEnteredCastle && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-between px-6 py-10 sm:py-14">
          <div className="flex min-h-[36px] items-center justify-center">
            {isRecording && (
              <div
                role="status"
                aria-live="assertive"
                className="flex items-center gap-2.5 rounded-xl border border-rose-500/45 bg-[#190D12]/92 px-3.5 py-1.5 text-xs font-medium text-rose-100"
              >
                <Mic className="h-3.5 w-3.5 text-rose-300" aria-hidden="true" />
                <span className="tabular-nums">
                  {isRecordingPaused ? "Recording Paused" : "Listening"} ·{" "}
                  {recordingElapsedText}
                </span>
              </div>
            )}
          </div>

          <div className="mb-4 flex max-w-xl flex-col items-center text-center sm:mb-8">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.26em] text-[#D4A353]/90 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
              MNEMOSYNE · 1.0
            </div>
            <div className="mb-3 h-px w-16 bg-[#D4A353]/55" aria-hidden="true" />
            <h1 className="font-display text-5xl font-semibold tracking-wide text-[#F7F1E3] drop-shadow-[0_4px_24px_rgba(0,0,0,0.85)] sm:text-6xl">
              Brain Castle
            </h1>
            <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[#CFC8BA] drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)]">
              Walk through living stone corridors, open archive drawers, and explore your persistent memories in first person.
            </p>

            <button
              type="button"
              onClick={() => {
                ambientAudioRef.current?.start();
                onEnterCastle();
              }}
              className="mt-8 inline-flex min-h-[48px] items-center gap-2.5 rounded-xl border border-[#E5B869]/60 bg-[#D4A353] px-7 py-3 text-sm font-semibold tracking-wide text-[#11131C] shadow-[0_8px_30px_rgba(0,0,0,0.65)] transition-colors hover:bg-[#E2B567]"
            >
              <span>Enter Castle</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* FIRST-PERSON EXPLORATION HUD */}
      {hasEnteredCastle && (
        <>
          {/* Center Subtle Crosshair Reticle */}
          <div
            className="pointer-events-none fixed left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
            aria-hidden="true"
          >
            <div
              className={`h-2 w-2 rounded-full border transition-transform ${
                crosshairTarget
                  ? "scale-150 border-[#F2C572] bg-[#D4A353]/70"
                  : "border-white/50 bg-white/15"
              }`}
            />
          </div>

          {/* Top HUD Bar: Left = Current Room + Recording Bar; Right = Audio Mute, Search, Capture, Menu */}
          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex w-full max-w-full items-start justify-between gap-1.5 px-2.5 py-2.5 sm:gap-2 sm:p-4">
            <div className="pointer-events-auto flex min-w-0 flex-1 flex-col items-start gap-2">
              <div className="flex min-w-0 max-w-full items-center gap-1.5 rounded-xl border border-white/12 bg-[#0F131F]/92 px-2.5 py-1.5 shadow-lg sm:gap-2 sm:px-3.5 sm:py-2">
                {activeZone !== "courtyard" && (
                  <button
                    type="button"
                    onClick={() => walkToZone("courtyard")}
                    aria-label="Return to Courtyard"
                    title="Return to Courtyard"
                    className="mr-0.5 shrink-0 text-[#D4A353] hover:text-[#F2C572]"
                  >
                    <Compass className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
                <span className="min-w-0 truncate whitespace-nowrap font-display text-[13px] font-semibold tracking-wide text-[#F5EFE2] sm:text-lg">
                  {ZONE_DISPLAY_NAMES[activeZone]}
                </span>
                {activeZone !== "courtyard" &&
                  worldPlan.roomExpansions[activeZone] > 1 && (
                    <span className="shrink-0 rounded bg-[#252D42] px-1.5 py-0.5 text-[10px] font-medium text-[#D4A353]">
                      Tier {worldPlan.roomExpansions[activeZone]}
                    </span>
                  )}
              </div>

              {isRecording && (
                <div className="flex max-w-[min(86vw,26rem)] flex-col items-start gap-1.5">
                  <div
                    role="status"
                    aria-live="assertive"
                    className="flex flex-wrap items-center gap-1.5 rounded-xl border border-rose-500/45 bg-[#1B0E14]/95 px-2.5 py-1.5 text-xs text-rose-100 shadow-lg sm:px-3"
                  >
                    <Mic className="h-3.5 w-3.5 shrink-0 text-rose-300" aria-hidden="true" />
                    <span className="font-medium tabular-nums">
                      {isRecordingPaused ? "Paused" : "Listening"} ·{" "}
                      {recordingElapsedText} ({recordingChunks})
                    </span>
                    {supportsPause &&
                      (isRecordingPaused ? onResumeRecording : onPauseRecording) && (
                        <button
                          type="button"
                          onClick={
                            isRecordingPaused ? onResumeRecording : onPauseRecording
                          }
                          aria-label={
                            isRecordingPaused ? "Resume recording" : "Pause recording"
                          }
                          className="ml-0.5 inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-white/20 bg-rose-900/60 px-2 py-1 text-[11px] font-semibold"
                        >
                          {isRecordingPaused ? (
                            <Play className="h-3 w-3" />
                          ) : (
                            <Pause className="h-3 w-3" />
                          )}
                        </button>
                      )}
                    {onStopRecording && (
                      <button
                        type="button"
                        onClick={onStopRecording}
                        className="inline-flex min-h-[28px] items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        <span>Stop</span>
                      </button>
                    )}
                  </div>

                  {(liveTranscript || liveTranscribeStatus) && (
                    <div className="w-full rounded-xl border border-rose-500/35 bg-[#120B10]/94 px-3 py-2 text-[11px] leading-snug text-rose-50 shadow-lg">
                      {liveTranscribeStatus && (
                        <div className="mb-0.5 text-[10px] font-medium uppercase tracking-wider text-amber-300/90">
                          {liveTranscribeStatus}
                        </div>
                      )}
                      {liveTranscript && (
                        <p className="line-clamp-3 break-words text-rose-100/95">
                          {liveTranscript.length > 200
                            ? `...${liveTranscript.slice(-200)}`
                            : liveTranscript}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pointer-events-auto relative flex shrink-0 items-center gap-1 sm:gap-2">
              <button
                type="button"
                onClick={() => {
                  const next = !ambientMuted;
                  setAmbientMuted(next);
                  persistWorldProgress({ ambientAudioMuted: next });
                }}
                aria-label={isCurrentRoomMuted ? "Unmute castle ambient sound" : "Mute castle ambient sound"}
                title={isCurrentRoomMuted ? "Ambient audio muted" : "Ambient audio active"}
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-white/15 bg-[#0F131F]/92 p-1.5 text-[#EDE8DC] shadow-lg hover:border-[#D4A353]/60 sm:min-h-[42px] sm:min-w-[42px] sm:p-2"
              >
                {isCurrentRoomMuted ? (
                  <VolumeX className="h-4 w-4 text-[#8E95A8]" aria-hidden="true" />
                ) : (
                  <Volume2 className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSearch();
                }}
                aria-label="Search the castle"
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-white/15 bg-[#0F131F]/92 px-2 py-1.5 text-xs font-medium text-[#F5EFE2] shadow-lg hover:border-[#D4A353]/60 sm:min-h-[42px] sm:gap-2 sm:px-3 sm:py-2"
              >
                <Search className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                <span className="hidden sm:inline">Search</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenCapture();
                }}
                className="flex min-h-[38px] items-center gap-1 whitespace-nowrap rounded-xl bg-[#D4A353] px-2.5 py-1.5 text-[11px] font-semibold text-[#11131C] shadow-lg hover:bg-[#E2B567] sm:min-h-[42px] sm:gap-2 sm:px-3.5 sm:py-2 sm:text-xs"
              >
                <Mic className="h-3.5 w-3.5 sm:h-4 sm:w-4" aria-hidden="true" />
                <span className="sm:hidden">{isRecording ? "Mic" : "Capture"}</span>
                <span className="hidden sm:inline">
                  {isRecording ? "Mic Active" : "Capture"}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Castle options and world controls"
                aria-expanded={menuOpen}
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-white/15 bg-[#0F131F]/92 p-1.5 text-[#EDE8DC] shadow-lg hover:border-[#D4A353]/60 sm:min-h-[42px] sm:min-w-[42px] sm:p-2"
              >
                {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
              </button>

              {/* World Menu Popover */}
              {menuOpen && (
                <div className="absolute right-0 top-[50px] z-30 w-64 overflow-hidden rounded-xl border border-[#2C334A] bg-[#101420] py-1.5 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => walkToZone("courtyard")}
                    className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <Compass className="h-4 w-4 text-[#D4A353]" />
                    <span>Return to Courtyard</span>
                  </button>

                  {activeZone !== "courtyard" && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onEnterRoom(activeZone);
                      }}
                      className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                    >
                      <FolderOpen className="h-4 w-4 text-[#D4A353]" />
                      <span>Open {ROOM_BY_ID[activeZone].shortName} Index</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const next = !showMinimap;
                      setShowMinimap(next);
                      persistWorldProgress({ showMinimap: next });
                      setMenuOpen(false);
                    }}
                    className="flex min-h-[40px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <span className="flex items-center gap-3">
                      <MapIcon className="h-4 w-4 text-[#D4A353]" />
                      <span>Castle Minimap</span>
                    </span>
                    <span className="text-[11px] text-[#9CA3B8]">
                      {showMinimap ? "Shown" : "Hidden"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !showRelationships;
                      setShowRelationships(next);
                      persistWorldProgress({ showRelationships: next });
                      setMenuOpen(false);
                    }}
                    className="flex min-h-[40px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <span className="flex items-center gap-3">
                      <Link2 className="h-4 w-4 text-[#D4A353]" />
                      <span>3D Memory Threads</span>
                    </span>
                    <span className="text-[11px] text-[#9CA3B8]">
                      {showRelationships ? "Shown" : "Hidden"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={toggleRoomAudioMute}
                    className="flex min-h-[40px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <span className="flex items-center gap-3">
                      <Volume2 className="h-4 w-4 text-[#D4A353]" />
                      <span>Mute This Wing</span>
                    </span>
                    <span className="text-[11px] text-[#9CA3B8]">
                      {roomAudioMuteMap[activeZone] ? "Muted" : "On"}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={cycleGraphicsPreset}
                    className="flex min-h-[40px] w-full items-center justify-between gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <span className="flex items-center gap-3">
                      <SlidersHorizontal className="h-4 w-4 text-[#D4A353]" />
                      <span>3D Graphics Quality</span>
                    </span>
                    <span className="capitalize text-[11px] text-[#D4A353]">
                      {effectivePreset}
                    </span>
                  </button>

                  <div className="my-1 border-t border-white/10" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onSwitchTo2D();
                    }}
                    className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <Layers className="h-4 w-4 text-[#D4A353]" />
                    <span>2D Castle Directory Fallback</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenConstellation();
                    }}
                    className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <Network className="h-4 w-4 text-[#D4A353]" />
                    <span>Memory Constellation</span>
                  </button>

                  <button
                    type="button"
                    disabled={reclustering}
                    onClick={handleRecluster}
                    className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31] disabled:opacity-50"
                  >
                    <RotateCcw className="h-4 w-4 text-[#D4A353]" />
                    <span>
                      {reclustering ? "Organizing Shelves..." : "Cluster Wing Shelves"}
                    </span>
                  </button>

                  {onToggleLauncherMode && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onToggleLauncherMode();
                      }}
                      className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                    >
                      {launcherMode ? (
                        <Minimize2 className="h-4 w-4 text-[#D4A353]" />
                      ) : (
                        <Maximize2 className="h-4 w-4 text-[#D4A353]" />
                      )}
                      <span>
                        {launcherMode ? "Standard Castle Chrome" : "Launcher Home Mode"}
                      </span>
                    </button>
                  )}

                  <div className="my-1 border-t border-white/10" />

                  {onOpenSpeakerManager && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenSpeakerManager();
                      }}
                      className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                    >
                      <Users className="h-4 w-4 text-[#D4A353]" />
                      <span>Speaker Identities &amp; Voice</span>
                    </button>
                  )}

                  {onOpenTranscriptArchive && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenTranscriptArchive();
                      }}
                      className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                    >
                      <FileText className="h-4 w-4 text-[#D4A353]" />
                      <span>Daily Transcripts (Hourly)</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSettings();
                    }}
                    className="flex min-h-[40px] w-full items-center gap-3 px-4 py-2 text-left text-xs font-medium text-[#EDE8DC] hover:bg-[#191F31]"
                  >
                    <Settings className="h-4 w-4 text-[#D4A353]" />
                    <span>Settings, Account &amp; Privacy</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Toggleable Interactive Minimap (Bottom-Right above navigation, click any wing to walk there) */}
          {showMinimap && !selectedObjectMemory && (
            <div className="pointer-events-auto absolute bottom-20 right-3 z-15 rounded-xl border border-white/15 bg-[#0C101B]/90 p-2 shadow-xl">
              <svg
                width="124"
                height="124"
                viewBox="0 0 128 128"
                aria-label="Castle minimap"
                className="block"
              >
                <circle
                  cx="64"
                  cy="64"
                  r="20"
                  fill="#192033"
                  stroke="#D4A353"
                  strokeOpacity="0.45"
                  strokeWidth="1.2"
                  onClick={() => walkToZone("courtyard")}
                  className="cursor-pointer"
                />
                {ROOM_DEFINITIONS.map((room) => {
                  const wc = WING_CENTERS[room.id];
                  const cx = 64 + wc[0] * 1.55;
                  const cy = 64 + wc[2] * 1.55;
                  const isActive = activeZone === room.id;
                  return (
                    <g
                      key={room.id}
                      onClick={() => walkToZone(room.id)}
                      className="cursor-pointer"
                    >
                      <line
                        x1="64"
                        y1="64"
                        x2={cx}
                        y2={cy}
                        stroke={room.accentHex}
                        strokeOpacity="0.28"
                        strokeWidth="1.5"
                      />
                      <rect
                        x={cx - 8}
                        y={cy - 8}
                        width="16"
                        height="16"
                        rx="3"
                        fill={isActive ? room.accentHex : "#1A2236"}
                        stroke={room.accentHex}
                        strokeWidth={isActive ? "1.8" : "1"}
                      />
                    </g>
                  );
                })}
                {/* Live Player Orientation Arrow */}
                <g ref={minimapPlayerRef} transform="translate(64, 78)">
                  <polygon points="0,-5 4,4 -4,4" fill="#F7F1E3" />
                </g>
              </svg>
            </div>
          )}

          {/* Contextual Interact Button when aiming near a Door, Drawer, Memory, or Context Anchor */}
          {crosshairTarget && !selectedObjectMemory && (
            <div className="pointer-events-none absolute bottom-32 left-1/2 z-20 -translate-x-1/2">
              <button
                type="button"
                onClick={() => activateTarget(crosshairTarget)}
                className="pointer-events-auto flex min-h-[42px] items-center gap-2 rounded-xl border border-[#D4A353]/70 bg-[#111522]/95 px-4 py-2 text-xs font-semibold text-[#F7F1E3] shadow-2xl hover:bg-[#191F32]"
              >
                <DoorOpen className="h-4 w-4 text-[#D4A353]" aria-hidden="true" />
                <span>{crosshairTarget.label}</span>
              </button>
            </div>
          )}

          {/* Bottom-Left Virtual Movement Thumbstick for Mobile Touchscreen Exploration */}
          <div className="pointer-events-auto absolute bottom-20 left-4 z-20 flex flex-col items-center gap-1">
            <div
              onPointerDown={handleJoyDown}
              onPointerMove={handleJoyMove}
              onPointerUp={handleJoyUp}
              onPointerCancel={handleJoyUp}
              role="application"
              aria-label="Movement thumbstick"
              className="relative flex h-24 w-24 touch-none items-center justify-center rounded-full border border-white/20 bg-[#0F1320]/80 shadow-xl"
            >
              <div
                style={{
                  transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)`,
                }}
                className="h-9 w-9 rounded-full border border-[#E5B869]/80 bg-[#D4A353]/85 shadow-md"
              />
            </div>
            <span className="text-[10px] font-medium text-[#B4B9C9] drop-shadow">
              Walk · Drag screen to look
            </span>
          </div>

          {/* Selected 3D Memory Object Quick Whisper Card */}
          {selectedObjectMemory && (
            <div className="absolute bottom-20 left-3 right-3 z-20 mx-auto max-w-sm rounded-xl border border-[#D4A353]/55 bg-[#101420]/96 p-4 shadow-2xl sm:left-auto sm:right-4">
              <div className="flex items-start justify-between gap-2">
                <div className="text-[11px] font-medium text-[#D4A353]">
                  {ROOM_BY_ID[selectedObjectMemory.room].name} ·{" "}
                  {
                    OBJECT_TYPE_LABELS[
                      selectedObjectMemory.location?.objectType ?? "book"
                    ]
                  }
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedObjectMemoryId(null)}
                  aria-label="Dismiss preview"
                  className="text-xs text-[#9CA3B8] hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <h2 className="mt-1 font-display text-xl font-semibold text-[#F5EFE2]">
                {selectedObjectMemory.title}
              </h2>
              {selectedObjectMemory.location && (
                <div className="mt-0.5 flex items-center gap-1 text-[11px] text-[#9CA3B8]">
                  <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>
                    {selectedObjectMemory.location.drawerLabel ||
                      selectedObjectMemory.location.shelfLabel}
                  </span>
                </div>
              )}
              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#C9C4B8]">
                {selectedObjectMemory.content}
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => onSelectMemory(selectedObjectMemory)}
                  className="min-h-[40px] flex-1 rounded-lg bg-[#D4A353] px-3 py-1.5 text-xs font-semibold text-[#11131C] hover:bg-[#E2B567]"
                >
                  Inspect Memory
                </button>
                <button
                  type="button"
                  onClick={() => onEnterRoom(selectedObjectMemory.room)}
                  className="min-h-[40px] rounded-lg border border-white/15 bg-[#191E30] px-3.5 py-1.5 text-xs font-medium text-[#F5EFE2] hover:bg-[#232A42]"
                >
                  Room List
                </button>
              </div>
            </div>
          )}

          {/* Minimal Bottom Wing Navigation Strip */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 p-3 sm:p-4">
            <div className="pointer-events-auto mx-auto flex max-w-4xl items-center gap-1.5 overflow-x-auto rounded-xl border border-white/12 bg-[#0F131F]/92 p-1.5 shadow-2xl">
              <button
                type="button"
                onClick={() => walkToZone("courtyard")}
                className={`flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                  activeZone === "courtyard"
                    ? "bg-[#242B40] text-[#F5EFE2]"
                    : "text-[#C9C4B8] hover:bg-[#1B2032]"
                }`}
              >
                <Compass className="h-3.5 w-3.5 text-[#D4A353]" aria-hidden="true" />
                <span>Courtyard</span>
              </button>
              {ROOM_DEFINITIONS.map((room) => (
                <button
                  key={room.id}
                  type="button"
                  onClick={() => {
                    setSelectedObjectMemoryId(null);
                    walkToZone(room.id);
                  }}
                  className={`flex min-h-[38px] shrink-0 items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    activeZone === room.id
                      ? "bg-[#242B40] text-[#F5EFE2]"
                      : "text-[#EDE8DC] hover:bg-[#1B2032]"
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-xs"
                    style={{ backgroundColor: room.accentHex }}
                    aria-hidden="true"
                  />
                  <span>{room.shortName}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Interactive Drawer Contents Modal (Backed by Real IndexedDB Records) */}
      {activeDrawer && (
        <DrawerContentsModal
          drawer={activeDrawer}
          memories={memories}
          sessions={sessions}
          jobs={jobs}
          onClose={() => setActiveDrawerId(null)}
          onSwitchDrawer={(id) => openDrawerIn3D(id)}
          onInspectMemory={(mem) => onSelectMemory(mem)}
          onMoveMemory={onMoveMemory}
          onRestoreOriginalLocation={onRestoreOriginalLocation}
          onFocusMemoryIn3D={(mem) => {
            setSelectedObjectMemoryId(mem.id);
            walkToZone(mem.room, mem.id);
          }}
          onRetryJob={onRetryJob}
          onDeleteSessionAudio={onDeleteSessionAudio}
          onDeleteSessionAndJob={onDeleteSessionAndJob}
        />
      )}

      {/* Interactive Person / Project Context Anchor Modal */}
      {activeContextEntity && (
        <ContextAnchorModal
          entity={activeContextEntity}
          memories={memories}
          conversations={conversations}
          onClose={() => setActiveContextEntityId(null)}
          onWalkToRoom={(rId) => walkToZone(rId)}
          onInspectMemory={(mem) => onSelectMemory(mem)}
          onOpenSpeakerManager={onOpenSpeakerManager}
        />
      )}
    </section>
  );
};
