import * as THREE from 'three';
import {
  CharacterAnimState,
  CharacterRig,
  createAnimState,
  createCharacterRig,
  updateCharacterAnimation,
} from './character';
import { resolveCylinderStaticCollisions, SpatialColliderIndex } from './physics';
import { isInsideMilitaryBase } from './terrain';
import { ProceduralTextureSet } from './textures';
import { AABB, NpcData, VehicleData, WeaponId, WeatherType } from './types';
import { buildWeaponArsenalMeshes, setEquippedWeaponMesh, WeaponMeshSet } from './weapons';

interface NpcInternal {
  data: NpcData;
  rig: CharacterRig;
  anim: CharacterAnimState;
  weapons: WeaponMeshSet;
  idlePauseTimer: number;
  spawnPos: THREE.Vector3;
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

const _npcMuzzle = new THREE.Vector3();
const _npcAimDir = new THREE.Vector3();

type NpcArchetype = 'civilian' | 'hostile' | 'police' | 'military' | 'medic';

export function spawnNpcs(
  scene: THREE.Scene,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  groundFn: (x: number, z: number) => number,
): {
  npcs: NpcData[];
  triggerPanicNear: (pos: THREE.Vector3, radius: number) => void;
  updateNpcs: (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    wantedLevel: number,
    inVehicle: boolean,
    weather: WeatherType,
    colliders: AABB[] | SpatialColliderIndex,
    vehicles: VehicleData[],
    onNpcAttackPlayer: (dmg: number) => void,
    onNpcFireShot: (origin: THREE.Vector3, dir: THREE.Vector3, weaponId: WeaponId, shooter: NpcData) => void,
    streamRadius?: number,
    frameIdx?: number,
  ) => void;
} {
  const spawnCoords: Array<
    [number, number, NpcArchetype, WeaponId?, NpcData['role']?, number?]
  > = [
    // Downtown Vice Sidewalks & Plazas
    [9.5, 22, 'civilian'],
    [-9.8, 18, 'civilian'],
    [9.2, -12, 'civilian'],
    [-9.4, -18, 'civilian'],
    [14, 11, 'civilian'],
    [-16, 48, 'civilian'],
    [51, 20, 'civilian'],
    [51, -24, 'civilian'],
    [-51, -12, 'civilian'],
    [-51, 38, 'civilian'],
    [12, -52, 'civilian'],
    [-14, -68, 'civilian'],
    [24, -68, 'civilian'],
    [-68, -22, 'civilian'],
    [-68, 28, 'civilian'],

    // Walk-In Interiors & Shopkeepers (Hotel Desk, Vice Mart Counter, Galleria Gun Shop, VCPD Desk, Hospital Triage)
    [81.4, 0, 'civilian', 'unarmed', 'shopkeeper', -Math.PI / 2],
    [74, 2, 'civilian'],
    [76, -5, 'civilian'],
    [-40.5, 22.8, 'civilian', 'unarmed', 'shopkeeper', Math.PI],
    [-34, 15, 'civilian'],
    [-16.4, 86, 'civilian', 'pistol', 'shopkeeper', -Math.PI / 2],
    [-28, 86, 'civilian'],
    [-34, 94, 'civilian', 'unarmed', 'chat', 1.25],
    [-32.5, 94.5, 'civilian', 'unarmed', 'chat', -1.89],
    [-26, 98, 'civilian'],
    [-38, -92.9, 'police', 'pistol', 'shopkeeper', 0],
    [-193, 148, 'civilian'],
    [-195, 162, 'civilian'],
    [-31, -395, 'civilian'],
    [-35, -399, 'civilian'],

    // Vice General Hospital & Paramedics
    [34, 82.6, 'medic', 'unarmed', 'shopkeeper', Math.PI],
    [22, 66, 'medic'],
    [36, 66, 'medic'],
    [12, 65, 'medic'],
    [-136, 58, 'civilian'],
    [-178, 128, 'civilian'],

    // Bayfront Park & Seaport (Visitors, Bench Sitters, Chat Pair, Rival Crew)
    [-25, -24, 'hostile', 'pistol'],
    [-34, -34, 'hostile', 'bat'],
    [-28, -36, 'hostile', 'pistol'],
    [-35, -28, 'civilian', 'unarmed', 'bench', 0],
    [-25, -28, 'civilian', 'unarmed', 'bench', 0],
    [-37, -23, 'civilian', 'unarmed', 'chat', 1.22],
    [-35.6, -23.5, 'civilian', 'unarmed', 'chat', -1.92],
    [-22, -40, 'civilian'],
    [42, 9.5, 'hostile', 'pistol'],
    [-148, 338, 'hostile', 'shotgun'],
    [-136, 334, 'hostile', 'pistol'],
    [26, 334, 'civilian'],

    // Ocean Drive Boardwalk, Beach, Benches & Pier
    [85.2, -10, 'civilian', 'unarmed', 'bench', Math.PI / 2],
    [85.2, 10, 'civilian', 'unarmed', 'bench', Math.PI / 2],
    [85.2, 36, 'civilian', 'unarmed', 'bench', Math.PI / 2],
    [-20, 68.5, 'civilian', 'unarmed', 'bench', Math.PI],
    [87.5, 12, 'civilian', 'unarmed', 'chat', 0],
    [87.5, 13.4, 'civilian', 'unarmed', 'chat', Math.PI],
    [87.5, -14, 'civilian'],
    [87.5, 42, 'civilian'],
    [87.5, -45, 'civilian'],
    [87.5, 76, 'civilian'],
    [98, 22, 'civilian'],
    [101, -34, 'civilian'],
    [98, 210, 'civilian'],

    // Starfish Estates & Westgate Residents
    [-40, 174, 'civilian'],
    [40, 186, 'civilian'],
    [-24, 188, 'civilian'],
    [22, 174, 'civilian'],
    [-145, -18, 'civilian'],
    [-190, 22, 'civilian'],

    // Countryside Folks
    [-150, -450, 'civilian'],
    [28, -442, 'civilian'],

    // Police Patrols across Districts
    [10, -14, 'police', 'pistol'],
    [65, -24, 'police', 'pistol'],
    [-10, 174, 'police', 'pistol'],
    [-66, 66, 'police', 'rifle'],
    [-176, 94, 'police', 'pistol'],
    [-10, -168, 'police', 'pistol'],
    [-40, -352, 'police', 'pistol'],

    // Fort Horizon Military Base Sentries
    [-272, -355, 'military', 'rifle'],
    [-272, -364, 'military', 'rifle'],
    [-342, -318, 'military', 'rifle'],
    [-358, -322, 'military', 'rifle'],
    [-312, -304, 'military', 'rifle'],
    [-372, -378, 'military', 'shotgun'],
    [-335, -390, 'military', 'rifle'],
  ];

  const internals: NpcInternal[] = [];
  const npcs: NpcData[] = [];

  spawnCoords.forEach(([nx, nz, archetype, weaponOpt, npcRoleOpt, fixedHeading], idx) => {
    const outfit = NPC_OUTFITS[idx % NPC_OUTFITS.length];
    const isPolice = archetype === 'police';
    const isMilitary = archetype === 'military';
    const isMedic = archetype === 'medic';
    const isHostile = archetype === 'hostile';
    const npcRole: NpcData['role'] = npcRoleOpt ?? 'pedestrian';
    const weapon: WeaponId =
      weaponOpt ?? (isMilitary ? 'rifle' : isPolice ? 'pistol' : 'unarmed');

    const rig = createCharacterRig(textures, isSoftwareGl, {
      ...outfit,
      isPolice,
      isMilitary,
      isMedic,
    });
    const onlyWeapons: WeaponId[] = isMilitary
      ? ['rifle', 'shotgun']
      : isPolice
        ? ['pistol', 'rifle']
        : weapon !== 'unarmed'
          ? [weapon]
          : [];
    const weapons = buildWeaponArsenalMeshes(onlyWeapons);
    rig.weaponMount.add(weapons.root);
    setEquippedWeaponMesh(weapons, weapon);
    rig.weaponMount.visible = weapon !== 'unarmed';

    const anim = createAnimState();
    anim.equippedWeapon = weapon;
    const gy = groundFn(nx, nz);
    const startHeading = fixedHeading ?? (idx * 1.4) % (Math.PI * 2);
    rig.root.position.set(nx, gy, nz);
    rig.root.rotation.y = startHeading;
    scene.add(rig.root);

    const maxHealth = isMilitary ? 175 : isPolice ? 140 : 100;
    const data: NpcData = {
      id: idx + 1,
      mesh: rig.root,
      position: new THREE.Vector3(nx, gy, nz),
      velocity: new THREE.Vector3(),
      heading: startHeading,
      walkPhase: idx * 0.9,
      speed: isHostile || isPolice || isMilitary ? 2.3 : 1.75,
      health: maxHealth,
      maxHealth,
      stunTimer: 0,
      fleeTimer: 0,
      patrolTurnTimer: 2 + (idx % 4),
      attackCooldown: 0,
      fireCooldown: 0.4 + (idx % 3) * 0.25,
      downedTimer: 0,
      isHostile,
      isPolice,
      isMilitary,
      isMedic,
      role: npcRole,
      seatPos: npcRole === 'bench' ? new THREE.Vector3(nx, gy, nz) : undefined,
      talkTimer: idx * 1.1,
      weapon,
      hitFlash: 0,
      expression: 'neutral',
    };

    internals.push({
      data,
      rig,
      anim,
      weapons,
      idlePauseTimer: 0,
      spawnPos: new THREE.Vector3(nx, gy, nz),
    });
    npcs.push(data);
  });

  const triggerPanicNear = (pos: THREE.Vector3, radius: number) => {
    const rSq = radius * radius;
    for (let i = 0; i < internals.length; i++) {
      const n = internals[i].data;
      if (n.downedTimer > 0) continue;
      if (n.position.distanceToSquared(pos) <= rSq) {
        if (!n.isPolice && !n.isMilitary && !n.isHostile) {
          n.fleeTimer = 8.5;
        }
      }
    }
  };

  const updateNpcs = (
    dt: number,
    elapsed: number,
    playerPos: THREE.Vector3,
    wantedLevel: number,
    inVehicle: boolean,
    weather: WeatherType,
    colliders: AABB[] | SpatialColliderIndex,
    vehicles: VehicleData[],
    onNpcAttackPlayer: (dmg: number) => void,
    onNpcFireShot: (origin: THREE.Vector3, dir: THREE.Vector3, weaponId: WeaponId, shooter: NpcData) => void,
    streamRadius = 560,
    frameIdx = 0,
  ) => {
    const isRain = weather !== 'clear';
    const playerInMilBase = isInsideMilitaryBase(playerPos.x, playerPos.z);
    const cullDist = Math.min(220, streamRadius * 0.62);
    const cullDistSq = cullDist * cullDist;

    for (let i = 0; i < internals.length; i++) {
      const item = internals[i];
      const { data: n, rig, anim, weapons } = item;

      if (n.hitFlash > 0) n.hitFlash = Math.max(0, n.hitFlash - dt * 5);
      if (n.attackCooldown > 0) n.attackCooldown = Math.max(0, n.attackCooldown - dt);
      if (n.fireCooldown > 0) n.fireCooldown = Math.max(0, n.fireCooldown - dt);

      if (n.health <= 0 && n.downedTimer <= 0) {
        n.downedTimer = 14.0;
        n.stunTimer = 0;
        rig.weaponMount.visible = false;
      }

      const dxP = n.position.x - playerPos.x;
      const dzP = n.position.z - playerPos.z;
      const distSq = dxP * dxP + dzP * dzP;

      if (n.downedTimer > 0) {
        n.downedTimer -= dt;
        const visibleDowned = distSq <= cullDistSq;
        rig.root.visible = visibleDowned;
        if (visibleDowned) {
          rig.faceDetailGroup.visible = false;
          rig.root.rotation.x = THREE.MathUtils.lerp(rig.root.rotation.x, -Math.PI * 0.48, 1 - Math.exp(-10 * dt));
          rig.root.position.y = groundFn(n.position.x, n.position.z) + 0.22;
        }
        if (n.downedTimer <= 0) {
          n.position.copy(item.spawnPos);
          n.health = n.maxHealth;
          n.velocity.set(0, 0, 0);
          rig.root.rotation.x = 0;
          rig.weaponMount.visible = n.weapon !== 'unarmed';
        }
        continue;
      }

      if (distSq > cullDistSq) {
        rig.root.visible = false;
        continue;
      }
      rig.root.visible = true;
      rig.faceDetailGroup.visible = distSq <= 22 * 22;
      rig.weaponMount.visible = anim.equippedWeapon !== 'unarmed' && distSq <= 70 * 70;

      rig.root.rotation.x = THREE.MathUtils.lerp(rig.root.rotation.x, 0, 1 - Math.exp(-10 * dt));
      const distToPlayer = Math.sqrt(distSq);

      let isSittingOnBench = false;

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
        anim.aiming = false;
      } else {
        const policeAggro = n.isPolice && wantedLevel >= 1 && distToPlayer < 65;
        const milAggro = n.isMilitary && (playerInMilBase || wantedLevel >= 3) && distToPlayer < 75;
        const hostileAggro = n.isHostile && (distToPlayer < 17 || n.health < n.maxHealth);

        const isAggro = (policeAggro || milAggro || hostileAggro) && distToPlayer < 68;
        const hasFirearm =
          n.weapon === 'pistol' || n.weapon === 'rifle' || n.weapon === 'shotgun' || n.weapon === 'sniper';

        if (isAggro) {
          item.idlePauseTimer = 0;
          const toPX = playerPos.x - n.position.x;
          const toPZ = playerPos.z - n.position.z;
          n.heading = Math.atan2(toPX, toPZ);
          anim.expression = 'fierce';

          if (hasFirearm && distToPlayer < 48 && distToPlayer > 2.2) {
            anim.aiming = true;
            anim.equippedWeapon = n.isPolice && wantedLevel >= 3 ? 'rifle' : n.weapon;
            setEquippedWeaponMesh(weapons, anim.equippedWeapon);

            const aimDy = playerPos.y + (inVehicle ? 0.85 : 1.2) - (n.position.y + 1.45);
            anim.aimPitch = Math.asin(THREE.MathUtils.clamp(aimDy / Math.hypot(distToPlayer, aimDy), -0.68, 0.68));

            if (distToPlayer > 18) {
              n.speed = n.isMilitary || n.isPolice ? 4.4 : 3.8;
            } else {
              n.speed = 0.25;
            }

            if (n.fireCooldown <= 0) {
              n.fireCooldown =
                anim.equippedWeapon === 'rifle' ? 0.42 : anim.equippedWeapon === 'shotgun' ? 1.25 : 0.85;
              anim.recoilTimer = 0.14;
              anim.combatStanceTimer = 1.25;
              weapons.muzzleFlash.getWorldPosition(_npcMuzzle);
              _npcAimDir.set(
                playerPos.x - _npcMuzzle.x,
                playerPos.y + (inVehicle ? 0.85 : 1.2) - _npcMuzzle.y,
                playerPos.z - _npcMuzzle.z,
              );
              if (_npcAimDir.lengthSq() > 0.01) {
                _npcAimDir.normalize();
                onNpcFireShot(_npcMuzzle, _npcAimDir, anim.equippedWeapon, n);
              }
            }
          } else {
            anim.aiming = false;
            if (distToPlayer > 1.55 && !inVehicle) {
              n.speed = n.isPolice || n.isMilitary ? 5.3 : 4.6;
            } else if (!inVehicle) {
              n.speed = 0.2;
              if (n.attackCooldown <= 0) {
                n.attackCooldown = 1.15;
                anim.punchTimer = 0.28;
                anim.punchDuration = 0.28;
                onNpcAttackPlayer(n.isMilitary ? 15 : n.isPolice ? 12 : 8);
              }
            } else {
              n.speed = 0.3;
            }
          }
        } else if (n.fleeTimer > 0 && !n.isPolice && !n.isMilitary && !n.isHostile) {
          anim.aiming = false;
          item.idlePauseTimer = 0;
          n.fleeTimer = Math.max(0, n.fleeTimer - dt);
          const awayX = n.position.x - playerPos.x;
          const awayZ = n.position.z - playerPos.z;
          n.heading = Math.atan2(awayX, awayZ);
          n.speed = 5.4;
          anim.expression = 'shock';
        } else if (n.role === 'shopkeeper') {
          anim.aiming = false;
          n.speed = 0;
          anim.expression = distToPlayer < 6 ? 'focus' : 'neutral';
          if (distToPlayer < 7) {
            const toPX = playerPos.x - n.position.x;
            const toPZ = playerPos.z - n.position.z;
            n.heading = Math.atan2(toPX, toPZ);
          }
        } else if (n.role === 'bench' && !isRain) {
          anim.aiming = false;
          n.speed = 0;
          isSittingOnBench = true;
          anim.expression = 'neutral';
        } else if (n.role === 'chat' && !isRain) {
          anim.aiming = false;
          n.speed = 0;
          n.talkTimer = (n.talkTimer ?? 0) + dt;
          anim.expression = Math.sin(n.talkTimer * 2.2) > 0 ? 'focus' : 'neutral';
        } else if (item.idlePauseTimer > 0 && !isRain) {
          anim.aiming = false;
          item.idlePauseTimer = Math.max(0, item.idlePauseTimer - dt);
          n.speed = 0;
          anim.expression = 'neutral';
        } else {
          anim.aiming = false;
          n.speed = isRain && !n.isPolice && !n.isMilitary ? 3.2 : 1.78;
          anim.expression = isRain && !n.isPolice && !n.isMilitary ? 'focus' : 'neutral';
          n.patrolTurnTimer -= dt;
          if (n.patrolTurnTimer <= 0) {
            n.patrolTurnTimer = 2.8 + Math.random() * 4.2;
            if (!n.isPolice && !n.isMilitary && !n.isHostile && !isRain && Math.random() < 0.22) {
              item.idlePauseTimer = 1.4 + Math.random() * 2.0;
            } else {
              n.heading += (Math.random() - 0.5) * 1.65;
            }
          }
        }

        if (n.speed > 0.01) {
          const vx = Math.sin(n.heading) * n.speed;
          const vz = Math.cos(n.heading) * n.speed;
          const prevX = n.position.x;
          const prevZ = n.position.z;
          n.position.x += vx * dt;
          n.position.z += vz * dt;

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
        }

        if (isSittingOnBench) {
          const damp = 1 - Math.exp(-12 * dt);
          rig.contactShadow.visible = false;
          rig.hips.position.y = THREE.MathUtils.lerp(rig.hips.position.y, 0.54, damp);
          rig.bodyGroup.rotation.x = 0;
          rig.torso.rotation.set(-0.06, Math.sin(elapsed * 0.5 + i) * 0.05, 0);
          rig.head.rotation.set(0.04, Math.sin(elapsed * 0.7 + i * 2) * 0.24, 0);
          rig.leftHip.rotation.set(-1.42, 0, 0.06);
          rig.rightHip.rotation.set(-1.42, 0, -0.06);
          rig.leftKnee.rotation.x = 1.48;
          rig.rightKnee.rotation.x = 1.48;
          rig.leftShoulder.rotation.set(-0.48, 0, -0.08);
          rig.rightShoulder.rotation.set(-0.48, 0, 0.08);
          rig.leftElbow.rotation.x = -0.82;
          rig.rightElbow.rotation.x = -0.82;
        } else {
          rig.contactShadow.visible = true;
          const animLodNear = distSq <= 75 * 75;
          if (animLodNear || (i + frameIdx) % 2 === 0) {
            updateCharacterAnimation(
              rig,
              anim,
              animLodNear ? dt : dt * 2,
              elapsed,
              n.speed,
              0,
              true,
              n.speed > 3.8,
              false,
              undefined,
              weapons.leftHandAnchors[anim.equippedWeapon],
            );
            if (n.role === 'chat' && !isAggro && n.fleeTimer <= 0 && !isRain) {
              const talkWave = Math.sin(elapsed * 4.2 + i * 1.7);
              rig.rightShoulder.rotation.x = THREE.MathUtils.lerp(rig.rightShoulder.rotation.x, -0.62 + talkWave * 0.22, 0.25);
              rig.rightElbow.rotation.x = THREE.MathUtils.lerp(rig.rightElbow.rotation.x, -0.95, 0.25);
              rig.head.rotation.x = Math.sin(elapsed * 2.6 + i) * 0.1;
            }
          }
        }
      }

      if (!isSittingOnBench && n.role !== 'shopkeeper') {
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
            n.health = Math.max(0, n.health - Math.abs(v.speed) * 4.5);
          }
        }
      }

      n.position.y = groundFn(n.position.x, n.position.z);
      n.mesh.position.copy(n.position);
      n.mesh.rotation.y = n.heading;
    }
  };

  return { npcs, triggerPanicNear, updateNpcs };
}
