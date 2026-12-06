import * as THREE from 'three';
import { GltfAssetLibrary, GltfModelKey } from './gltfAssets';
import { BRIDGE_CENTERS_X, ROAD_CENTERS_X, ROAD_CENTERS_Z } from './terrain';
import { ProceduralTextureSet } from './textures';
import { AABB, VehicleData, VehicleKind } from './types';

function hydrateVehicleFromGltf(
  assets: GltfAssetLibrary,
  modelKey: GltfModelKey,
  paintHex: number,
  contactShadowMap: THREE.Texture,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
  shadowSize: [number, number],
) {
  const group = assets.getClone(modelKey);

  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(shadowSize[0], shadowSize[1]),
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.025;
  group.add(shadow);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: paintHex,
    metalness: 0.72,
    roughness: 0.16,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.04,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const carbonMat = new THREE.MeshStandardMaterial({
    map: textures.carbonMap,
    color: 0x27272a,
    roughness: 0.45,
    metalness: 0.28,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x71717a,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: 0.28,
    metalness: 0.88,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe4e4e7,
    roughness: 0.14,
    metalness: 0.94,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x151518,
    roughness: 0.88,
    metalness: 0.05,
  });
  const interiorMat = new THREE.MeshStandardMaterial({
    normalMap: textures.fabricNormal,
    color: 0x1e1e26,
    roughness: 0.68,
    metalness: 0.06,
  });
  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.5,
    roughness: 0.2,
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
  const caliperMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    roughness: 0.28,
    metalness: 0.4,
    clearcoat: 0.8,
  });
  const stripeMat = new THREE.MeshPhysicalMaterial({
    color: modelKey === 'heli_twin' ? 0xf59e0b : 0x0284c7,
    roughness: 0.22,
    metalness: 0.52,
    clearcoat: 0.85,
  });
  const trailerMat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    normalMap: textures.brushedMetalNormal,
    normalScale: new THREE.Vector2(0.18, 0.18),
    roughness: 0.36,
    metalness: 0.22,
  });

  const wheels: THREE.Object3D[] = [];
  const frontPivots: THREE.Object3D[] = [];
  const propellers: THREE.Object3D[] = [];
  let bodyTiltGroup: THREE.Object3D | undefined;
  let steeringWheel: THREE.Object3D | undefined;
  let mainRotor: THREE.Object3D | undefined;
  let tailRotor: THREE.Object3D | undefined;

  group.traverse((obj) => {
    if (obj.name === 'bodyTiltGroup') bodyTiltGroup = obj;
    else if (obj.name === 'steeringWheel') steeringWheel = obj;
    else if (obj.name === 'mainRotor') mainRotor = obj;
    else if (obj.name === 'tailRotor') tailRotor = obj;
    else if (obj.name.startsWith('frontPivot_')) frontPivots.push(obj);
    else if (obj.name.startsWith('wheel_')) wheels.push(obj);
    else if (obj.name.startsWith('propeller_')) propellers.push(obj);

    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      const mName = (mesh.material as THREE.Material | undefined)?.name || '';
      if (mName.includes('role_paint')) mesh.material = paintMat;
      else if (mName.includes('role_glass')) mesh.material = glassMat;
      else if (mName.includes('role_carbon')) mesh.material = carbonMat;
      else if (mName.includes('role_metal')) mesh.material = metalMat;
      else if (mName.includes('role_chrome')) mesh.material = chromeMat;
      else if (mName.includes('role_tire')) mesh.material = tireMat;
      else if (mName.includes('role_interior')) mesh.material = interiorMat;
      else if (mName.includes('role_dash')) mesh.material = dashMat;
      else if (mName.includes('role_headlight')) mesh.material = hlMat;
      else if (mName.includes('role_taillight')) mesh.material = tlMat;
      else if (mName.includes('role_caliper')) mesh.material = caliperMat;
      else if (mName.includes('role_stripe')) mesh.material = stripeMat;
      else if (mName.includes('role_trailer')) mesh.material = trailerMat;

      if (!mName.includes('role_glass')) {
        mesh.castShadow = !isSoftwareGl;
        mesh.receiveShadow = !isSoftwareGl;
      }
    }
  });

  return {
    group,
    bodyTiltGroup,
    steeringWheel,
    wheels,
    frontPivots,
    mainRotor,
    tailRotor,
    propellers,
    headlights: [hlMat],
    taillights: [tlMat],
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

  const specs: Array<{
    kind: VehicleKind;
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
    shadow: [number, number];
  }> = [
    // Hero & Parked Urban Fleet (Sports Coupes, Sedans, SUVs)
    { kind: 'car', modelKey: 'car_coupe', name: 'Cheetah Vice GT', x: 5.2, z: 16, heading: 0, color: 0xff2a85, isTraffic: false, axis: 'z', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, shadow: [2.5, 4.9] },
    { kind: 'car', modelKey: 'car_coupe', name: 'Infernus Coastal', x: 64.5, z: -14, heading: Math.PI, color: 0x06b6d4, isTraffic: false, axis: 'z', dir: -1, halfW: 1.05, halfL: 2.25, height: 1.32, shadow: [2.5, 4.9] },
    { kind: 'car', modelKey: 'car_suv', name: 'Cavalcade EMS', x: 3.5, z: 68, heading: Math.PI / 2, color: 0xf8fafc, isTraffic: false, axis: 'x', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, shadow: [2.6, 5.2] },
    { kind: 'car', modelKey: 'car_coupe', name: 'Banshee Sunset', x: -22, z: -5.2, heading: Math.PI / 2, color: 0xf59e0b, isTraffic: false, axis: 'x', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, shadow: [2.5, 4.9] },
    { kind: 'car', modelKey: 'car_sedan', name: 'Schafter Executive', x: 65.0, z: 10, heading: 0, color: 0x1e293b, isTraffic: false, axis: 'z', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, shadow: [2.4, 4.9] },
    { kind: 'car', modelKey: 'car_sedan', name: 'Kuruma Galleria', x: -24, z: 65.2, heading: Math.PI / 2, color: 0x7c3aed, isTraffic: false, axis: 'x', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, shadow: [2.4, 4.9] },
    { kind: 'car', modelKey: 'car_coupe', name: 'Turismo Estates', x: -30, z: 174.5, heading: Math.PI / 2, color: 0xdc2626, isTraffic: false, axis: 'x', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, shadow: [2.5, 4.9] },
    { kind: 'car', modelKey: 'car_suv', name: 'Airport Shuttle SUV', x: -176, z: 155, heading: 0, color: 0x0f172a, isTraffic: false, axis: 'z', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, shadow: [2.6, 5.2] },

    // Dynamic Grid-Turning Traffic (Sedans, Taxis, Coupes, SUVs, Commercial)
    { kind: 'car', modelKey: 'car_coupe', name: 'Comet S2', x: -3.6, z: -85, heading: 0, color: 0x3b82f6, isTraffic: true, axis: 'z', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, shadow: [2.5, 4.9] },
    { kind: 'car', modelKey: 'car_sedan', name: 'Vice Metro Cab', x: 3.6, z: -32, heading: Math.PI, color: 0xfacc15, isTraffic: true, axis: 'z', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, shadow: [2.4, 4.9] },
    { kind: 'car', modelKey: 'car_sedan', name: 'Vice Metro Cab', x: -75, z: -56.4, heading: Math.PI / 2, color: 0xfacc15, isTraffic: true, axis: 'x', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, shadow: [2.4, 4.9] },
    { kind: 'car', modelKey: 'car_suv', name: 'Granger XL', x: 3.6, z: 75, heading: Math.PI, color: 0x10b981, isTraffic: true, axis: 'z', dir: -1, halfW: 1.08, halfL: 2.38, height: 1.72, shadow: [2.6, 5.2] },
    { kind: 'car', modelKey: 'car_coupe', name: 'Elegy Retro', x: -85, z: 3.6, heading: Math.PI / 2, color: 0xe4e4e7, isTraffic: true, axis: 'x', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, shadow: [2.5, 4.9] },
    { kind: 'car', modelKey: 'car_sedan', name: 'Tailgater S', x: 42, z: -3.6, heading: -Math.PI / 2, color: 0x64748b, isTraffic: true, axis: 'x', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, shadow: [2.4, 4.9] },
    { kind: 'car', modelKey: 'car_suv', name: 'Expressway SUV', x: -115.6, z: -40, heading: 0, color: 0x6366f1, isTraffic: true, axis: 'z', dir: 1, halfW: 1.08, halfL: 2.38, height: 1.72, shadow: [2.6, 5.2] },
    { kind: 'car', modelKey: 'car_sedan', name: 'Oracle XS', x: 56.4, z: 44, heading: 0, color: 0x0ea5e9, isTraffic: true, axis: 'z', dir: 1, halfW: 1.02, halfL: 2.28, height: 1.44, shadow: [2.4, 4.9] },
    { kind: 'car', modelKey: 'car_coupe', name: 'Coquette Classic', x: -63.6, z: 22, heading: 0, color: 0xbe123c, isTraffic: true, axis: 'z', dir: 1, halfW: 1.05, halfL: 2.25, height: 1.32, shadow: [2.5, 4.9] },
    { kind: 'car', modelKey: 'car_sedan', name: 'Primo Touring', x: 25, z: 183.6, heading: -Math.PI / 2, color: 0x059669, isTraffic: true, axis: 'x', dir: -1, halfW: 1.02, halfL: 2.28, height: 1.44, shadow: [2.4, 4.9] },

    // Commercial Semi-Trucks & Metro Bus
    { kind: 'truck', modelKey: 'truck_semi', name: 'Phantom Hauler', x: -108.4, z: 25, heading: Math.PI, color: 0xdc2626, isTraffic: true, axis: 'z', dir: -1, halfW: 1.25, halfL: 4.5, height: 3.2, shadow: [3.2, 9.6] },
    { kind: 'bus', modelKey: 'bus_metro', name: 'Vice Metro Transit', x: 56.4, z: -30, heading: 0, color: 0x0ea5e9, isTraffic: true, axis: 'z', dir: 1, halfW: 1.22, halfL: 4.6, height: 2.95, shadow: [3.1, 9.8] },

    // Motorcycles
    { kind: 'motorcycle', modelKey: 'moto_superbike', name: 'PCJ-600 Vice', x: -5.4, z: 18, heading: 0.25, color: 0xef4444, isTraffic: false, axis: 'z', dir: 1, halfW: 0.45, halfL: 1.15, height: 1.05, shadow: [1.1, 2.5] },
    { kind: 'motorcycle', modelKey: 'moto_superbike', name: 'Sanchez Coastal', x: 66.2, z: 18, heading: Math.PI, color: 0x10b981, isTraffic: false, axis: 'z', dir: -1, halfW: 0.45, halfL: 1.15, height: 1.05, shadow: [1.1, 2.5] },

    // Flyable Executive Twin-Turbine Helicopters
    { kind: 'helicopter', modelKey: 'heli_twin', name: 'Maverick Vice', x: 132, z: -16, heading: -Math.PI / 2, color: 0x0ea5e9, isTraffic: false, axis: 'z', dir: 1, halfW: 1.35, halfL: 2.8, height: 2.75, shadow: [4.6, 7.2] },
    { kind: 'helicopter', modelKey: 'heli_twin', name: 'Executive Air', x: -160, z: 45, heading: 0, color: 0x18181b, isTraffic: false, axis: 'z', dir: 1, halfW: 1.35, halfL: 2.8, height: 2.75, shadow: [4.6, 7.2] },
    { kind: 'helicopter', modelKey: 'heli_twin', name: 'Emerald Summit Heli', x: -46, z: -235, heading: Math.PI, color: 0x0f766e, isTraffic: false, axis: 'z', dir: -1, halfW: 1.35, halfL: 2.8, height: 2.75, shadow: [4.6, 7.2] },

    // Flyable Private Jet on Vice Airport Runway
    { kind: 'airplane', modelKey: 'plane_jet', name: 'Nimbus Business Jet', x: -142, z: 168, heading: Math.PI, color: 0xf8fafc, isTraffic: false, axis: 'z', dir: -1, halfW: 3.4, halfL: 4.8, height: 3.6, shadow: [9.5, 11.0] },
  ];

  for (const s of specs) {
    const built = hydrateVehicleFromGltf(
      assets,
      s.modelKey,
      s.color,
      textures.contactShadowMap,
      textures,
      isSoftwareGl,
      s.shadow,
    );
    const y = groundFn(s.x, s.z);
    built.group.position.set(s.x, y, s.z);
    built.group.rotation.y = s.heading;
    scene.add(built.group);

    const spd = s.isTraffic ? (s.kind === 'truck' || s.kind === 'bus' ? 8.5 : 11.2) : 0;
    vehicles.push({
      id: nextId++,
      kind: s.kind,
      name: s.name,
      mesh: built.group,
      bodyTiltGroup: built.bodyTiltGroup,
      steeringWheel: built.steeringWheel,
      wheels: built.wheels,
      frontPivots: built.frontPivots,
      mainRotor: built.mainRotor,
      tailRotor: built.tailRotor,
      propellers: built.propellers,
      headlights: built.headlights,
      taillights: built.taillights,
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

export function updateVehicles(
  vehicles: VehicleData[],
  dt: number,
  colliders: AABB[],
  playerInput: {
    throttle: number;
    steer: number;
    brake: boolean;
    ascend: boolean;
    descend: boolean;
  },
  playerPos: THREE.Vector3,
  isNight: boolean,
  groundHeightFn: (x: number, z: number) => number,
): void {
  for (let i = 0; i < vehicles.length; i++) {
    const v = vehicles[i];

    for (let h = 0; h < v.headlights.length; h++) {
      v.headlights[h].emissiveIntensity = isNight ? 2.8 : 1.0;
    }

    // 1. HELICOPTER FLIGHT PHYSICS
    if (v.kind === 'helicopter') {
      const targetRotor = v.occupiedByPlayer ? 28.0 : 0.0;
      v.rotorSpeed = THREE.MathUtils.lerp(
        v.rotorSpeed,
        targetRotor,
        1 - Math.exp((v.occupiedByPlayer ? -1.8 : -0.8) * dt),
      );
      if (v.mainRotor) v.mainRotor.rotation.y += v.rotorSpeed * dt;
      if (v.tailRotor) v.tailRotor.rotation.x += v.rotorSpeed * 1.4 * dt;

      const supportY = Math.max(0, groundHeightFn(v.position.x, v.position.z));
      const isAirborne = v.position.y > supportY + 0.14;

      if (v.occupiedByPlayer) {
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
      v.position.x = THREE.MathUtils.clamp(v.position.x, -380, 320);
      v.position.z = THREE.MathUtils.clamp(v.position.z, -360, 360);
      v.position.y = THREE.MathUtils.clamp(v.position.y, supportY, 130);

      if (v.position.y <= supportY + 0.02) {
        v.position.y = supportY;
        v.verticalSpeed = Math.max(0, v.verticalSpeed);
      }

      if (v.position.y < 52) {
        for (let c = 0; c < colliders.length; c++) {
          const b = colliders[c];
          if (b.tag !== 'building' || v.position.y >= b.maxY - 0.3) continue;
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
      const targetFan = v.occupiedByPlayer ? 22 + Math.abs(v.speed) * 0.9 : 0;
      v.rotorSpeed = THREE.MathUtils.lerp(v.rotorSpeed, targetFan, 1 - Math.exp(-3 * dt));
      if (v.propellers) {
        for (const prop of v.propellers) prop.rotation.z += v.rotorSpeed * dt;
      }

      const supportY = Math.max(0, groundHeightFn(v.position.x, v.position.z));
      const isAirborne = v.position.y > supportY + 0.2;

      if (v.occupiedByPlayer) {
        if (playerInput.throttle > 0.05) {
          v.speed += playerInput.throttle * 26.0 * dt;
        } else if (playerInput.throttle < -0.05) {
          v.speed -= 18.0 * dt;
        } else if (!isAirborne) {
          v.speed *= Math.exp(-0.8 * dt);
        }
        if (playerInput.brake && !isAirborne) v.speed *= Math.exp(-3.2 * dt);
        v.speed = THREE.MathUtils.clamp(v.speed, -6, 62);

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
      v.position.x = THREE.MathUtils.clamp(v.position.x, -420, 350);
      v.position.z = THREE.MathUtils.clamp(v.position.z, -400, 400);
      v.position.y = THREE.MathUtils.clamp(v.position.y, supportY, 160);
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

    // 3. GROUND VEHICLES (Sports Cars, Sedans, SUVs, Semi-Trucks, Buses, Motorcycles)
    const isMoto = v.kind === 'motorcycle';
    const isHeavy = v.kind === 'truck' || v.kind === 'bus';
    const maxSpeed = isMoto ? 38.0 : isHeavy ? 24.0 : 35.0;
    const accel = isMoto ? 28.0 : isHeavy ? 14.0 : 24.0;
    const prevSpeed = v.speed;

    if (v.occupiedByPlayer) {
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
    } else if (v.isTraffic) {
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

      // Autonomous Avenue Grid Intersection Turning (for cars/SUVs on metro grid)
      if (!blocked && !isHeavy && v.position.z < 105 && v.position.z > -108) {
        if (v.trafficAxis === 'z') {
          for (let r = 0; r < ROAD_CENTERS_Z.length; r++) {
            const rz = ROAD_CENTERS_Z[r];
            if (rz > 90) continue;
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

    // Spring suspension vertical bounce + acceleration pitch + cornering roll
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

    if (v.isTraffic && !v.occupiedByPlayer) {
      if (v.position.z > 215) v.position.z = -115;
      if (v.position.z < -118) v.position.z = 210;
      if (v.position.x > 64 && v.trafficAxis === 'x') v.position.x = -118;
      if (v.position.x < -120 && v.trafficAxis === 'x') v.position.x = 62;
    } else {
      v.position.x = THREE.MathUtils.clamp(v.position.x, -340, 220);
      v.position.z = THREE.MathUtils.clamp(v.position.z, -310, 310);
    }

    const colR = isMoto ? 0.85 : isHeavy ? 2.1 : 1.65;
    for (let c = 0; c < colliders.length; c++) {
      const b = colliders[c];
      if (b.tag === 'platform' || b.tag === 'bridge') continue;
      const cx = THREE.MathUtils.clamp(v.position.x, b.minX, b.maxX);
      const cz = THREE.MathUtils.clamp(v.position.z, b.minZ, b.maxZ);
      const dx = v.position.x - cx;
      const dz = v.position.z - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < colR * colR && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        v.position.x = cx + (dx / d) * colR;
        v.position.z = cz + (dz / d) * colR;
        v.speed *= -0.25;
        v.suspensionVel -= 1.2;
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
