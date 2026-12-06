import * as THREE from 'three';

export type TimeOfDay = 'auto' | 'dawn' | 'noon' | 'sunset' | 'night';

export type WeatherType = 'clear' | 'rain' | 'storm';

export type GameMode = 'menu' | 'playing' | 'paused';

export type VehicleKind = 'car' | 'motorcycle' | 'truck' | 'bus' | 'helicopter' | 'airplane';

export type FacialExpression = 'neutral' | 'focus' | 'fierce' | 'shock';

export type BuildingCategory =
  | 'skyscraper'
  | 'hotel'
  | 'mall'
  | 'hospital'
  | 'residential'
  | 'park'
  | 'airport'
  | 'bridge';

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
  // Virtual joystick analog vector (-1..1)
  joyX: number;
  joyY: number;
  joyActive: boolean;
  // Camera look & zoom deltas accumulated from mouse/touch
  lookDeltaX: number;
  lookDeltaY: number;
  zoomDelta: number;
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
}

export interface VehicleData {
  id: number;
  kind: VehicleKind;
  variant?: 'coupe' | 'suv' | 'sedan';
  name: string;
  mesh: THREE.Group;
  wheels: THREE.Object3D[];
  frontPivots: THREE.Object3D[];
  steeringWheel?: THREE.Object3D;
  mainRotor?: THREE.Object3D;
  tailRotor?: THREE.Object3D;
  propellers?: THREE.Object3D[];
  bodyTiltGroup?: THREE.Object3D;
  headlights: THREE.MeshStandardMaterial[];
  taillights: THREE.MeshStandardMaterial[];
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
  hitFlash: number;
  expression: FacialExpression;
}

export interface PickupData {
  id: number;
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
    | 'pickup'
    | 'npc'
    | 'hostile'
    | 'mission';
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
  comboCount: number;
  actionLabel: string;
  playerX: number;
  playerZ: number;
  playerHeading: number;
  cameraYaw: number;
  entities: MinimapEntity[];
  timeOfDay: TimeOfDay;
  clockTimeStr: string;
  weather: WeatherType;
  mission: MissionState | null;
  muted: boolean;
  fps: number;
}
