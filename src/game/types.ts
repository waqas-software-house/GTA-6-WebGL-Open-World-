import * as THREE from 'three';

export type TimeOfDay = 'auto' | 'dawn' | 'noon' | 'sunset' | 'night';

export type WeatherType = 'clear' | 'rain' | 'storm';

export type GameMode = 'menu' | 'playing' | 'paused';

export type GraphicsTier = 'low' | 'medium' | 'high' | 'ultra';
export type GraphicsQualityMode = 'auto' | GraphicsTier;

export type VehicleKind = 'car' | 'motorcycle' | 'truck' | 'bus' | 'helicopter' | 'airplane' | 'boat';

export type VehicleRole = 'civilian' | 'police' | 'ambulance' | 'firetruck' | 'military';

export type FacialExpression = 'neutral' | 'focus' | 'fierce' | 'shock';

export type WeaponId = 'unarmed' | 'bat' | 'pistol' | 'rifle' | 'shotgun' | 'sniper';

export interface WeaponSpec {
  id: WeaponId;
  slotIndex: number;
  name: string;
  shortLabel: string;
  isFirearm: boolean;
  damage: number;
  range: number;
  fireRate: number;
  reloadTime: number;
  magSize: number;
  maxReserve: number;
  pellets: number;
  spread: number;
  adsSpread: number;
  recoilPitch: number;
  adsFov: number;
  auto: boolean;
  knockback: number;
}

export interface WeaponSlotState {
  id: WeaponId;
  ammoInMag: number;
  reserveAmmo: number;
  unlocked: boolean;
}

export type BuildingCategory =
  | 'skyscraper'
  | 'hotel'
  | 'mall'
  | 'hospital'
  | 'residential'
  | 'park'
  | 'airport'
  | 'bridge'
  | 'military'
  | 'industrial'
  | 'rural';

export interface BuildingFootprint {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  category: BuildingCategory;
  isPark?: boolean;
  isAirport?: boolean;
}

export interface InputState {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  ascend: boolean; // Helicopter/Plane climb or Brake
  descend: boolean; // Helicopter/Plane descend or Dodge
  jumpPressed: boolean;
  punchPressed: boolean;
  kickPressed: boolean;
  dodgePressed: boolean;
  blockHeld: boolean;
  interactPressed: boolean;
  hornPressed: boolean;
  fireHeld: boolean;
  aimHeld: boolean;
  reloadPressed: boolean;
  weaponSlotPressed: number; // -1 when idle, 0..5 to select weapon slot
  nextWeaponPressed: boolean;
  crouchHeld: boolean;
  crouchTogglePressed: boolean;
  // Virtual joystick analog vector (-1..1)
  joyX: number;
  joyY: number;
  joyActive: boolean;
  // Camera look & zoom deltas accumulated from mouse/touch
  lookDeltaX: number;
  lookDeltaY: number;
  zoomDelta: number;
  // Independent screen-space aiming reticle (-1..1 NDC) and pointer-lock state
  aimNdcX: number;
  aimNdcY: number;
  pointerLocked: boolean;
}

export interface AABB {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  tag?: string;
}

export interface DynamicProp {
  id: number;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  angularVelocity: THREE.Vector3;
  radius: number;
  halfHeight: number;
  mass: number;
  sleeping: boolean;
  hitFlash: number;
  explosive?: boolean;
  exploded?: boolean;
  health?: number;
}

export interface VehicleData {
  id: number;
  kind: VehicleKind;
  role: VehicleRole;
  variant?: 'coupe' | 'suv' | 'sedan';
  name: string;
  mesh: THREE.Group;
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  steeringWheel?: THREE.Object3D;
  driverDoorPivot?: THREE.Object3D;
  driverSeat?: THREE.Vector3;
  doorOpenTimer?: number;
  npcDriverMesh?: THREE.Object3D;
  watercraft?: boolean;
  mainRotor?: THREE.Object3D;
  tailRotor?: THREE.Object3D;
  propellers?: THREE.Object3D[];
  bodyTiltGroup?: THREE.Object3D;
  headlights: THREE.MeshStandardMaterial[];
  taillights: THREE.MeshStandardMaterial[];
  sirenLights: THREE.MeshStandardMaterial[];
  paintMaterials: THREE.MeshStandardMaterial[];
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  heading: number;
  pitch: number;
  roll: number;
  speed: number;
  verticalSpeed: number;
  rotorSpeed: number;
  steerAngle: number;
  halfWidth: number;
  halfLength: number;
  height: number;
  isTraffic: boolean;
  trafficAxis: 'x' | 'z';
  trafficDir: 1 | -1;
  trafficTargetSpeed: number;
  occupiedByPlayer: boolean;
  suspensionOffset: number;
  suspensionVel: number;
  suspensionPitch: number;
  suspensionRoll: number;
  health: number;
  maxHealth: number;
  destroyed: boolean;
  sirenActive: boolean;
  smokeTimer: number;
  emergencyTarget: THREE.Vector3 | null;
  deployTimer: number;
}

export interface NpcData {
  id: number;
  mesh: THREE.Group;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  heading: number;
  walkPhase: number;
  speed: number;
  health: number;
  maxHealth: number;
  stunTimer: number;
  fleeTimer: number;
  patrolTurnTimer: number;
  attackCooldown: number;
  isHostile: boolean;
  isPolice: boolean;
  isMilitary?: boolean;
  isMedic?: boolean;
  role?: 'pedestrian' | 'bench' | 'shopkeeper' | 'chat';
  seatPos?: THREE.Vector3;
  talkTimer?: number;
  weapon: WeaponId;
  fireCooldown: number;
  hitFlash: number;
  expression: FacialExpression;
  downedTimer: number;
}

export interface PickupData {
  id: number;
  kind: 'cash' | 'ammo' | 'health';
  mesh: THREE.Group;
  position: THREE.Vector3;
  amount: number;
  collected: boolean;
  respawnTimer: number;
}

export interface MissionCheckpoint {
  x: number;
  y: number;
  z: number;
  radius: number;
  label: string;
}

export interface MissionState {
  id: string;
  title: string;
  description: string;
  stepIndex: number;
  totalSteps: number;
  reward: number;
  active: boolean;
  target: MissionCheckpoint | null;
}

export interface MinimapEntity {
  x: number;
  z: number;
  type:
    | 'vehicle'
    | 'motorcycle'
    | 'truck'
    | 'bus'
    | 'helicopter'
    | 'airplane'
    | 'boat'
    | 'police_car'
    | 'emergency'
    | 'military'
    | 'pickup'
    | 'ammo'
    | 'npc'
    | 'hostile'
    | 'police'
    | 'mission';
}

export interface WeaponHudState {
  equipped: WeaponId;
  name: string;
  shortLabel: string;
  isFirearm: boolean;
  ammoInMag: number;
  magSize: number;
  reserveAmmo: number;
  isReloading: boolean;
  reloadProgress: number;
  isAiming: boolean;
  isCrouching: boolean;
  isSniperScoped: boolean;
  crosshairSpread: number;
  reticleX: number;
  reticleY: number;
  pointerLocked: boolean;
  targetStatus: 'none' | 'hostile' | 'npc' | 'vehicle' | 'explosive';
  slots: WeaponSlotState[];
}

export interface HudSnapshot {
  health: number;
  maxHealth: number;
  armor: number;
  stamina: number;
  cash: number;
  wantedLevel: number;
  speedKmh: number;
  altitudeM: number;
  inVehicle: boolean;
  vehicleKind: VehicleKind | null;
  vehicleName: string | null;
  nearbyVehicleName: string | null;
  nearbyVehicleKind: VehicleKind | null;
  district: string;
  interiorName: string | null;
  interactPrompt: string | null;
  ownedProperties: string[];
  outfitIndex: number;
  comboCount: number;
  actionLabel: string;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  cameraYaw: number;
  weapon: WeaponHudState;
  hitMarkerTimer: number;
  hitMarkerKill: boolean;
  emergencyActive: boolean;
  entities: MinimapEntity[];
  timeOfDay: TimeOfDay;
  clockTimeStr: string;
  weather: WeatherType;
  mission: MissionState | null;
  muted: boolean;
  fps: number;
  graphicsMode: GraphicsQualityMode;
  effectiveQuality: GraphicsTier;
}
