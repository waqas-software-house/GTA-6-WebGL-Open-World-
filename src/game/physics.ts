import * as THREE from 'three';
import { AABB, DynamicProp, VehicleData } from './types';

export function resolveCylinderStaticCollisions(
  pos: THREE.Vector3,
  radius: number,
  actorHeight: number,
  colliders: AABB[],
  vehicles: VehicleData[],
): void {
  // 1. Static AABBs (buildings, poles, palms, raised steps)
  for (let i = 0; i < colliders.length; i++) {
    const box = colliders[i];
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
        // Center inside box: push out along nearest edge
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

  // 2. Oriented Vehicle Colliders (using local space transform)
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.occupiedByPlayer) continue;
    if (pos.y >= v.position.y + v.height - 0.32) continue;

    const dx = pos.x - v.position.x;
    const dz = pos.z - v.position.z;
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

      // Rotate push back to world space
      const wCos = Math.cos(v.heading);
      const wSin = Math.sin(v.heading);
      pos.x += pushLX * wCos - pushLZ * wSin;
      pos.z += pushLX * wSin + pushLZ * wCos;
    }
  }

  // World playable perimeter (Metro Core + Airport + Residential Estates + Mountains + Beach)
  pos.x = THREE.MathUtils.clamp(pos.x, -340, 220);
  pos.z = THREE.MathUtils.clamp(pos.z, -300, 300);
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

  // Allow jumping onto parked/slow car roofs & hoods!
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v.occupiedByPlayer) continue;
    const dx = x - v.position.x;
    const dz = z - v.position.z;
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
  colliders: AABB[],
  vehicles: VehicleData[],
  groundFn: (x: number, z: number) => number,
): void {
  for (let i = 0; i < props.length; i++) {
    const p = props[i];

    // Hit flash decay
    if (p.hitFlash > 0) {
      p.hitFlash = Math.max(0, p.hitFlash - dt * 4);
    }

    // Player body push against dynamic props
    const pdx = p.position.x - playerPos.x;
    const pdz = p.position.z - playerPos.z;
    const minDist = p.radius + 0.36;
    const distSq = pdx * pdx + pdz * pdz;
    if (distSq < minDist * minDist && Math.abs(p.position.y - (playerPos.y + 0.6)) < 1.1) {
      const dist = Math.max(0.01, Math.sqrt(distSq));
      const nx = pdx / dist;
      const nz = pdz / dist;
      const overlap = minDist - dist;
      p.position.x += nx * overlap * 0.7;
      p.position.z += nz * overlap * 0.7;
      p.velocity.x += nx * (2.5 + playerVel.length() * 0.45);
      p.velocity.z += nz * (2.5 + playerVel.length() * 0.45);
      p.velocity.y += 1.1;
      p.angularVelocity.set(nz * 4, 0, -nx * 4);
      p.sleeping = false;
    }

    // Vehicle collision with dynamic props
    for (let j = 0; j < vehicles.length; j++) {
      const v = vehicles[j];
      const vdx = p.position.x - v.position.x;
      const vdz = p.position.z - v.position.z;
      const rSum = p.radius + v.halfWidth + 0.45;
      if (vdx * vdx + vdz * vdz < rSum * rSum) {
        const speedAbs = Math.abs(v.speed);
        if (speedAbs > 1.2) {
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
    }

    if (p.sleeping) continue;

    // Integrate gravity & drag
    p.velocity.y -= 20.0 * dt;
    p.position.addScaledVector(p.velocity, dt);

    p.mesh.rotation.x += p.angularVelocity.x * dt;
    p.mesh.rotation.y += p.angularVelocity.y * dt;
    p.mesh.rotation.z += p.angularVelocity.z * dt;

    // Ground bounce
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

    // Bounce off static buildings
    for (let k = 0; k < colliders.length; k++) {
      const b = colliders[k];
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

    p.position.x = THREE.MathUtils.clamp(p.position.x, -338, 218);
    p.position.z = THREE.MathUtils.clamp(p.position.z, -298, 298);
    p.mesh.position.copy(p.position);
  }
}

export function clampCameraOutsideBuildings(
  target: THREE.Vector3,
  desiredCamPos: THREE.Vector3,
  colliders: AABB[],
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

  // Exact continuous ray-vs-AABB slab intersection (zero discrete step popping)
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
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

  // Continuous terrain slope clearance along camera ray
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
