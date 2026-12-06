import * as THREE from "three";
import { CastleZoneId } from "../types/brainCastle";
import {
  CastleWorldPlan,
  WingGeometrySpec,
  WorldCollider,
} from "../services/castleWorldPlanner";

export const EYE_HEIGHT = 1.65;
export const CAPSULE_RADIUS = 0.38;
export const CAPSULE_HEIGHT = 1.75;
const CAMERA_CLIP_RADIUS = 0.26;
const WALK_SPEED = 6.4;

export interface FloorSample {
  walkable: boolean;
  groundY: number;
  zoneId: CastleZoneId;
  floor: number;
}

function pointDistanceToSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { dist: number; t: number } {
  const vx = bx - ax;
  const vz = bz - az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return { dist: Math.hypot(px - ax, pz - az), t: 0 };
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / lenSq));
  const cx = ax + vx * t;
  const cz = az + vz * t;
  return { dist: Math.hypot(px - cx, pz - cz), t };
}

function isInsideWingFloor(
  x: number,
  z: number,
  wing: WingGeometrySpec,
  margin = 0.36
): { inside: boolean; lx: number; lz: number } {
  const dx = x - wing.center[0];
  const dz = z - wing.center[2];
  const cos = Math.cos(-wing.portalYaw);
  const sin = Math.sin(-wing.portalYaw);
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;
  if (wing.radius !== undefined) {
    const inside = Math.hypot(lx, lz) <= wing.radius - margin;
    return { inside, lx, lz };
  }
  const inside =
    Math.abs(lx) <= wing.width / 2 - margin &&
    Math.abs(lz) <= wing.depth / 2 - margin;
  return { inside, lx, lz };
}

function isInsideDoorwayGap(
  x: number,
  z: number,
  wing: WingGeometrySpec,
  openDoors: Set<string>
): boolean {
  const dx = x - wing.door.position[0];
  const dz = z - wing.door.position[2];
  const cos = Math.cos(-wing.portalYaw);
  const sin = Math.sin(-wing.portalYaw);
  const lx = dx * cos + dz * sin;
  const lz = -dx * sin + dz * cos;
  const inThreshold =
    Math.abs(lx) <= wing.door.width * 0.45 && Math.abs(lz) <= 1.25;
  if (!inThreshold) return false;
  return openDoors.has(wing.door.id);
}

function isColliderActive(
  c: WorldCollider,
  groundY: number,
  openDoors: Set<string>,
  structuralOnly = false
): boolean {
  if (structuralOnly && c.category === "furniture") {
    return false;
  }
  const capsuleMinY = groundY + 0.28;
  const capsuleMaxY = groundY + CAPSULE_HEIGHT;
  if (capsuleMaxY < c.minY || capsuleMinY > c.maxY) {
    return false;
  }
  if (c.kind === "obb" && c.doorId) {
    const isOpen = openDoors.has(c.doorId);
    if (c.onlyWhenDoorOpen) return isOpen;
    return !isOpen;
  }
  return true;
}

/**
 * Multi-pass capsule collider depenetration against simplified architectural & furniture colliders
 * (OBB walls/doors/furniture/railings + cylinder pillars/pedestals).
 */
export function resolveCapsuleWorldCollisions(
  x: number,
  z: number,
  groundY: number,
  radius: number,
  plan: CastleWorldPlan,
  openDoors: Set<string>,
  structuralOnly = false
): { x: number; z: number; collided: boolean } {
  let curX = x;
  let curZ = z;
  let collided = false;
  const radiusSq = radius * radius;

  for (let pass = 0; pass < 4; pass++) {
    let passMoved = false;

    for (const c of plan.worldColliders) {
      if (!isColliderActive(c, groundY, openDoors, structuralOnly)) continue;

      if (c.kind === "cylinder") {
        const dx = curX - c.cx;
        const dz = curZ - c.cz;
        const distSq = dx * dx + dz * dz;
        const minDist = c.radius + radius;
        if (distSq < minDist * minDist) {
          collided = true;
          passMoved = true;
          if (distSq < 1e-8) {
            curZ += minDist;
          } else {
            const dist = Math.sqrt(distSq);
            const push = minDist - dist;
            curX += (dx / dist) * push;
            curZ += (dz / dist) * push;
          }
        }
        continue;
      }

      // OBB test in collider's local frame (matching rotateLocalToWorld inverse)
      const dx = curX - c.cx;
      const dz = curZ - c.cz;
      const cos = Math.cos(c.yaw);
      const sin = Math.sin(c.yaw);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;

      const clampedX = Math.max(-c.halfW, Math.min(c.halfW, lx));
      const clampedZ = Math.max(-c.halfD, Math.min(c.halfD, lz));
      const diffX = lx - clampedX;
      const diffZ = lz - clampedZ;
      const distSq = diffX * diffX + diffZ * diffZ;

      if (distSq <= 1e-9) {
        // Anti-trap: center is inside OBB; push out along shallowest axis
        collided = true;
        passMoved = true;
        const penX = c.halfW - Math.abs(lx);
        const penZ = c.halfD - Math.abs(lz);
        let pushLX = 0;
        let pushLZ = 0;
        if (penX < penZ) {
          pushLX = (lx >= 0 ? 1 : -1) * (penX + radius);
        } else {
          pushLZ = (lz >= 0 ? 1 : -1) * (penZ + radius);
        }
        curX += pushLX * cos + pushLZ * sin;
        curZ += -pushLX * sin + pushLZ * cos;
      } else if (distSq < radiusSq) {
        collided = true;
        passMoved = true;
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        const pushLX = (diffX / dist) * push;
        const pushLZ = (diffZ / dist) * push;
        curX += pushLX * cos + pushLZ * sin;
        curZ += -pushLX * sin + pushLZ * cos;
      }
    }

    if (!passMoved) break;
  }

  return { x: curX, z: curZ, collided };
}

export function sampleWalkableSurface(
  x: number,
  z: number,
  currentGroundY: number,
  plan: CastleWorldPlan,
  openDoors: Set<string>
): FloorSample {
  // 1. Check Spiral Staircases (e.g. Cathedral of Knowledge grand spiral stair)
  for (const spiral of plan.spiralStairs) {
    const dx = x - spiral.center[0];
    const dz = z - spiral.center[2];
    const cos = Math.cos(-spiral.baseYaw);
    const sin = Math.sin(-spiral.baseYaw);
    const lx = dx * cos + dz * sin;
    const lz = -dx * sin + dz * cos;
    const r = Math.hypot(lx, lz);
    if (r >= spiral.innerRadius - 0.1 && r <= spiral.outerRadius + 0.18) {
      const rawTheta = (Math.atan2(lx, lz) + Math.PI * 2) % (Math.PI * 2);
      const span = spiral.endAngle - spiral.startAngle;
      let t = -1;
      if (rawTheta >= Math.PI * 2 - 0.22 && currentGroundY < spiral.startY + 1.1) {
        t = 0;
      } else if (rawTheta >= spiral.startAngle && rawTheta <= spiral.endAngle + 0.16) {
        t = THREE.MathUtils.clamp((rawTheta - spiral.startAngle) / span, 0, 1);
      }
      if (t >= 0) {
        const y = THREE.MathUtils.lerp(spiral.startY, spiral.endY, t);
        if (Math.abs(y - currentGroundY) <= 1.35) {
          return {
            walkable: true,
            groundY: y,
            zoneId: spiral.roomId,
            floor: y > 2.0 ? 1 : 0,
          };
        }
      }
    }
  }

  // 2. Check Linear Stairs (Vault descent, Identity terrace, Workshop drafting loft, Labyrinth bridge)
  for (const stair of plan.stairs) {
    const { dist, t } = pointDistanceToSegment2D(
      x,
      z,
      stair.start[0],
      stair.start[2],
      stair.end[0],
      stair.end[2]
    );
    if (dist <= stair.width * 0.58) {
      const y = THREE.MathUtils.lerp(stair.start[1], stair.end[1], t);
      if (Math.abs(y - currentGroundY) <= 1.45 || stair.id === "stair_temp_vault" || stair.id === "stair_identity_keep") {
        const zone = t > 0.5 ? stair.toRoom : stair.fromRoom;
        return {
          walkable: true,
          groundY: y,
          zoneId: zone,
          floor: y < -1.5 ? -1 : y > 1.2 ? 1 : 0,
        };
      }
    }
  }

  // 3. Check Central Great Hall / Courtyard
  const courtyardDist = Math.hypot(x, z);
  if (courtyardDist <= plan.courtyardRadius + 0.35) {
    return { walkable: true, groundY: 0, zoneId: "courtyard", floor: 0 };
  }

  // 4. Check Wings, Upper Decks/Balconies, Open Doorways & Enclosed Corridors
  for (const wing of Object.values(plan.wings)) {
    const dxDoor = x - wing.door.position[0];
    const dzDoor = z - wing.door.position[2];
    const distDoor = Math.hypot(dxDoor, dzDoor);
    if (distDoor <= 1.55) {
      if (isInsideDoorwayGap(x, z, wing, openDoors)) {
        return {
          walkable: true,
          groundY: wing.center[1],
          zoneId: wing.id,
          floor: wing.floorLevel,
        };
      }
    }

    const { inside, lx, lz } = isInsideWingFloor(x, z, wing, 0.36);
    if (inside) {
      // Check elevated decks / bridges / balconies first when at deck height
      for (const deck of wing.upperDecks) {
        if (
          currentGroundY >= deck.minCurrentGroundY &&
          lx >= deck.minX &&
          lx <= deck.maxX &&
          lz >= deck.minZ &&
          lz <= deck.maxZ
        ) {
          return {
            walkable: true,
            groundY: deck.groundY,
            zoneId: wing.id,
            floor: deck.floor,
          };
        }
      }

      return {
        walkable: true,
        groundY: wing.center[1],
        zoneId: wing.id,
        floor: wing.floorLevel,
      };
    }

    const { dist, t } = pointDistanceToSegment2D(
      x,
      z,
      wing.corridorStart[0],
      wing.corridorStart[2],
      wing.corridorEnd[0],
      wing.corridorEnd[2]
    );
    const walkwayY = THREE.MathUtils.lerp(
      wing.corridorStart[1],
      wing.corridorEnd[1],
      t
    );
    if (
      dist <= 1.45 &&
      t <= 1.02 &&
      Math.abs(walkwayY - currentGroundY) <= 1.8
    ) {
      return {
        walkable: true,
        groundY: walkwayY,
        zoneId: t > 0.72 ? wing.id : "courtyard",
        floor: wing.floorLevel,
      };
    }
  }

  return { walkable: false, groundY: currentGroundY, zoneId: "courtyard", floor: 0 };
}

export class FirstPersonController {
  public position = new THREE.Vector3(0, EYE_HEIGHT, 9.2);
  public yaw = 0;
  public pitch = -0.04;
  public activeZone: CastleZoneId = "courtyard";
  public activeFloor = 0;

  private groundY = 0;
  private moveX = 0;
  private moveZ = 0;
  private keys = new Set<string>();
  private smoothGlideTarget: {
    pos: THREE.Vector3;
    yaw: number;
    pitch: number;
  } | null = null;

  // Scratch vectors to ensure zero allocations per animation frame
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _step = new THREE.Vector3();
  private readonly _euler = new THREE.Euler(0, 0, 0, "YXZ");

  public hydrate(opts: {
    position: [number, number, number];
    yaw: number;
    pitch: number;
    activeZone: CastleZoneId;
    activeFloor: number;
  }): void {
    this.position.set(opts.position[0], opts.position[1], opts.position[2]);
    this.groundY = Math.max(-4.5, opts.position[1] - EYE_HEIGHT);
    this.yaw = opts.yaw;
    this.pitch = THREE.MathUtils.clamp(opts.pitch, -1.15, 1.15);
    this.activeZone = opts.activeZone;
    this.activeFloor = opts.activeFloor;
  }

  public ensureClearOfColliders(
    plan: CastleWorldPlan,
    openDoors: Set<string>
  ): void {
    const resolved = resolveCapsuleWorldCollisions(
      this.position.x,
      this.position.z,
      this.groundY,
      CAPSULE_RADIUS,
      plan,
      openDoors
    );
    if (resolved.collided) {
      const sample = sampleWalkableSurface(
        resolved.x,
        resolved.z,
        this.groundY,
        plan,
        openDoors
      );
      if (sample.walkable) {
        this.position.x = resolved.x;
        this.position.z = resolved.z;
        this.groundY = sample.groundY;
        this.activeZone = sample.zoneId;
        this.activeFloor = sample.floor;
      }
    }
  }

  public setJoystickInput(mx: number, mz: number): void {
    this.moveX = THREE.MathUtils.clamp(mx, -1, 1);
    this.moveZ = THREE.MathUtils.clamp(mz, -1, 1);
    if (Math.abs(mx) > 0.05 || Math.abs(mz) > 0.05) {
      this.smoothGlideTarget = null;
    }
  }

  public handleKeyDown(code: string): void {
    this.keys.add(code);
    if (
      ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
        code
      )
    ) {
      this.smoothGlideTarget = null;
    }
  }

  public handleKeyUp(code: string): void {
    this.keys.delete(code);
  }

  public applyLookDelta(deltaX: number, deltaY: number, sensitivity = 0.0042): void {
    this.smoothGlideTarget = null;
    this.yaw -= deltaX * sensitivity;
    this.pitch = THREE.MathUtils.clamp(this.pitch - deltaY * sensitivity, -1.1, 1.1);
  }

  public glideToWorld(
    pos: [number, number, number],
    lookAt: [number, number, number]
  ): void {
    const dx = lookAt[0] - pos[0];
    const dy = lookAt[1] - pos[1];
    const dz = lookAt[2] - pos[2];
    const horiz = Math.max(0.01, Math.hypot(dx, dz));
    const yaw = Math.atan2(-dx, -dz);
    const pitch = THREE.MathUtils.clamp(Math.atan2(dy, horiz), -0.9, 0.9);
    this.smoothGlideTarget = {
      pos: new THREE.Vector3(pos[0], pos[1], pos[2]),
      yaw,
      pitch,
    };
  }

  public isMoving(): boolean {
    return (
      Math.abs(this.moveX) > 0.04 ||
      Math.abs(this.moveZ) > 0.04 ||
      this.keys.size > 0 ||
      this.smoothGlideTarget !== null
    );
  }

  public update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    plan: CastleWorldPlan,
    openDoors: Set<string>,
    reducedMotion: boolean
  ): boolean {
    let changed = false;

    if (this.smoothGlideTarget) {
      const lambda = reducedMotion ? 20 : 6.5;
      this.position.x = THREE.MathUtils.damp(
        this.position.x,
        this.smoothGlideTarget.pos.x,
        lambda,
        dt
      );
      this.position.y = THREE.MathUtils.damp(
        this.position.y,
        this.smoothGlideTarget.pos.y,
        lambda,
        dt
      );
      this.position.z = THREE.MathUtils.damp(
        this.position.z,
        this.smoothGlideTarget.pos.z,
        lambda,
        dt
      );
      this.yaw = THREE.MathUtils.damp(this.yaw, this.smoothGlideTarget.yaw, lambda, dt);
      this.pitch = THREE.MathUtils.damp(this.pitch, this.smoothGlideTarget.pitch, lambda, dt);
      this.groundY = this.position.y - EYE_HEIGHT;

      const sample = sampleWalkableSurface(
        this.position.x,
        this.position.z,
        this.groundY,
        plan,
        openDoors
      );
      if (sample.walkable) {
        this.activeZone = sample.zoneId;
        this.activeFloor = sample.floor;
      }

      if (this.position.distanceTo(this.smoothGlideTarget.pos) < 0.08) {
        this.position.copy(this.smoothGlideTarget.pos);
        this.yaw = this.smoothGlideTarget.yaw;
        this.pitch = this.smoothGlideTarget.pitch;
        this.smoothGlideTarget = null;
        this.ensureClearOfColliders(plan, openDoors);
      }
      changed = true;
    } else {
      let ix = this.moveX;
      let iz = this.moveZ;

      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) iz -= 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) iz += 1;
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) ix -= 1;
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) ix += 1;

      const mag = Math.hypot(ix, iz);
      if (mag > 0.04) {
        if (mag > 1) {
          ix /= mag;
          iz /= mag;
        }

        // Forward direction in XZ plane (Three.js camera looks down -Z when yaw=0)
        this._fwd.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
        this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

        this._step
          .set(0, 0, 0)
          .addScaledVector(this._fwd, -iz * WALK_SPEED * dt)
          .addScaledVector(this._right, ix * WALK_SPEED * dt);

        // Combined step resolved smoothly against all OBB/cylinder capsule colliders
        const tryFull = resolveCapsuleWorldCollisions(
          this.position.x + this._step.x,
          this.position.z + this._step.z,
          this.groundY,
          CAPSULE_RADIUS,
          plan,
          openDoors
        );
        const fullSample = sampleWalkableSurface(
          tryFull.x,
          tryFull.z,
          this.groundY,
          plan,
          openDoors
        );

        if (fullSample.walkable) {
          this.position.x = tryFull.x;
          this.position.z = tryFull.z;
          this.groundY = fullSample.groundY;
          this.activeZone = fullSample.zoneId;
          this.activeFloor = fullSample.floor;
        } else {
          // Axis-separated fallback for doorway/floor-edge sliding
          const tryX = resolveCapsuleWorldCollisions(
            this.position.x + this._step.x,
            this.position.z,
            this.groundY,
            CAPSULE_RADIUS,
            plan,
            openDoors
          );
          const sampleX = sampleWalkableSurface(
            tryX.x,
            tryX.z,
            this.groundY,
            plan,
            openDoors
          );
          if (sampleX.walkable) {
            this.position.x = tryX.x;
            this.position.z = tryX.z;
            this.groundY = sampleX.groundY;
            this.activeZone = sampleX.zoneId;
            this.activeFloor = sampleX.floor;
          }

          const tryZ = resolveCapsuleWorldCollisions(
            this.position.x,
            this.position.z + this._step.z,
            this.groundY,
            CAPSULE_RADIUS,
            plan,
            openDoors
          );
          const sampleZ = sampleWalkableSurface(
            tryZ.x,
            tryZ.z,
            this.groundY,
            plan,
            openDoors
          );
          if (sampleZ.walkable) {
            this.position.x = tryZ.x;
            this.position.z = tryZ.z;
            this.groundY = sampleZ.groundY;
            this.activeZone = sampleZ.zoneId;
            this.activeFloor = sampleZ.floor;
          }
        }

        const targetEyeY = this.groundY + EYE_HEIGHT;
        this.position.y = THREE.MathUtils.damp(this.position.y, targetEyeY, 14, dt);
        changed = true;
      }
    }

    // Camera anti-clipping guard: keeps camera frustum near-plane outside walls/pillars/closed doors
    const safeCam = resolveCapsuleWorldCollisions(
      this.position.x,
      this.position.z,
      this.groundY,
      CAMERA_CLIP_RADIUS,
      plan,
      openDoors,
      true
    );
    camera.position.set(safeCam.x, this.position.y, safeCam.z);
    this._euler.set(this.pitch, this.yaw, 0, "YXZ");
    camera.quaternion.setFromEuler(this._euler);

    return changed;
  }
}

export function getCourtyardFacingDoorStandpoint(
  wing: WingGeometrySpec
): { pos: [number, number, number]; lookAt: [number, number, number] } {
  const fx = Math.sin(wing.portalYaw);
  const fz = Math.cos(wing.portalYaw);
  // Stand just inside the open doorway looking straight into the room (clear of swung door leaf & furniture)
  return {
    pos: [
      wing.door.position[0] - fx * 1.65,
      wing.center[1] + EYE_HEIGHT,
      wing.door.position[2] - fz * 1.65,
    ],
    lookAt: [wing.center[0], wing.center[1] + 1.4, wing.center[2]],
  };
}
