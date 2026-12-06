import * as THREE from "three";
import { ROOM_BY_ID } from "../data/rooms";
import { CastleWorldPlan } from "../services/castleWorldPlanner";
import {
  AudioSession,
  Memory,
  MemoryObjectType,
  MemoryRelationship,
  ProcessingJob,
} from "../types/brainCastle";

function buildObjectMesh(
  objectType: MemoryObjectType,
  accentHex: string,
  isHighlighted: boolean,
  isFavorite: boolean,
  isPending: boolean
): THREE.Group {
  const group = new THREE.Group();

  const coverMat = new THREE.MeshStandardMaterial({
    color: accentHex,
    roughness: 0.52,
    metalness: 0.2,
    emissive: isHighlighted ? "#e8bd68" : "#000000",
    emissiveIntensity: isHighlighted ? 0.35 : 0,
  });
  const paperMat = new THREE.MeshStandardMaterial({
    color: "#eadec4",
    roughness: 0.88,
  });
  const goldMat = new THREE.MeshStandardMaterial({
    color: "#cfa052",
    roughness: 0.32,
    metalness: 0.8,
  });

  switch (objectType) {
    case "book":
    case "journal": {
      const cover = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.12), coverMat);
      const pages = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.4, 0.09), paperMat);
      pages.position.x = 0.02;
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 0.13), goldMat);
      spine.position.x = -0.15;
      group.add(cover, pages, spine);
      group.position.y = 0.22;
      break;
    }

    case "manual": {
      const binder = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.15), coverMat);
      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.2, 0.17), goldMat);
      clasp.position.x = 0.16;
      group.add(binder, clasp);
      group.position.y = 0.23;
      break;
    }

    case "blueprint": {
      const roll = new THREE.Mesh(
        new THREE.CylinderGeometry(0.08, 0.08, 0.5, 10),
        new THREE.MeshStandardMaterial({
          color: "#3f5f99",
          roughness: 0.72,
          emissive: isHighlighted ? "#6b92dc" : "#0e192d",
          emissiveIntensity: isHighlighted ? 0.45 : 0.12,
        })
      );
      roll.rotation.z = Math.PI / 2;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.05, 10), goldMat);
      band.rotation.z = Math.PI / 2;
      group.add(roll, band);
      group.position.y = 0.09;
      break;
    }

    case "prototype": {
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.2, 0.24, 0.1, 10),
        goldMat
      );
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshStandardMaterial({
          color: "#d98448",
          emissive: "#b55a24",
          emissiveIntensity: isHighlighted ? 0.7 : 0.26,
          roughness: 0.3,
          metalness: 0.45,
        })
      );
      core.position.y = 0.28;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.02, 8, 16), goldMat);
      ring.position.y = 0.28;
      ring.rotation.x = Math.PI / 3;
      group.add(plinth, core, ring);
      group.position.y = 0.05;
      break;
    }

    case "framed_memory": {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.46, 0.07), goldMat);
      const canvas = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.08), coverMat);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.22), goldMat);
      stand.position.y = -0.22;
      group.add(frame, canvas, stand);
      group.position.y = 0.24;
      break;
    }

    case "artifact": {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.09, 10), goldMat);
      const gem = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.16, 0),
        new THREE.MeshPhysicalMaterial({
          color: "#7f8cd4",
          emissive: "#48569e",
          emissiveIntensity: isHighlighted ? 0.65 : 0.22,
          roughness: 0.18,
          metalness: 0.1,
          transmission: 0.35,
          transparent: true,
          opacity: 0.9,
        })
      );
      gem.position.y = 0.27;
      group.add(base, gem);
      group.position.y = 0.05;
      break;
    }

    case "review_folio":
    default: {
      const sheaf = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.07, 0.3), paperMat);
      const seal = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.07, 0.03, 10),
        new THREE.MeshStandardMaterial({
          color: "#b84e3d",
          emissive: "#5e1f15",
          emissiveIntensity: 0.2,
        })
      );
      seal.position.set(0.07, 0.04, 0.05);
      group.add(sheaf, seal);
      group.position.y = 0.05;
      break;
    }
  }

  if (isPending) {
    const waxSeal = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.06, 0.025, 10),
      new THREE.MeshStandardMaterial({
        color: "#c96e3b",
        emissive: "#7d3d19",
        emissiveIntensity: 0.3,
        roughness: 0.55,
      })
    );
    waxSeal.position.set(0.18, -group.position.y + 0.02, 0.16);
    group.add(waxSeal);
  }

  if (isFavorite) {
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.016, 8, 16), goldMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.52;
    group.add(halo);
  }

  if (isHighlighted) {
    const beacon = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.38, 20),
      new THREE.MeshBasicMaterial({
        color: "#e8be6c",
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
      })
    );
    beacon.rotation.x = -Math.PI / 2;
    beacon.position.y = -group.position.y + 0.015;
    group.add(beacon);
  }

  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(0.55, 0.72, 0.55),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = 0.24;
  group.add(hitProxy);

  return group;
}

function buildContextEntityPlaqueMesh(
  type: "person" | "project" | string,
  label: string
): THREE.Group {
  const g = new THREE.Group();
  const isProject = type === "project";
  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.42, 0.95, 8),
    new THREE.MeshStandardMaterial({ color: "#343b4f", roughness: 0.8 })
  );
  pedestal.position.y = -0.48;

  const orb = new THREE.Mesh(
    isProject ? new THREE.OctahedronGeometry(0.26, 0) : new THREE.IcosahedronGeometry(0.24, 1),
    new THREE.MeshStandardMaterial({
      color: isProject ? "#e59d52" : "#7fa896",
      emissive: isProject ? "#8f4b16" : "#24473a",
      emissiveIntensity: 0.45,
      roughness: 0.28,
      metalness: 0.5,
    })
  );
  orb.position.y = 0.28;

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.34, 0.025, 8, 20),
    new THREE.MeshStandardMaterial({ color: "#cfa052", roughness: 0.32, metalness: 0.82 })
  );
  ring.position.y = 0.28;
  ring.rotation.x = Math.PI / 3;

  const hit = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 1.3, 0.9),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hit.position.y = 0.1;

  g.add(pedestal, orb, ring, hit);
  g.userData.interactLabel = `${isProject ? "Project" : "Person"}: ${label}`;
  return g;
}

function buildVaultCanisterMesh(isFailed: boolean): THREE.Group {
  const g = new THREE.Group();
  const tube = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.14, 0.46, 10),
    new THREE.MeshStandardMaterial({
      color: isFailed ? "#c95649" : "#6ca2e8",
      emissive: isFailed ? "#7a1f16" : "#28579c",
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.4,
    })
  );
  tube.position.y = 0.23;
  const cap = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.06, 10),
    new THREE.MeshStandardMaterial({ color: "#cfa052", metalness: 0.8, roughness: 0.3 })
  );
  cap.position.y = 0.48;
  g.add(tube, cap);
  return g;
}

export function buildMemoryObjectsGroup(options: {
  plan: CastleWorldPlan;
  memories: Memory[];
  relationships: MemoryRelationship[];
  sessions: AudioSession[];
  jobs: ProcessingJob[];
  highlightedMemoryId: string | null;
  showRelationships: boolean;
}): {
  objectsGroup: THREE.Group;
  threadsGroup: THREE.Group;
  positionByMemoryId: Map<string, [number, number, number]>;
} {
  const {
    plan,
    memories,
    relationships,
    sessions,
    jobs,
    highlightedMemoryId,
    showRelationships,
  } = options;
  const objectsGroup = new THREE.Group();
  const threadsGroup = new THREE.Group();

  const visibleMemories = memories.filter((m) => !m.isArchived);

  // 1. Place real database Memories at their deterministic drawer/shelf world positions
  for (const mem of visibleMemories) {
    const pos = plan.memoryPositions.get(mem.id);
    if (!pos) continue;

    const accent = ROOM_BY_ID[mem.room]?.accentHex || "#D4A353";
    const objType = mem.location?.objectType ?? "book";
    const meshGroup = buildObjectMesh(
      objType,
      accent,
      mem.id === highlightedMemoryId,
      Boolean(mem.isFavorite),
      mem.confirmationStatus === "pending"
    );

    meshGroup.position.set(pos[0], pos[1], pos[2]);
    const drawerId = plan.memoryDrawerMap.get(mem.id);
    meshGroup.traverse((child) => {
      child.layers.enable(1);
      child.userData.interactKind = "memory";
      child.userData.memoryId = mem.id;
      child.userData.roomId = mem.room;
      child.userData.drawerId = drawerId;
      child.userData.interactLabel = mem.title;
    });
    objectsGroup.add(meshGroup);
  }

  // 2. Place physical audio canisters in Temporary Vault corresponding 1:1 to real active sessions
  const activeSessions = sessions.filter((s) => s.status !== "deleted");
  const vaultWing = plan.wings.temporary_storage;
  if (vaultWing && activeSessions.length > 0) {
    const cos = Math.cos(vaultWing.portalYaw);
    const sin = Math.sin(vaultWing.portalYaw);
    activeSessions.slice(0, 12).forEach((sess, i) => {
      const job = jobs.find((j) => j.sessionId === sess.id);
      const isFailed = job?.status === "failed" || sess.status === "failed";
      const canister = buildVaultCanisterMesh(isFailed);
      const lx = -3.8 + (i % 6) * 1.4;
      const lz = -3.3 + Math.floor(i / 6) * 0.45;
      const wx = vaultWing.center[0] + lx * cos + lz * sin;
      const wz = vaultWing.center[2] - lx * sin + lz * cos;
      canister.position.set(wx, vaultWing.center[1] + 1.24, wz);
      canister.traverse((c) => {
        c.layers.enable(1);
        c.userData.interactKind = "drawer";
        c.userData.drawerId = isFailed ? "temp_failed_jobs" : "temp_transcription_queue";
        c.userData.roomId = "temporary_storage";
        c.userData.interactLabel = `Audio Session: ${sess.title}`;
      });
      objectsGroup.add(canister);
    });
  }

  // 3. Place real Context Entity Plaques (People & Projects) linking across rooms
  for (const anchor of plan.contextAnchors) {
    const plaque = buildContextEntityPlaqueMesh(
      anchor.entity.type,
      anchor.entity.name
    );
    plaque.position.set(...anchor.worldPosition);
    plaque.traverse((c) => {
      c.layers.enable(1);
      c.userData.interactKind = "context_entity";
      c.userData.contextEntityId = anchor.entity.id;
      c.userData.roomId = anchor.roomId;
      c.userData.interactLabel = `${anchor.entity.type === "project" ? "Project" : "Person"}: ${anchor.entity.name}`;
    });
    objectsGroup.add(plaque);
  }

  // 4. Contextual Architecture Links: Confirmed (Solid Gilded Arch) vs AI-Suggested (Translucent Bead Thread)
  if (showRelationships) {
    for (const rel of relationships) {
      if (rel.status === "rejected") continue;
      const p1 = plan.memoryPositions.get(rel.sourceMemoryId);
      const p2 = plan.memoryPositions.get(rel.targetMemoryId);
      if (!p1 || !p2) continue;

      const start = new THREE.Vector3(p1[0], p1[1] + 0.35, p1[2]);
      const end = new THREE.Vector3(p2[0], p2[1] + 0.35, p2[2]);
      const dist = start.distanceTo(end);
      const mid = start.clone().lerp(end, 0.5);
      mid.y += Math.min(7.5, Math.max(1.6, dist * 0.24));

      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);

      if (rel.status === "accepted") {
        // Confirmed link -> solid warm gold conduit
        const tubeGeo = new THREE.TubeGeometry(curve, 22, 0.032, 6, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: "#d4a353",
          transparent: true,
          opacity: 0.62,
        });
        const arc = new THREE.Mesh(tubeGeo, tubeMat);
        arc.userData.relationshipId = rel.id;
        threadsGroup.add(arc);
      } else {
        // AI-Suggested link -> distinct dotted translucent beads (never auto-promoted)
        const beadCount = Math.min(18, Math.max(6, Math.floor(dist * 1.1)));
        const beadGeo = new THREE.SphereGeometry(0.055, 6, 6);
        const beadMat = new THREE.MeshBasicMaterial({
          color: "#8fa2ea",
          transparent: true,
          opacity: 0.46,
        });
        const beads = new THREE.InstancedMesh(beadGeo, beadMat, beadCount);
        const dummy = new THREE.Object3D();
        for (let i = 0; i < beadCount; i++) {
          const pt = curve.getPoint((i + 0.5) / beadCount);
          dummy.position.copy(pt);
          dummy.updateMatrix();
          beads.setMatrixAt(i, dummy.matrix);
        }
        beads.instanceMatrix.needsUpdate = true;
        beads.computeBoundingSphere();
        beads.userData.relationshipId = rel.id;
        threadsGroup.add(beads);
      }
    }
  }

  return {
    objectsGroup,
    threadsGroup,
    positionByMemoryId: plan.memoryPositions,
  };
}
