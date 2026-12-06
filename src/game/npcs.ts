import * as THREE from 'three';
import {
  CharacterAnimState,
  CharacterRig,
  createAnimState,
  createCharacterRig,
  updateFacialExpression,
} from './character';
import { resolveCylinderStaticCollisions } from './physics';
import { ProceduralTextureSet } from './textures';
import { AABB, NpcData, VehicleData, WeatherType } from './types';

interface NpcInternal {
  data: NpcData;
  rig: CharacterRig;
  anim: CharacterAnimState;
  idlePauseTimer: number;
}

const NPC_OUTFITS = [
  { shirtColor: 0x06b6d4, pantsColor: 0xf1f5f9, skinColor: 0xc68b63, hairColor: 0x18181b, hasSunglasses: true },
  { shirtColor: 0xf59e0b, pantsColor: 0x1e293b, skinColor: 0xe3b18c, hairColor: 0x451a03, hasSunglasses: false },
  { shirtColor: 0xa855f7, pantsColor: 0x0f172a, skinColor: 0x8d5524, hairColor: 0x09090b, hasSunglasses: true },
  { shirtColor: 0x10b981, pantsColor: 0x334155, skinColor: 0xd89f78, hairColor: 0x713f12, hasSunglasses: false },
  { shirtColor: 0x38bdf8, pantsColor: 0xe2e8f0, skinColor: 0xf1c27d, hairColor: 0x27272a, hasSunglasses: true },
  { shirtColor: 0xfb7185, pantsColor: 0x1e1b4b, skinColor: 0x6f4225, hairColor: 0x09090b, hasSunglasses: false },
  { shirtColor: 0xe2e8f0, pantsColor: 0x1f2937, skinColor: 0xd99b72, hairColor: 0x292524, hasSunglasses: true },
  { shirtColor: 0x14b8a6, pantsColor: 0xfef3c7, skinColor: 0xb0724c, hairColor: 0x1c1917, hasSunglasses: false },
  { shirtColor: 0xf97316, pantsColor: 0x334155, skinColor: 0xf1c7a4, hairColor: 0x78350f, hasSunglasses: true },
  { shirtColor: 0x6366f1, pantsColor: 0x09090b, skinColor: 0x7d4c2d, hairColor: 0x09090b, hasSunglasses: false },
];

export function spawnNpcs(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  groundFn: (x: number, z: number) => number,
): {
  npcs: NpcData[];
  updateNpcs: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    wantedLevel: number,
    inVehicle: boolean,
    weather: WeatherType,
    colliders: AABB[],
    vehicles: VehicleData[],
    onNpcAttackPlayer: (dmg: number) => void,
  ) => void;
} {
  const spawnCoords: Array<[number, number, boolean, boolean]> = [
    // Downtown Vice Sidewalks & Plazas
    [9.5, 22, false, false],
    [-9.8, 18, false, false],
    [9.2, -12, false, false],
    [-9.4, -18, false, false],
    [14, 11, false, false],
    [-16, 48, false, false],
    [51, 20, false, false],
    [51, -24, false, false],
    [-51, -12, false, false],
    [-51, 38, false, false],
    [12, -52, false, false],
    [-14, -68, false, false],
    [24, -68, false, false],
    [-68, -22, false, false],
    [-68, 28, false, false],

    // Walk-In Interiors (Hotel Lobby, Vice Mart, Galleria Mall, Airport Concourse)
    [74, 2, false, false],
    [76, -5, false, false],
    [-34, 15, false, false],
    [-28, 86, false, false],
    [-33, 94, false, false],
    [-26, 98, false, false],
    [-193, 148, false, false],
    [-195, 162, false, false],

    // Vice General Hospital & Airport Grounds
    [22, 66, false, false],
    [36, 66, false, false],
    [-136, 58, false, false],
    [-178, 128, false, false],

    // Bayfront Park (Visitors + Rival Crew)
    [-25, -24, true, false],
    [-34, -34, true, false],
    [-28, -36, true, false],
    [-38, -22, false, false],
    [-22, -40, false, false],
    [42, 9.5, true, false],

    // Ocean Drive Boardwalk, Beach & Pier
    [87.5, 12, false, false],
    [87.5, -14, false, false],
    [87.5, 42, false, false],
    [87.5, -45, false, false],
    [87.5, 76, false, false],
    [98, 22, false, false],
    [101, -34, false, false],

    // Starfish Estates Residents
    [-40, 174, false, false],
    [40, 186, false, false],
    [-24, 188, false, false],
    [22, 174, false, false],

    // Police Patrols across Districts
    [10, -14, false, true],
    [65, -24, false, true],
    [-10, 174, false, true],
    [-66, 66, false, true],
    [-176, 94, false, true],
  ];

  const internals: NpcInternal[] = [];
  const npcs: NpcData[] = [];

  spawnCoords.forEach(([nx, nz, hostile, police], idx) => {
    const outfit = NPC_OUTFITS[idx % NPC_OUTFITS.length];
    const rig = createCharacterRig(textures, isSoftwareGl, {
      ...outfit,
      isPolice: police,
    });
    const anim = createAnimState();
    const gy = groundFn(nx, nz);
    rig.root.position.set(nx, gy, nz);
    rig.root.rotation.y = (idx * 1.4) % (Math.PI * 2);
    scene.add(rig.root);

    const data: NpcData = {
      id: idx + 1,
      mesh: rig.root,
      position: new THREE.Vector3(nx, gy, nz),
      velocity: new THREE.Vector3(),
      heading: rig.root.rotation.y,
      walkPhase: idx * 0.9,
      speed: hostile || police ? 2.3 : 1.75,
      health: police ? 140 : 100,
      maxHealth: police ? 140 : 100,
      stunTimer: 0,
      fleeTimer: 0,
      patrolTurnTimer: 2 + (idx % 4),
      attackCooldown: 0,
      isHostile: hostile,
      isPolice: police,
      hitFlash: 0,
      expression: 'neutral',
    };

    internals.push({ data, rig, anim, idlePauseTimer: 0 });
    npcs.push(data);
  });

  const updateNpcs = (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    wantedLevel: number,
    inVehicle: boolean,
    weather: WeatherType,
    colliders: AABB[],
    vehicles: VehicleData[],
    onNpcAttackPlayer: (dmg: number) => void,
  ) => {
    const isRain = weather !== 'clear';

    for (let i = 0; i < internals.length; i++) {
      const item = internals[i];
      const { data: n, rig, anim } = item;

      if (n.hitFlash > 0) n.hitFlash = Math.max(0, n.hitFlash - dt * 5);
      if (n.attackCooldown > 0) n.attackCooldown = Math.max(0, n.attackCooldown - dt);

      const distToPlayer = Math.hypot(n.position.x - playerPos.x, n.position.z - playerPos.z);

      if (n.stunTimer > 0) {
        n.stunTimer = Math.max(0, n.stunTimer - dt);
        n.position.addScaledVector(n.velocity, dt);
        n.velocity.multiplyScalar(Math.exp(-8 * dt));
        rig.torso.rotation.x = THREE.MathUtils.lerp(
          rig.torso.rotation.x,
          -0.38,
          1 - Math.exp(-12 * dt),
        );
        anim.expression = 'shock';
      } else {
        const policeAggro = n.isPolice && wantedLevel >= 1 && distToPlayer < 52;
        const hostileAggro = n.isHostile && (distToPlayer < 14 || n.health < n.maxHealth);

        if ((policeAggro || hostileAggro) && !inVehicle && distToPlayer < 48) {
          item.idlePauseTimer = 0;
          const toPX = playerPos.x - n.position.x;
          const toPZ = playerPos.z - n.position.z;
          n.heading = Math.atan2(toPX, toPZ);
          anim.expression = 'fierce';

          if (distToPlayer > 1.45) {
            n.speed = n.isPolice ? 5.3 : 4.6;
          } else {
            n.speed = 0.2;
            if (n.attackCooldown <= 0) {
              n.attackCooldown = 1.25;
              anim.punchTimer = 0.28;
              anim.punchDuration = 0.28;
              onNpcAttackPlayer(n.isPolice ? 12 : 8);
            }
          }
        } else if (n.fleeTimer > 0 && !n.isPolice && !n.isHostile) {
          item.idlePauseTimer = 0;
          n.fleeTimer = Math.max(0, n.fleeTimer - dt);
          const awayX = n.position.x - playerPos.x;
          const awayZ = n.position.z - playerPos.z;
          n.heading = Math.atan2(awayX, awayZ);
          n.speed = 5.4;
          anim.expression = 'shock';
        } else if (item.idlePauseTimer > 0 && !isRain) {
          item.idlePauseTimer = Math.max(0, item.idlePauseTimer - dt);
          n.speed = 0;
          anim.expression = 'neutral';
        } else {
          n.speed = isRain && !n.isPolice ? 3.2 : 1.78;
          anim.expression = isRain && !n.isPolice ? 'focus' : 'neutral';
          n.patrolTurnTimer -= dt;
          if (n.patrolTurnTimer <= 0) {
            n.patrolTurnTimer = 2.8 + Math.random() * 4.2;
            if (!n.isPolice && !n.isHostile && !isRain && Math.random() < 0.22) {
              item.idlePauseTimer = 1.4 + Math.random() * 2.0;
            } else {
              n.heading += (Math.random() - 0.5) * 1.65;
            }
          }
        }

        const vx = Math.sin(n.heading) * n.speed;
        const vz = Math.cos(n.heading) * n.speed;
        const prevX = n.position.x;
        const prevZ = n.position.z;
        n.position.x += vx * dt;
        n.position.z += vz * dt;

        // Avoid wandering into Atlantic ocean or Coastal canal
        if (n.position.x > 103) {
          n.position.x = 103;
          n.heading = -Math.PI / 2;
        }
        if (n.position.z > 115 && n.position.z < 149 && Math.abs(n.position.x) > 8 && Math.abs(n.position.x - 60) > 8) {
          n.heading += Math.PI;
          n.position.z = n.position.z < 132 ? 115 : 149;
        }

        resolveCylinderStaticCollisions(n.position, 0.38, 1.75, colliders, vehicles);

        const moved = Math.hypot(n.position.x - prevX, n.position.z - prevZ);
        if (n.speed > 0.8 && moved < n.speed * dt * 0.25) {
          n.heading += Math.PI * 0.75;
        }

        if (n.speed > 0.15) {
          n.walkPhase += dt * n.speed * 3.8;
          const s = Math.sin(n.walkPhase);
          const swing = n.speed > 3.5 ? 0.82 : 0.46;
          rig.leftHip.rotation.x = s * swing;
          rig.rightHip.rotation.x = -s * swing;
          rig.leftShoulder.rotation.x = -s * swing * 0.8;
          rig.rightShoulder.rotation.x = s * swing * 0.8;
        } else {
          rig.leftHip.rotation.x = THREE.MathUtils.lerp(rig.leftHip.rotation.x, 0, 1 - Math.exp(-8 * dt));
          rig.rightHip.rotation.x = THREE.MathUtils.lerp(rig.rightHip.rotation.x, 0, 1 - Math.exp(-8 * dt));
          rig.leftShoulder.rotation.x = THREE.MathUtils.lerp(rig.leftShoulder.rotation.x, 0, 1 - Math.exp(-8 * dt));
          rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(rig.rightShoulder.rotation.x, 0, 1 - Math.exp(-8 * dt));
        }

        if (anim.punchTimer > 0) {
          anim.punchTimer = Math.max(0, anim.punchTimer - dt);
          const t = Math.sin((anim.punchTimer / anim.punchDuration) * Math.PI);
          rig.rightShoulder.rotation.x = -1.55 * t;
          rig.torso.rotation.y = 0.5 * t;
        } else {
          rig.torso.rotation.y = 0;
        }

        rig.torso.rotation.x = THREE.MathUtils.lerp(
          rig.torso.rotation.x,
          n.speed > 3.5 ? 0.2 : 0.04,
          1 - Math.exp(-8 * dt),
        );
        rig.head.rotation.y = Math.sin(elapsed * 1.4 + n.id) * 0.16;
      }

      updateFacialExpression(rig, anim, dt);

      if (n.health <= 0 && n.stunTimer <= 0) {
        n.health = n.maxHealth;
        n.fleeTimer = n.isHostile || n.isPolice ? 0 : 6.0;
      }

      for (let vIdx = 0; vIdx < vehicles.length; vIdx++) {
        const v = vehicles[vIdx];
        if (Math.abs(v.speed) < 3.0 || ((v.kind === 'helicopter' || v.kind === 'airplane') && v.position.y > 2.2)) {
          continue;
        }
        const dx = n.position.x - v.position.x;
        const dz = n.position.z - v.position.z;
        if (dx * dx + dz * dz < (v.halfWidth + 0.8) ** 2) {
          const dist = Math.max(0.1, Math.hypot(dx, dz));
          n.velocity.set(
            (dx / dist) * (Math.abs(v.speed) + 4),
            0,
            (dz / dist) * (Math.abs(v.speed) + 4),
          );
          n.stunTimer = 0.9;
          n.fleeTimer = 6.0;
        }
      }

      n.position.y = groundFn(n.position.x, n.position.z);
      n.mesh.position.copy(n.position);
      n.mesh.rotation.y = n.heading;
    }
  };

  return { npcs, updateNpcs };
}
