import * as THREE from 'three';
import { GltfAssetLibrary, GltfModelKey } from './gltfAssets';
import {
  BRIDGE_CENTERS_X,
  ROAD_CENTERS_X,
  ROAD_CENTERS_Z,
  WORLD_PLAY_MAX_X,
  WORLD_PLAY_MAX_Z,
  WORLD_PLAY_MIN_X,
  WORLD_PLAY_MIN_Z,
} from './terrain';
import { SpatialColliderIndex } from './physics';
import { createSeatedDriverProxy } from './character';
import { ProceduralTextureSet } from './textures';
import { AABB, VehicleData, VehicleKind, VehicleRole } from './types';

const _hoodPos = new THREE.Vector3();

function attachEmergencyLightbar(
  group: THREE.Group,
  role: VehicleRole,
  yOffset: number,
  zOffset = 0.05,
): [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] | undefined {
  if (role !== 'police' && role !== 'ambulance' && role !== 'firetruck') return undefined;

  const leftHex = role === 'police' ? 0xef4444 : 0xef4444;
  const rightHex = role === 'police' ? 0x3b82f6 : role === 'ambulance' ? 0xf8fafc : 0xf59e0b;

  const baseMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.4, metalness: 0.7 });
  const leftMat = new THREE.MeshStandardMaterial({
    color: leftHex,
    emissive: leftHex,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });
  const rightMat = new THREE.MeshStandardMaterial({
    color: rightHex,
    emissive: rightHex,
    emissiveIntensity: 0.25,
    roughness: 0.2,
  });

  const barBase = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.08, 0.34), baseMat);
  barBase.position.set(0, yOffset, zOffset);
  const leftLamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.28), leftMat);
  leftLamp.position.set(-0.32, yOffset + 0.06, zOffset);
  const rightLamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.28), rightMat);
  rightLamp.position.set(0.32, yOffset + 0.06, zOffset);

  group.add(barBase, leftLamp, rightLamp);

  // Add chrome roof ladder on firetrucks
  if (role === 'firetruck') {
    const ladderMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.85, roughness: 0.25 });
    const railL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 5.2), ladderMat);
    railL.position.set(-0.38, 3.12, -1.4);
    const railR = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 5.2), ladderMat);
    railR.position.set(0.38, 3.12, -1.4);
    group.add(railL, railR);
  }

  return [leftMat, rightMat];
}

interface VehicleSharedMats {
  glassMat: THREE.MeshStandardMaterial;
  carbonMat: THREE.MeshStandardMaterial;
  metalMat: THREE.MeshStandardMaterial;
  chromeMat: THREE.MeshStandardMaterial;
  tireMat: THREE.MeshStandardMaterial;
  interiorMat: THREE.MeshStandardMaterial;
  dashMat: THREE.MeshStandardMaterial;
  caliperMat: THREE.MeshStandardMaterial;
  stripeCache: Map<number, THREE.MeshStandardMaterial>;
  shadowMat: THREE.MeshBasicMaterial;
  shadowGeo: THREE.PlaneGeometry;
}

function hydrateVehicleFromGltf(
  assets: GltfAssetLibrary,
  modelKey: GltfModelKey,
  paintHex: number,
  role: VehicleRole,
  shared: VehicleSharedMats,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  shadowSize: [number, number],
) {
  const group = assets.getClone(modelKey);

  const shadow = new THREE.Mesh(shared.shadowGeo, shared.shadowMat);
  shadow.scale.set(shadowSize[0], shadowSize[1], 1);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  group.add(shadow);

  const isMilitary = role === 'military';
  const paintMat = isSoftwareGl
    ? new THREE.MeshStandardMaterial({
        color: paintHex,
        metalness: isMilitary ? 0.25 : 0.7,
        roughness: isMilitary ? 0.68 : 0.18,
      })
    : new THREE.MeshPhysicalMaterial({
        color: paintHex,
        metalness: isMilitary ? 0.25 : 0.76,
        roughness: isMilitary ? 0.66 : 0.14,
        clearcoat: isMilitary ? 0.15 : 1.0,
        clearcoatRoughness: 0.05,
        envMapIntensity: isMilitary ? 0.8 : 1.4,
      });
  const hlMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xe0f2fe,
    emissiveIntensity: 1.5,
    roughness: 0.1,
  });
  const tlMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xff1e42,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });

  const stripeHex =
    role === 'police'
      ? 0xf8fafc
      : role === 'ambulance'
        ? 0xdc2626
        : role === 'firetruck'
          ? 0xfacc15
          : isMilitary
            ? 0x2f3629
            : modelKey === 'heli_twin'
              ? 0xf59e0b
              : 0x0284c7;
  let stripeMat = shared.stripeCache.get(stripeHex);
  if (!stripeMat) {
    stripeMat = new THREE.MeshStandardMaterial({
      color: stripeHex,
      roughness: 0.24,
      metalness: 0.55,
    });
    shared.stripeCache.set(stripeHex, stripeMat);
  }

  const trailerMat = new THREE.MeshStandardMaterial({
    color: role === 'firetruck' ? 0xb91c1c : isMilitary ? 0x3f4a3c : 0xf1f5f9,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: role === 'firetruck' ? 0.28 : 0.46,
    metalness: 0.22,
  });

  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  const propellers: THREE.Object3D[] = [];
  let bodyTiltGroup: THREE.Object3D | undefined;
  let steeringWheel: THREE.Object3D | undefined;
  let driverDoorPivot: THREE.Object3D | undefined;
  let mainRotor: THREE.Object3D | undefined;
  let tailRotor: THREE.Object3D | undefined;

  group.traverse((obj) => {
    if (obj.name === 'bodyTiltGroup') bodyTiltGroup = obj;
    else if (obj.name === 'steeringWheel') steeringWheel = obj;
    else if (obj.name === 'driverDoorPivot') driverDoorPivot = obj;
    else if (obj.name === 'mainRotor') mainRotor = obj;
    else if (obj.name === 'tailRotor') tailRotor = obj;
    else if (obj.name.startsWith('frontPivot_')) frontPivots.push(obj);
    else if (obj.name.startsWith('wheel_')) wheels.push(obj);
    else if (obj.name.startsWith('propeller_')) propellers.push(obj);

    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      const mName = (mesh.material as THREE.Material | undefined)?.name || mesh.name || '';
      if (mName.includes('role_paint')) mesh.material = paintMat;
      else if (mName.includes('role_glass')) mesh.material = shared.glassMat;
      else if (mName.includes('role_carbon')) mesh.material = shared.carbonMat;
      else if (mName.includes('role_metal')) mesh.material = shared.metalMat;
      else if (mName.includes('role_chrome')) mesh.material = shared.chromeMat;
      else if (mName.includes('role_tire')) mesh.material = shared.tireMat;
      else if (mName.includes('role_interior')) mesh.material = shared.interiorMat;
      else if (mName.includes('role_dash')) mesh.material = shared.dashMat;
      else if (mName.includes('role_headlight')) mesh.material = hlMat;
      else if (mName.includes('role_taillight')) mesh.material = tlMat;
      else if (mName.includes('role_caliper')) mesh.material = shared.caliperMat;
      else if (mName.includes('role_stripe')) mesh.material = stripeMat;
      else if (mName.includes('role_trailer')) mesh.material = trailerMat;

      // Cast shadows only for outer shells and tires — saves ~70% of vehicle shadow pass draw calls
      const isShadowHull =
        mName.includes('role_paint') ||
        mName.includes('role_trailer') ||
        mName.includes('role_tire');
      mesh.castShadow = !isSoftwareGl && isShadowHull;
      mesh.receiveShadow = !isSoftwareGl && !mName.includes('role_glass');
    }
  });

  const barY = role === 'police' ? 1.52 : role === 'ambulance' ? 1.84 : 2.95;
  const barZ = role === 'firetruck' ? 2.2 : 0.05;
  const sirenLights = attachEmergencyLightbar(
    (bodyTiltGroup as THREE.Group) ?? group,
    role,
    barY,
    barZ,
  );

  const seatByModel: Record<GltfModelKey, [number, number, number]> = {
    car_coupe: [-0.36, 0.2, -0.22],
    car_sedan: [-0.36, 0.24, -0.18],
    car_suv: [-0.4, 0.36, -0.15],
    truck_semi: [-0.45, 1.24, 1.55],
    bus_metro: [-0.55, 0.62, 3.4],
    moto_superbike: [0, 0.42, -0.24],
    heli_twin: [-0.34, 0.54, 0.72],
    plane_jet: [-0.28, 1.15, 2.55],
    boat_speedboat: [-0.38, 0.28, -0.45],
  };
  const [sx, sy, sz] = seatByModel[modelKey];
  const driverSeat = new THREE.Vector3(sx, sy, sz);

  return {
    group,
    bodyTiltGroup,
    steeringWheel,
    driverDoorPivot,
    driverSeat,
    wheels,
    frontPivots,
    mainRotor,
    tailRotor,
    propellers,
    headlights: [hlMat],
    taillights: [tlMat],
    paintMaterials: [paintMat, trailerMat],
    sirenLights,
  };
}

export function spawnVehicles(
  scene: THREE.Scene,
  assets: GltfAssetLibrary,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  groundFn: (x: number, z: number) => number,
): VehicleData[] {
  const vehicles: VehicleData[] = [];
  let nextId = 1;

  const sharedMats: VehicleSharedMats = {
    glassMat: isSoftwareGl
      ? new THREE.MeshStandardMaterial({
          color: 0x0f172a,
          roughness: 0.05,
          metalness: 0.25,
          transparent: true,
          opacity: 0.3,
          depthWrite: false,
        })
      : new THREE.MeshPhysicalMaterial({
          color: 0x0c1524,
          roughness: 0.04,
          metalness: 0.16,
          clearcoat: 1.0,
          clearcoatRoughness: 0.03,
          envMapIntensity: 1.55,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
        }),
    carbonMat: new THREE.MeshStandardMaterial({
      map: textures.carbonMap,
      color: 0x27272a,
      roughness: 0.45,
      metalness: 0.28,
    }),
    metalMat: new THREE.MeshStandardMaterial({
      color: 0x71717a,
      normalMap: textures.brushedMetalNormal,
      normalScale: new THREE.Vector2(0.4, 0.4),
      roughness: 0.28,
      metalness: 0.88,
    }),
    chromeMat: new THREE.MeshStandardMaterial({
      color: 0xe4e4e7,
      roughness: 0.14,
      metalness: 0.94,
    }),
    tireMat: new THREE.MeshStandardMaterial({
      color: 0x151518,
      roughness: 0.88,
      metalness: 0.05,
    }),
    interiorMat: new THREE.MeshStandardMaterial({
      normalMap: textures.fabricNormal,
      color: 0x1e1e26,
      roughness: 0.68,
      metalness: 0.06,
    }),
    dashMat: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
    caliperMat: new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      roughness: 0.28,
      metalness: 0.45,
    }),
    stripeCache: new Map<number, THREE.MeshStandardMaterial>(),
    shadowMat: new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
    shadowGeo: new THREE.PlaneGeometry(1, 1),
  };

  const specs: Array<{
    kind: VehicleKind;
    role: VehicleRole;
    modelKey: GltfModelKey;
    name: string;
    x: number;
    z: number;
    heading: number;
    color: number;
    isTraffic: boolean;
    axis: 'x' | 'z';
    dir: 1 | -1;
    halfW: number;
    halfL: number;
    height: number;
    maxHealth: number;
    shadow: [number, number];
  }> = [
    // Hero & Parked Urban Fleet (Sports Coupes, Sedans, SUVs)
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Cheetah Vice GT', x: 5.2, z: 16, heading: 0, color: 0xff2a85, isTraffic: false, axis: 'z', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 260, shadow: [2.5, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Infernus Coastal', x: 64.5, z: -14, heading: Math.PI, color: 0x06b6d4, isTraffic: false, axis: 'z', dir: -1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 260, shadow: [2.5, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Banshee Sunset', x: -22, z: -5.2, heading: Math.PI / 2, color: 0xf59e0b, isTraffic: false, axis: 'x', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 260, shadow: [2.5, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Schafter Executive', x: 65.0, z: 10, heading: 0, color: 0x1e293b, isTraffic: false, axis: 'z', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 280, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Kuruma Galleria', x: -24, z: 65.2, heading: Math.PI / 2, color: 0x7c3aed, isTraffic: false, axis: 'x', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 280, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Turismo Estates', x: -30, z: 174.5, heading: Math.PI / 2, color: 0xdc2626, isTraffic: false, axis: 'x', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 260, shadow: [2.5, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_suv', name: 'Airport Shuttle SUV', x: -176, z: 155, heading: 0, color: 0x0f172a, isTraffic: false, axis: 'z', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, maxHealth: 340, shadow: [2.6, 5.2] },
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Route 66 Muscle', x: -22, z: -380, heading: -Math.PI / 2, color: 0xea580c, isTraffic: false, axis: 'x', dir: -1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 260, shadow: [2.5, 4.9] },

    // Police Interceptors (Patrol + Pursuit Units)
    { kind: 'car', role: 'police', modelKey: 'car_sedan', name: 'VCPD Interceptor 01', x: 56.4, z: -48, heading: 0, color: 0x0f172a, isTraffic: true, axis: 'z', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 330, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'police', modelKey: 'car_sedan', name: 'VCPD Interceptor 02', x: -3.6, z: -136, heading: 0, color: 0x0f172a, isTraffic: true, axis: 'z', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 330, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'police', modelKey: 'car_sedan', name: 'VCPD Interceptor 03', x: -108.4, z: 45, heading: Math.PI, color: 0x0f172a, isTraffic: true, axis: 'z', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 330, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'police', modelKey: 'car_sedan', name: 'VCPD Highway Unit', x: -64, z: -363.6, heading: -Math.PI / 2, color: 0x0f172a, isTraffic: true, axis: 'x', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 330, shadow: [2.4, 4.9] },

    // Emergency Medical & Fire Units (Dispatch toward explosions, fires & casualties)
    { kind: 'car', role: 'ambulance', modelKey: 'car_suv', name: 'Vice EMS Rescue 1', x: 14, z: 64.5, heading: Math.PI / 2, color: 0xf8fafc, isTraffic: false, axis: 'x', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, maxHealth: 360, shadow: [2.6, 5.2] },
    { kind: 'car', role: 'ambulance', modelKey: 'car_suv', name: 'Vice EMS Patrol 2', x: -56.4, z: 24, heading: 0, color: 0xf8fafc, isTraffic: true, axis: 'z', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, maxHealth: 360, shadow: [2.6, 5.2] },
    { kind: 'truck', role: 'firetruck', modelKey: 'truck_semi', name: 'VCFD Engine 04', x: 46, z: 63.6, heading: -Math.PI / 2, color: 0xdc2626, isTraffic: false, axis: 'x', dir: -1, halfW: 1.25, halfL: 4.5, height: 3.2, maxHealth: 520, shadow: [3.2, 9.6] },

    // Fort Horizon Military Fleet
    { kind: 'car', role: 'military', modelKey: 'car_suv', name: 'Crusader Mil-Spec', x: -332, z: -315, heading: Math.PI, color: 0x3f4a3c, isTraffic: false, axis: 'z', dir: -1, halfW: 1.08, halfL: 2.38, height: 1.72, maxHealth: 480, shadow: [2.6, 5.2] },
    { kind: 'truck', role: 'military', modelKey: 'truck_semi', name: 'Barracks Armored Hauler', x: -366, z: -372, heading: Math.PI / 2, color: 0x3f4a3c, isTraffic: false, axis: 'x', dir: 1, halfW: 1.25, halfL: 4.5, height: 3.2, maxHealth: 640, shadow: [3.2, 9.6] },
    { kind: 'helicopter', role: 'military', modelKey: 'heli_twin', name: 'Valkyrie Gunship', x: -302, z: -296, heading: Math.PI / 2, color: 0x364132, isTraffic: false, axis: 'z', dir: 1, halfW: 1.35, halfL: 2.8, height: 2.75, maxHealth: 450, shadow: [4.6, 7.2] },

    // Dynamic Grid-Turning & Highway Traffic (Sedans, Taxis, Coupes, SUVs, Commercial)
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Comet S2', x: -3.6, z: -85, heading: 0, color: 0x3b82f6, isTraffic: true, axis: 'z', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 240, shadow: [2.5, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Vice Metro Cab', x: 3.6, z: -32, heading: Math.PI, color: 0xfacc15, isTraffic: true, axis: 'z', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 240, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Vice Metro Cab', x: -75, z: -56.4, heading: Math.PI / 2, color: 0xfacc15, isTraffic: true, axis: 'x', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 240, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_suv', name: 'Granger XL', x: 3.6, z: 75, heading: Math.PI, color: 0x10b981, isTraffic: true, axis: 'z', dir: -1, halfW: 1.08, halfL: 2.38, height: 1.72, maxHealth: 300, shadow: [2.6, 5.2] },
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Elegy Retro', x: -85, z: 3.6, heading: Math.PI / 2, color: 0xe4e4e7, isTraffic: true, axis: 'x', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 240, shadow: [2.5, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Tailgater S', x: 42, z: -3.6, heading: -Math.PI / 2, color: 0x64748b, isTraffic: true, axis: 'x', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 240, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_suv', name: 'Expressway SUV', x: -115.6, z: -40, heading: 0, color: 0x6366f1, isTraffic: true, axis: 'z', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, maxHealth: 300, shadow: [2.6, 5.2] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Oracle XS', x: 56.4, z: 44, heading: 0, color: 0x0ea5e9, isTraffic: true, axis: 'z', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 240, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Coquette Classic', x: -63.6, z: 22, heading: 0, color: 0xbe123c, isTraffic: true, axis: 'z', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 240, shadow: [2.5, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Primo Touring', x: 25, z: 183.6, heading: -Math.PI / 2, color: 0x059669, isTraffic: true, axis: 'x', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 240, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_sedan', name: 'Tunnel Commuter', x: 3.6, z: -245, heading: Math.PI, color: 0x94a3b8, isTraffic: true, axis: 'z', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, maxHealth: 240, shadow: [2.4, 4.9] },
    { kind: 'car', role: 'civilian', modelKey: 'car_suv', name: 'Interstate Cruiser', x: -243.6, z: 42, heading: 0, color: 0x475569, isTraffic: true, axis: 'z', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, maxHealth: 300, shadow: [2.6, 5.2] },
    { kind: 'car', role: 'civilian', modelKey: 'car_coupe', name: 'Seaport GT', x: -60, z: 323.6, heading: Math.PI / 2, color: 0xf97316, isTraffic: true, axis: 'x', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, maxHealth: 240, shadow: [2.5, 4.9] },

    // Commercial Semi-Trucks & Metro Bus
    { kind: 'truck', role: 'civilian', modelKey: 'truck_semi', name: 'Phantom Hauler', x: -108.4, z: 25, heading: Math.PI, color: 0xdc2626, isTraffic: true, axis: 'z', dir: -1, halfW: 1.25, halfL: 4.5, height: 3.2, maxHealth: 450, shadow: [3.2, 9.6] },
    { kind: 'truck', role: 'civilian', modelKey: 'truck_semi', name: 'Seaport Freighter', x: -160, z: 316.4, heading: -Math.PI / 2, color: 0x0284c7, isTraffic: true, axis: 'x', dir: -1, halfW: 1.25, halfL: 4.5, height: 3.2, maxHealth: 450, shadow: [3.2, 9.6] },
    { kind: 'bus', role: 'civilian', modelKey: 'bus_metro', name: 'Vice Metro Transit', x: 56.4, z: -30, heading: 0, color: 0x0ea5e9, isTraffic: true, axis: 'z', dir: 1, halfW: 1.22, halfL: 4.6, height: 2.95, maxHealth: 420, shadow: [3.1, 9.8] },

    // Motorcycles
    { kind: 'motorcycle', role: 'civilian', modelKey: 'moto_superbike', name: 'PCJ-600 Vice', x: -5.4, z: 18, heading: 0.25, color: 0xef4444, isTraffic: false, axis: 'z', dir: 1, halfW: 0.45, halfL: 1.15, height: 1.05, maxHealth: 150, shadow: [1.1, 2.5] },
    { kind: 'motorcycle', role: 'civilian', modelKey: 'moto_superbike', name: 'Sanchez Coastal', x: 66.2, z: 18, heading: Math.PI, color: 0x10b981, isTraffic: false, axis: 'z', dir: -1, halfW: 0.45, halfL: 1.15, height: 1.05, maxHealth: 150, shadow: [1.1, 2.5] },

    // Flyable Executive Twin-Turbine Helicopters
    { kind: 'helicopter', role: 'civilian', modelKey: 'heli_twin', name: 'Maverick Vice', x: 132, z: -16, heading: -Math.PI / 2, color: 0x0ea5e9, isTraffic: false, axis: 'z', dir: 1, halfW: 1.35, halfL: 2.8, height: 2.75, maxHealth: 360, shadow: [4.6, 7.2] },
    { kind: 'helicopter', role: 'civilian', modelKey: 'heli_twin', name: 'Executive Air', x: -160, z: 45, heading: 0, color: 0x18181b, isTraffic: false, axis: 'z', dir: 1, halfW: 1.35, halfL: 2.8, height: 2.75, maxHealth: 360, shadow: [4.6, 7.2] },
    { kind: 'helicopter', role: 'civilian', modelKey: 'heli_twin', name: 'Emerald Summit Heli', x: -46, z: -235, heading: Math.PI, color: 0x0f766e, isTraffic: false, axis: 'z', dir: -1, halfW: 1.35, halfL: 2.8, height: 2.75, maxHealth: 360, shadow: [4.6, 7.2] },

    // Flyable Private Jet on Vice Airport Runway
    { kind: 'airplane', role: 'civilian', modelKey: 'plane_jet', name: 'Nimbus Business Jet', x: -142, z: 168, heading: Math.PI, color: 0xf8fafc, isTraffic: false, axis: 'z', dir: -1, halfW: 3.4, halfL: 4.8, height: 3.6, maxHealth: 480, shadow: [9.5, 11.0] },

    // Drivable Luxury Speedboats along East Coast Marina & Canal
    { kind: 'boat', role: 'civilian', modelKey: 'boat_speedboat', name: 'Squalo Offshore GT', x: 136, z: -24, heading: 0, color: 0xf8fafc, isTraffic: false, axis: 'z', dir: 1, halfW: 1.15, halfL: 3.1, height: 1.35, maxHealth: 320, shadow: [2.6, 6.4] },
    { kind: 'boat', role: 'civilian', modelKey: 'boat_speedboat', name: 'Jetmax Coastal', x: 124, z: 54, heading: 0, color: 0xff2a85, isTraffic: false, axis: 'z', dir: 1, halfW: 1.15, halfL: 3.1, height: 1.35, maxHealth: 320, shadow: [2.6, 6.4] },
    { kind: 'boat', role: 'civilian', modelKey: 'boat_speedboat', name: 'Marquis Canal Runner', x: 102, z: 132, heading: -Math.PI / 2, color: 0x06b6d4, isTraffic: false, axis: 'x', dir: -1, halfW: 1.15, halfL: 3.1, height: 1.35, maxHealth: 320, shadow: [2.6, 6.4] },
    { kind: 'boat', role: 'civilian', modelKey: 'boat_speedboat', name: 'Reefer South Bay', x: 128, z: 222, heading: Math.PI, color: 0xf59e0b, isTraffic: false, axis: 'z', dir: -1, halfW: 1.15, halfL: 3.1, height: 1.35, maxHealth: 320, shadow: [2.6, 6.4] },
  ];

  const driverShirtPalette = [0xf8fafc, 0x0ea5e9, 0xf43f5e, 0xf59e0b, 0x10b981, 0x64748b];
  for (const s of specs) {
    const built = hydrateVehicleFromGltf(
      assets,
      s.modelKey,
      s.color,
      s.role,
      sharedMats,
      textures,
      isSoftwareGl,
      s.shadow,
    );
    const isBoat = s.kind === 'boat';
    const y = isBoat ? -0.22 : groundFn(s.x, s.z);
    built.group.position.set(s.x, y, s.z);
    built.group.rotation.y = s.heading;
    scene.add(built.group);

    let npcDriverMesh: THREE.Object3D | undefined;
    if (s.isTraffic || s.role === 'police' || s.role === 'ambulance' || s.role === 'firetruck') {
      const shirtHex =
        s.role === 'police'
          ? 0x1e3a8a
          : s.role === 'ambulance'
            ? 0xe0f2fe
            : s.role === 'firetruck'
              ? 0xb91c1c
              : driverShirtPalette[nextId % driverShirtPalette.length];
      npcDriverMesh = createSeatedDriverProxy(shirtHex, s.role === 'police' || s.role === 'firetruck', true);
      npcDriverMesh.position.set(
        built.driverSeat.x,
        built.driverSeat.y + 0.12,
        built.driverSeat.z + 0.04,
      );
      ((built.bodyTiltGroup as THREE.Group) ?? built.group).add(npcDriverMesh);
    }

    const spd = s.isTraffic ? (s.kind === 'truck' || s.kind === 'bus' ? 8.5 : 11.2) : 0;
    vehicles.push({
      id: nextId++,
      kind: s.kind,
      role: s.role,
      name: s.name,
      mesh: built.group,
      bodyTiltGroup: built.bodyTiltGroup,
      steeringWheel: built.steeringWheel,
      driverDoorPivot: built.driverDoorPivot,
      driverSeat: built.driverSeat,
      doorOpenTimer: 0,
      npcDriverMesh,
      watercraft: isBoat,
      wheels: built.wheels,
      frontPivots: built.frontPivots,
      mainRotor: built.mainRotor,
      tailRotor: built.tailRotor,
      propellers: built.propellers,
      headlights: built.headlights,
      taillights: built.taillights,
      sirenLights: built.sirenLights ?? [],
      paintMaterials: built.paintMaterials,
      position: new THREE.Vector3(s.x, y, s.z),
      velocity: new THREE.Vector3(),
      heading: s.heading,
      pitch: 0,
      roll: 0,
      speed: spd,
      verticalSpeed: 0,
      rotorSpeed: 0,
      steerAngle: 0,
      halfWidth: s.halfW,
      halfLength: s.halfL,
      height: s.height,
      health: s.maxHealth,
      maxHealth: s.maxHealth,
      destroyed: false,
      sirenActive: false,
      smokeTimer: 0,
      emergencyTarget: null,
      deployTimer: 0,
      isTraffic: s.isTraffic,
      trafficAxis: s.axis,
      trafficDir: s.dir,
      trafficTargetSpeed: spd,
      occupiedByPlayer: false,
      suspensionOffset: 0,
      suspensionVel: 0,
      suspensionPitch: 0,
      suspensionRoll: 0,
    });
  }

  return vehicles;
}

export function charVehicleAppearance(v: VehicleData): void {
  if (v.paintMaterials) {
    for (const mat of v.paintMaterials) {
      mat.color.setHex(0x1b1b1f);
      mat.roughness = 0.92;
      mat.metalness = 0.08;
      if ('clearcoat' in mat) {
        (mat as THREE.MeshPhysicalMaterial).clearcoat = 0;
      }
    }
  }
  for (const h of v.headlights) h.emissiveIntensity = 0;
  for (const t of v.taillights) t.emissiveIntensity = 0;
  if (v.sirenLights && v.sirenLights.length >= 2) {
    v.sirenLights[0].emissiveIntensity = 0;
    v.sirenLights[1].emissiveIntensity = 0;
  }
}

export function updateVehicles(
  vehicles: VehicleData[],
  dt: number,
  elapsed: number,
  colliders: AABB[] | SpatialColliderIndex,
  playerInput: {
    throttle: number;
    steer: number;
    brake: boolean;
    ascend: boolean;
    descend: boolean;
  },
  playerPos: THREE.Vector3,
  wantedLevel: number,
  isNight: boolean,
  groundHeightFn: (x: number, z: number) => number,
  callbacks?: {
    onEmitSmoke?: (pos: THREE.Vector3, burning: boolean) => void;
    onVehicleExplode?: (v: VehicleData) => void;
    onPoliceEngage?: (v: VehicleData) => void;
    onFiretruckExtinguish?: (pos: THREE.Vector3) => void;
  },
  streamRadius = 560,
): void {
  const cullRadiusSq = Math.min(270, streamRadius * 0.72) ** 2;
  const parkCullRadiusSq = Math.min(240, streamRadius * 0.65) ** 2;

  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];
    const distSqToPlayer =
      (v.position.x - playerPos.x) * (v.position.x - playerPos.x) +
      (v.position.z - playerPos.z) * (v.position.z - playerPos.z);

    const sirenOn =
      !v.destroyed &&
      (v.sirenActive ||
        (v.role === 'police' && wantedLevel >= 1 && !v.occupiedByPlayer) ||
        ((v.role === 'ambulance' || v.role === 'firetruck') && Boolean(v.emergencyTarget) && !v.occupiedByPlayer));

    const isVisible = v.occupiedByPlayer || distSqToPlayer <= cullRadiusSq;
    v.mesh.visible = isVisible;

    // Stationary parked/distant vehicles outside stream radius skip simulation entirely
    if (
      !v.occupiedByPlayer &&
      !sirenOn &&
      !v.isTraffic &&
      Math.abs(v.speed) < 0.05 &&
      Math.abs(v.verticalSpeed) < 0.05 &&
      distSqToPlayer > parkCullRadiusSq
    ) {
      continue;
    }

    if (v.deployTimer > 0) v.deployTimer = Math.max(0, v.deployTimer - dt);

    // Damage smoke & fire state check
    if (!v.destroyed && v.health <= 0) {
      v.destroyed = true;
      v.sirenActive = false;
      v.speed *= 0.25;
      charVehicleAppearance(v);
      callbacks?.onVehicleExplode?.(v);
    }

    if (!v.destroyed && v.health < v.maxHealth * 0.55 && !v.mesh.userData.scuffed) {
      v.mesh.userData.scuffed = true;
      if (v.paintMaterials) {
        for (let m = 0; m < v.paintMaterials.length; m++) {
          const mat = v.paintMaterials[m];
          mat.roughness = Math.min(0.68, mat.roughness + 0.26);
          if ('clearcoat' in mat) {
            (mat as THREE.MeshPhysicalMaterial).clearcoat = 0.35;
          }
        }
      }
    }

    if (isVisible && !v.destroyed && v.health < v.maxHealth * 0.45) {
      v.smokeTimer -= dt;
      if (v.smokeTimer <= 0) {
        const isCritical = v.health < v.maxHealth * 0.22;
        v.smokeTimer = isCritical ? 0.14 : 0.28;
        _hoodPos.set(
          v.position.x + Math.sin(v.heading) * (v.halfLength * 0.55),
          v.position.y + v.height * 0.65,
          v.position.z + Math.cos(v.heading) * (v.halfLength * 0.55),
        );
        callbacks?.onEmitSmoke?.(_hoodPos, isCritical);
        if (isCritical) {
          v.health -= 8 * dt;
        }
      }
    }

    if (v.npcDriverMesh) {
      v.npcDriverMesh.visible = !v.occupiedByPlayer && !v.destroyed;
    }

    if (v.driverDoorPivot) {
      if (v.doorOpenTimer && v.doorOpenTimer > 0) {
        v.doorOpenTimer = Math.max(0, v.doorOpenTimer - dt);
      }
      const targetDoorAngle = v.doorOpenTimer && v.doorOpenTimer > 0 ? 1.04 : 0;
      v.driverDoorPivot.rotation.y = THREE.MathUtils.lerp(
        v.driverDoorPivot.rotation.y,
        targetDoorAngle,
        1 - Math.exp(-12 * dt),
      );
    }

    // Siren lightbar & headlight emissive animation (only when visible)
    if (isVisible) {
      if (v.sirenLights && v.sirenLights.length >= 2) {
        if (sirenOn) {
          const phase = Math.sin(elapsed * 14 + v.id) > 0;
          v.sirenLights[0].emissiveIntensity = phase ? 3.8 : 0.2;
          v.sirenLights[1].emissiveIntensity = phase ? 0.2 : 3.8;
        } else {
          v.sirenLights[0].emissiveIntensity = 0.15;
          v.sirenLights[1].emissiveIntensity = 0.15;
        }
      }

      if (!v.destroyed) {
        for (let h = 0; h < v.headlights.length; h++) {
          v.headlights[h].emissiveIntensity = isNight ? 2.8 : 1.0;
        }
      }
    }

    // 0. WATERCRAFT / SPEEDBOAT PHYSICS
    if (v.kind === 'boat') {
      if (v.destroyed) {
        v.speed *= Math.exp(-2.8 * dt);
      } else if (v.occupiedByPlayer) {
        if (playerInput.throttle > 0.05) v.speed += playerInput.throttle * 19.5 * dt;
        else if (playerInput.throttle < -0.05) v.speed += playerInput.throttle * 11.5 * dt;
        else v.speed *= Math.exp(-1.15 * dt);
        if (playerInput.brake) v.speed *= Math.exp(-3.4 * dt);
        v.speed = THREE.MathUtils.clamp(v.speed, -7.5, 31.0);

        const targetSteer = -playerInput.steer * 0.65;
        v.steerAngle = THREE.MathUtils.lerp(v.steerAngle, targetSteer, 1 - Math.exp(-9 * dt));
        const turnFactor = THREE.MathUtils.clamp(Math.abs(v.speed) / 4.2, 0.25, 1);
        const dirSign = v.speed >= -0.1 ? 1 : -1;
        v.heading += v.steerAngle * turnFactor * dirSign * 2.1 * dt;
      } else {
        v.speed *= Math.exp(-1.8 * dt);
        v.steerAngle = THREE.MathUtils.lerp(v.steerAngle, 0, 1 - Math.exp(-5 * dt));
      }

      v.position.x += Math.sin(v.heading) * v.speed * dt;
      v.position.z += Math.cos(v.heading) * v.speed * dt;

      // Keep watercraft inside the open ocean east of beach (x >= 114) or inside the coastal canal (z: 121..143)
      const inCanalCorridor = v.position.z >= 121 && v.position.z <= 143 && v.position.x >= -260;
      if (!inCanalCorridor && v.position.x < 114) {
        v.position.x = 114;
        v.speed *= -0.3;
      }
      v.position.x = THREE.MathUtils.clamp(v.position.x, -260, WORLD_PLAY_MAX_X + 180);
      v.position.z = THREE.MathUtils.clamp(v.position.z, WORLD_PLAY_MIN_Z + 20, WORLD_PLAY_MAX_Z - 20);

      const waveY =
        -0.24 +
        Math.sin(v.position.x * 0.13 + elapsed * 1.95) * 0.15 +
        Math.cos(v.position.z * 0.11 + elapsed * 1.4) * 0.1;
      v.position.y = THREE.MathUtils.lerp(v.position.y, waveY, 1 - Math.exp(-8 * dt));

      const spdRatio = THREE.MathUtils.clamp(Math.abs(v.speed) / 22, 0, 1);
      v.pitch = THREE.MathUtils.lerp(
        v.pitch,
        -spdRatio * 0.095 + Math.cos(elapsed * 1.9 + v.id) * 0.018,
        1 - Math.exp(-6 * dt),
      );
      v.roll = THREE.MathUtils.lerp(
        v.roll,
        v.steerAngle * spdRatio * 0.26 + Math.sin(elapsed * 1.5 + v.id) * 0.025,
        1 - Math.exp(-6 * dt),
      );

      if (v.propellers) {
        for (const prop of v.propellers) {
          prop.rotation.z += (v.occupiedByPlayer ? 6 + Math.abs(v.speed) * 2.2 : 0) * dt;
        }
      }
      if (v.steeringWheel) {
        v.steeringWheel.rotation.z = -v.steerAngle * 2.0;
      }
      v.mesh.position.copy(v.position);
      v.mesh.rotation.y = v.heading;
      if (v.bodyTiltGroup) {
        v.bodyTiltGroup.rotation.x = v.pitch;
        v.bodyTiltGroup.rotation.z = v.roll;
      }
      continue;
    }

    // 1. HELICOPTER FLIGHT PHYSICS
    if (v.kind === 'helicopter') {
      const targetRotor = v.occupiedByPlayer && !v.destroyed ? 28.0 : 0.0;
      v.rotorSpeed = THREE.MathUtils.lerp(
        v.rotorSpeed,
        targetRotor,
        1 - Math.exp((v.occupiedByPlayer && !v.destroyed ? -1.8 : -0.8) * dt),
      );
      if (v.mainRotor) v.mainRotor.rotation.y += v.rotorSpeed * dt;
      if (v.tailRotor) v.tailRotor.rotation.x += v.rotorSpeed * 1.4 * dt;

      const supportY = Math.max(0, groundHeightFn(v.position.x, v.position.z));
      const isAirborne = v.position.y > supportY + 0.14;

      if (v.occupiedByPlayer && !v.destroyed) {
        const canFly = v.rotorSpeed > 13.0;
        let targetVert = 0;
        if (canFly) {
          if (playerInput.ascend) targetVert = 12.5;
          else if (playerInput.descend) targetVert = -10.5;
        }
        v.verticalSpeed = THREE.MathUtils.lerp(v.verticalSpeed, targetVert, 1 - Math.exp(-3.8 * dt));
        v.position.y += v.verticalSpeed * dt;

        const targetSpeed = isAirborne ? playerInput.throttle * 38.0 : 0;
        v.speed = THREE.MathUtils.lerp(v.speed, targetSpeed, 1 - Math.exp(-2.2 * dt));
        v.heading -= playerInput.steer * (isAirborne ? 1.85 : 0.5) * dt;

        const targetPitch = isAirborne ? playerInput.throttle * 0.24 : 0;
        const targetRoll = isAirborne ? playerInput.steer * 0.28 : 0;
        v.pitch = THREE.MathUtils.lerp(v.pitch, targetPitch, 1 - Math.exp(-5.0 * dt));
        v.roll = THREE.MathUtils.lerp(v.roll, targetRoll, 1 - Math.exp(-5.0 * dt));
      } else {
        if (v.position.y > supportY) {
          v.verticalSpeed -= 14 * dt;
          v.position.y += v.verticalSpeed * dt;
        }
        v.speed *= Math.exp(-3.0 * dt);
        v.pitch = THREE.MathUtils.lerp(v.pitch, 0, 1 - Math.exp(-6 * dt));
        v.roll = THREE.MathUtils.lerp(v.roll, 0, 1 - Math.exp(-6 * dt));
      }

      v.position.x += Math.sin(v.heading) * v.speed * dt;
      v.position.z += Math.cos(v.heading) * v.speed * dt;
      v.position.x = THREE.MathUtils.clamp(v.position.x, WORLD_PLAY_MIN_X - 40, WORLD_PLAY_MAX_X + 60);
      v.position.z = THREE.MathUtils.clamp(v.position.z, WORLD_PLAY_MIN_Z - 40, WORLD_PLAY_MAX_Z + 40);
      v.position.y = THREE.MathUtils.clamp(v.position.y, supportY, 145);

      if (v.position.y <= supportY + 0.02) {
        v.position.y = supportY;
        v.verticalSpeed = Math.max(0, v.verticalSpeed);
      }

      if (v.position.y < 52) {
        const nearbyHeliCols =
          colliders instanceof SpatialColliderIndex
            ? colliders.queryNear(v.position.x, v.position.z, 3.2)
            : colliders;
        for (let c = 0; c < nearbyHeliCols.length; c++) {
          const b = nearbyHeliCols[c];
          if (b.tag !== 'building' || v.position.y >= b.maxY - 0.3 || v.position.y + v.height <= b.minY + 0.2) continue;
          const cx = THREE.MathUtils.clamp(v.position.x, b.minX, b.maxX);
          const cz = THREE.MathUtils.clamp(v.position.z, b.minZ, b.maxZ);
          const dx = v.position.x - cx;
          const dz = v.position.z - cz;
          const dSq = dx * dx + dz * dz;
          if (dSq < 2.4 * 2.4 && dSq > 0.0001) {
            const d = Math.sqrt(dSq);
            v.position.x = cx + (dx / d) * 2.4;
            v.position.z = cz + (dz / d) * 2.4;
            v.speed *= 0.25;
          }
        }
      }

      v.mesh.position.copy(v.position);
      v.mesh.rotation.y = v.heading;
      if (v.bodyTiltGroup) {
        v.bodyTiltGroup.rotation.x = v.pitch;
        v.bodyTiltGroup.rotation.z = v.roll;
      }
      continue;
    }

    // 2. AIRPLANE AERODYNAMIC FLIGHT PHYSICS
    if (v.kind === 'airplane') {
      const targetFan = v.occupiedByPlayer && !v.destroyed ? 22 + Math.abs(v.speed) * 0.9 : 0;
      v.rotorSpeed = THREE.MathUtils.lerp(v.rotorSpeed, targetFan, 1 - Math.exp(-3 * dt));
      if (v.propellers) {
        for (const prop of v.propellers) prop.rotation.z += v.rotorSpeed * dt;
      }

      const supportY = Math.max(0, groundHeightFn(v.position.x, v.position.z));
      const isAirborne = v.position.y > supportY + 0.2;

      if (v.occupiedByPlayer && !v.destroyed) {
        if (playerInput.throttle > 0.05) {
          v.speed += playerInput.throttle * 26.0 * dt;
        } else if (playerInput.throttle < -0.05) {
          v.speed -= 18.0 * dt;
        } else if (!isAirborne) {
          v.speed *= Math.exp(-0.8 * dt);
        }
        if (playerInput.brake && !isAirborne) v.speed *= Math.exp(-3.2 * dt);
        v.speed = THREE.MathUtils.clamp(v.speed, -6, 65);

        const liftFactor = THREE.MathUtils.clamp((v.speed - 14) / 20, 0, 1);
        let targetPitch = 0;
        if (playerInput.ascend && liftFactor > 0.2) targetPitch = -0.34 * liftFactor;
        else if (playerInput.descend && isAirborne) targetPitch = 0.28;
        v.pitch = THREE.MathUtils.lerp(v.pitch, targetPitch, 1 - Math.exp(-3.5 * dt));

        if (isAirborne || (playerInput.ascend && liftFactor > 0.35)) {
          const climbRate = -Math.sin(v.pitch) * v.speed - (1 - liftFactor) * 9.5;
          v.verticalSpeed = THREE.MathUtils.lerp(v.verticalSpeed, climbRate, 1 - Math.exp(-4 * dt));
          v.position.y += v.verticalSpeed * dt;
        }

        const turnRate = isAirborne ? 1.15 : THREE.MathUtils.clamp(Math.abs(v.speed) / 10, 0, 1) * 1.1;
        v.heading -= playerInput.steer * turnRate * dt;
        const targetRoll = isAirborne ? playerInput.steer * 0.45 : 0;
        v.roll = THREE.MathUtils.lerp(v.roll, targetRoll, 1 - Math.exp(-4.5 * dt));
      } else {
        v.speed *= Math.exp(-1.5 * dt);
        if (v.position.y > supportY) {
          v.verticalSpeed -= 12 * dt;
          v.position.y += v.verticalSpeed * dt;
        }
        v.pitch = THREE.MathUtils.lerp(v.pitch, 0, 1 - Math.exp(-4 * dt));
        v.roll = THREE.MathUtils.lerp(v.roll, 0, 1 - Math.exp(-4 * dt));
      }

      v.position.x += Math.sin(v.heading) * v.speed * dt;
      v.position.z += Math.cos(v.heading) * v.speed * dt;
      v.position.x = THREE.MathUtils.clamp(v.position.x, WORLD_PLAY_MIN_X - 80, WORLD_PLAY_MAX_X + 120);
      v.position.z = THREE.MathUtils.clamp(v.position.z, WORLD_PLAY_MIN_Z - 80, WORLD_PLAY_MAX_Z + 80);
      v.position.y = THREE.MathUtils.clamp(v.position.y, supportY, 170);
      if (v.position.y <= supportY + 0.02) {
        v.position.y = supportY;
        v.verticalSpeed = Math.max(0, v.verticalSpeed);
      }

      const wDelta = (v.speed * dt) / 0.3;
      for (const w of v.wheels) w.rotation.x += wDelta;

      v.mesh.position.copy(v.position);
      v.mesh.rotation.y = v.heading;
      if (v.bodyTiltGroup) {
        v.bodyTiltGroup.rotation.x = v.pitch;
        v.bodyTiltGroup.rotation.z = v.roll;
      }
      continue;
    }

    // 3. GROUND VEHICLES (Cars, Police, EMS, Firetruck, Military, Trucks, Buses, Motorcycles)
    const isMoto = v.kind === 'motorcycle';
    const isHeavy = v.kind === 'truck' || v.kind === 'bus';
    const maxSpeed = isMoto ? 38.0 : v.role === 'police' ? 37.5 : isHeavy ? 25.0 : 35.0;
    const accel = isMoto ? 28.0 : v.role === 'police' ? 26.5 : isHeavy ? 14.5 : 24.0;
    const prevSpeed = v.speed;

    if (v.destroyed) {
      v.speed *= Math.exp(-4.5 * dt);
      v.steerAngle = THREE.MathUtils.lerp(v.steerAngle, 0, 1 - Math.exp(-6 * dt));
    } else if (v.occupiedByPlayer) {
      if (playerInput.throttle > 0.05) {
        v.speed += playerInput.throttle * accel * dt;
      } else if (playerInput.throttle < -0.05) {
        if (v.speed > 1.5) v.speed -= 36.0 * dt;
        else v.speed += playerInput.throttle * 14.0 * dt;
      } else {
        v.speed *= Math.exp(-1.7 * dt);
      }
      if (playerInput.brake) {
        v.speed *= Math.exp(-5.8 * dt);
      }
      v.speed = THREE.MathUtils.clamp(v.speed, -10.0, maxSpeed);

      const targetSteer = -playerInput.steer * (isMoto ? 0.62 : isHeavy ? 0.42 : 0.54);
      v.steerAngle = THREE.MathUtils.lerp(v.steerAngle, targetSteer, 1 - Math.exp(-13 * dt));

      const turnFactor = THREE.MathUtils.clamp(Math.abs(v.speed) / 5.5, 0, 1);
      const dirSign = v.speed >= -0.1 ? 1 : -1;
      v.heading += v.steerAngle * turnFactor * dirSign * (isMoto ? 3.5 : isHeavy ? 2.1 : 3.0) * dt;

      for (let t = 0; t < v.taillights.length; t++) {
        v.taillights[t].emissiveIntensity =
          playerInput.throttle < -0.05 || playerInput.brake ? 3.2 : 1.4;
      }
    } else if (v.role === 'police' && wantedLevel >= 1) {
      // Police Cruiser active pursuit toward player!
      v.sirenActive = true;
      const toPX = playerPos.x - v.position.x;
      const toPZ = playerPos.z - v.position.z;
      const dist = Math.hypot(toPX, toPZ);
      const desiredHeading = Math.atan2(toPX, toPZ);
      const diff = Math.atan2(Math.sin(desiredHeading - v.heading), Math.cos(desiredHeading - v.heading));
      v.steerAngle = THREE.MathUtils.clamp(diff * 1.1, -0.52, 0.52);

      if (dist > 14) {
        const pursuitSpeed = Math.min(24 + wantedLevel * 2.2, 33);
        v.speed = THREE.MathUtils.lerp(v.speed, pursuitSpeed, 1 - Math.exp(-2.8 * dt));
        v.heading += v.steerAngle * Math.min(1, Math.abs(v.speed) / 5) * 2.6 * dt;
      } else {
        v.speed = THREE.MathUtils.lerp(v.speed, 0, 1 - Math.exp(-5 * dt));
        if (v.deployTimer <= 0) {
          v.deployTimer = 10;
          callbacks?.onPoliceEngage?.(v);
        }
      }
    } else if ((v.role === 'ambulance' || v.role === 'firetruck') && v.emergencyTarget) {
      // Emergency Services responding to active incident
      v.sirenActive = true;
      const toEX = v.emergencyTarget.x - v.position.x;
      const toEZ = v.emergencyTarget.z - v.position.z;
      const dist = Math.hypot(toEX, toEZ);
      if (dist > 15) {
        const desiredHeading = Math.atan2(toEX, toEZ);
        const diff = Math.atan2(Math.sin(desiredHeading - v.heading), Math.cos(desiredHeading - v.heading));
        v.steerAngle = THREE.MathUtils.clamp(diff * 0.95, -0.45, 0.45);
        v.speed = THREE.MathUtils.lerp(v.speed, 18.5, 1 - Math.exp(-2.2 * dt));
        v.heading += v.steerAngle * Math.min(1, Math.abs(v.speed) / 5) * 2.1 * dt;
      } else {
        v.speed = THREE.MathUtils.lerp(v.speed, 0, 1 - Math.exp(-5 * dt));
        if (v.role === 'firetruck') {
          callbacks?.onFiretruckExtinguish?.(v.position);
        }
        if (v.deployTimer <= 0) {
          v.deployTimer = 7.5;
          if (v.role === 'ambulance') {
            v.emergencyTarget = null;
            v.sirenActive = false;
          }
        }
      }
    } else if (v.isTraffic) {
      v.sirenActive = false;
      let blocked = false;
      const fwdX = Math.sin(v.heading);
      const fwdZ = Math.cos(v.heading);

      const pdx = playerPos.x - v.position.x;
      const pdz = playerPos.z - v.position.z;
      const pDot = pdx * fwdX + pdz * fwdZ;
      const pSide = Math.abs(pdx * fwdZ - pdz * fwdX);
      if (pDot > 0 && pDot < 13 && pSide < 2.8) blocked = true;

      for (let j = 0; j < vehicles.length; j++) {
        if (i === j || vehicles[j].kind === 'helicopter' || vehicles[j].kind === 'airplane') continue;
        const o = vehicles[j];
        const odx = o.position.x - v.position.x;
        const odz = o.position.z - v.position.z;
        const oDot = odx * fwdX + odz * fwdZ;
        const oSide = Math.abs(odx * fwdZ - odz * fwdX);
        if (oDot > 0 && oDot < 13.5 && oSide < 2.9) {
          blocked = true;
          break;
        }
      }

      // Autonomous Avenue Grid Intersection Turning
      if (!blocked && !isHeavy && v.position.z < 105 && v.position.z > -108) {
        if (v.trafficAxis === 'z') {
          for (let r = 0; r < ROAD_CENTERS_Z.length; r++) {
            const rz = ROAD_CENTERS_Z[r];
            if (rz > 90 || rz < -115) continue;
            if (Math.abs(v.position.z - rz) < 0.35 && ((v.id + Math.floor(rz)) % 7 === 0)) {
              const turnDir: 1 | -1 = v.position.x > 40 ? -1 : v.position.x < -80 ? 1 : v.id % 2 === 0 ? 1 : -1;
              v.trafficAxis = 'x';
              v.trafficDir = turnDir;
              v.heading = turnDir === 1 ? Math.PI / 2 : -Math.PI / 2;
              v.position.z = rz + (turnDir === 1 ? 3.6 : -3.6);
              break;
            }
          }
        } else {
          for (let r = 0; r < ROAD_CENTERS_X.length; r++) {
            const rx = ROAD_CENTERS_X[r];
            if (!BRIDGE_CENTERS_X.includes(rx)) continue;
            if (Math.abs(v.position.x - rx) < 0.35 && ((v.id + Math.floor(rx)) % 5 === 0)) {
              const turnDir: 1 | -1 = v.position.z > 40 ? -1 : 1;
              v.trafficAxis = 'z';
              v.trafficDir = turnDir;
              v.heading = turnDir === 1 ? 0 : Math.PI;
              v.position.x = rx + (turnDir === 1 ? -3.6 : 3.6);
              break;
            }
          }
        }
      }

      const desired = blocked ? 0 : v.trafficTargetSpeed;
      v.speed = THREE.MathUtils.lerp(v.speed, desired, 1 - Math.exp((blocked ? -7 : -2.5) * dt));
      v.steerAngle = THREE.MathUtils.lerp(v.steerAngle, 0, 1 - Math.exp(-8 * dt));
      for (let t = 0; t < v.taillights.length; t++) {
        v.taillights[t].emissiveIntensity = blocked ? 2.8 : 1.1;
      }
    } else {
      v.speed *= Math.exp(-4.5 * dt);
    }

    // Spring suspension bounce + acceleration pitch + cornering roll
    const accelDelta = (v.speed - prevSpeed) / Math.max(dt, 0.001);
    const targetPitch = THREE.MathUtils.clamp(-accelDelta * (isHeavy ? 0.0015 : 0.0024), -0.07, 0.07);
    const speedRatio = THREE.MathUtils.clamp(Math.abs(v.speed) / 22, 0, 1);
    const targetRoll = isMoto
      ? -v.steerAngle * speedRatio * 0.65
      : v.steerAngle * speedRatio * (isHeavy ? 0.1 : 0.14);
    v.suspensionPitch = THREE.MathUtils.lerp(v.suspensionPitch, targetPitch, 1 - Math.exp(-10 * dt));
    v.suspensionRoll = THREE.MathUtils.lerp(v.suspensionRoll, targetRoll, 1 - Math.exp(-10 * dt));

    v.position.x += Math.sin(v.heading) * v.speed * dt;
    v.position.z += Math.cos(v.heading) * v.speed * dt;

    if (v.isTraffic && !v.occupiedByPlayer && !v.sirenActive) {
      if (v.position.z > 345) v.position.z = -355;
      if (v.position.z < -365) v.position.z = 340;
      if (v.position.x > 64 && v.trafficAxis === 'x') v.position.x = -240;
      if (v.position.x < -250 && v.trafficAxis === 'x') v.position.x = 62;
    } else {
      v.position.x = THREE.MathUtils.clamp(v.position.x, WORLD_PLAY_MIN_X + 5, WORLD_PLAY_MAX_X - 5);
      v.position.z = THREE.MathUtils.clamp(v.position.z, WORLD_PLAY_MIN_Z + 5, WORLD_PLAY_MAX_Z - 5);
    }

    const colR = isMoto ? 0.85 : isHeavy ? 2.1 : 1.65;
    if (isVisible || v.occupiedByPlayer || sirenOn) {
      const nearbyCols =
        colliders instanceof SpatialColliderIndex
          ? colliders.queryNear(v.position.x, v.position.z, colR + 1.5)
          : colliders;
      for (let c = 0; c < nearbyCols.length; c++) {
        const b = nearbyCols[c];
        if (b.tag === 'platform' || b.tag === 'bridge') continue;
        // Crucial vertical height test so vehicles pass smoothly through the Mountain Tunnel under roof colliders
        if (v.position.y + v.height <= b.minY + 0.15 || v.position.y >= b.maxY - 0.15) continue;

        const cx = THREE.MathUtils.clamp(v.position.x, b.minX, b.maxX);
        const cz = THREE.MathUtils.clamp(v.position.z, b.minZ, b.maxZ);
        const dx = v.position.x - cx;
        const dz = v.position.z - cz;
        const dSq = dx * dx + dz * dz;
        if (dSq < colR * colR && dSq > 0.0001) {
          const d = Math.sqrt(dSq);
          v.position.x = cx + (dx / d) * colR;
          v.position.z = cz + (dz / d) * colR;
          if (Math.abs(v.speed) > 15 && !v.destroyed) {
            v.health -= (Math.abs(v.speed) - 14) * 1.8;
          }
          v.speed *= -0.25;
          v.suspensionVel -= 1.2;
        }
      }
    }

    for (let j = i + 1; j < vehicles.length; j++) {
      const o = vehicles[j];
      if ((o.kind === 'helicopter' || o.kind === 'airplane') && o.position.y > 2.5) continue;
      const dx = o.position.x - v.position.x;
      const dz = o.position.z - v.position.z;
      const minDist = v.halfWidth + o.halfWidth + 0.8;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDist * minDist && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        const push = (minDist - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        v.position.x -= nx * push;
        v.position.z -= nz * push;
        o.position.x += nx * push;
        o.position.z += nz * push;
        if (v.occupiedByPlayer || o.occupiedByPlayer) {
          const relImpact = Math.abs(v.speed - o.speed);
          if (relImpact > 14) {
            if (!v.destroyed) v.health -= (relImpact - 13) * 1.4;
            if (!o.destroyed) o.health -= (relImpact - 13) * 1.4;
          }
          v.speed *= 0.55;
          o.speed *= 0.55;
          v.suspensionVel -= 0.9;
        }
      }
    }

    const gy = Math.max(-0.15, groundHeightFn(v.position.x, v.position.z));
    const groundDelta = gy - v.position.y;
    v.position.y = THREE.MathUtils.lerp(v.position.y, gy, 1 - Math.exp(-16 * dt));
    v.suspensionVel += (groundDelta * 28 - v.suspensionOffset * 120 - v.suspensionVel * 14) * dt;
    v.suspensionOffset = THREE.MathUtils.clamp(v.suspensionOffset + v.suspensionVel * dt, -0.14, 0.14);

    if (isVisible) {
      const wheelRadius = isMoto ? 0.3 : isHeavy ? 0.47 : 0.36;
      const wheelDelta = (v.speed * dt) / wheelRadius;
      for (let w = 0; w < v.wheels.length; w++) {
        v.wheels[w].rotation.x += wheelDelta;
      }
      for (let p = 0; p < v.frontPivots.length; p++) {
        v.frontPivots[p].rotation.y = v.steerAngle;
      }
      if (v.steeringWheel) {
        v.steeringWheel.rotation.z = -v.steerAngle * 2.2;
      }
      v.mesh.position.copy(v.position);
      v.mesh.rotation.y = v.heading;
      if (v.bodyTiltGroup) {
        v.bodyTiltGroup.position.y = v.suspensionOffset;
        v.bodyTiltGroup.rotation.x = v.suspensionPitch;
        v.bodyTiltGroup.rotation.z = v.suspensionRoll;
      }
    }
  }
}
