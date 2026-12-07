import * as THREE from 'three';
import { SpatialColliderIndex } from './physics';
import { AABB, DynamicProp, NpcData, VehicleData, WeaponId, WeaponSlotState, WeaponSpec } from './types';

export const WEAPON_ORDER: WeaponId[] = [
  'unarmed',
  'bat',
  'pistol',
  'rifle',
  'shotgun',
  'sniper',
];

export const WEAPON_SPECS: Record<WeaponId, WeaponSpec> = {
  unarmed: {
    id: 'unarmed',
    slotIndex: 0,
    name: 'Combat Fists',
    shortLabel: 'Fists',
    isFirearm: false,
    damage: 32,
    range: 1.85,
    fireRate: 0.28,
    reloadTime: 0,
    magSize: 0,
    maxReserve: 0,
    pellets: 1,
    spread: 0,
    adsSpread: 0,
    recoilPitch: 0,
    adsFov: 56,
    auto: false,
    knockback: 9,
  },
  bat: {
    id: 'bat',
    slotIndex: 1,
    name: 'Tactical Bat',
    shortLabel: 'Bat',
    isFirearm: false,
    damage: 58,
    range: 2.35,
    fireRate: 0.42,
    reloadTime: 0,
    magSize: 0,
    maxReserve: 0,
    pellets: 1,
    spread: 0,
    adsSpread: 0,
    recoilPitch: 0,
    adsFov: 56,
    auto: false,
    knockback: 16,
  },
  pistol: {
    id: 'pistol',
    slotIndex: 2,
    name: 'Viceroy 9mm Tactical',
    shortLabel: '9mm',
    isFirearm: true,
    damage: 38,
    range: 115,
    fireRate: 0.2,
    reloadTime: 1.05,
    magSize: 15,
    maxReserve: 120,
    pellets: 1,
    spread: 0.018,
    adsSpread: 0.004,
    recoilPitch: 0.016,
    adsFov: 50,
    auto: false,
    knockback: 6.5,
  },
  rifle: {
    id: 'rifle',
    slotIndex: 3,
    name: 'M4-V Assault Carbine',
    shortLabel: 'M4-V',
    isFirearm: true,
    damage: 30,
    range: 165,
    fireRate: 0.105,
    reloadTime: 1.45,
    magSize: 30,
    maxReserve: 210,
    pellets: 1,
    spread: 0.024,
    adsSpread: 0.006,
    recoilPitch: 0.012,
    adsFov: 44,
    auto: true,
    knockback: 5.5,
  },
  shotgun: {
    id: 'shotgun',
    slotIndex: 4,
    name: 'M870 Riot Shotgun',
    shortLabel: 'M870',
    isFirearm: true,
    damage: 20, // x7 pellets = 140 max close range
    range: 58,
    fireRate: 0.72,
    reloadTime: 1.65,
    magSize: 8,
    maxReserve: 48,
    pellets: 7,
    spread: 0.072,
    adsSpread: 0.044,
    recoilPitch: 0.036,
    adsFov: 50,
    auto: false,
    knockback: 15,
  },
  sniper: {
    id: 'sniper',
    slotIndex: 5,
    name: 'M24 Precision Sniper',
    shortLabel: 'M24',
    isFirearm: true,
    damage: 145,
    range: 340,
    fireRate: 1.05,
    reloadTime: 1.9,
    magSize: 5,
    maxReserve: 30,
    pellets: 1,
    spread: 0.035,
    adsSpread: 0.0008,
    recoilPitch: 0.048,
    adsFov: 21,
    auto: false,
    knockback: 18,
  },
};

export function createInitialWeaponSlots(): WeaponSlotState[] {
  return WEAPON_ORDER.map((id) => {
    const spec = WEAPON_SPECS[id];
    return {
      id,
      ammoInMag: spec.magSize,
      reserveAmmo: id === 'pistol' ? 75 : id === 'rifle' ? 120 : id === 'shotgun' ? 32 : id === 'sniper' ? 20 : 0,
      unlocked: true,
    };
  });
}

export interface WeaponAnimParts {
  pistolSlide?: THREE.Object3D;
  pistolMag?: THREE.Object3D;
  rifleBolt?: THREE.Object3D;
  rifleMag?: THREE.Object3D;
  shotgunPump?: THREE.Object3D;
  sniperBolt?: THREE.Object3D;
}

export interface WeaponMeshSet {
  root: THREE.Group;
  meshes: Record<WeaponId, THREE.Group>;
  muzzleFlash: THREE.Group;
  muzzlePositions: Record<WeaponId, THREE.Vector3>;
  leftHandAnchors: Record<WeaponId, THREE.Vector3>;
  ejectionPorts: Record<WeaponId, THREE.Vector3>;
  animParts: WeaponAnimParts;
}

let sharedWeaponMats: {
  gunmetal: THREE.MeshStandardMaterial;
  darkSteel: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  walnut: THREE.MeshStandardMaterial;
  oliveDrab: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  fiberGreen: THREE.MeshStandardMaterial;
  opticGlass: THREE.MeshStandardMaterial;
  flashMat: THREE.MeshBasicMaterial;
  flashCoreMat: THREE.MeshBasicMaterial;
} | null = null;

function getSharedWeaponMats() {
  if (sharedWeaponMats) return sharedWeaponMats;
  sharedWeaponMats = {
    gunmetal: new THREE.MeshStandardMaterial({ color: 0x32363f, roughness: 0.28, metalness: 0.88 }),
    darkSteel: new THREE.MeshStandardMaterial({ color: 0x18191e, roughness: 0.36, metalness: 0.82 }),
    polymer: new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.78, metalness: 0.08 }),
    walnut: new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.62, metalness: 0.05 }),
    oliveDrab: new THREE.MeshStandardMaterial({ color: 0x3b4832, roughness: 0.62, metalness: 0.14 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xd4a342, roughness: 0.25, metalness: 0.9 }),
    fiberGreen: new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      emissive: 0x22c55e,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
    opticGlass: new THREE.MeshStandardMaterial({
      color: 0x0ea5e9,
      roughness: 0.06,
      metalness: 0.35,
      emissive: 0x0284c7,
      emissiveIntensity: 0.42,
    }),
    flashMat: new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    flashCoreMat: new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  };
  return sharedWeaponMats;
}

const LEFT_HAND_ANCHORS: Record<WeaponId, THREE.Vector3> = {
  unarmed: new THREE.Vector3(0, 0, 0),
  bat: new THREE.Vector3(0, -0.1, 0.01),
  pistol: new THREE.Vector3(0.018, 0.008, -0.015), // Weaver support hand cupping grip
  rifle: new THREE.Vector3(0, -0.34, 0.024), // Foregrip under M-LOK handguard
  shotgun: new THREE.Vector3(0, -0.36, 0.025), // Slide-action pump forend
  sniper: new THREE.Vector3(0, -0.39, 0.024), // Support chassis forend
};

const MUZZLE_POSITIONS: Record<WeaponId, THREE.Vector3> = {
  unarmed: new THREE.Vector3(0, -0.25, 0),
  bat: new THREE.Vector3(0, -0.74, 0),
  pistol: new THREE.Vector3(0, -0.255, 0.082),
  rifle: new THREE.Vector3(0, -0.74, 0.064),
  shotgun: new THREE.Vector3(0, -0.76, 0.072),
  sniper: new THREE.Vector3(0, -1.0, 0.07),
};

const EJECTION_PORTS: Record<WeaponId, THREE.Vector3> = {
  unarmed: new THREE.Vector3(0, 0, 0),
  bat: new THREE.Vector3(0, 0, 0),
  pistol: new THREE.Vector3(-0.022, -0.08, 0.086),
  rifle: new THREE.Vector3(-0.032, -0.095, 0.056),
  shotgun: new THREE.Vector3(-0.032, -0.11, 0.058),
  sniper: new THREE.Vector3(-0.032, -0.12, 0.056),
};

/**
 * Builds composite multi-part PBR weapon meshes oriented so that:
 * - Grip center sits at (0, 0, 0) in hand space
 * - Barrel points along -Y (which maps to +Z world forward when arm aims forward)
 * - Top rail / scope / sights face +Z (world up when arm aims forward)
 */
export function buildWeaponArsenalMeshes(onlyWeapons?: WeaponId[]): WeaponMeshSet {
  const mats = getSharedWeaponMats();
  const { gunmetal, darkSteel, polymer, walnut, oliveDrab, brass, fiberGreen, opticGlass, flashMat, flashCoreMat } = mats;

  const include = (id: WeaponId) => !onlyWeapons || onlyWeapons.includes(id);

  const createFlash = (scale: number): THREE.Group => {
    const fg = new THREE.Group();
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.062 * scale, 0.24 * scale, 6), flashMat);
    cone.rotation.x = Math.PI;
    cone.position.y = -0.11 * scale;
    const starA = new THREE.Mesh(new THREE.PlaneGeometry(0.24 * scale, 0.065 * scale), flashMat);
    const starB = new THREE.Mesh(new THREE.PlaneGeometry(0.065 * scale, 0.24 * scale), flashMat);
    starA.rotation.x = Math.PI / 2;
    starB.rotation.x = Math.PI / 2;
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.045 * scale, 8, 6), flashCoreMat);
    fg.add(cone, starA, starB, core);
    fg.visible = false;
    return fg;
  };

  const animParts: WeaponAnimParts = {};
  const unarmedGroup = new THREE.Group();

  // 1. Tactical Aluminum / Steel Bat
  const batGroup = new THREE.Group();
  if (include('bat')) {
    const gripTape = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.25, 10), polymer);
    gripTape.position.y = -0.05;
    const pommel = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.026, 10), gunmetal);
    pommel.position.y = 0.075;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.021, 0.58, 12), gunmetal);
    shaft.position.y = -0.45;
    const barrelTip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), darkSteel);
    barrelTip.scale.y = 0.65;
    barrelTip.position.y = -0.74;
    const accentBand = new THREE.Mesh(new THREE.CylinderGeometry(0.041, 0.041, 0.045, 12), brass);
    accentBand.position.y = -0.59;
    batGroup.add(gripTape, pommel, shaft, barrelTip, accentBand);
  }

  // 2. Viceroy 9mm Tactical Pistol (scaled ~1.18x for crisp third-person readability)
  const pistolGroup = new THREE.Group();
  if (include('pistol')) {
    const pGrip = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.05, 0.132), polymer);
    pGrip.position.set(0, 0.008, -0.026);
    pGrip.rotation.x = -0.22;
    const pMag = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.042, 0.12), darkSteel);
    pMag.position.set(0, 0.012, -0.034);
    pMag.rotation.x = -0.22;
    animParts.pistolMag = pMag;

    const pFrame = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.22, 0.042), polymer);
    pFrame.position.set(0, -0.078, 0.044);
    const pRailLight = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.068, 0.03), darkSteel);
    pRailLight.position.set(0, -0.16, 0.018);

    const pSlide = new THREE.Group();
    pSlide.position.set(0, -0.082, 0.082);
    const pSlideBody = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.24, 0.044), gunmetal);
    const pPort = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.024), brass);
    pPort.position.set(-0.015, 0.008, 0.012);
    const pFrontSight = new THREE.Mesh(new THREE.BoxGeometry(0.009, 0.014, 0.014), fiberGreen);
    pFrontSight.position.set(0, -0.105, 0.026);
    const pRearSight = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.014, 0.014), darkSteel);
    pRearSight.position.set(0, 0.105, 0.026);
    pSlide.add(pSlideBody, pPort, pFrontSight, pRearSight);
    animParts.pistolSlide = pSlide;

    const pBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.062, 10), darkSteel);
    pBarrel.position.set(0, -0.215, 0.082);
    const pTriggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.055, 0.038), polymer);
    pTriggerGuard.position.set(0, -0.055, 0.008);
    pistolGroup.add(pGrip, pMag, pFrame, pRailLight, pSlide, pBarrel, pTriggerGuard);
  }

  // 3. M4-V Tactical Assault Carbine (with M-LOK rail, foregrip, holo sight, cycling bolt, PMAG)
  const rifleGroup = new THREE.Group();
  if (include('rifle')) {
    const rGrip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.048, 0.12), polymer);
    rGrip.position.set(0, 0.01, -0.02);
    rGrip.rotation.x = -0.26;
    const rReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.26, 0.08), darkSteel);
    rReceiver.position.set(0, -0.082, 0.054);
    const rBolt = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.065, 0.024), brass);
    rBolt.position.set(-0.023, -0.085, 0.058);
    animParts.rifleBolt = rBolt;

    const rBuffer = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.2, 10), darkSteel);
    rBuffer.position.set(0, 0.11, 0.058);
    const rStock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.2, 0.115), polymer);
    rStock.position.set(0, 0.18, 0.042);

    const rMag = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.072, 0.165), gunmetal);
    rMag.position.set(0, -0.12, -0.052);
    rMag.rotation.x = 0.22;
    animParts.rifleMag = rMag;

    const rHandguard = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.036, 0.28, 8), polymer);
    rHandguard.position.set(0, -0.34, 0.064);
    const rForegrip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.019, 0.1, 8), polymer);
    rForegrip.position.set(0, -0.34, 0.008);
    rForegrip.rotation.x = 0.18;

    const rBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.28, 10), gunmetal);
    rBarrel.position.set(0, -0.57, 0.064);
    const rGasBlock = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.038, 0.052), darkSteel);
    rGasBlock.position.set(0, -0.49, 0.072);
    const rFlashHider = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.017, 0.058, 8), darkSteel);
    rFlashHider.position.set(0, -0.71, 0.064);

    const rOptic = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.1, 0.048), darkSteel);
    rOptic.position.set(0, -0.075, 0.116);
    const rOpticLens = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.104, 0.032), opticGlass);
    rOpticLens.position.copy(rOptic.position);

    rifleGroup.add(
      rGrip,
      rReceiver,
      rBolt,
      rBuffer,
      rStock,
      rMag,
      rHandguard,
      rForegrip,
      rBarrel,
      rGasBlock,
      rFlashHider,
      rOptic,
      rOpticLens,
    );
  }

  // 4. M870 Riot Tactical Shotgun (sliding walnut pump + side shell saddle)
  const shotgunGroup = new THREE.Group();
  if (include('shotgun')) {
    const sStock = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.29, 0.105), walnut);
    sStock.position.set(0, 0.11, 0.024);
    sStock.rotation.x = 0.16;
    const sReceiver = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.24, 0.076), darkSteel);
    sReceiver.position.set(0, -0.12, 0.056);
    const sPort = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.068, 0.026), gunmetal);
    sPort.position.set(-0.025, -0.12, 0.06);
    const sBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.019, 0.54, 10), gunmetal);
    sBarrel.position.set(0, -0.48, 0.072);
    const sTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.45, 10), darkSteel);
    sTube.position.set(0, -0.44, 0.04);
    const sPump = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.03, 0.21, 10), walnut);
    sPump.position.set(0, -0.36, 0.04);
    animParts.shotgunPump = sPump;
    const sSight = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), fiberGreen);
    sSight.position.set(0, -0.73, 0.094);
    shotgunGroup.add(sStock, sReceiver, sPort, sBarrel, sTube, sPump, sSight);
  }

  // 5. M24 Precision Sniper Rifle
  const sniperGroup = new THREE.Group();
  if (include('sniper')) {
    const snChassis = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.082), oliveDrab);
    snChassis.position.set(0, -0.12, 0.048);
    const snStock = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.24, 0.11), oliveDrab);
    snStock.position.set(0, 0.17, 0.034);
    const snCheek = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.12, 0.036), polymer);
    snCheek.position.set(0, 0.16, 0.096);
    const snMag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.075, 0.078), darkSteel);
    snMag.position.set(0, -0.14, -0.012);
    const snBoltHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.009, 0.055, 8), gunmetal);
    snBoltHandle.rotation.z = Math.PI / 2;
    snBoltHandle.position.set(-0.035, -0.08, 0.068);
    animParts.sniperBolt = snBoltHandle;

    const snBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.58, 12), gunmetal);
    snBarrel.position.set(0, -0.66, 0.07);
    const snBrake = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.074, 0.034), darkSteel);
    snBrake.position.set(0, -0.96, 0.07);
    const snBipod = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.16, 0.032), darkSteel);
    snBipod.position.set(0, -0.44, 0.006);

    const snScopeBody = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.029, 0.31, 12), darkSteel);
    snScopeBody.position.set(0, -0.14, 0.125);
    const snScopeLens = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.022, 0.316, 12), opticGlass);
    snScopeLens.position.copy(snScopeBody.position);
    sniperGroup.add(snChassis, snStock, snCheek, snMag, snBoltHandle, snBarrel, snBrake, snBipod, snScopeBody, snScopeLens);
  }

  const root = new THREE.Group();
  const sharedFlash = createFlash(1.15);
  root.add(unarmedGroup, batGroup, pistolGroup, rifleGroup, shotgunGroup, sniperGroup, sharedFlash);

  const meshes: Record<WeaponId, THREE.Group> = {
    unarmed: unarmedGroup,
    bat: batGroup,
    pistol: pistolGroup,
    rifle: rifleGroup,
    shotgun: shotgunGroup,
    sniper: sniperGroup,
  };

  const set: WeaponMeshSet = {
    root,
    meshes,
    muzzleFlash: sharedFlash,
    muzzlePositions: MUZZLE_POSITIONS,
    leftHandAnchors: LEFT_HAND_ANCHORS,
    ejectionPorts: EJECTION_PORTS,
    animParts,
  };
  setEquippedWeaponMesh(set, 'unarmed');
  return set;
}

export function setEquippedWeaponMesh(set: WeaponMeshSet, weapon: WeaponId): void {
  for (let i = 0; i < WEAPON_ORDER.length; i++) {
    const id = WEAPON_ORDER[i];
    set.meshes[id].visible = id === weapon;
  }
  set.muzzleFlash.position.copy(set.muzzlePositions[weapon]);
  set.muzzleFlash.visible = false;
  const flashScale = weapon === 'shotgun' ? 1.35 : weapon === 'sniper' ? 1.2 : weapon === 'pistol' ? 0.78 : 1.05;
  set.muzzleFlash.scale.setScalar(flashScale);
}

export interface BallisticHit {
  hit: boolean;
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  kind: 'npc' | 'vehicle' | 'prop' | 'world' | 'terrain' | 'water' | 'miss';
  npc?: NpcData;
  headshot?: boolean;
  vehicle?: VehicleData;
  prop?: DynamicProp;
}

const _hitPt = new THREE.Vector3();
const _hitNorm = new THREE.Vector3();

function intersectRayAabb(
  ox: number,
  oy: number,
  oz: number,
  invDx: number,
  invDy: number,
  invDz: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  maxDist: number,
): number {
  const tx1 = (minX - ox) * invDx;
  const tx2 = (maxX - ox) * invDx;
  let tMin = Math.min(tx1, tx2);
  let tMax = Math.max(tx1, tx2);

  const ty1 = (minY - oy) * invDy;
  const ty2 = (maxY - oy) * invDy;
  tMin = Math.max(tMin, Math.min(ty1, ty2));
  tMax = Math.min(tMax, Math.max(ty1, ty2));

  const tz1 = (minZ - oz) * invDz;
  const tz2 = (maxZ - oz) * invDz;
  tMin = Math.max(tMin, Math.min(tz1, tz2));
  tMax = Math.min(tMax, Math.max(tz1, tz2));

  if (tMax >= Math.max(0.05, tMin) && tMin > 0.05 && tMin < maxDist) {
    return tMin;
  }
  return Infinity;
}

function intersectRaySphere(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  cx: number,
  cy: number,
  cz: number,
  r: number,
  maxDist: number,
): number {
  const fx = ox - cx;
  const fy = oy - cy;
  const fz = oz - cz;
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const c = fx * fx + fy * fy + fz * fz - r * r;
  const disc = b * b - 4 * c;
  if (disc < 0) return Infinity;
  const t = (-b - Math.sqrt(disc)) * 0.5;
  if (t > 0.05 && t < maxDist) return t;
  return Infinity;
}

export function castBallisticRay(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  collidersOrGrid: AABB[] | SpatialColliderIndex,
  props: DynamicProp[],
  vehicles: VehicleData[],
  npcs: NpcData[],
  groundFn: (x: number, z: number) => number,
  ignorePlayerVehicle: VehicleData | null,
): BallisticHit {
  const ox = origin.x;
  const oy = origin.y;
  const oz = origin.z;
  const dx = dir.x;
  const dy = dir.y;
  const dz = dir.z;
  const invDx = Math.abs(dx) > 1e-6 ? 1 / dx : 1e9;
  const invDy = Math.abs(dy) > 1e-6 ? 1 / dy : 1e9;
  const invDz = Math.abs(dz) > 1e-6 ? 1 / dz : 1e9;

  let bestT = maxDist;
  let found = false;
  let hitKind: BallisticHit['kind'] = 'miss';
  let hitNpc: NpcData | undefined;
  let hitHeadshot = false;
  let hitVehicle: VehicleData | undefined;
  let hitProp: DynamicProp | undefined;

  // 1. Static Colliders via Spatial Hash Grid (Buildings, Bridges, Tunnels, Walls)
  const colliders =
    collidersOrGrid instanceof SpatialColliderIndex
      ? collidersOrGrid.queryRaySegment(ox, oz, dx, dz, maxDist)
      : collidersOrGrid;
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i];
    const t = intersectRayAabb(
      ox,
      oy,
      oz,
      invDx,
      invDy,
      invDz,
      b.minX,
      b.maxX,
      b.minY,
      b.maxY,
      b.minZ,
      b.maxZ,
      bestT,
    );
    if (t < bestT) {
      bestT = t;
      found = true;
      hitKind = 'world';
      _hitNorm.set(0, 1, 0);
    }
  }

  // 2. Dynamic Props & Explosive Barrels
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    if (p.exploded) continue;
    const t = intersectRaySphere(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      p.position.x,
      p.position.y,
      p.position.z,
      p.radius * 1.15,
      bestT,
    );
    if (t < bestT) {
      bestT = t;
      found = true;
      hitKind = 'prop';
      hitProp = p;
      hitNpc = undefined;
      hitVehicle = undefined;
    }
  }

  // 3. Vehicles (oriented bounding approximation)
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    if (v === ignorePlayerVehicle) continue;
    const c = Math.cos(-v.heading);
    const s = Math.sin(-v.heading);
    const rx = ox - v.position.x;
    const rz = oz - v.position.z;
    const lox = rx * c - rz * s;
    const loz = rx * s + rz * c;
    const ldx = dx * c - dz * s;
    const ldz = dx * s + dz * c;
    const lInvDx = Math.abs(ldx) > 1e-6 ? 1 / ldx : 1e9;
    const lInvDz = Math.abs(ldz) > 1e-6 ? 1 / ldz : 1e9;

    const t = intersectRayAabb(
      lox,
      oy,
      loz,
      lInvDx,
      invDy,
      lInvDz,
      -v.halfWidth,
      v.halfWidth,
      v.position.y + 0.05,
      v.position.y + v.height,
      -v.halfLength,
      v.halfLength,
      bestT,
    );
    if (t < bestT) {
      bestT = t;
      found = true;
      hitKind = 'vehicle';
      hitVehicle = v;
      hitNpc = undefined;
      hitProp = undefined;
    }
  }

  // 4. NPCs (Head & Body hitboxes)
  for (let i = 0; i < npcs.length; i++) {
    const n = npcs[i];
    if (n.downedTimer > 0) continue;
    const tHead = intersectRaySphere(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      n.position.x,
      n.position.y + 1.62,
      n.position.z,
      0.22,
      bestT,
    );
    if (tHead < bestT) {
      bestT = tHead;
      found = true;
      hitKind = 'npc';
      hitNpc = n;
      hitHeadshot = true;
      hitVehicle = undefined;
      hitProp = undefined;
    }

    const tBody = intersectRaySphere(
      ox,
      oy,
      oz,
      dx,
      dy,
      dz,
      n.position.x,
      n.position.y + 0.98,
      n.position.z,
      0.42,
      bestT,
    );
    if (tBody < bestT) {
      bestT = tBody;
      found = true;
      hitKind = 'npc';
      hitNpc = n;
      hitHeadshot = false;
      hitVehicle = undefined;
      hitProp = undefined;
    }
  }

  // 5. Continuous Terrain / Water Check (coarse march up to bestT)
  const stepDist = 4.0;
  const maxCheck = Math.min(bestT, maxDist);
  let prevY = oy;
  for (let t = 2.0; t <= maxCheck; t += stepDist) {
    const px = ox + dx * t;
    const py = oy + dy * t;
    const pz = oz + dz * t;
    const gy = groundFn(px, pz);
    const waterSurface = -0.22;
    const effectiveY = Math.max(gy, px > 105 || (pz > 118 && pz < 146) ? waterSurface : gy);
    if (py <= effectiveY && prevY >= effectiveY - 0.5) {
      let lo = Math.max(0.05, t - stepDist);
      let hi = t;
      for (let b = 0; b < 4; b++) {
        const mid = (lo + hi) * 0.5;
        const mx = ox + dx * mid;
        const my = oy + dy * mid;
        const mz = oz + dz * mid;
        const mgy = Math.max(groundFn(mx, mz), waterSurface);
        if (my <= mgy) hi = mid;
        else lo = mid;
      }
      if (hi < bestT) {
        bestT = hi;
        found = true;
        const wx = ox + dx * hi;
        const wz = oz + dz * hi;
        const landY = groundFn(wx, wz);
        hitKind = landY < -0.2 ? 'water' : 'terrain';
        hitNpc = undefined;
        hitVehicle = undefined;
        hitProp = undefined;
      }
      break;
    }
    prevY = py;
  }

  if (found) {
    _hitPt.set(ox + dx * bestT, oy + dy * bestT, oz + dz * bestT);
    _hitNorm.set(-dx, Math.max(0.25, -dy), -dz).normalize();
    return {
      hit: true,
      distance: bestT,
      point: _hitPt.clone(),
      normal: _hitNorm.clone(),
      kind: hitKind,
      npc: hitNpc,
      headshot: hitHeadshot,
      vehicle: hitVehicle,
      prop: hitProp,
    };
  }

  return {
    hit: false,
    distance: maxDist,
    point: new THREE.Vector3(ox + dx * maxDist, oy + dy * maxDist, oz + dz * maxDist),
    normal: new THREE.Vector3(0, 1, 0),
    kind: 'miss',
  };
}

