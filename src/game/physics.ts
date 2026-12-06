import * as THREE from 'three';
import { AABB, DynamicProp, VehicleData } from './types';

/**
 * 2D Uniform Spatial Hash Grid (32m cells) for O(1) static AABB collision
 * and ballistic ray queries instead of scanning 1,400+ colliders per actor.
 */
export class SpatialColliderIndex {
  private readonly cellSize = 32;
  private readonly cells = new Map<number, AABB[]>();
  private readonly queryScratch: AABB[] = [];
  private readonly seenSet = new Set<AABB>();
  private readonly allColliders: AABB[];

  constructor(colliders: AABB[]) {
    this.allColliders = colliders;
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i];
      const minCX = Math.floor(b.minX / this.cellSize);
      const maxCX = Math.floor(b.maxX / this.cellSize);
      const minCZ = Math.floor(b.minZ / this.cellSize);
      const maxCZ = Math.floor(b.maxZ / this.cellSize);
      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const key = ((cx + 512) << 12) | ((cz + 512) & 0xfff);
          let bucket = this.cells.get(key);
          if (!bucket) {
            bucket = [];
            this.cells.set(key, bucket);
          }
          bucket.push(b);
        }
      }
    }
  }

  public queryBox(minX: number, maxX: number, minZ: number, maxZ: number): AABB[] {
    const out = this.queryScratch;
    out.length = 0;
    this.seenSet.clear();

    const minCX = Math.floor(minX / this.cellSize);
    const maxCX = Math.floor(maxX / this.cellSize);
    const minCZ = Math.floor(minZ / this.cellSize);
    const maxCZ = Math.floor(maxZ / this.cellSize);

    for (let cx = minCX; cx <= maxCX; cx++) {
      for (let cz = minCZ; cz <= maxCZ; cz++) {
        const key = ((cx + 512) << 12) | ((cz + 512) & 0xfff);
        const bucket = this.cells.get(key);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const b = bucket[i];
          if (!this.seenSet.has(b)) {
            this.seenSet.add(b);
            out.push(b);
          }
        }
      }
    }
    return out;
  }

  public queryNear(x: number, z: number, radius: number): AABB[] {
    return this.queryBox(x - radius, x + radius, z - radius, z + radius);
  }

  public queryRaySegment(
    ox: number,
    oz: number,
    dx: number,
    dz: number,
    maxDist: number,
  ): AABB[] {
    const endX = ox + dx * maxDist;
    const endZ = oz + dz * maxDist;
    if (maxDist <= 64) {
      return this.queryBox(
        Math.min(ox, endX) - 2,
        Math.max(ox, endX) + 2,
        Math.min(oz, endZ) - 2,
        Math.max(oz, endZ) + 2,
      );
    }

    // Step along ray in cell-sized strides for long-range rifle/sniper shots
    const out = this.queryScratch;
    out.length = 0;
    this.seenSet.clear();

    const step = this.cellSize * 0.65;
    const numSteps = Math.ceil(maxDist / step);
    for (let s = 0; s <= numSteps; s++) {
      const t = Math.min(maxDist, s * step);
      const px = ox + dx * t;
      const pz = oz + dz * t;
      const minCX = Math.floor((px - 8) / this.cellSize);
      const maxCX = Math.floor((px + 8) / this.cellSize);
      const minCZ = Math.floor((pz - 8) / this.cellSize);
      const maxCZ = Math.floor((pz + 8) / this.cellSize);
      for (let cx = minCX; cx <= maxCX; cx++) {
        for (let cz = minCZ; cz <= maxCZ; cz++) {
          const key = ((cx + 512) << 12) | ((cz + 512) & 0xfff);
          const bucket = this.cells.get(key);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const b = bucket[i];
            if (!this.seenSet.has(b)) {
              this.seenSet.add(b);
              out.push(b);
            }
          }
        }
      }
    }
    return out;
  }

  public getAll(): AABB[] {
    return this.allColliders;
  }
}

export function resolveCylinderStaticCollisions(
  pos: THREE.Vector3,
  radius: number,
  actorHeight: number,
  collidersOrGrid: AABB[] | SpatialColliderIndex,
  vehicles: VehicleData[],
): void {
  const nearby =
    collidersOrGrid instanceof SpatialColliderIndex
      ? collidersOrGrid.queryNear(pos.x, pos.z, radius + 2.5)
      : collidersOrGrid;

  // 1. Static AABBs (buildings, poles, palms, raised steps)
  for (let i = 0; i < nearby.length; i++) {
    const box = nearby[i];
    // Vertical overlap check (allow walking/landing smoothly on top of platforms)
    if (pos.y + actorHeight <= box.minY + 0.05 || pos.y >= box.maxY - 0.32) {
      continue;
    }

    const cx = THREE.MathUtils.clamp(pos.x, box.minX, box.maxX);
    const cz = THREE.MathUtils.clamp(pos.z, box.minZ, box.maxZ);
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const distSq = dx * dx + dz * dz;

    if (distSq < radius * radius) {
      if (distSq > 0.00001) {
        const dist = Math.sqrt(distSq);
        const push = radius - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      } else {
        const leftPen = pos.x - box.minX;
        const rightPen = box.maxX - pos.x;
        const backPen = pos.z - box.minZ;
        const frontPen = box.maxZ - pos.z;
        const minPen = Math.min(leftPen, rightPen, backPen, frontPen);
        if (minPen === leftPen) pos.x = box.minX - radius;
        else if (minPen === rightPen) pos.x = box.maxX + radius;
        else if (minPen === backPen) pos.z = box.minZ - radius;
        else pos.z = box.maxZ + radius;
      }
    }
  }

  // 2. Oriented Vehicle Colliders (using fast radial pre-filter + local space transform)
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.occupiedByPlayer) continue;
    const dx = pos.x - v.position.x;
    const dz = pos.z - v.position.z;
    const maxR = v.halfLength + radius + 1.2;
    if (dx * dx + dz * dz > maxR * maxR) continue;
    if (pos.y >= v.position.y + v.height - 0.32) continue;

    const cos = Math.cos(-v.heading);
    const sin = Math.sin(-v.heading);
    const localX = dx * cos - dz * sin;
    const localZ = dx * sin + dz * cos;

    const cx = THREE.MathUtils.clamp(localX, -v.halfWidth, v.halfWidth);
    const cz = THREE.MathUtils.clamp(localZ, -v.halfLength, v.halfLength);
    const lx = localX - cx;
    const lz = localZ - cz;
    const distSq = lx * lx + lz * lz;

    if (distSq < radius * radius && distSq > 0.00001) {
      const dist = Math.sqrt(distSq);
      const push = radius - dist;
      const pushLX = (lx / dist) * push;
      const pushLZ = (lz / dist) * push;

      const wCos = Math.cos(v.heading);
      const wSin = Math.sin(v.heading);
      pos.x += pushLX * wCos - pushLZ * wSin;
      pos.z += pushLX * wSin + pushLZ * wCos;
    }
  }

  // World playable perimeter (Metro Core + Airport + Fort Horizon + Countryside + Beach)
  pos.x = THREE.MathUtils.clamp(pos.x, -670, 350);
  pos.z = THREE.MathUtils.clamp(pos.z, -670, 610);
}

export function getSupportHeightAt(
  x: number,
  y: number,
  z: number,
  baseGroundFn: (gx: number, gz: number) => number,
  walkableSurfaces: AABB[],
  vehicles: VehicleData[],
): number {
  let supportY = baseGroundFn(x, z);

  for (let i = 0; i < walkableSurfaces.length; i++) {
    const s = walkableSurfaces[i];
    if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) {
      if (y >= s.maxY - 0.32 && s.maxY > supportY) {
        supportY = s.maxY;
      }
    }
  }

  // Allow jumping onto parked/slow car roofs & hoods
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.occupiedByPlayer) continue;
    const dx = x - v.position.x;
    const dz = z - v.position.z;
    const maxR = v.halfLength + 1.0;
    if (dx * dx + dz * dz > maxR * maxR) continue;
    const cos = Math.cos(-v.heading);
    const sin = Math.sin(-v.heading);
    const localX = dx * cos - dz * sin;
    const localZ = dx * sin + dz * cos;
    if (Math.abs(localX) <= v.halfWidth && Math.abs(localZ) <= v.halfLength) {
      const carTop = v.position.y + v.height;
      if (y >= carTop - 0.32 && carTop > supportY) {
        supportY = carTop;
      }
    }
  }

  return supportY;
}

export function updateDynamicProps(
  props: DynamicProp[],
  dt: number,
  playerPos: THREE.Vector3,
  playerVel: THREE.Vector3,
  collidersOrGrid: AABB[] | SpatialColliderIndex,
  vehicles: VehicleData[],
  groundFn: (x: number, z: number) => number,
): void {
  const playerSpeed = playerVel.length();
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (p.exploded) continue;

    if (p.hitFlash > 0) {
      p.hitFlash = Math.max(0, p.hitFlash - dt * 4);
    }

    const pdx = p.position.x - playerPos.x;
    const pdz = p.position.z - playerPos.z;
    const distSq = pdx * pdx + pdz * pdz;

    // Skip far props completely when sleeping
    if (p.sleeping && distSq > 48 * 48) {
      let wakeByCar = false;
      for (let j = 0; j < vehicles.length; j++) {
        const v = vehicles[j];
        if (!v.mesh.visible || Math.abs(v.speed) <= 1.2) continue;
        const vdx = p.position.x - v.position.x;
        const vdz = p.position.z - v.position.z;
        const rSum = p.radius + v.halfWidth + 0.6;
        if (vdx * vdx + vdz * vdz < rSum * rSum) {
          wakeByCar = true;
          break;
        }
      }
      if (!wakeByCar) continue;
    }

    const minDist = p.radius + 0.36;
    if (distSq < minDist * minDist && Math.abs(p.position.y - (playerPos.y + 0.6)) < 1.1) {
      const dist = Math.max(0.01, Math.sqrt(distSq));
      const nx = pdx / dist;
      const nz = pdz / dist;
      const overlap = minDist - dist;
      p.position.x += nx * overlap * 0.7;
      p.position.z += nz * overlap * 0.7;
      p.velocity.x += nx * (2.5 + playerSpeed * 0.45);
      p.velocity.z += nz * (2.5 + playerSpeed * 0.45);
      p.velocity.y += 1.1;
      p.angularVelocity.set(nz * 4, 0, -nx * 4);
      p.sleeping = false;
    }

    // Vehicle collision with dynamic props
    for (let j = 0; j < vehicles.length; j++) {
      const v = vehicles[j];
      const speedAbs = Math.abs(v.speed);
      if (speedAbs <= 1.2) continue;
      const vdx = p.position.x - v.position.x;
      const vdz = p.position.z - v.position.z;
      const rSum = p.radius + v.halfWidth + 0.45;
      if (vdx * vdx + vdz * vdz < rSum * rSum) {
        const dist = Math.max(0.1, Math.hypot(vdx, vdz));
        const nx = vdx / dist;
        const nz = vdz / dist;
        p.velocity.x += nx * (speedAbs * 0.85 + 3.5);
        p.velocity.z += nz * (speedAbs * 0.85 + 3.5);
        p.velocity.y += 3.2 + speedAbs * 0.22;
        p.angularVelocity.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 12);
        p.sleeping = false;
      }
    }

    if (p.sleeping) continue;

    p.velocity.y -= 20.0 * dt;
    p.position.addScaledVector(p.velocity, dt);

    p.mesh.rotation.x += p.angularVelocity.x * dt;
    p.mesh.rotation.y += p.angularVelocity.y * dt;
    p.mesh.rotation.z += p.angularVelocity.z * dt;

    const gy = groundFn(p.position.x, p.position.z) + p.halfHeight;
    if (p.position.y <= gy) {
      p.position.y = gy;
      if (Math.abs(p.velocity.y) > 1.8) {
        p.velocity.y = -p.velocity.y * 0.38;
      } else {
        p.velocity.y = 0;
      }
      const friction = Math.exp(-7.5 * dt);
      p.velocity.x *= friction;
      p.velocity.z *= friction;
      p.angularVelocity.multiplyScalar(Math.exp(-6.5 * dt));

      if (p.velocity.lengthSq() < 0.02 && p.angularVelocity.lengthSq() < 0.04) {
        p.velocity.set(0, 0, 0);
        p.angularVelocity.set(0, 0, 0);
        p.sleeping = true;
      }
    }

    const nearby =
      collidersOrGrid instanceof SpatialColliderIndex
        ? collidersOrGrid.queryNear(p.position.x, p.position.z, p.radius + 2.0)
        : collidersOrGrid;
    for (let k = 0; k < nearby.length; k++) {
      const b = nearby[k];
      if (p.position.y > b.maxY) continue;
      const cx = THREE.MathUtils.clamp(p.position.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(p.position.z, b.minZ, b.maxZ);
      const dx = p.position.x - cx;
      const dz = p.position.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < p.radius * p.radius && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const nx = dx / d;
        const nz = dz / d;
        p.position.x = cx + nx * p.radius;
        p.position.z = cz + nz * p.radius;
        const vn = p.velocity.x * nx + p.velocity.z * nz;
        if (vn < 0) {
          p.velocity.x -= 1.45 * vn * nx;
          p.velocity.z -= 1.45 * vn * nz;
        }
      }
    }

    p.position.x = THREE.MathUtils.clamp(p.position.x, -668, 348);
    p.position.z = THREE.MathUtils.clamp(p.position.z, -668, 608);
    p.mesh.position.copy(p.position);
  }
}

export function clampCameraOutsideBuildings(
  target: THREE.Vector3,
  desiredCamPos: THREE.Vector3,
  collidersOrGrid: AABB[] | SpatialColliderIndex,
  groundFn: (x: number, z: number) => number,
  outPos: THREE.Vector3,
): void {
  outPos.copy(desiredCamPos);

  const dirX = desiredCamPos.x - target.x;
  const dirY = desiredCamPos.y - target.y;
  const dirZ = desiredCamPos.z - target.z;
  const totalLen = Math.hypot(dirX, dirY, dirZ);
  if (totalLen < 0.01) return;

  const invDx = Math.abs(dirX) > 1e-6 ? 1 / dirX : 1e9;
  const invDy = Math.abs(dirY) > 1e-6 ? 1 / dirY : 1e9;
  const invDz = Math.abs(dirZ) > 1e-6 ? 1 / dirZ : 1e9;

  const pad = 0.32;
  const minFraction = Math.min(0.45, 0.42 / totalLen);
  let minT = 1.0;

  const nearby =
    collidersOrGrid instanceof SpatialColliderIndex
      ? collidersOrGrid.queryBox(
          Math.min(target.x, desiredCamPos.x) - 2,
          Math.max(target.x, desiredCamPos.x) + 2,
          Math.min(target.z, desiredCamPos.z) - 2,
          Math.max(target.z, desiredCamPos.z) + 2,
        )
      : collidersOrGrid;

  for (let i = 0; i < nearby.length; i++) {
    const b = nearby[i];
    if (
      b.tag !== 'building' &&
      b.tag !== 'bridge' &&
      b.tag !== 'platform' &&
      !(b.tag === 'prop' && b.maxY - b.minY >= 1.2)
    ) {
      continue;
    }

    const bMinX = b.minX - pad;
    const bMaxX = b.maxX + pad;
    const bMinY = b.minY - pad;
    const bMaxY = b.maxY + pad;
    const bMinZ = b.minZ - pad;
    const bMaxZ = b.maxZ + pad;

    const tx1 = (bMinX - target.x) * invDx;
    const tx2 = (bMaxX - target.x) * invDx;
    let tEnter = Math.min(tx1, tx2);
    let tExit = Math.max(tx1, tx2);

    const ty1 = (bMinY - target.y) * invDy;
    const ty2 = (bMaxY - target.y) * invDy;
    tEnter = Math.max(tEnter, Math.min(ty1, ty2));
    tExit = Math.min(tExit, Math.max(ty1, ty2));

    const tz1 = (bMinZ - target.z) * invDz;
    const tz2 = (bMaxZ - target.z) * invDz;
    tEnter = Math.max(tEnter, Math.min(tz1, tz2));
    tExit = Math.min(tExit, Math.max(tz1, tz2));

    if (tExit >= Math.max(0.01, tEnter) && tEnter > 0.001 && tEnter < minT) {
      minT = Math.max(minFraction, tEnter - 0.012);
    }
  }

  outPos.set(target.x + dirX * minT, target.y + dirY * minT, target.z + dirZ * minT);

  let maxGroundReq = groundFn(outPos.x, outPos.z) + 0.42;
  for (let s = 1; s <= 5; s++) {
    const st = (s / 6) * minT;
    const gx = target.x + dirX * st;
    const gz = target.z + dirZ * st;
    const gy = groundFn(gx, gz) + 0.42;
    if (gy > maxGroundReq && target.y + dirY * st < gy) {
      maxGroundReq = gy;
    }
  }
  if (outPos.y < maxGroundReq) {
    outPos.y = maxGroundReq;
  }
}
