import * as THREE from "three";
import {
  AudioSession,
  GraphicsPreset,
  Memory,
  ProcessingJob,
  RoomId,
  SpeakerProfile,
} from "../types/brainCastle";
import {
  CastleKnowledgeMetrics,
  CastleWorldPlan,
  DrawerDefinition,
  StairSpec,
  WingGeometrySpec,
  getMemoriesInDrawer,
  getVaultItemsInDrawer,
} from "../services/castleWorldPlanner";
import { CastleMaterialSet, createPlaqueTexture } from "./castleMaterials";

export interface DoorAnimationRef {
  doorId: string;
  pivot: THREE.Group;
  targetAngle: number;
  currentAngle: number;
  occlusionMesh: THREE.Mesh;
}

export interface DrawerAnimationRef {
  drawerId: string;
  slideGroup: THREE.Group;
  baseZ: number;
  isOpen: boolean;
}

export interface WingStreamingHandle {
  roomId: RoomId;
  center: THREE.Vector3;
  detailGroup: THREE.Group;
  roomLight?: THREE.PointLight;
}

export interface BuiltCastleWorld {
  castleGroup: THREE.Group;
  animatedParts: Array<{ object: THREE.Object3D; axis: "y" | "z"; speed: number }>;
  doorRefs: Map<string, DoorAnimationRef>;
  drawerRefs: Map<string, DrawerAnimationRef>;
  wingHandles: WingStreamingHandle[];
  disposableTextures: THREE.Texture[];
}

function markRayOccluder(obj: THREE.Object3D): void {
  obj.layers.enable(1);
  obj.userData.occludesRay = true;
}

function makePillar(
  mat: CastleMaterialSet,
  height = 5.4,
  radius = 0.34,
  wallMat = mat.stoneWall
): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 2.5, 0.36, radius * 2.5),
    mat.stoneTrim
  );
  base.position.y = 0.18;
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.86, radius, height, 10),
    wallMat
  );
  shaft.position.y = height / 2 + 0.36;
  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(radius * 2.7, 0.34, radius * 2.7),
    mat.stoneTrim
  );
  cap.position.y = height + 0.52;
  g.add(base, shaft, cap);
  return g;
}

function makeTurret(
  mat: CastleMaterialSet,
  height = 9.2,
  radius = 1.35,
  withSpire = true
): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.94, radius, height, 12),
    mat.stoneWall
  );
  body.position.y = height / 2;
  g.add(body);

  const collar = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 1.12, radius * 1.05, 0.58, 12),
    mat.stoneTrim
  );
  collar.position.y = height + 0.28;
  g.add(collar);

  if (withSpire) {
    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(radius * 1.24, 2.8, 12),
      mat.slateRoof
    );
    roof.position.y = height + 1.88;
    const finial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.06, 0.6, 6),
      mat.brass
    );
    finial.position.y = height + 3.45;
    g.add(roof, finial);
  } else {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const merlon = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 0.52, 0.38),
        mat.stoneTrim
      );
      merlon.position.set(
        Math.cos(a) * (radius * 0.92),
        height + 0.78,
        Math.sin(a) * (radius * 0.92)
      );
      merlon.rotation.y = -a;
      g.add(merlon);
    }
  }
  return g;
}

function makeLanternPost(mat: CastleMaterialSet): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.22, 0.3, 8),
    mat.stoneTrim
  );
  base.position.y = 0.15;
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.1, 2.5, 8),
    mat.ironWork
  );
  post.position.y = 1.4;
  const cap = new THREE.Mesh(
    new THREE.ConeGeometry(0.3, 0.28, 6),
    mat.ironWork
  );
  cap.position.y = 2.85;
  const candle = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.16, 0),
    mat.candleFlame
  );
  candle.position.y = 2.6;
  g.add(base, post, cap, candle);
  return g;
}

function makeWallSconce(mat: CastleMaterialSet): THREE.Group {
  const g = new THREE.Group();
  const bracket = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.28, 0.22),
    mat.ironWork
  );
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.06, 0.12, 8),
    mat.brass
  );
  cup.position.set(0, 0.12, 0.16);
  const flame = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.09, 0),
    mat.candleFlame
  );
  flame.position.set(0, 0.24, 0.16);
  g.add(bracket, cup, flame);
  return g;
}

function makeArchedWindow(
  mat: CastleMaterialSet,
  width = 1.4,
  height = 2.3
): THREE.Group {
  const g = new THREE.Group();
  const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.14, height, 0.28), mat.stoneTrim);
  frameL.position.set(-width / 2, height / 2, 0);
  const frameR = frameL.clone();
  frameR.position.x = width / 2;
  const sill = new THREE.Mesh(new THREE.BoxGeometry(width + 0.36, 0.16, 0.36), mat.stoneTrim);
  sill.position.y = 0.08;
  const arch = new THREE.Mesh(
    new THREE.TorusGeometry(width / 2, 0.1, 6, 12, Math.PI),
    mat.stoneTrim
  );
  arch.position.y = height;
  const pane = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.1, height - 0.06, 0.08),
    mat.leadedWindowMat
  );
  pane.position.y = height / 2;
  const archPane = new THREE.Mesh(
    new THREE.CylinderGeometry(width / 2 - 0.04, width / 2 - 0.04, 0.08, 12, 1, false, 0, Math.PI),
    mat.leadedWindowMat
  );
  archPane.rotation.z = Math.PI / 2;
  archPane.rotation.y = Math.PI / 2;
  archPane.position.y = height;
  g.add(frameL, frameR, sill, arch, pane, archPane);
  return g;
}

/**
 * Enclosed, roofed stone corridor connecting the Central Hall to a wing doorway.
 * Walls align with wcol_corr_* colliders (+-1.76m, height 4.2m).
 */
function makeEnclosedCorridor(
  mat: CastleMaterialSet,
  from: [number, number, number],
  to: [number, number, number],
  width = 3.2
): THREE.Group {
  const g = new THREE.Group();
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const horizLen = Math.hypot(dx, dz);
  if (horizLen < 0.2) return g;
  const fullLen = Math.hypot(horizLen, dy);
  const yaw = Math.atan2(dx, dz);
  const pitch = -Math.atan2(dy, horizLen);
  const wallH = 4.55;

  const corridorRoot = new THREE.Group();
  corridorRoot.position.set(
    (from[0] + to[0]) * 0.5,
    (from[1] + to[1]) * 0.5,
    (from[2] + to[2]) * 0.5
  );
  corridorRoot.rotation.order = "YXZ";
  corridorRoot.rotation.y = yaw;
  corridorRoot.rotation.x = pitch;

  // Flagstone floor + woven carpet runner (offset +0.03m so zero Z-fighting)
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.65, 0.34, fullLen + 0.8),
    mat.courtyardFloor
  );
  deck.position.y = -0.17;
  deck.receiveShadow = true;

  const runner = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 0.03, Math.max(0.6, fullLen - 0.2)),
    mat.wovenCarpet
  );
  runner.position.y = 0.02;

  // Full-height enclosing stone side walls
  const wallGeo = new THREE.BoxGeometry(0.38, wallH, fullLen + 0.5);
  const leftWall = new THREE.Mesh(wallGeo, mat.stoneWall);
  leftWall.position.set(-width / 2 - 0.16, wallH / 2, 0);
  leftWall.castShadow = true;
  leftWall.receiveShadow = true;
  markRayOccluder(leftWall);

  const rightWall = new THREE.Mesh(wallGeo, mat.stoneWall);
  rightWall.position.set(width / 2 + 0.16, wallH / 2, 0);
  rightWall.castShadow = true;
  rightWall.receiveShadow = true;
  markRayOccluder(rightWall);

  // Enclosed ceiling slab + clean dual-slope pitched slate roof strictly ABOVE ceiling
  const ceiling = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.8, 0.24, fullLen + 0.6),
    mat.vaultCeilingMat
  );
  ceiling.position.y = wallH + 0.12;

  const slopeRise = 0.88;
  const slopeRun = width / 2 + 0.6;
  const slopeLen = Math.hypot(slopeRun, slopeRise);
  const slopeAngle = Math.atan2(slopeRise, slopeRun);
  for (const side of [-1, 1]) {
    const slatePanel = new THREE.Mesh(
      new THREE.BoxGeometry(slopeLen, 0.18, fullLen + 0.7),
      mat.slateRoof
    );
    slatePanel.position.set(
      side * (slopeRun * 0.5),
      wallH + 0.26 + slopeRise * 0.5,
      0
    );
    slatePanel.rotation.z = -side * slopeAngle;
    corridorRoot.add(slatePanel);
  }
  const ridgeCap = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.22, fullLen + 0.72),
    mat.stoneTrim
  );
  ridgeCap.position.y = wallH + 0.28 + slopeRise;

  corridorRoot.add(deck, runner, leftWall, rightWall, ceiling, ridgeCap);

  // Transverse oak ceiling rafters & arched wall ribs + sconces every ~3m (clear of door plaque at +fullLen/2)
  const bayCount = Math.max(1, Math.floor(fullLen / 3.0));
  const usableLen = Math.max(1.0, fullLen - 1.5);
  for (let i = 0; i < bayCount; i++) {
    const zOff = -fullLen / 2 + 0.65 + ((i + 0.5) / bayCount) * usableLen;
    const beam = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.1, 0.22, 0.24),
      mat.darkWalnut
    );
    beam.position.set(0, wallH - 0.12, zOff);
    corridorRoot.add(beam);

    if (fullLen >= 3.5) {
      const winL = makeArchedWindow(mat, 1.0, 1.85);
      winL.rotation.y = Math.PI / 2;
      winL.position.set(-width / 2 + 0.04, 1.35, zOff);
      const winR = makeArchedWindow(mat, 1.0, 1.85);
      winR.rotation.y = -Math.PI / 2;
      winR.position.set(width / 2 - 0.04, 1.35, zOff);
      corridorRoot.add(winL, winR);
    }

    const sconce = makeWallSconce(mat);
    sconce.rotation.y = i % 2 === 0 ? Math.PI / 2 : -Math.PI / 2;
    sconce.position.set(
      (i % 2 === 0 ? -1 : 1) * (width / 2 - 0.05),
      2.25,
      Math.min(fullLen / 2 - 0.75, zOff + 0.55)
    );
    corridorRoot.add(sconce);
  }

  g.add(corridorRoot);
  return g;
}

/**
 * Walkable enclosed staircase with side masonry walls and overhead vaulted ceiling hood.
 */
function makeWalkableStaircase(
  mat: CastleMaterialSet,
  stair: StairSpec
): THREE.Group {
  const g = new THREE.Group();
  const dx = stair.end[0] - stair.start[0];
  const dy = stair.end[1] - stair.start[1];
  const dz = stair.end[2] - stair.start[2];
  const horiz = Math.hypot(dx, dz);
  const yaw = Math.atan2(dx, dz);

  const stepDepth = horiz / stair.steps;
  const stepRise = Math.abs(dy) / stair.steps + 0.14;

  for (let i = 0; i < stair.steps; i++) {
    const t = (i + 0.5) / stair.steps;
    const sx = stair.start[0] + dx * t;
    const sy = stair.start[1] + dy * t;
    const sz = stair.start[2] + dz * t;
    const tread = new THREE.Mesh(
      new THREE.BoxGeometry(stair.width, stepRise, stepDepth * 1.18),
      mat.stoneTrim
    );
    tread.position.set(sx, sy - stepRise / 2 + 0.04, sz);
    tread.rotation.y = yaw;
    tread.receiveShadow = true;
    g.add(tread);
  }

  const railLen = Math.hypot(horiz, dy);
  const pitch = -Math.atan2(dy, horiz);
  const isInteriorStair = stair.fromRoom === stair.toRoom;
  const wallH = isInteriorStair ? 0.92 : 3.85;

  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, wallH, railLen + 0.4),
      isInteriorStair ? mat.oakWood : mat.stoneWall
    );
    const nx = Math.cos(yaw) * (stair.width / 2 + 0.14) * side;
    const nz = -Math.sin(yaw) * (stair.width / 2 + 0.14) * side;
    rail.position.set(
      (stair.start[0] + stair.end[0]) / 2 + nx,
      (stair.start[1] + stair.end[1]) / 2 + wallH / 2 - 0.05,
      (stair.start[2] + stair.end[2]) / 2 + nz
    );
    rail.rotation.order = "YXZ";
    rail.rotation.y = yaw;
    rail.rotation.x = pitch;
    if (!isInteriorStair) markRayOccluder(rail);
    g.add(rail);
  }

  // Exterior/courtyard stairwells (Vault descent & Sanctuary steps) get an enclosed roof hood
  if (!isInteriorStair) {
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(stair.width + 0.65, 0.28, railLen + 0.6),
      mat.vaultCeilingMat
    );
    roof.position.set(
      (stair.start[0] + stair.end[0]) / 2,
      (stair.start[1] + stair.end[1]) / 2 + wallH - 0.05,
      (stair.start[2] + stair.end[2]) / 2
    );
    roof.rotation.order = "YXZ";
    roof.rotation.y = yaw;
    roof.rotation.x = pitch;
    g.add(roof);

    const sconce = makeWallSconce(mat);
    sconce.position.set(
      (stair.start[0] + stair.end[0]) / 2 + Math.cos(yaw) * (stair.width / 2 - 0.08),
      (stair.start[1] + stair.end[1]) / 2 + 2.2,
      (stair.start[2] + stair.end[2]) / 2 - Math.sin(yaw) * (stair.width / 2 - 0.08)
    );
    sconce.rotation.y = yaw - Math.PI / 2;
    g.add(sconce);
  }

  return g;
}

function makeInteractiveDoor(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec,
  isOpen: boolean,
  texturesOut: THREE.Texture[]
): { portalGroup: THREE.Group; animRef: DoorAnimationRef } {
  const portalGroup = new THREE.Group();
  const { width: openW, height: openH, id: doorId } = wing.door;
  const frameMat =
    wing.shape === "cathedral_cross"
      ? mat.gothicLimestone
      : wing.shape === "foundry_octagon"
      ? mat.ironWork
      : wing.shape === "gallery_nave"
      ? mat.travertineWall
      : wing.shape === "rotunda"
      ? mat.observatoryMarble
      : wing.shape === "vault_dome"
      ? mat.vaultBasalt
      : mat.stoneTrim;

  // Room-distinctive architectural portal jambs & lintel/crown
  const jambL = new THREE.Mesh(
    new THREE.BoxGeometry(0.54, openH + 0.5, 0.82),
    frameMat
  );
  jambL.position.set(-openW / 2 - 0.27, (openH + 0.5) / 2, 0);
  const jambR = jambL.clone();
  jambR.position.x = openW / 2 + 0.27;

  const lintel = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 1.5, 0.7, 0.9),
    frameMat
  );
  lintel.position.set(0, openH + 0.38, 0);

  if (wing.shape === "cathedral_cross") {
    // Pointed Gothic gable arch & spire pinnacles
    const gable = new THREE.Mesh(
      new THREE.ConeGeometry(openW * 0.68, 1.85, 4),
      mat.gothicLimestone
    );
    gable.position.set(0, openH + 1.45, 0);
    gable.rotation.y = Math.PI / 4;
    gable.scale.set(1.1, 1, 0.42);
    portalGroup.add(gable);
    for (const sx of [-1, 1]) {
      const pinnacle = new THREE.Mesh(
        new THREE.ConeGeometry(0.24, 1.25, 6),
        mat.brass
      );
      pinnacle.position.set(sx * (openW / 2 + 0.27), openH + 1.15, 0);
      portalGroup.add(pinnacle);
    }
  } else if (wing.shape === "foundry_octagon") {
    // Riveted iron arch & mounted brass gear crowns
    const archBeam = new THREE.Mesh(
      new THREE.TorusGeometry(openW * 0.56, 0.16, 6, 12, Math.PI),
      mat.copper
    );
    archBeam.position.set(0, openH - 0.1, 0.25);
    const crownGear = new THREE.Mesh(
      new THREE.TorusGeometry(0.45, 0.08, 6, 12),
      mat.brass
    );
    crownGear.position.set(0, openH + 1.05, 0.2);
    portalGroup.add(archBeam, crownGear);
  } else if (wing.shape === "rotunda") {
    // Celestial gilded crescent arch & oculus emblem
    const goldArch = new THREE.Mesh(
      new THREE.TorusGeometry(openW * 0.54, 0.11, 8, 20, Math.PI),
      mat.brass
    );
    goldArch.position.set(0, openH - 0.05, 0.25);
    portalGroup.add(goldArch);
  } else if (wing.shape === "vault_dome") {
    // Open steel vault bulkhead jamb collars + upper lintel (leaves doorway passage unobstructed)
    const collarL = new THREE.Mesh(
      new THREE.BoxGeometry(0.42, openH + 0.7, 0.45),
      mat.ironWork
    );
    collarL.position.set(-openW / 2 - 0.48, (openH + 0.7) / 2, -0.32);
    const collarR = collarL.clone();
    collarR.position.x = openW / 2 + 0.48;
    const collarTop = new THREE.Mesh(
      new THREE.BoxGeometry(openW + 1.4, 0.55, 0.45),
      mat.ironWork
    );
    collarTop.position.set(0, openH + 0.48, -0.32);
    portalGroup.add(collarL, collarR, collarTop);
  }

  const plaqueTex = createPlaqueTexture(
    wing.name,
    "Walk through or tap door",
    wing.shape === "vault_dome" ? "#80B4FF" : "#D4A353"
  );
  texturesOut.push(plaqueTex);
  const plaqueMat = new THREE.MeshStandardMaterial({
    map: plaqueTex,
    roughness: 0.45,
    metalness: 0.12,
  });
  const plaque = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.72, 0.1), plaqueMat);
  plaque.position.set(0, openH + 0.34, 0.46);

  // Hinged architectural castle door leaf pivoted on left jamb
  const pivot = new THREE.Group();
  pivot.position.set(-openW / 2, 0, 0);

  const isVault = wing.shape === "vault_dome";
  const doorLeaf = new THREE.Mesh(
    new THREE.BoxGeometry(openW - 0.08, openH - 0.05, isVault ? 0.28 : 0.16),
    isVault ? mat.ironWork : wing.shape === "foundry_octagon" ? mat.foundryBrick : mat.darkWalnut
  );
  doorLeaf.position.set((openW - 0.08) / 2, (openH - 0.05) / 2, 0);

  const strapTop = new THREE.Mesh(
    new THREE.BoxGeometry(openW * 0.78, 0.14, isVault ? 0.34 : 0.2),
    isVault ? mat.copper : mat.brass
  );
  strapTop.position.set((openW - 0.08) / 2, openH * 0.74, 0);

  const strapBot = strapTop.clone();
  strapBot.position.y = openH * 0.28;

  if (isVault) {
    // Heavy spoked vault handwheel on front & back of blast door
    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(0.42, 0.06, 8, 16),
      mat.brass
    );
    wheel.position.set((openW - 0.08) * 0.55, openH * 0.5, 0.22);
    const spokeA = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.06, 0.06), mat.brass);
    spokeA.position.copy(wheel.position);
    const spokeB = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.8, 0.06), mat.brass);
    spokeB.position.copy(wheel.position);
    pivot.add(wheel, spokeA, spokeB);
  } else {
    const ringHandle = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.03, 8, 16),
      mat.brass
    );
    ringHandle.position.set(openW - 0.42, 1.35, 0.14);
    pivot.add(ringHandle);
  }

  // Dedicated interaction hitbox on Layer 1
  const hitPad = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 0.3, openH + 0.3, 0.7),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitPad.position.set(openW / 2, openH / 2, 0);
  hitPad.layers.enable(1);

  pivot.add(doorLeaf, strapTop, strapBot, hitPad);

  const openAngle = -Math.PI * 0.48;
  pivot.rotation.y = isOpen ? openAngle : 0;

  pivot.traverse((obj) => {
    obj.layers.enable(1);
    obj.userData.interactKind = "door";
    obj.userData.doorId = doorId;
    obj.userData.roomId = wing.id;
    obj.userData.interactLabel = `${wing.shortName} Door`;
    obj.userData.occludesRay = !isOpen;
  });

  portalGroup.add(jambL, jambR, lintel, plaque, pivot);
  return {
    portalGroup,
    animRef: {
      doorId,
      pivot,
      targetAngle: isOpen ? openAngle : 0,
      currentAngle: isOpen ? openAngle : 0,
      occlusionMesh: doorLeaf,
    },
  };
}

function makeInteractiveDrawerUnit(
  mat: CastleMaterialSet,
  drawer: DrawerDefinition,
  itemCount: number,
  texturesOut: THREE.Texture[]
): { unit: THREE.Group; animRef: DrawerAnimationRef } {
  const unit = new THREE.Group();
  unit.position.set(...drawer.localPosition);
  unit.rotation.y = drawer.localYaw;

  const isVault = drawer.roomId === "temporary_storage";
  const isWorkshop = drawer.roomId === "idea_workshop";

  const cabinetMat = isVault
    ? mat.ironWork
    : isWorkshop
    ? mat.darkWalnut
    : mat.oakWood;
  const trimMat = isWorkshop ? mat.copper : mat.brass;

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(2.38, 0.16, 1.02),
    mat.stoneTrim
  );
  plinth.position.y = 0.08;

  const body = new THREE.Mesh(
    new THREE.BoxGeometry(2.26, 0.96, 0.92),
    cabinetMat
  );
  body.position.y = 0.64;
  body.castShadow = true;
  body.receiveShadow = true;

  const counterTop = new THREE.Mesh(
    new THREE.BoxGeometry(2.42, 0.1, 1.04),
    isWorkshop ? mat.copper : mat.darkWalnut
  );
  counterTop.position.y = 1.17;
  counterTop.receiveShadow = true;

  const slideGroup = new THREE.Group();
  slideGroup.position.set(0, 0.72, 0.42);

  const drawerFace = new THREE.Mesh(
    new THREE.BoxGeometry(1.94, 0.44, 0.16),
    isVault ? mat.stoneTrim : mat.darkWalnut
  );
  const handle = new THREE.Mesh(
    new THREE.BoxGeometry(0.48, 0.06, 0.08),
    trimMat
  );
  handle.position.set(0, 0.04, 0.11);
  slideGroup.add(drawerFace, handle);

  const countLabel =
    itemCount === 0
      ? "Empty"
      : `${itemCount} ${itemCount === 1 ? "record" : "records"}`;
  const plaqueTex = createPlaqueTexture(
    drawer.label,
    countLabel,
    isVault ? "#80B4FF" : "#D4A353"
  );
  texturesOut.push(plaqueTex);
  const plaque = new THREE.Mesh(
    new THREE.BoxGeometry(1.48, 0.44, 0.06),
    new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.45 })
  );
  plaque.position.set(0, 1.5, -0.22);

  const plaquePostL = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.34, 6),
    trimMat
  );
  plaquePostL.position.set(-0.56, 1.32, -0.22);
  const plaquePostR = plaquePostL.clone();
  plaquePostR.position.x = 0.56;

  // Separate invisible interaction hitbox on Layer 1
  const hitProxy = new THREE.Mesh(
    new THREE.BoxGeometry(2.45, 1.75, 1.25),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitProxy.position.y = 0.88;
  hitProxy.layers.enable(1);

  unit.add(
    plinth,
    body,
    counterTop,
    slideGroup,
    plaque,
    plaquePostL,
    plaquePostR,
    hitProxy
  );

  unit.traverse((obj) => {
    obj.layers.enable(1);
    obj.userData.interactKind = "drawer";
    obj.userData.drawerId = drawer.id;
    obj.userData.roomId = drawer.roomId;
    obj.userData.interactLabel = `${drawer.label} (${countLabel})`;
  });

  return {
    unit,
    animRef: {
      drawerId: drawer.id,
      slideGroup,
      baseZ: 0.42,
      isOpen: false,
    },
  };
}

function populateShelfBooksInstanced(
  mat: CastleMaterialSet,
  filledCount: number,
  width: number
): THREE.Group {
  const g = new THREE.Group();
  if (filledCount <= 0) return g;

  const clamped = Math.min(54, filledCount);
  const bookGeo = new THREE.BoxGeometry(0.11, 0.42, 0.28);
  const mats = [mat.bookCrimson, mat.bookEmerald, mat.bookSapphire];
  const dummy = new THREE.Object3D();

  for (let mIdx = 0; mIdx < mats.length; mIdx++) {
    const perMat = Math.ceil(clamped / mats.length) + 1;
    const inst = new THREE.InstancedMesh(bookGeo, mats[mIdx], perMat);
    let idx = 0;
    for (let i = 0; i < clamped; i++) {
      if (i % mats.length !== mIdx || idx >= perMat) continue;
      const row = Math.floor(i / 18);
      const col = i % 18;
      const y = 0.62 + row * 1.1;
      const x = -width / 2 + 0.35 + (col / 17) * (width - 0.7);
      dummy.position.set(x, y, 0.04);
      dummy.rotation.set(0, 0, ((col % 5) - 2) * 0.02);
      dummy.scale.set(1, 0.88 + ((col + row) % 3) * 0.12, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      idx++;
    }
    inst.count = idx;
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    g.add(inst);
  }
  return g;
}

/**
 * Enclosed Wing Shell: stone floor, enclosing walls with doorway cut,
 * timber-raftered vaulted ceiling, exterior slate pitched roof, arched windows & corner pilasters.
 */
function buildWingEnclosure(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec,
  floorMaterial: THREE.MeshStandardMaterial,
  wallMaterial: THREE.MeshStandardMaterial
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = wing;
  const hw = w / 2;
  const hd = d / 2;
  const openW = wing.door.width;

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(w + 1.2, 0.65, d + 1.2),
    wallMaterial
  );
  plinth.position.y = -0.34;
  plinth.receiveShadow = true;

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(w, 0.16, d),
    floorMaterial
  );
  floor.position.y = -0.04;
  floor.receiveShadow = true;

  // Back, left & right full walls
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(w + 0.55, h, 0.55), wallMaterial);
  backWall.position.set(0, h / 2, -hd);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  markRayOccluder(backWall);

  const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.55, h, d + 0.55), wallMaterial);
  wallL.position.set(-hw, h / 2, 0);
  wallL.castShadow = true;
  wallL.receiveShadow = true;
  markRayOccluder(wallL);

  const wallR = wallL.clone();
  wallR.position.x = hw;
  markRayOccluder(wallR);

  // Front wall split cleanly on left & right of open doorway
  const frontSegW = (w - openW) / 2;
  const frontL = new THREE.Mesh(new THREE.BoxGeometry(frontSegW, h, 0.55), wallMaterial);
  frontL.position.set(-openW / 2 - frontSegW / 2, h / 2, hd);
  frontL.castShadow = true;
  markRayOccluder(frontL);

  const frontR = frontL.clone();
  frontR.position.x = openW / 2 + frontSegW / 2;
  markRayOccluder(frontR);

  const overDoor = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 0.6, Math.max(0.8, h - wing.door.height), 0.55),
    wallMaterial
  );
  overDoor.position.set(0, wing.door.height + Math.max(0.8, h - wing.door.height) / 2, hd);
  markRayOccluder(overDoor);

  // Enclosed ceiling & pitched medieval slate roof (no open void above!)
  const ceiling = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.6, 0.28, d + 0.6),
    mat.vaultCeilingMat
  );
  ceiling.position.y = h + 0.12;
  ceiling.receiveShadow = true;

  // Pitched exterior roof prism
  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.8, 4),
    mat.slateRoof
  );
  roof.position.y = h + 1.6;
  roof.rotation.y = Math.PI / 4;
  roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));

  // Exposed dark walnut interior roof trusses
  const beamCount = Math.max(2, Math.floor(d / 3.8));
  for (let i = 0; i < beamCount; i++) {
    const bz = -hd + ((i + 0.5) / beamCount) * (d - 1.2);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(w - 0.5, 0.28, 0.3), mat.darkWalnut);
    beam.position.set(0, h - 0.15, bz);
    g.add(beam);
  }

  // Stone baseboard trim around interior perimeter
  const baseBack = new THREE.Mesh(new THREE.BoxGeometry(w - 0.4, 0.34, 0.18), mat.stoneTrim);
  baseBack.position.set(0, 0.17, -hd + 0.3);
  const baseL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.34, d - 0.4), mat.stoneTrim);
  baseL.position.set(-hw + 0.3, 0.17, 0);
  const baseR = baseL.clone();
  baseR.position.x = hw - 0.3;

  // Arched leaded windows on side walls (except underground Temporary Vault)
  if (wing.id !== "temporary_storage") {
    for (const wz of [-hd * 0.38, hd * 0.36]) {
      const winL = makeArchedWindow(mat, 1.35, 2.25);
      winL.rotation.y = Math.PI / 2;
      winL.position.set(-hw + 0.29, 1.85, wz);
      const winR = makeArchedWindow(mat, 1.35, 2.25);
      winR.rotation.y = -Math.PI / 2;
      winR.position.set(hw - 0.29, 1.85, wz);
      g.add(winL, winR);
    }
  }

  // Corner stone pilasters flush with walls
  for (const [cx, cz] of [
    [-hw, -hd],
    [hw, -hd],
    [-hw, hd],
    [hw, hd],
  ]) {
    const p = makePillar(mat, h - 0.3, 0.36, wallMaterial);
    p.position.set(cx, 0, cz);
    g.add(p);
  }

  g.add(
    plinth,
    floor,
    backWall,
    wallL,
    wallR,
    frontL,
    frontR,
    overDoor,
    ceiling,
    roof,
    baseBack,
    baseL,
    baseR
  );
  return g;
}

/**
 * Room 1 Architectural Identity: "The Cathedral of Knowledge"
 * 11.4m Gothic limestone vaulted nave, clerestory stained-glass lancets, North rose window,
 * Grand Central Spiral Staircase (0 -> 4.2m), U-shaped upper balconies & suspended bridge,
 * and hanging astronomical armillary + Foucault pendulum.
 */
function buildCathedralLibraryShell(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = wing;
  const hw = w / 2;
  const hd = d / 2;
  const openW = wing.door.width;

  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(w + 1.4, 0.7, d + 1.4),
    mat.gothicLimestone
  );
  plinth.position.y = -0.36;
  plinth.receiveShadow = true;

  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(w, 0.16, d),
    mat.roomFloor
  );
  floor.position.y = -0.04;
  floor.receiveShadow = true;

  // High Cathedral Limestone Walls
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.6, h, 0.6),
    mat.gothicLimestone
  );
  backWall.position.set(0, h / 2, -hd);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  markRayOccluder(backWall);

  const wallL = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, h - 2.9, d + 0.6),
    mat.gothicLimestone
  );
  wallL.position.set(-hw, (h - 2.9) / 2, 0);
  wallL.castShadow = true;
  wallL.receiveShadow = true;
  markRayOccluder(wallL);

  const wallR = wallL.clone();
  wallR.position.x = hw;
  markRayOccluder(wallR);

  const frontSegW = (w - openW) / 2;
  const frontL = new THREE.Mesh(
    new THREE.BoxGeometry(frontSegW, h, 0.6),
    mat.gothicLimestone
  );
  frontL.position.set(-openW / 2 - frontSegW / 2, h / 2, hd);
  markRayOccluder(frontL);

  const frontR = frontL.clone();
  frontR.position.x = openW / 2 + frontSegW / 2;
  markRayOccluder(frontR);

  const overDoor = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 0.6, Math.max(0.8, h - wing.door.height), 0.6),
    mat.gothicLimestone
  );
  overDoor.position.set(
    0,
    wing.door.height + Math.max(0.8, h - wing.door.height) / 2,
    hd
  );
  markRayOccluder(overDoor);

  // Steep Gothic Vaulted Roof Panels (two angled stone-timber slopes meeting at ridge y=11.4m)
  const roofSlopeW = Math.hypot(hw + 0.8, 3.6);
  const slopeAngle = Math.atan2(3.6, hw);
  for (const side of [-1, 1]) {
    const innerVault = new THREE.Mesh(
      new THREE.BoxGeometry(roofSlopeW, 0.24, d + 0.8),
      mat.vaultCeilingMat
    );
    innerVault.position.set(side * (hw * 0.5), h - 1.65, 0);
    innerVault.rotation.z = -side * slopeAngle;
    g.add(innerVault);

    const outerSlate = new THREE.Mesh(
      new THREE.BoxGeometry(roofSlopeW + 0.6, 0.28, d + 1.1),
      mat.slateRoof
    );
    outerSlate.position.set(side * (hw * 0.5), h - 1.35, 0);
    outerSlate.rotation.z = -side * slopeAngle;
    g.add(outerSlate);
  }
  // End gable triangles closing North/South cathedral peaks cleanly
  const gableGeo = new THREE.ConeGeometry(hw + 0.4, 3.7, 4);
  const gable = new THREE.Mesh(gableGeo, mat.gothicLimestone);
  gable.rotation.y = Math.PI / 4;
  gable.scale.set(1.0, 1, 0.08);
  gable.position.set(0, h - 1.6, -hd);
  const gableFront = gable.clone();
  gableFront.position.z = hd;
  g.add(gable, gableFront);

  // 5 Pointed Gothic Ribbed Arch Trusses + Supporting Cathedral Columns along Nave
  const bayCount = 5;
  for (let i = 0; i < bayCount; i++) {
    const bz = -hd + ((i + 0.5) / bayCount) * (d - 1.6);
    for (const side of [-1, 1]) {
      // Wall pilaster piers
      const pilaster = makePillar(mat, h - 2.6, 0.34, mat.gothicLimestone);
      pilaster.position.set(side * (hw - 0.35), 0, bz);
      g.add(pilaster);

      // Diagonal pointed Gothic rib beam from wall capital up to ridge keystone
      const ribLen = Math.hypot(hw - 0.4, 4.1);
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(ribLen, 0.28, 0.34),
        mat.stoneTrim
      );
      rib.position.set(side * (hw * 0.5), h - 2.0, bz);
      rib.rotation.z = -side * Math.atan2(4.1, hw - 0.4);
      g.add(rib);
    }
    const boss = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), mat.brass);
    boss.position.set(0, h - 0.18, bz);
    g.add(boss);

    // Upper-tier tall Clerestory Gothic Lancet Windows (y = 6.5m)
    if (i > 0 && i < bayCount - 1) {
      const winL = makeArchedWindow(mat, 1.15, 2.75);
      winL.rotation.y = Math.PI / 2;
      winL.position.set(-hw + 0.34, 6.2, bz);
      const winR = makeArchedWindow(mat, 1.15, 2.75);
      winR.rotation.y = -Math.PI / 2;
      winR.position.set(hw - 0.34, 6.2, bz);
      g.add(winL, winR);
    }
  }

  g.add(plinth, floor, backWall, wallL, wallR, frontL, frontR, overDoor);
  return g;
}

function buildCathedralLibraryDetails(options: {
  mat: CastleMaterialSet;
  wing: WingGeometrySpec;
  km: CastleKnowledgeMetrics;
  detailGroup: THREE.Group;
  animatedParts: BuiltCastleWorld["animatedParts"];
}): void {
  const { mat, wing, km, detailGroup, animatedParts } = options;
  const hw = wing.width / 2;
  const hd = wing.depth / 2;

  // Crimson & Gold Cathedral Nave Carpet Runner
  const runner = new THREE.Mesh(
    new THREE.BoxGeometry(2.4, 0.03, wing.depth - 2.2),
    mat.wovenCarpet
  );
  runner.position.set(0, 0.025, 0.2);
  detailGroup.add(runner);

  // Monumental North Apse Rose Window + Stained Glass Trio
  const roseRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.95, 0.16, 8, 24),
    mat.stoneTrim
  );
  roseRing.position.set(0, 7.6, -hd + 0.34);
  const rosePane = new THREE.Mesh(
    new THREE.CircleGeometry(1.9, 20),
    mat.stainedGlass
  );
  rosePane.position.set(0, 7.6, -hd + 0.34);
  detailGroup.add(roseRing, rosePane);

  // Double-Height Bookcases (ground + upper gallery tiers) scaled by real DB counts
  const totalLibMemories =
    km.library.physics +
    km.library.chemistry +
    km.library.mathematics +
    km.library.biology +
    km.library.technology +
    km.library.systems;

  const buildDoubleTierBookcase = (lx: number, lz: number, rotY: number, bookCount: number) => {
    const rack = new THREE.Group();
    rack.position.set(lx, 0, lz);
    rack.rotation.y = rotY;
    const back = new THREE.Mesh(new THREE.BoxGeometry(4.9, 6.4, 0.18), mat.darkWalnut);
    back.position.set(0, 3.2, -0.28);
    rack.add(back);
    for (const sy of [0.38, 1.48, 2.58, 4.45, 5.55, 6.38]) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(4.9, 0.1, 0.66), mat.oakWood);
      plank.position.set(0, sy, 0);
      rack.add(plank);
    }
    const lowerBooks = populateShelfBooksInstanced(mat, bookCount, 4.6);
    rack.add(lowerBooks);
    if (bookCount > 16) {
      const upperBooks = populateShelfBooksInstanced(mat, Math.max(0, bookCount - 16), 4.6);
      upperBooks.position.y = 4.1;
      rack.add(upperBooks);
    }
    detailGroup.add(rack);
  };

  buildDoubleTierBookcase(-hw + 0.62, -1.6, Math.PI / 2, totalLibMemories * 2);
  buildDoubleTierBookcase(hw - 0.62, -1.6, -Math.PI / 2, Math.max(0, totalLibMemories * 2 - 12));

  // Grand Central Spiral Staircase centered at local [0, 0, 1.8] ascending 0 -> 4.2m (0 -> 1.5*PI West landing)
  const spiralLocalZ = 1.8;
  const spireColumn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.76, 11.0, 14),
    mat.gothicLimestone
  );
  spireColumn.position.set(0, 5.5, spiralLocalZ);
  spireColumn.castShadow = true;
  markRayOccluder(spireColumn);
  detailGroup.add(spireColumn);

  const stepCount = 20;
  const innerR = 0.72;
  const outerR = 2.38;
  const midR = (innerR + outerR) * 0.5;
  const stepLen = outerR - innerR;
  const startA = 0;
  const endA = Math.PI * 1.5;

  const stepGeo = new THREE.BoxGeometry(0.68, 0.16, stepLen);
  const stepInst = new THREE.InstancedMesh(stepGeo, mat.gothicLimestone, stepCount);
  const postGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.94, 6);
  const postInst = new THREE.InstancedMesh(postGeo, mat.brass, stepCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < stepCount; i++) {
    const t = (i + 0.5) / stepCount;
    const angle = startA + (endA - startA) * t;
    const sy = 4.2 * t;

    dummy.position.set(Math.sin(angle) * midR, sy - 0.08, spiralLocalZ + Math.cos(angle) * midR);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    stepInst.setMatrixAt(i, dummy.matrix);

    const railR = outerR - 0.06;
    dummy.position.set(Math.sin(angle) * railR, sy + 0.45, spiralLocalZ + Math.cos(angle) * railR);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    postInst.setMatrixAt(i, dummy.matrix);
  }
  stepInst.instanceMatrix.needsUpdate = true;
  stepInst.computeBoundingSphere();
  postInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();
  detailGroup.add(stepInst, postInst);

  // Continuous helical brass handrail segments along spiral outer posts
  for (let i = 0; i < stepCount - 1; i++) {
    const t0 = (i + 0.5) / stepCount;
    const t1 = (i + 1.5) / stepCount;
    const a0 = startA + (endA - startA) * t0;
    const a1 = startA + (endA - startA) * t1;
    const r = outerR - 0.06;
    const p0 = new THREE.Vector3(Math.sin(a0) * r, 4.2 * t0 + 0.92, spiralLocalZ + Math.cos(a0) * r);
    const p1 = new THREE.Vector3(Math.sin(a1) * r, 4.2 * t1 + 0.92, spiralLocalZ + Math.cos(a1) * r);
    const segLen = p0.distanceTo(p1);
    const railSeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.036, 0.036, segLen + 0.04, 6),
      mat.brass
    );
    railSeg.position.copy(p0).add(p1).multiplyScalar(0.5);
    railSeg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), p1.clone().sub(p0).normalize());
    detailGroup.add(railSeg);
  }

  // U-Shaped Upper Balconies & North Suspended Bridge at y = 4.2m (matching WalkableDeckSpec)
  const deckW = new THREE.Mesh(
    new THREE.BoxGeometry(6.1, 0.24, hd - 0.5 + 2.6),
    mat.oakWood
  );
  deckW.position.set(-4.45, 4.08, (-hd + 0.5 + 2.6) * 0.5);
  const deckE = deckW.clone();
  deckE.position.x = 4.45;
  const bridgeN = new THREE.Mesh(
    new THREE.BoxGeometry(15.0, 0.24, hd - 0.5 - 3.1),
    mat.oakWood
  );
  bridgeN.position.set(0, 4.08, (-hd + 0.5 - 3.1) * 0.5);
  detailGroup.add(deckW, deckE, bridgeN);

  // Brass Balcony Railings matching wcol_lib_balc_rail_* colliders cleanly
  const addBalustrade = (cx: number, cz: number, lenX: number, lenZ: number) => {
    const topBar = new THREE.Mesh(
      new THREE.BoxGeometry(lenX, 0.1, lenZ),
      mat.brass
    );
    topBar.position.set(cx, 5.1, cz);
    const midBar = new THREE.Mesh(
      new THREE.BoxGeometry(lenX, 0.06, lenZ),
      mat.darkWalnut
    );
    midBar.position.set(cx, 4.58, cz);
    detailGroup.add(topBar, midBar);
  };
  addBalustrade(-1.4, -1.7, 0.12, 2.8); // West atrium edge (leaves -0.3..+2.6 spiral landing open!)
  addBalustrade(0, -3.1, 2.9, 0.12); // North bridge overlooking nave
  addBalustrade(1.4, -0.25, 0.12, 5.7); // East atrium edge
  addBalustrade(-4.45, 2.6, 6.1, 0.12); // South edge of West gallery
  addBalustrade(4.45, 2.6, 6.1, 0.12); // South edge of East gallery

  // Support stone colonnade posts holding upper balconies cleanly from ground floor
  for (const [bx, bz] of [
    [-2.0, -3.0],
    [2.0, -3.0],
    [-4.8, 2.4],
    [4.8, 2.4],
  ]) {
    const col = makePillar(mat, 3.7, 0.24, mat.gothicLimestone);
    col.position.set(bx, 0, bz);
    detailGroup.add(col);
  }

  // Suspended Astronomical & Scientific Instruments in Upper Vault Atrium
  const astrolabeHang = new THREE.Group();
  astrolabeHang.position.set(0, 7.6, -1.2);
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 3.6, 6), mat.ironWork);
  chain.position.y = 1.8;
  const outerArmillary = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 8, 24), mat.brass);
  const innerArmillary = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.04, 8, 20), mat.copper);
  innerArmillary.rotation.x = Math.PI / 3;
  const celestialCore = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 12), mat.condenserGlow);
  astrolabeHang.add(chain, outerArmillary, innerArmillary, celestialCore);
  animatedParts.push({ object: astrolabeHang, axis: "y", speed: 0.26 });
  detailGroup.add(astrolabeHang);

  // Long Cathedral Foucault Pendulum hanging over South-Central vault shaft
  const pendulumPivot = new THREE.Group();
  pendulumPivot.position.set(0, 10.6, 1.8);
  const pendCable = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 4.2, 6), mat.brass);
  pendCable.position.y = -2.1;
  const pendBob = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), mat.brass);
  pendBob.position.y = -4.2;
  pendulumPivot.add(pendCable, pendBob);
  pendulumPivot.rotation.z = 0.08;
  animatedParts.push({ object: pendulumPivot, axis: "y", speed: 0.18 });
  detailGroup.add(pendulumPivot);

  // Subject-Specific Discipline Displays mounted strictly on real DB counts at exact Drawer coordinates
  if (km.library.physics > 0) {
    const phys = buildPhysicsDisplay(mat, km.library.physics);
    phys.position.set(-5.5, 1.22, -5.0);
    detailGroup.add(phys);
  }
  if (km.library.chemistry > 0) {
    const chem = buildChemistryDisplay(mat, km.library.chemistry);
    chem.position.set(-2.1, 1.22, -5.8);
    detailGroup.add(chem);
  }
  if (km.library.mathematics > 0) {
    const mth = buildMathDisplay(mat, km.library.mathematics);
    mth.position.set(2.1, 1.22, -5.8);
    detailGroup.add(mth);
  }
  if (km.library.biology > 0) {
    const bio = buildBiologyDisplay(mat, km.library.biology);
    bio.position.set(5.5, 1.22, -5.0);
    detailGroup.add(bio);
  }
  if (km.library.technology > 0) {
    const tech = buildTechDisplay(mat, km.library.technology);
    tech.position.set(-6.1, 1.22, 1.8);
    tech.rotation.y = Math.PI / 2;
    detailGroup.add(tech);
  }
  if (km.library.systems > 0) {
    const sys = buildTechDisplay(mat, km.library.systems);
    sys.position.set(6.1, 1.22, 1.8);
    sys.rotation.y = -Math.PI / 2;
    detailGroup.add(sys);
  }
}

/**
 * Room 2 Architectural Identity: "The Mechanical Foundry"
 * Octagonal soot-brick forge hall with iron corner trusses, raised central glass skylight cupola,
 * monumental rotating clockwork/steam core apparatus, and North-West raised drafting loft.
 */
function buildFoundryOctagonShell(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec
): THREE.Group {
  const g = new THREE.Group();
  const R = wing.radius ?? 8.6;
  const h = wing.height;
  const openW = wing.door.width;
  const sides = 8;
  const outerR = R / Math.cos(Math.PI / sides);
  const sideLen = 2 * R * Math.tan(Math.PI / sides);

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR + 0.8, outerR + 1.0, 0.7, sides),
    mat.foundryBrick
  );
  plinth.position.y = -0.36;
  plinth.rotation.y = Math.PI / sides;
  plinth.receiveShadow = true;

  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR + 0.15, outerR + 0.15, 0.16, sides),
    mat.workshopFloor
  );
  floor.position.y = -0.04;
  floor.rotation.y = Math.PI / sides;
  floor.receiveShadow = true;

  // 7 enclosed brick octagon faces + front doorway face (k=0) split around opening
  for (let k = 1; k < sides; k++) {
    const angle = (k / sides) * Math.PI * 2;
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(sideLen + 0.42, h, 0.6),
      mat.foundryBrick
    );
    wall.position.set(Math.sin(angle) * R, h / 2, Math.cos(angle) * R);
    wall.rotation.y = angle;
    wall.castShadow = true;
    wall.receiveShadow = true;
    markRayOccluder(wall);
    g.add(wall);

    // Industrial horizontal clerestory window on alternating octagon bays
    if (k % 2 === 1) {
      const win = makeArchedWindow(mat, 1.9, 2.1);
      win.position.set(Math.sin(angle) * (R - 0.32), 4.1, Math.cos(angle) * (R - 0.32));
      win.rotation.y = angle + Math.PI;
      g.add(win);
    }

    // Iron girder columns at each octagon corner rising into roof truss rafters
    const cornerA = ((k - 0.5) / sides) * Math.PI * 2;
    const post = makePillar(mat, h - 0.2, 0.28, mat.ironWork);
    post.position.set(Math.sin(cornerA) * (outerR - 0.28), 0, Math.cos(cornerA) * (outerR - 0.28));
    g.add(post);

    const trussLen = Math.hypot(outerR - 2.4, 2.2);
    const truss = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, trussLen), mat.ironWork);
    truss.position.set(
      Math.sin(cornerA) * (outerR * 0.56),
      h - 0.25,
      Math.cos(cornerA) * (outerR * 0.56)
    );
    truss.rotation.order = "YXZ";
    truss.rotation.y = cornerA;
    truss.rotation.x = Math.atan2(2.2, outerR - 2.4);
    g.add(truss);
  }

  // Front doorway octagon face (k=0 at +R)
  const frontSegW = Math.max(0.6, (sideLen - openW) / 2);
  const frontL = new THREE.Mesh(
    new THREE.BoxGeometry(frontSegW + 0.2, h, 0.6),
    mat.foundryBrick
  );
  frontL.position.set(-openW / 2 - frontSegW / 2, h / 2, R);
  markRayOccluder(frontL);
  const frontR = frontL.clone();
  frontR.position.x = openW / 2 + frontSegW / 2;
  markRayOccluder(frontR);
  const overDoor = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 0.6, Math.max(0.8, h - wing.door.height), 0.6),
    mat.foundryBrick
  );
  overDoor.position.set(0, wing.door.height + Math.max(0.8, h - wing.door.height) / 2, R);
  markRayOccluder(overDoor);

  // Sloped octagonal slate roof collar + raised central glass industrial skylight lantern
  const roofRing = new THREE.Mesh(
    new THREE.CylinderGeometry(3.5, outerR + 0.9, 2.1, sides, 1, false),
    mat.slateRoof
  );
  roofRing.position.y = h + 0.85;
  roofRing.rotation.y = Math.PI / sides;

  const skylightDrum = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.4, 1.4, 8, 1, true),
    mat.leadedWindowMat
  );
  skylightDrum.material.side = THREE.DoubleSide;
  skylightDrum.position.y = h + 2.1;

  const skylightCap = new THREE.Mesh(
    new THREE.ConeGeometry(3.6, 1.3, 8),
    mat.ironWork
  );
  skylightCap.position.y = h + 3.4;

  g.add(plinth, floor, frontL, frontR, overDoor, roofRing, skylightDrum, skylightCap);
  return g;
}

function buildFoundryWorkshopDetails(options: {
  mat: CastleMaterialSet;
  km: CastleKnowledgeMetrics;
  detailGroup: THREE.Group;
  animatedParts: BuiltCastleWorld["animatedParts"];
}): void {
  const { mat, km, detailGroup, animatedParts } = options;

  // 1. Monumental Central Clockwork & Steam Boiler Apparatus at [0, 0, 0.2]
  const core = new THREE.Group();
  core.position.set(0, 0, 0.2);

  const dais = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.54, 0.36, 12), mat.stoneTrim);
  dais.position.y = 0.18;
  const furnaceDrum = new THREE.Mesh(new THREE.CylinderGeometry(0.92, 1.05, 1.85, 12), mat.ironWork);
  furnaceDrum.position.y = 1.28;
  const emberCore = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.72, 10), mat.hearthEmber);
  emberCore.position.y = 1.05;
  const copperBoiler = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.84, 2.8, 14), mat.copper);
  copperBoiler.position.y = 3.55;
  const chimneyFlue = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 3.6, 10), mat.ironWork);
  chimneyFlue.position.y = 6.75;

  // Giant rotating brass flywheel + meshing bevel gears
  const flywheel = new THREE.Group();
  flywheel.position.set(0, 2.65, 1.08);
  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(1.08, 0.11, 8, 24), mat.brass);
  flywheel.add(wheelRim);
  for (let s = 0; s < 3; s++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.09, 0.09), mat.ironWork);
    spoke.rotation.z = (s / 3) * Math.PI;
    flywheel.add(spoke);
  }

  const sideGearL = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.1, 8, 18), mat.copper);
  sideGearL.position.set(-1.05, 2.4, -0.35);
  sideGearL.rotation.y = Math.PI / 2;
  const sideGearR = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.09, 8, 16), mat.brass);
  sideGearR.position.set(1.05, 3.1, -0.35);
  sideGearR.rotation.y = Math.PI / 2;

  const isEngineHot = km.workshop.activeProjects + km.workshop.experiments > 0;
  animatedParts.push({ object: flywheel, axis: "z", speed: isEngineHot ? 0.58 : 0.18 });
  animatedParts.push({ object: sideGearL, axis: "z", speed: isEngineHot ? -0.82 : -0.25 });
  animatedParts.push({ object: sideGearR, axis: "z", speed: isEngineHot ? 0.95 : 0.3 });

  // Overhead radiating copper steam pipes toward angled benches
  for (const angle of [0.85, -0.85, 2.35, -2.35]) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5.2, 8), mat.copper);
    pipe.position.set(Math.sin(angle) * 2.5, 4.95, Math.cos(angle) * 2.5);
    pipe.rotation.order = "YXZ";
    pipe.rotation.y = angle;
    pipe.rotation.x = Math.PI / 2;
    core.add(pipe);
  }

  core.add(dais, furnaceDrum, emberCore, copperBoiler, chimneyFlue, flywheel, sideGearL, sideGearR);
  detailGroup.add(core);

  // 2. North-West Raised Drafting Loft (minX: -5.4..0.2, minZ: -7.5..-4.4, groundY = 1.8)
  const loftUnder = new THREE.Mesh(new THREE.BoxGeometry(4.9, 1.75, 3.04), mat.foundryBrick);
  loftUnder.position.set(-2.95, 0.87, -5.95);
  const loftDeck = new THREE.Mesh(new THREE.BoxGeometry(5.65, 0.18, 3.15), mat.oakWood);
  loftDeck.position.set(-2.6, 1.71, -5.95);
  const railS = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.9, 0.12), mat.ironWork);
  railS.position.set(-2.6, 2.25, -4.4);
  const railW = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 3.1), mat.ironWork);
  railW.position.set(-5.4, 2.25, -5.95);
  const railE = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 1.3), mat.ironWork);
  railE.position.set(0.2, 2.25, -6.9);

  // Blueprint drafting board & wall schematic up on the loft
  const draftTable = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.82, 1.1), mat.darkWalnut);
  draftTable.position.set(-2.9, 2.2, -6.1);
  const blueprintTop = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.04, 0.95), mat.blueprintMat);
  blueprintTop.position.set(-2.9, 2.63, -6.1);
  blueprintTop.rotation.x = 0.14;
  const wallBoard = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.55, 0.08), mat.techBoardMat);
  wallBoard.position.set(-2.8, 3.45, -7.25);
  detailGroup.add(loftUnder, loftDeck, railS, railW, railE, draftTable, blueprintTop, wallBoard);

  // 3. Glowing Blacksmith Forge Chimney & Heavy Anvil at [4.6, 0, 4.0]
  const forgeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.96, 1.25, 10), mat.ironWork);
  forgeBody.position.set(4.6, 0.62, 4.0);
  const forgeEmber = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 10), mat.hearthEmber);
  forgeEmber.position.set(4.6, 1.3, 4.0);
  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.95, 2.6, 8), mat.ironWork);
  hood.position.set(4.6, 3.4, 4.0);
  const anvilBase = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.62, 0.42), mat.stoneTrim);
  anvilBase.position.set(3.45, 0.31, 4.25);
  detailGroup.add(forgeBody, forgeEmber, hood, anvilBase);

  // 4. Real DB-Driven Workshop Prototype Rigs & Blueprints on Angled Workbenches
  const protoCount = Math.min(3, km.workshop.activeProjects + km.workshop.experiments);
  for (let i = 0; i < protoCount; i++) {
    const onLeft = i % 2 === 0;
    const rig = new THREE.Group();
    rig.position.set(onLeft ? -5.3 : 5.3, 1.22, 0.2 + (i - 1) * 0.42);
    const rigBase = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 10), mat.ironWork);
    const rigCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), mat.copper);
    rigCore.position.y = 0.2;
    const rigRing = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 6, 14), mat.brass);
    rigRing.position.y = 0.2;
    rig.add(rigBase, rigCore, rigRing);
    detailGroup.add(rig);
  }

  if (km.workshop.exploringDesigns > 0) {
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.8, 10), mat.blueprintMat);
    roll.rotation.z = Math.PI / 2;
    roll.rotation.y = -Math.PI * 0.18;
    roll.position.set(3.5, 1.3, -5.1);
    detailGroup.add(roll);
  }

  if (km.workshop.abandonedOrPaused > 0) {
    const retiredChest = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.52, 0.56), mat.darkWalnut);
    retiredChest.position.set(-4.4, 1.48, 4.1);
    retiredChest.rotation.y = Math.PI * 0.72;
    detailGroup.add(retiredChest);
  }
}

/**
 * Room 3 Architectural Identity: "The Hall of Ages"
 * Elongated 22m Romanesque barrel-vaulted gallery nave divided into 3 sequential era bays,
 * featuring an illuminated Central Timeline Spine, travertine colonnade ribs, historical murals,
 * and speaker portrait galleries.
 */
function buildGalleryNaveShell(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = wing;
  const hw = w / 2;
  const hd = d / 2;
  const openW = wing.door.width;

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 1.3, 0.7, d + 1.3), mat.travertineWall);
  plinth.position.y = -0.36;
  plinth.receiveShadow = true;

  const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), mat.archiveFloor);
  floor.position.y = -0.04;
  floor.receiveShadow = true;

  const springY = 3.8;
  const vaultRadius = hw - 0.15;

  // Lower enclosure walls rising to barrel springline (+ higher end tympanums up to h)
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, h, 0.6), mat.travertineWall);
  backWall.position.set(0, h / 2, -hd);
  backWall.castShadow = true;
  backWall.receiveShadow = true;
  markRayOccluder(backWall);

  const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.6, springY + 0.4, d + 0.6), mat.travertineWall);
  wallL.position.set(-hw, (springY + 0.4) / 2, 0);
  markRayOccluder(wallL);

  const wallR = wallL.clone();
  wallR.position.x = hw;
  markRayOccluder(wallR);

  const frontSegW = (w - openW) / 2;
  const frontL = new THREE.Mesh(new THREE.BoxGeometry(frontSegW, h, 0.6), mat.travertineWall);
  frontL.position.set(-openW / 2 - frontSegW / 2, h / 2, hd);
  markRayOccluder(frontL);

  const frontR = frontL.clone();
  frontR.position.x = openW / 2 + frontSegW / 2;
  markRayOccluder(frontR);

  const overDoor = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 0.6, Math.max(0.8, h - wing.door.height), 0.6),
    mat.travertineWall
  );
  overDoor.position.set(0, wing.door.height + Math.max(0.8, h - wing.door.height) / 2, hd);
  markRayOccluder(overDoor);

  // Continuous Coffered Romanesque Barrel Vault Ceiling
  const barrelVaultMat = mat.vaultCeilingMat.clone();
  barrelVaultMat.side = THREE.DoubleSide;
  const barrelVault = new THREE.Mesh(
    new THREE.CylinderGeometry(vaultRadius, vaultRadius, d + 0.3, 20, 1, true, -Math.PI / 2, Math.PI),
    barrelVaultMat
  );
  barrelVault.rotation.x = -Math.PI / 2;
  barrelVault.position.set(0, springY, 0);

  // Exterior pitched slate gallery roof over the barrel dome
  const outerRoof = new THREE.Mesh(
    new THREE.ConeGeometry(Math.max(w, d) * 0.72, 2.4, 4),
    mat.slateRoof
  );
  outerRoof.position.y = h + 1.05;
  outerRoof.rotation.y = Math.PI / 4;
  outerRoof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));

  // Transverse Romanesque stone barrel ribs & engaged colonnade piers dividing 3 chronological bays
  const bayDividers = [-hd * 0.55, -hd * 0.05, hd * 0.45];
  for (const bz of bayDividers) {
    const ribArch = new THREE.Mesh(
      new THREE.TorusGeometry(vaultRadius - 0.16, 0.22, 8, 22, Math.PI),
      mat.stoneTrim
    );
    ribArch.position.set(0, springY, bz);
    g.add(ribArch);

    for (const side of [-1, 1]) {
      const pier = makePillar(mat, springY - 0.3, 0.3, mat.travertineWall);
      pier.position.set(side * (hw - 0.38), 0, bz);
      g.add(pier);
    }
  }

  // Clerestory warm arched windows centered inside each gallery bay
  for (const wz of [-hd * 0.3, hd * 0.2, hd * 0.68]) {
    const winL = makeArchedWindow(mat, 1.35, 2.1);
    winL.rotation.y = Math.PI / 2;
    winL.position.set(-hw + 0.32, 1.55, wz);
    const winR = makeArchedWindow(mat, 1.35, 2.1);
    winR.rotation.y = -Math.PI / 2;
    winR.position.set(hw - 0.32, 1.55, wz);
    g.add(winL, winR);
  }

  g.add(plinth, floor, backWall, wallL, wallR, frontL, frontR, overDoor, barrelVault, outerRoof);
  return g;
}

function buildHallOfAgesDetails(options: {
  mat: CastleMaterialSet;
  wing: WingGeometrySpec;
  km: CastleKnowledgeMetrics;
  speakerProfiles: SpeakerProfile[];
  detailGroup: THREE.Group;
  disposableTextures: THREE.Texture[];
}): void {
  const { mat, wing, km, speakerProfiles, detailGroup, disposableTextures } = options;
  const hw = wing.width / 2;
  const hd = wing.depth / 2;

  // Longitudinal Twin Gallery Runners flanking the central timeline channel
  for (const side of [-1, 1]) {
    const aisleRunner = new THREE.Mesh(
      new THREE.BoxGeometry(1.45, 0.028, wing.depth - 3.6),
      mat.wovenCarpet
    );
    aisleRunner.position.set(side * 2.15, 0.025, 0);
    detailGroup.add(aisleRunner);
  }

  // Illuminated Longitudinal Central Timeline Spine (wcol_arch_plinth: [0, -0.8], halfW=0.68, halfD=5.2)
  const spineBase = new THREE.Mesh(
    new THREE.BoxGeometry(1.32, 0.84, 10.3),
    mat.travertineWall
  );
  spineBase.position.set(0, 0.42, -0.8);
  const spineChannel = new THREE.Mesh(
    new THREE.BoxGeometry(1.04, 0.06, 9.9),
    mat.timelineInlayMat
  );
  spineChannel.position.set(0, 0.87, -0.8);
  detailGroup.add(spineBase, spineChannel);

  // Three Chronological Era Obelisks ascending toward Deep Apse
  const eraPositions = [3.2, -0.8, -4.8];
  eraPositions.forEach((ez, idx) => {
    const obelisk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.24, 0.95 + idx * 0.28, 4),
      mat.brass
    );
    obelisk.position.set(0, 1.32 + idx * 0.14, ez);
    obelisk.rotation.y = Math.PI / 4;
    detailGroup.add(obelisk);
  });

  // Real DB-Driven Milestone Pins along the Central Timeline Spine
  const milestoneCount = Math.min(8, km.archive.events + km.archive.decisions);
  for (let i = 0; i < milestoneCount; i++) {
    const pz = 4.0 - i * 1.18;
    const pin = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 0.36 + (i % 3) * 0.08, 8),
      i % 2 === 0 ? mat.copper : mat.brass
    );
    pin.position.set(i % 2 === 0 ? -0.32 : 0.32, 1.06, pz);
    detailGroup.add(pin);
  }

  // Deep North Apse Shrine + Monumental Historical Murals
  const apseAltar = new THREE.Mesh(
    new THREE.BoxGeometry(2.7, 1.25, 1.3),
    mat.travertineWall
  );
  apseAltar.position.set(0, 0.62, -hd + 1.25);
  const centralMuralFrame = new THREE.Mesh(
    new THREE.BoxGeometry(4.2, 2.9, 0.14),
    mat.brass
  );
  centralMuralFrame.position.set(0, 3.25, -hd + 0.36);
  const centralMural = new THREE.Mesh(
    new THREE.BoxGeometry(3.9, 2.6, 0.16),
    mat.muralHistoryMat
  );
  centralMural.position.set(0, 3.25, -hd + 0.38);

  const sideMuralL = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 3.1), mat.muralChronicleMat);
  sideMuralL.position.set(-hw + 0.36, 2.4, -0.4);
  const sideMuralR = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.2, 3.1), mat.muralHistoryMat);
  sideMuralR.position.set(hw - 0.36, 2.4, -0.4);
  detailGroup.add(apseAltar, centralMuralFrame, centralMural, sideMuralL, sideMuralR);

  // Framed Real Speaker Portraits along the North-Side Gallery Colonnade
  const galleryPeople = speakerProfiles.slice(0, 4);
  galleryPeople.forEach((sp, idx) => {
    const frameTex = createPlaqueTexture(
      sp.displayName,
      sp.isPrimaryUser ? "Castle Keeper" : `${sp.sampleCount} spoken turns`,
      "#7FA896"
    );
    disposableTextures.push(frameTex);
    const onLeft = idx % 2 === 0;
    const zPos = idx < 2 ? -6.8 : 6.6;
    const xPos = onLeft ? -hw + 0.36 : hw - 0.36;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.25, 1.85), mat.brass);
    frame.position.set(xPos, 2.45, zPos);
    const canvas = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 1.05, 1.65),
      new THREE.MeshStandardMaterial({ map: frameTex, roughness: 0.5 })
    );
    canvas.position.set(xPos + (onLeft ? 0.02 : -0.02), 2.45, zPos);
    detailGroup.add(frame, canvas);
  });
}

/**
 * Room 4 Architectural Identity: "The Celestial Observatory"
 * True 16-segment circular stone rotunda with inlaid Zodiac mosaic floor,
 * gilded meridian ribs, Apex Oculus & hemispherical Star-Map Planetarium Dome.
 */
function buildRotundaObservatoryShell(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec
): THREE.Group {
  const g = new THREE.Group();
  const R = wing.radius ?? 7.4;
  const wallH = 5.0;
  const openW = wing.door.width;
  const sides = 16;
  const outerR = R / Math.cos(Math.PI / sides);
  const sideLen = 2 * R * Math.tan(Math.PI / sides);

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR + 0.7, outerR + 0.9, 0.75, sides),
    mat.observatoryMarble
  );
  plinth.position.y = -0.38;
  plinth.receiveShadow = true;

  const floorBase = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR + 0.1, outerR + 0.1, 0.14, 32),
    mat.observatoryMarble
  );
  floorBase.position.y = -0.05;
  const zodiacFloor = new THREE.Mesh(
    new THREE.CircleGeometry(R - 0.1, 32),
    mat.zodiacFloorMat
  );
  zodiacFloor.rotation.x = -Math.PI / 2;
  zodiacFloor.position.y = 0.025;
  zodiacFloor.receiveShadow = true;

  // 15 circular marble perimeter arc panels (k=0 is doorway bay)
  for (let k = 1; k < sides; k++) {
    const angle = (k / sides) * Math.PI * 2;
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(sideLen + 0.36, wallH, 0.56),
      mat.observatoryMarble
    );
    panel.position.set(Math.sin(angle) * R, wallH / 2, Math.cos(angle) * R);
    panel.rotation.y = angle;
    panel.castShadow = true;
    panel.receiveShadow = true;
    markRayOccluder(panel);
    g.add(panel);

    if (k % 2 === 0) {
      const col = makePillar(mat, wallH - 0.3, 0.22, mat.stoneTrim);
      col.position.set(Math.sin(angle) * (R - 0.38), 0, Math.cos(angle) * (R - 0.38));
      g.add(col);
    }
    if (k % 4 === 2) {
      const win = makeArchedWindow(mat, 1.05, 2.0);
      win.position.set(Math.sin(angle) * (R - 0.3), 1.9, Math.cos(angle) * (R - 0.3));
      win.rotation.y = angle + Math.PI;
      g.add(win);
    }
  }

  // Front entrance arc (k=0 at +R)
  const frontSegW = Math.max(0.6, (sideLen - openW) / 2);
  const frontL = new THREE.Mesh(new THREE.BoxGeometry(frontSegW + 0.2, wallH, 0.56), mat.observatoryMarble);
  frontL.position.set(-openW / 2 - frontSegW / 2, wallH / 2, R);
  markRayOccluder(frontL);
  const frontR = frontL.clone();
  frontR.position.x = openW / 2 + frontSegW / 2;
  markRayOccluder(frontR);
  const overDoor = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 0.5, Math.max(0.6, wallH - wing.door.height), 0.56),
    mat.observatoryMarble
  );
  overDoor.position.set(0, wing.door.height + Math.max(0.6, wallH - wing.door.height) / 2, R);
  markRayOccluder(overDoor);

  // Hemispherical Star-Map Planetarium Dome (springs at y = wallH, rises 4.8m to y = 9.8m)
  const domeMat = mat.starChartMat.clone();
  domeMat.side = THREE.DoubleSide;
  const starDome = new THREE.Mesh(
    new THREE.SphereGeometry(outerR + 0.15, 24, 14, 0, Math.PI * 2, 0.18, Math.PI * 0.44),
    domeMat
  );
  starDome.position.y = wallH - 0.2;
  starDome.scale.set(1, 0.68, 1);

  const exteriorDome = new THREE.Mesh(
    new THREE.SphereGeometry(outerR + 0.35, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    mat.slateRoof
  );
  exteriorDome.position.y = wallH - 0.1;
  exteriorDome.scale.set(1, 0.72, 1);

  // Brass Equatorial Ring + 2 Crossing Meridian Arches + Oculus Frame
  const eqRing = new THREE.Mesh(new THREE.TorusGeometry(R - 0.2, 0.12, 8, 32), mat.brass);
  eqRing.rotation.x = Math.PI / 2;
  eqRing.position.y = wallH;
  const oculusRing = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.14, 8, 24), mat.brass);
  oculusRing.rotation.x = Math.PI / 2;
  oculusRing.position.y = wing.height - 0.15;

  g.add(plinth, floorBase, zodiacFloor, frontL, frontR, overDoor, starDome, exteriorDome, eqRing, oculusRing);
  return g;
}

function buildCelestialObservatoryDetails(options: {
  mat: CastleMaterialSet;
  wing: WingGeometrySpec;
  km: CastleKnowledgeMetrics;
  detailGroup: THREE.Group;
  animatedParts: BuiltCastleWorld["animatedParts"];
  disposableTextures: THREE.Texture[];
}): void {
  const { mat, km, detailGroup, animatedParts, disposableTextures } = options;

  // 1. Central Brass & Crystal Celestial Orrery Instrument + Telescope on Raised Stepped Dais
  const orrery = new THREE.Group();
  const dais1 = new THREE.Mesh(new THREE.CylinderGeometry(1.45, 1.56, 0.24, 24), mat.observatoryMarble);
  dais1.position.y = 0.12;
  const dais2 = new THREE.Mesh(new THREE.CylinderGeometry(1.12, 1.24, 0.28, 20), mat.stoneTrim);
  dais2.position.y = 0.38;
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.44, 1.15, 12), mat.brass);
  column.position.y = 1.08;

  const gyroOuter = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.055, 8, 28), mat.brass);
  gyroOuter.position.y = 2.45;
  const gyroInner = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.045, 8, 24), mat.copper);
  gyroInner.position.y = 2.45;
  gyroInner.rotation.x = Math.PI / 3;
  const crystalSun = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 1), mat.condenserGlow);
  crystalSun.position.y = 2.45;

  // Mounted brass refractor telescope angled up toward dome stars
  const scopeBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, 1.45, 10), mat.brass);
  scopeBarrel.position.set(0.58, 1.75, 0.38);
  scopeBarrel.rotation.set(-0.55, 0, -0.35);

  animatedParts.push({ object: gyroOuter, axis: "y", speed: 0.34 });
  animatedParts.push({ object: gyroInner, axis: "z", speed: -0.46 });

  orrery.add(dais1, dais2, column, gyroOuter, gyroInner, crystalSun, scopeBarrel);
  detailGroup.add(orrery);

  // 2. Confirmed-Only Personal Context Constellation Steles behind the 4 radial drawers
  const steleSpecs: Array<{ pos: [number, number]; yaw: number; confirmed: number }> = [
    { pos: [-5.1, -3.9], yaw: Math.atan2(5.1, 3.9), confirmed: km.identity.confirmedGoals },
    { pos: [-2.2, -5.9], yaw: Math.atan2(2.2, 5.9), confirmed: km.identity.confirmedPreferences },
    { pos: [2.2, -5.9], yaw: Math.atan2(-2.2, 5.9), confirmed: km.identity.confirmedInterests },
    { pos: [5.1, -3.9], yaw: Math.atan2(-5.1, 3.9), confirmed: km.identity.confirmedContext },
  ];
  steleSpecs.forEach((s) => {
    const isEstablished = s.confirmed > 0;
    const stele = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.3, 2.3, 8),
      isEstablished ? mat.observatoryMarble : mat.vaultStoneWall
    );
    stele.position.set(s.pos[0], 1.15, s.pos[1]);
    stele.rotation.y = s.yaw;
    const starCrown = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.24, 0),
      isEstablished ? mat.brass : mat.ironWork
    );
    starCrown.position.set(s.pos[0], 2.58, s.pos[1]);
    detailGroup.add(stele, starCrown);
  });

  // Strict Confirmed-Only Long-Term Identity Status Plaque on Central Dais
  if (km.identity.confirmedCount > 0) {
    const estTex = createPlaqueTexture(
      "Established Identity",
      `${km.identity.confirmedCount} confirmed constellations`,
      "#D4A353"
    );
    disposableTextures.push(estTex);
    const estBoard = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.5, 0.06),
      new THREE.MeshStandardMaterial({ map: estTex, roughness: 0.42 })
    );
    estBoard.position.set(0, 1.32, 1.15);
    detailGroup.add(estBoard);
  } else if (km.identity.pendingUnestablishedCount > 0) {
    const unconfTex = createPlaqueTexture(
      "Awaiting Confirmation",
      `${km.identity.pendingUnestablishedCount} unestablished notes`,
      "#7E88A6"
    );
    disposableTextures.push(unconfTex);
    const unconfBoard = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.48, 0.06),
      new THREE.MeshStandardMaterial({ map: unconfTex, roughness: 0.55 })
    );
    unconfBoard.position.set(0, 1.32, 1.15);
    detailGroup.add(unconfBoard);
  }
}

/**
 * Room 5 Architectural Identity: "The Labyrinth of Questions"
 * Partitioned asymmetric stone maze corridors, exposed unfinished timber scaffolding roof,
 * 2 sealed iron-barred mystery doors, incomplete broken scaffolding bridge, and distinct Uncertain vs. Paradox zones.
 */
function buildLabyrinthHallShell(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec
): THREE.Group {
  const g = buildWingEnclosure(mat, wing, mat.courtyardFloor, mat.roughStoneWall);
  const hw = wing.width / 2;
  const h = wing.height;

  // Exposed heavy unfinished oak timber scaffolding trusses crisscrossing below enclosed roof
  for (const tz of [-4.2, -0.8, 2.6, 5.2]) {
    const truss = new THREE.Mesh(new THREE.BoxGeometry(wing.width - 0.6, 0.28, 0.28), mat.oakWood);
    truss.position.set(0, h - 0.9, tz);
    const braceL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.4, 0.22), mat.oakWood);
    braceL.position.set(-hw + 1.1, h - 1.45, tz);
    braceL.rotation.z = -0.55;
    const braceR = braceL.clone();
    braceR.position.x = hw - 1.1;
    braceR.rotation.z = 0.55;
    g.add(truss, braceL, braceR);
  }
  return g;
}

function buildLabyrinthDetails(options: {
  mat: CastleMaterialSet;
  km: CastleKnowledgeMetrics;
  detailGroup: THREE.Group;
}): void {
  const { mat, km, detailGroup } = options;

  // 1. Interior Partitioned Maze Divider Walls (matching wcol_uns_div_w/e)
  for (const side of [-1, 1]) {
    const mazeWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 3.6, 2.9),
      mat.roughStoneWall
    );
    mazeWall.position.set(side * 2.4, 1.8, 2.4);
    mazeWall.castShadow = true;
    markRayOccluder(mazeWall);

    const overheadArch = new THREE.Mesh(
      new THREE.BoxGeometry(4.4, 0.65, 0.45),
      mat.stoneTrim
    );
    overheadArch.position.set(side * 4.8, 3.6, 2.4);
    detailGroup.add(mazeWall, overheadArch);
  }

  // 2. Two Sealed Iron-Barred Mystery Doors recessed along West & East outer maze walls
  for (const side of [-1, 1]) {
    const sealGroup = new THREE.Group();
    sealGroup.position.set(side * 7.05, 1.45, 2.2);
    sealGroup.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.15, 2.95, 0.22), mat.stoneTrim);
    const doorSlab = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.65, 0.26), mat.sealedDoorMat);
    const amberLock = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), mat.hearthEmber);
    amberLock.position.set(0, 0, 0.18);
    sealGroup.add(frame, doorSlab, amberLock);
    detailGroup.add(sealGroup);
  }

  // 3. Raised Incomplete Broken Scaffolding Bridge (minX: 4.8..7.0, minZ: -1.6..1.0, groundY = 1.4)
  const bridgeUnder = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.3, 2.45), mat.oakWood);
  bridgeUnder.position.set(6.15, 0.65, -0.3);
  const bridgePlank1 = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.16, 1.55), mat.oakWood);
  bridgePlank1.position.set(5.9, 1.32, 0.2);
  const bridgePlankJagged = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.16, 1.05), mat.darkWalnut);
  bridgePlankJagged.position.set(5.55, 1.32, -1.05);
  bridgePlankJagged.rotation.y = 0.08;
  const barricadeN = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 0.14), mat.ironWork);
  barricadeN.position.set(5.9, 1.85, -1.6);
  const barricadeS = barricadeN.clone();
  barricadeS.position.z = 1.0;
  detailGroup.add(bridgeUnder, bridgePlank1, bridgePlankJagged, barricadeN, barricadeS);

  // 4. Visual Separation: Uncertain Crates (West), Contradiction Paradox Pillars (Center), Pending Folios (East)
  // West: Draped Quarantine Crate & Lantern
  const westCrate = new THREE.Mesh(new THREE.BoxGeometry(1.38, 1.05, 1.18), mat.darkWalnut);
  westCrate.position.set(-4.8, 0.52, -1.5);
  const westBand = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 1.22), mat.ironWork);
  westBand.position.set(-4.8, 0.84, -1.5);
  const questionLantern = makeLanternPost(mat);
  questionLantern.position.set(-6.3, 0, -2.5);
  detailGroup.add(westCrate, westBand, questionLantern);

  // Center: Contradictions Split Paradox Twin Monoliths flanking [0, 0, -4.6]
  if (km.unsorted.contradictions > 0) {
    for (const sx of [-0.65, 0.65]) {
      const splitShard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.72, 0.24), mat.hearthEmber);
      splitShard.position.set(sx, 1.56, -4.6);
      splitShard.rotation.z = sx * 0.35;
      detailGroup.add(splitShard);
    }
  }

  // East: Pending Review Unsealed Parcels (strictly proportional to real pending count)
  const pendingParcels = Math.min(4, km.unsorted.pendingReview);
  for (let i = 0; i < pendingParcels; i++) {
    const parcel = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.24, 0.45), mat.parchment);
    parcel.position.set(5.0 + (i % 2) * 0.28 - 0.14, 1.34 + Math.floor(i / 2) * 0.25, -3.8);
    parcel.rotation.y = -Math.PI * 0.22 + i * 0.15;
    detailGroup.add(parcel);
  }
}

/**
 * Room 6 Architectural Identity: "The Deep Archive" (Temporary Vault)
 * Sealed 12-sided underground basalt drum with heavy iron groin vault ribs converging overhead,
 * recessed radial storage alcove ribs, zero exterior windows, and the Great Acoustic Condenser Core.
 */
function buildVaultDomeShell(
  mat: CastleMaterialSet,
  wing: WingGeometrySpec
): THREE.Group {
  const g = new THREE.Group();
  const R = wing.radius ?? 7.0;
  const wallH = 3.2;
  const openW = wing.door.width;
  const sides = 12;
  const outerR = R / Math.cos(Math.PI / sides);
  const sideLen = 2 * R * Math.tan(Math.PI / sides);
  const domeRise = Math.max(2.2, wing.height - wallH);
  const domeScaleY = domeRise / outerR;

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR + 0.7, outerR + 0.9, 0.75, sides),
    mat.vaultBasalt
  );
  plinth.position.y = -0.38;
  plinth.rotation.y = Math.PI / sides;
  plinth.receiveShadow = true;

  const floor = new THREE.Mesh(
    new THREE.CylinderGeometry(outerR + 0.12, outerR + 0.12, 0.16, 24),
    mat.vaultFloor
  );
  floor.position.y = -0.04;
  floor.receiveShadow = true;

  const brassFloorRing = new THREE.Mesh(
    new THREE.RingGeometry(1.56, 1.84, 24),
    mat.brass
  );
  brassFloorRing.rotation.x = -Math.PI / 2;
  brassFloorRing.position.y = 0.045;

  // 11 sealed underground basalt drum faces + iron alcove pilasters (zero exterior windows)
  for (let k = 1; k < sides; k++) {
    const angle = (k / sides) * Math.PI * 2;
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(sideLen + 0.36, wallH, 0.58),
      mat.vaultBasalt
    );
    panel.position.set(Math.sin(angle) * R, wallH / 2, Math.cos(angle) * R);
    panel.rotation.y = angle;
    panel.castShadow = true;
    panel.receiveShadow = true;
    markRayOccluder(panel);
    g.add(panel);

    // Heavy iron baseboard bumper around subterranean basalt drum
    const bumper = new THREE.Mesh(
      new THREE.BoxGeometry(sideLen + 0.1, 0.28, 0.14),
      mat.ironWork
    );
    bumper.position.set(Math.sin(angle) * (R - 0.32), 0.14, Math.cos(angle) * (R - 0.32));
    bumper.rotation.y = angle;
    g.add(bumper);

    const cornerA = ((k - 0.5) / sides) * Math.PI * 2;
    const ribPost = makePillar(mat, wallH - 0.15, 0.26, mat.ironWork);
    ribPost.position.set(
      Math.sin(cornerA) * (R - 0.18),
      0,
      Math.cos(cornerA) * (R - 0.18)
    );
    g.add(ribPost);
  }

  // Front entrance bulkhead wall left/right/above blast doorway
  const frontSegW = Math.max(0.6, (sideLen - openW) / 2);
  const frontL = new THREE.Mesh(
    new THREE.BoxGeometry(frontSegW + 0.2, wallH + 0.5, 0.58),
    mat.vaultBasalt
  );
  frontL.position.set(-openW / 2 - frontSegW / 2, (wallH + 0.5) / 2, R);
  markRayOccluder(frontL);
  const frontR = frontL.clone();
  frontR.position.x = openW / 2 + frontSegW / 2;
  markRayOccluder(frontR);
  const overDoor = new THREE.Mesh(
    new THREE.BoxGeometry(openW + 0.6, Math.max(0.5, wallH + 0.5 - wing.door.height), 0.58),
    mat.vaultBasalt
  );
  overDoor.position.set(
    0,
    wing.door.height + Math.max(0.5, wallH + 0.5 - wing.door.height) / 2,
    R
  );
  markRayOccluder(overDoor);

  // Curved Underground Basalt Ceiling Dome + Exterior Earth-Covered Vault Cap
  const innerDomeMat = mat.vaultBasalt.clone();
  innerDomeMat.side = THREE.DoubleSide;
  const innerDome = new THREE.Mesh(
    new THREE.SphereGeometry(outerR + 0.1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5),
    innerDomeMat
  );
  innerDome.position.y = wallH - 0.05;
  innerDome.scale.set(1, domeScaleY, 1);

  const outerVaultMound = new THREE.Mesh(
    new THREE.ConeGeometry(outerR + 0.9, 2.3, sides),
    mat.slateRoof
  );
  outerVaultMound.position.y = wing.height + 0.45;
  outerVaultMound.rotation.y = Math.PI / sides;

  // 6 crossing Iron Groin Arches (12 radial vault ribs converging at central keystone collar)
  for (let k = 0; k < sides / 2; k++) {
    const ribA = ((k + 0.5) / sides) * Math.PI * 2;
    const rib = new THREE.Mesh(
      new THREE.TorusGeometry(R - 0.12, 0.12, 6, 22, Math.PI),
      mat.ironWork
    );
    rib.position.y = wallH;
    rib.rotation.y = ribA;
    rib.scale.set(1, domeScaleY, 1);
    g.add(rib);
  }

  const apexCollar = new THREE.Mesh(
    new THREE.CylinderGeometry(1.05, 1.25, 0.36, 12),
    mat.ironWork
  );
  apexCollar.position.y = wing.height - 0.25;

  g.add(
    plinth,
    floor,
    brassFloorRing,
    frontL,
    frontR,
    overDoor,
    innerDome,
    outerVaultMound,
    apexCollar
  );
  return g;
}

function buildDeepVaultDetails(options: {
  mat: CastleMaterialSet;
  km: CastleKnowledgeMetrics;
  drawers: DrawerDefinition[];
  detailGroup: THREE.Group;
  animatedParts: BuiltCastleWorld["animatedParts"];
}): void {
  const { mat, km, drawers, detailGroup, animatedParts } = options;

  // 1. Great Acoustic Condenser Core centered at [0, 0, 0] (cylinder collider r = 1.42)
  const core = new THREE.Group();

  const plinthBase = new THREE.Mesh(
    new THREE.CylinderGeometry(1.18, 1.38, 0.42, 12),
    mat.ironWork
  );
  plinthBase.position.y = 0.21;
  const turbineHousing = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 1.12, 0.72, 12),
    mat.vaultBasalt
  );
  turbineHousing.position.y = 0.78;
  const brassFlange = new THREE.Mesh(
    new THREE.CylinderGeometry(1.02, 1.02, 0.12, 16),
    mat.brass
  );
  brassFlange.position.y = 1.16;

  // Glowing crystal/plasma acoustic condenser column + outer glass shroud
  const condenserGlowCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.46, 1.95, 16),
    mat.condenserGlow
  );
  condenserGlowCore.position.y = 2.18;
  const glassShroud = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.62, 2.02, 16),
    mat.glassSpecimen
  );
  glassShroud.position.y = 2.18;

  // Upper vacuum manifold rising cleanly into vault ceiling apex collar
  const manifoldBell = new THREE.Mesh(
    new THREE.CylinderGeometry(0.76, 1.02, 0.56, 12),
    mat.copper
  );
  manifoldBell.position.y = 3.45;
  const exhaustColumn = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.46, 2.15, 12),
    mat.ironWork
  );
  exhaustColumn.position.y = 4.78;

  // Rotating brass gyro ring around glowing core
  const gyroRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.86, 0.055, 8, 24),
    mat.brass
  );
  gyroRing.position.y = 2.18;
  gyroRing.rotation.x = Math.PI / 2;
  animatedParts.push({ object: gyroRing, axis: "z", speed: 0.48 });

  // Twin Magnetic Audio Tape Reels on South console face (spin strictly when audio/jobs queued)
  const reelDeck = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.16, 0.46), mat.ironWork);
  reelDeck.position.set(0, 1.02, 0.94);
  const reelL = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 14), mat.brass);
  reelL.position.set(-0.36, 1.14, 0.96);
  const reelR = reelL.clone();
  reelR.position.x = 0.36;
  if (km.vault.pendingAudio + km.vault.queuedJobs > 0) {
    animatedParts.push({ object: reelL, axis: "y", speed: 1.1 });
    animatedParts.push({ object: reelR, axis: "y", speed: 1.1 });
  }

  core.add(
    plinthBase,
    turbineHousing,
    brassFlange,
    condenserGlowCore,
    glassShroud,
    manifoldBell,
    exhaustColumn,
    gyroRing,
    reelDeck,
    reelL,
    reelR
  );
  detailGroup.add(core);

  // 2. Four Overhead Copper Acoustic Conduits arching from central manifold to each alcove station
  for (const d of drawers) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(d.localPosition[0] * 0.18, 3.35, d.localPosition[2] * 0.18),
      new THREE.Vector3(d.localPosition[0] * 0.58, 3.65, d.localPosition[2] * 0.58),
      new THREE.Vector3(d.localPosition[0] * 0.94, 2.55, d.localPosition[2] * 0.94),
      new THREE.Vector3(d.localPosition[0] * 0.96, 1.2, d.localPosition[2] * 0.96),
    ]);
    const conduitGeo = new THREE.TubeGeometry(curve, 14, 0.065, 8, false);
    const conduit = new THREE.Mesh(conduitGeo, mat.copper);
    detailGroup.add(conduit);
  }

  // 3. Real DB-Driven Acoustic Canisters racked along brass collar (zero fake items if vault is empty)
  const activeVaultTotal =
    km.vault.pendingAudio + km.vault.queuedJobs + km.vault.failedJobs;
  const canisterCount = Math.min(6, activeVaultTotal);
  for (let i = 0; i < canisterCount; i++) {
    const a = -Math.PI * 0.65 + (i / Math.max(1, canisterCount - 1)) * Math.PI * 0.3;
    const isFailed = i < km.vault.failedJobs;
    const canister = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.36, 10),
      isFailed ? mat.hearthEmber : mat.condenserGlow
    );
    canister.position.set(Math.sin(a) * 1.12, 1.38, Math.cos(a) * 1.12);
    detailGroup.add(canister);
  }
}

/* ---------- Knowledge-Specific Multi-Part Displays (Zero Fake Memories) ---------- */

function buildPhysicsDisplay(mat: CastleMaterialSet, count: number): THREE.Group {
  const g = new THREE.Group();
  // Walnut pendulum A-frame + swinging brass bob + optical prism stand + EM diagram board
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.1, 0.65), mat.darkWalnut);
  base.position.y = 0.05;
  const postL = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.15, 8), mat.brass);
  postL.position.set(-0.42, 0.6, 0);
  const postR = postL.clone();
  postR.position.x = 0.42;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.94, 8), mat.brass);
  bar.rotation.z = Math.PI / 2;
  bar.position.y = 1.16;
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.65, 6), mat.ironWork);
  wire.position.set(0.08, 0.82, 0);
  wire.rotation.z = 0.18;
  const bob = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 12), mat.brass);
  bob.position.set(0.14, 0.48, 0);

  // Optical triangular prism
  const prism = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.24, 3), mat.glassSpecimen);
  prism.position.set(-0.24, 0.24, 0.14);

  // EM diagram plaque
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.05), mat.physicsBoardMat);
  board.position.set(0, 1.55, -0.35);

  g.add(base, postL, postR, bar, wire, bob, prism, board);

  if (count >= 4) {
    // Copper Faraday electromagnetic coil display
    const coil = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 8, 18), mat.copper);
    coil.position.set(-0.32, 0.35, -0.1);
    g.add(coil);
  }
  return g;
}

function buildChemistryDisplay(mat: CastleMaterialSet, count: number): THREE.Group {
  const g = new THREE.Group();
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.65), mat.oakWood);
  plinth.position.y = 0.04;

  // Molecular lattice: 3 colored atoms connected by brass valence rods
  const atomCenter = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 12), mat.bookCrimson);
  atomCenter.position.set(0, 0.42, 0.05);
  const atomL = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), mat.bookSapphire);
  atomL.position.set(-0.28, 0.6, 0.12);
  const atomR = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 10), mat.bookEmerald);
  atomR.position.set(0.28, 0.56, -0.04);
  const bondL = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6), mat.brass);
  bondL.position.set(-0.14, 0.51, 0.08);
  bondL.rotation.z = 1.05;
  const bondR = bondL.clone();
  bondR.position.set(0.14, 0.49, 0.01);
  bondR.rotation.z = -1.1;

  // Periodic chart tablet
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.05), mat.chemistryBoardMat);
  board.position.set(0, 1.55, -0.35);

  g.add(plinth, atomCenter, atomL, atomR, bondL, bondR, board);

  if (count >= 4) {
    // Glass reagent vials in brass rack
    for (let i = 0; i < 3; i++) {
      const vial = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.28, 8), mat.glassSpecimen);
      vial.position.set(-0.34 + i * 0.14, 0.22, -0.15);
      g.add(vial);
    }
  }
  return g;
}

function buildMathDisplay(mat: CastleMaterialSet, count: number): THREE.Group {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 0.65), mat.darkWalnut);
  base.position.y = 0.04;

  // Carved geometric solids (dodecahedron + octahedron + brass dividers)
  const poly1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), mat.brass);
  poly1.position.set(-0.22, 0.26, 0.06);
  const poly2 = new THREE.Mesh(new THREE.TetrahedronGeometry(0.17, 0), mat.copper);
  poly2.position.set(0.22, 0.24, 0.04);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.05), mat.mathBoardMat);
  board.position.set(0, 1.55, -0.35);

  g.add(base, poly1, poly2, board);

  if (count >= 4) {
    const icosa = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13, 0), mat.stoneTrim);
    icosa.position.set(0, 0.42, -0.08);
    g.add(icosa);
  }
  return g;
}

function buildBiologyDisplay(mat: CastleMaterialSet, count: number): THREE.Group {
  const g = new THREE.Group();
  // Glass specimen case + double-helix/botanical structure + botanical plate
  const frameBase = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 0.6), mat.oakWood);
  frameBase.position.y = 0.04;
  const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.56, 12), mat.glassSpecimen);
  dome.position.set(-0.14, 0.36, 0);
  const specimenStem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.05, 0.42, 8), mat.bookEmerald);
  specimenStem.position.set(-0.14, 0.3, 0);
  const blossom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.1, 0), mat.copper);
  blossom.position.set(-0.14, 0.48, 0);

  // Brass DNA/anatomical ring beside specimen jar
  const dnaSpine = new THREE.Mesh(new THREE.TorusKnotGeometry(0.12, 0.025, 24, 6, 2, 3), mat.brass);
  dnaSpine.position.set(0.28, 0.34, 0.04);

  const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.05), mat.biologyBoardMat);
  board.position.set(0, 1.55, -0.35);

  g.add(frameBase, dome, specimenStem, blossom, dnaSpine, board);

  if (count >= 4) {
    const jar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.34, 10), mat.glassSpecimen);
    jar2.position.set(0.28, 0.24, -0.18);
    g.add(jar2);
  }
  return g;
}

function buildTechDisplay(mat: CastleMaterialSet, count: number): THREE.Group {
  const g = new THREE.Group();
  // Copper circuit board slab + brass gear assembly + schematic plate
  const slab = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.06, 0.55), mat.ironWork);
  slab.position.y = 0.03;
  const chip = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.24), mat.copper);
  chip.position.set(-0.18, 0.09, 0.05);
  const gear = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.04, 6, 14), mat.brass);
  gear.rotation.x = Math.PI / 2;
  gear.position.set(0.22, 0.14, 0.04);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.72, 0.05), mat.techBoardMat);
  board.position.set(0, 1.55, -0.35);

  g.add(slab, chip, gear, board);

  if (count >= 4) {
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.32, 8), mat.copper);
    rotor.position.set(-0.22, 0.24, -0.16);
    g.add(rotor);
  }
  return g;
}

export function buildLivingCastleArchitecture(options: {
  plan: CastleWorldPlan;
  mat: CastleMaterialSet;
  memories: Memory[];
  sessions: AudioSession[];
  jobs: ProcessingJob[];
  speakerProfiles: SpeakerProfile[];
  openDoorIds: string[];
  enableShadows: boolean;
}): BuiltCastleWorld {
  const { plan, mat, memories, sessions, jobs, speakerProfiles, openDoorIds, enableShadows } =
    options;
  const castleGroup = new THREE.Group();
  const animatedParts: BuiltCastleWorld["animatedParts"] = [];
  const doorRefs = new Map<string, DoorAnimationRef>();
  const drawerRefs = new Map<string, DrawerAnimationRef>();
  const wingHandles: WingStreamingHandle[] = [];
  const disposableTextures: THREE.Texture[] = [];
  const openSet = new Set(openDoorIds);
  const km = plan.knowledgeMetrics;

  // 0. Citadel Plateau & Continuous Outer Castle Curtain Wall + Bastion Corner Towers (strictly outside all wings through Tier 4)
  // Cut out the sunken Temporary Vault pit & stair shaft so terrain never slices through the underground chamber
  const vaultWing = plan.wings.temporary_storage;
  const vaultStair = plan.stairs.find(
    (s) => s.fromRoom === "courtyard" && s.toRoom === "temporary_storage"
  );
  const groundShape = new THREE.Shape();
  groundShape.absarc(0, -2, 74, 0, Math.PI * 2, false);
  if (vaultWing) {
    const hole = new THREE.Path();
    const vx = vaultWing.center[0];
    const vz = vaultWing.center[2];
    const vr = (vaultWing.radius ?? 7.0) + 1.4;
    if (vaultStair) {
      const sx = vaultStair.start[0];
      const sz = vaultStair.start[2];
      const dx = vx - sx;
      const dz = vz - sz;
      const dLen = Math.max(0.1, Math.hypot(dx, dz));
      const ux = dx / dLen;
      const uz = dz / dLen;
      const px = -uz;
      const pz = ux;
      // Capsule-like polygon from stair mid-point around the sunken vault drum
      const startShiftX = sx + ux * 1.4;
      const startShiftZ = sz + uz * 1.4;
      hole.moveTo(startShiftX + px * 2.4, startShiftZ + pz * 2.4);
      hole.lineTo(vx + px * vr, vz + pz * vr);
      for (let a = 0; a <= 12; a++) {
        const ang = Math.atan2(pz, px) - (a / 12) * Math.PI;
        hole.lineTo(vx + Math.cos(ang) * vr, vz + Math.sin(ang) * vr);
      }
      hole.lineTo(startShiftX - px * 2.4, startShiftZ - pz * 2.4);
      hole.closePath();
    } else {
      hole.absarc(vx, vz, vr, 0, Math.PI * 2, true);
    }
    groundShape.holes.push(hole);
  }
  const groundGeo = new THREE.ExtrudeGeometry(groundShape, {
    depth: 4.8,
    bevelEnabled: false,
    curveSegments: 36,
  });
  groundGeo.rotateX(Math.PI / 2);
  const ground = new THREE.Mesh(groundGeo, mat.mossGround);
  ground.position.set(0, -2.2, 0);
  ground.receiveShadow = true;
  castleGroup.add(ground);

  const outerWallSegments = 12;
  const outerRadius = 60.0;
  const wallSideLen = 2 * outerRadius * Math.tan(Math.PI / outerWallSegments);
  for (let i = 0; i < outerWallSegments; i++) {
    const a = (i / outerWallSegments) * Math.PI * 2 + Math.PI / outerWallSegments;
    const wx = Math.sin(a) * outerRadius;
    const wz = Math.cos(a) * outerRadius;
    const curtain = new THREE.Mesh(
      new THREE.BoxGeometry(wallSideLen + 1.2, 8.8, 1.35),
      mat.stoneWall
    );
    curtain.position.set(wx, 2.2, wz);
    curtain.rotation.y = a;
    curtain.receiveShadow = true;
    castleGroup.add(curtain);

    const towerAngle = (i / outerWallSegments) * Math.PI * 2;
    const tx = Math.sin(towerAngle) * outerRadius;
    const tz = Math.cos(towerAngle) * outerRadius;
    const bastion = makeTurret(mat, 10.8, 1.9, i % 2 === 0);
    bastion.position.set(tx, -2.0, tz);
    castleGroup.add(bastion);
  }

  // 1. Enclosed Central Great Hall (Arched Cloister Colonnade + Ribbed Skylight Dome)
  const courtyard = new THREE.Group();
  const deckShape = new THREE.Shape();
  if (vaultStair) {
    const sx = vaultStair.start[0];
    const sz = vaultStair.start[2];
    const ex = vaultStair.end[0];
    const ez = vaultStair.end[2];
    const dx = ex - sx;
    const dz = ez - sz;
    const dLen = Math.max(0.1, Math.hypot(dx, dz));
    const ux = dx / dLen;
    const uz = dz / dLen;
    const px = -uz;
    const pz = ux;
    const deckR = 13.8;
    const halfStairW = 1.95;
    const stairAngle = Math.atan2(uz, ux);
    const deltaA = Math.asin(Math.min(0.9, halfStairW / deckR));
    const aStart = stairAngle + deltaA;
    const aEnd = stairAngle + Math.PI * 2 - deltaA;
    const cutStartX = sx + ux * 0.2;
    const cutStartZ = sz + uz * 0.2;

    deckShape.moveTo(Math.cos(aStart) * deckR, Math.sin(aStart) * deckR);
    const arcSteps = 40;
    for (let s = 1; s <= arcSteps; s++) {
      const a = aStart + ((aEnd - aStart) * s) / arcSteps;
      deckShape.lineTo(Math.cos(a) * deckR, Math.sin(a) * deckR);
    }
    deckShape.lineTo(cutStartX - px * halfStairW, cutStartZ - pz * halfStairW);
    deckShape.lineTo(cutStartX + px * halfStairW, cutStartZ + pz * halfStairW);
    deckShape.closePath();
  } else {
    deckShape.absarc(0, 0, 13.8, 0, Math.PI * 2, false);
  }
  const deckGeo = new THREE.ExtrudeGeometry(deckShape, {
    depth: 0.54,
    bevelEnabled: false,
    curveSegments: 32,
  });
  deckGeo.rotateX(Math.PI / 2);
  const deck = new THREE.Mesh(deckGeo, mat.courtyardFloor);
  deck.position.y = 0;
  deck.receiveShadow = true;
  courtyard.add(deck);

  const compassRing = new THREE.Mesh(
    new THREE.RingGeometry(2.6, 3.05, 32),
    mat.brass
  );
  compassRing.rotation.x = -Math.PI / 2;
  compassRing.position.y = 0.025;
  courtyard.add(compassRing);

  const spirePedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.48, 0.82, 1.4, 8),
    mat.stoneTrim
  );
  spirePedestal.position.y = 0.7;
  const astrolabeOrb = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.54, 0),
    mat.brass
  );
  astrolabeOrb.position.y = 2.05;
  const astrolabeRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.88, 0.04, 8, 24),
    mat.brass
  );
  astrolabeRing.position.y = 2.05;
  astrolabeRing.rotation.x = Math.PI / 4;
  courtyard.add(spirePedestal, astrolabeOrb, astrolabeRing);
  animatedParts.push({ object: astrolabeOrb, axis: "y", speed: 0.35 });
  animatedParts.push({ object: astrolabeRing, axis: "z", speed: 0.22 });

  // 12-Bay Cloister Arcade Ring & Perimeter Enclosure (openings ONLY at the 6 corridor mouths)
  const wingList = Object.values(plan.wings);
  const courtyardPassages = [
    ...wingList.map((w) => ({ a: w.corridorStart, b: w.corridorEnd })),
    ...plan.stairs
      .filter((s) => s.fromRoom === "courtyard")
      .map((s) => ({ a: s.start, b: s.end })),
  ];
  const distToPassages = (px: number, pz: number) => {
    let minD = Infinity;
    for (const p of courtyardPassages) {
      const vx = p.b[0] - p.a[0];
      const vz = p.b[2] - p.a[2];
      const l2 = vx * vx + vz * vz;
      const t =
        l2 < 1e-6
          ? 0
          : Math.max(0, Math.min(1, ((px - p.a[0]) * vx + (pz - p.a[2]) * vz) / l2));
      const d = Math.hypot(px - (p.a[0] + vx * t), pz - (p.a[2] + vz * t));
      if (d < minD) minD = d;
    }
    return minD;
  };

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const px = Math.sin(a) * 12.3;
    const pz = Math.cos(a) * 12.3;
    const blocksPassage = distToPassages(px, pz) < 2.6;

    if (!blocksPassage) {
      const pier = makePillar(mat, 5.8, 0.44, mat.stoneWall);
      pier.position.set(px, 0, pz);
      courtyard.add(pier);
    }

    // Perimeter upper curtain gallery & leaded windows spanning bay midpoints
    const midA = (i / 12) * Math.PI * 2;
    const mx = Math.sin(midA) * 12.65;
    const mz = Math.cos(midA) * 12.65;
    let bayBlocksCorridor = false;
    for (let s = -3.3; s <= 3.31; s += 0.66) {
      const bx = mx + Math.cos(midA) * s;
      const bz = mz - Math.sin(midA) * s;
      if (distToPassages(bx, bz) < 1.95) {
        bayBlocksCorridor = true;
        break;
      }
    }

    if (!bayBlocksCorridor) {
      const bayWall = new THREE.Mesh(
        new THREE.BoxGeometry(6.6, 6.4, 0.48),
        mat.stoneWall
      );
      bayWall.position.set(mx, 3.2, mz);
      bayWall.rotation.y = midA;
      markRayOccluder(bayWall);
      courtyard.add(bayWall);

      const bayWin = makeArchedWindow(mat, 1.5, 2.3);
      bayWin.position.set(Math.sin(midA) * 12.35, 1.9, Math.cos(midA) * 12.35);
      bayWin.rotation.y = midA + Math.PI;
      courtyard.add(bayWin);
    } else {
      // Grand arched stone lintel cleanly above the 4.55m corridor roof
      const portalLintel = new THREE.Mesh(
        new THREE.BoxGeometry(6.4, 1.5, 0.6),
        mat.stoneTrim
      );
      portalLintel.position.set(mx, 5.65, mz);
      portalLintel.rotation.y = midA;
      markRayOccluder(portalLintel);
      courtyard.add(portalLintel);
    }
  }

  // Cloister gallery timber ceiling ring + high octagonal lantern cupola over Central Hall
  const cloisterCeilingRing = new THREE.Mesh(
    new THREE.RingGeometry(5.6, 13.4, 24),
    mat.vaultCeilingMat
  );
  cloisterCeilingRing.rotation.x = Math.PI / 2;
  cloisterCeilingRing.position.y = 6.35;
  const cloisterRoofTop = new THREE.Mesh(
    new THREE.RingGeometry(5.6, 13.8, 24),
    mat.slateRoof
  );
  cloisterRoofTop.rotation.x = -Math.PI / 2;
  cloisterRoofTop.position.y = 6.55;

  const lanternDome = new THREE.Mesh(
    new THREE.CylinderGeometry(6.4, 6.8, 3.2, 12, 1, true),
    mat.stoneWall
  );
  lanternDome.material.side = THREE.DoubleSide;
  lanternDome.position.y = 7.9;

  const cupolaCap = new THREE.Mesh(
    new THREE.ConeGeometry(7.2, 3.2, 12),
    mat.slateRoof
  );
  cupolaCap.position.y = 11.0;

  const skyStarCeiling = new THREE.Mesh(
    new THREE.CircleGeometry(6.3, 24),
    mat.starChartMat
  );
  skyStarCeiling.rotation.x = Math.PI / 2;
  skyStarCeiling.position.y = 9.4;

  courtyard.add(cloisterCeilingRing, cloisterRoofTop, lanternDome, cupolaCap, skyStarCeiling);

  // Courtyard Lanterns & Flanking Inner Turrets
  for (const [lx, lz] of [
    [-7.5, -7.2],
    [7.5, -7.2],
    [-7.5, 7.2],
    [7.5, 7.2],
  ]) {
    const lantern = makeLanternPost(mat);
    lantern.position.set(lx, 0, lz);
    courtyard.add(lantern);
  }
  // Flanking Inner Turrets placed strictly in open angular quadrants (30°, 150°, 210°, 330°), never overlapping corridors or wings
  for (const [tx, tz, spire] of [
    [-7.9, -13.68, true],
    [7.9, -13.68, true],
    [-7.9, 13.68, false],
    [7.9, 13.68, false],
  ] as Array<[number, number, boolean]>) {
    const t = makeTurret(mat, 9.0, 1.25, spire);
    t.position.set(tx, -0.3, tz);
    courtyard.add(t);
  }
  castleGroup.add(courtyard);

  // 2. Enclosed Roofed Corridors & Vaulted Staircases
  for (const wing of wingList) {
    castleGroup.add(
      makeEnclosedCorridor(mat, wing.corridorStart, wing.corridorEnd, 3.2)
    );
  }

  for (const stair of plan.stairs) {
    castleGroup.add(makeWalkableStaircase(mat, stair));
  }

  // 3. Six Enclosed Architectural Wings + Database-Driven Displays
  for (const wing of wingList) {
    const wingGroup = new THREE.Group();
    wingGroup.position.set(...wing.center);
    wingGroup.rotation.y = wing.portalYaw;
    wingGroup.userData.roomId = wing.id;

    const floorMat =
      wing.id === "idea_workshop"
        ? mat.workshopFloor
        : wing.id === "experience_archive"
        ? mat.archiveFloor
        : wing.id === "temporary_storage"
        ? mat.vaultFloor
        : wing.id === "unsorted_hall"
        ? mat.courtyardFloor
        : mat.roomFloor;

    const wallMat =
      wing.id === "unsorted_hall"
        ? mat.roughStoneWall
        : wing.id === "temporary_storage"
        ? mat.vaultStoneWall
        : wing.id === "experience_archive"
        ? mat.travertineWall
        : mat.stoneWall;

    const shell =
      wing.shape === "cathedral_cross"
        ? buildCathedralLibraryShell(mat, wing)
        : wing.shape === "foundry_octagon"
        ? buildFoundryOctagonShell(mat, wing)
        : wing.shape === "gallery_nave"
        ? buildGalleryNaveShell(mat, wing)
        : wing.shape === "rotunda"
        ? buildRotundaObservatoryShell(mat, wing)
        : wing.shape === "labyrinth"
        ? buildLabyrinthHallShell(mat, wing)
        : wing.shape === "vault_dome"
        ? buildVaultDomeShell(mat, wing)
        : buildWingEnclosure(mat, wing, floorMat, wallMat);
    wingGroup.add(shell);

    const { portalGroup, animRef } = makeInteractiveDoor(
      mat,
      wing,
      openSet.has(wing.door.id),
      disposableTextures
    );
    portalGroup.position.set(0, 0, wing.radius ?? wing.depth / 2);
    wingGroup.add(portalGroup);
    doorRefs.set(wing.door.id, animRef);

    const detailGroup = new THREE.Group();
    wingGroup.add(detailGroup);

    // Bounded room-local lighting (streamed by nearest-room distance)
    const lightColor =
      wing.id === "temporary_storage"
        ? "#7ab3ff"
        : wing.id === "idea_workshop"
        ? "#ffb169"
        : wing.id === "identity_chamber"
        ? "#ff9a52"
        : "#ffd194";
    const roomLight = new THREE.PointLight(lightColor, 1.75, 26, 1.45);
    roomLight.position.set(0, wing.height - 1.5, -0.5);
    wingGroup.add(roomLight);

    // Build real Drawers matching IndexedDB counts (zero invented records)
    const roomDrawers = plan.drawers.filter((d) => d.roomId === wing.id);
    for (const d of roomDrawers) {
      const count =
        wing.id === "temporary_storage"
          ? getVaultItemsInDrawer(d.id, sessions, jobs).length
          : getMemoriesInDrawer(d.id, memories).length;
      const { unit, animRef: drawerAnim } = makeInteractiveDrawerUnit(
        mat,
        d,
        count,
        disposableTextures
      );
      detailGroup.add(unit);
      drawerRefs.set(d.id, drawerAnim);
    }

    const hd = wing.depth / 2;

    if (wing.id === "knowledge_library") {
      buildCathedralLibraryDetails({
        mat,
        wing,
        km,
        detailGroup,
        animatedParts,
      });
    } else if (wing.id === "idea_workshop") {
      buildFoundryWorkshopDetails({
        mat,
        km,
        detailGroup,
        animatedParts,
      });
    } else if (wing.id === "experience_archive") {
      buildHallOfAgesDetails({
        mat,
        wing,
        km,
        speakerProfiles,
        detailGroup,
        disposableTextures,
      });
    } else if (wing.id === "identity_chamber") {
      buildCelestialObservatoryDetails({
        mat,
        wing,
        km,
        detailGroup,
        animatedParts,
        disposableTextures,
      });
    } else if (wing.id === "unsorted_hall") {
      buildLabyrinthDetails({
        mat,
        km,
        detailGroup,
      });
    } else if (wing.id === "temporary_storage") {
      buildDeepVaultDetails({
        mat,
        km,
        drawers: roomDrawers,
        detailGroup,
        animatedParts,
      });
    }

    if (wing.expansionSections > 1) {
      const extTex = createPlaqueTexture(
        `Annex Tier ${wing.expansionSections}`,
        `Expanded by stored memories`,
        "#E5B869"
      );
      disposableTextures.push(extTex);
      const extSign = new THREE.Mesh(
        new THREE.BoxGeometry(2.4, 0.55, 0.08),
        new THREE.MeshStandardMaterial({ map: extTex, roughness: 0.4 })
      );
      extSign.position.set(0, 4.3, -hd + 0.4);
      detailGroup.add(extSign);
    }

    wingHandles.push({
      roomId: wing.id,
      center: new THREE.Vector3(...wing.center),
      detailGroup,
      roomLight,
    });

    castleGroup.add(wingGroup);
  }

  return {
    castleGroup,
    animatedParts,
    doorRefs,
    drawerRefs,
    wingHandles,
    disposableTextures,
  };
}

const _wingDistsSq: number[] = [];

/**
 * Nearby-room LOD & streaming helper tuned for 6 GB mobile GPUs (e.g., Realme Narzo 20 Pro).
 * Keeps outer castle walls visible while culling distant interior furniture and limiting active PointLights (zero GC per frame).
 */
export function updateWingStreamingVisibility(
  handles: WingStreamingHandle[],
  playerPos: THREE.Vector3,
  preset: GraphicsPreset
): void {
  const maxDistSq = preset === "low" ? 32 * 32 : preset === "medium" ? 46 * 46 : 120 * 120;
  const maxLightDistSq = 28 * 28;
  const maxLights = preset === "low" ? 1 : preset === "medium" ? 2 : 3;

  const count = handles.length;
  for (let i = 0; i < count; i++) {
    const h = handles[i];
    const distSq = h.center.distanceToSquared(playerPos);
    _wingDistsSq[i] = distSq;
    h.detailGroup.visible = distSq <= maxDistSq;
  }

  for (let i = 0; i < count; i++) {
    const h = handles[i];
    if (!h.roomLight) continue;
    const dSq = _wingDistsSq[i];
    if (!h.detailGroup.visible || dSq > maxLightDistSq) {
      h.roomLight.visible = false;
      continue;
    }
    let closerCount = 0;
    for (let j = 0; j < count; j++) {
      if (j !== i && _wingDistsSq[j] < dSq) {
        closerCount++;
      }
    }
    h.roomLight.visible = closerCount < maxLights;
  }
}
