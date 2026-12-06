import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export type GltfModelKey =
  | 'car_coupe'
  | 'car_suv'
  | 'car_sedan'
  | 'truck_semi'
  | 'bus_metro'
  | 'moto_superbike'
  | 'heli_twin'
  | 'plane_jet';

export interface GltfAssetLibrary {
  getClone: (key: GltfModelKey) => THREE.Group;
  dispose: () => void;
}

/**
 * Builds a smooth lofted mesh across longitudinal Z stations.
 * Each station specifies [z, Array<[x, y]>] in closed cross-section order (CCW).
 */
function buildLoftedGeometry(
  stations: Array<{ z: number; ring: Array<[number, number]> }>,
): THREE.BufferGeometry {
  const ringCount = stations[0].ring.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let s = 0; s < stations.length; s++) {
    const { z, ring } = stations[s];
    const vCoord = s / Math.max(1, stations.length - 1);
    for (let r = 0; r < ringCount; r++) {
      const [x, y] = ring[r];
      positions.push(x, y, z);
      uvs.push(r / ringCount, vCoord);
    }
  }

  for (let s = 0; s < stations.length - 1; s++) {
    const rowA = s * ringCount;
    const rowB = (s + 1) * ringCount;
    for (let r = 0; r < ringCount; r++) {
      const rNext = (r + 1) % ringCount;
      const a = rowA + r;
      const b = rowA + rNext;
      const c = rowB + rNext;
      const d = rowB + r;
      indices.push(a, b, c, a, c, d);
    }
  }

  const addCap = (stationIdx: number, flip: boolean) => {
    const { z, ring } = stations[stationIdx];
    let cx = 0;
    let cy = 0;
    for (let r = 0; r < ringCount; r++) {
      cx += ring[r][0];
      cy += ring[r][1];
    }
    cx /= ringCount;
    cy /= ringCount;
    const centerIdx = positions.length / 3;
    positions.push(cx, cy, z);
    uvs.push(0.5, 0.5);
    const base = stationIdx * ringCount;
    for (let r = 0; r < ringCount; r++) {
      const rNext = (r + 1) % ringCount;
      if (flip) indices.push(centerIdx, base + rNext, base + r);
      else indices.push(centerIdx, base + r, base + rNext);
    }
  };
  addCap(0, true);
  addCap(stations.length - 1, false);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function makeRoleMat(role: string, color: number, roughness = 0.5, metalness = 0.1) {
  const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  mat.name = `role_${role}`;
  return mat;
}

function createSpokedWheel(
  radius: number,
  width: number,
  name: string,
  withCaliper = true,
): THREE.Group {
  const wheel = new THREE.Group();
  wheel.name = name;

  const tireMat = makeRoleMat('tire', 0x141418, 0.88, 0.05);
  const alloyMat = makeRoleMat('chrome', 0xd4d4d8, 0.18, 0.94);
  const rotorMat = makeRoleMat('metal', 0x71717a, 0.34, 0.88);
  const caliperMat = makeRoleMat('caliper', 0xdc2626, 0.35, 0.45);

  const rOut = radius;
  const rRim = radius * 0.65;
  const hw = width * 0.5;
  const tirePts = [
    new THREE.Vector2(rRim, -hw * 0.84),
    new THREE.Vector2(rOut * 0.94, -hw),
    new THREE.Vector2(rOut, -hw * 0.72),
    new THREE.Vector2(rOut, hw * 0.72),
    new THREE.Vector2(rOut * 0.94, hw),
    new THREE.Vector2(rRim, hw * 0.84),
    new THREE.Vector2(rRim, -hw * 0.84),
  ];
  const tireGeo = new THREE.LatheGeometry(tirePts, 28);
  tireGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(tireGeo, tireMat));

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(rRim, rRim, width * 0.78, 22, 1, true),
    alloyMat,
  );
  barrel.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(rRim * 0.28, rRim * 0.28, width * 0.46, 16),
    alloyMat,
  );
  hub.rotation.z = Math.PI / 2;
  wheel.add(barrel, hub);

  const spokeGeo = new THREE.BoxGeometry(width * 0.12, rRim * 0.84, rRim * 0.13);
  for (let i = 0; i < 6; i++) {
    const spoke = new THREE.Mesh(spokeGeo, alloyMat);
    const a = (i / 6) * Math.PI * 2;
    spoke.position.set(0, Math.cos(a) * rRim * 0.48, Math.sin(a) * rRim * 0.48);
    spoke.rotation.x = -a;
    wheel.add(spoke);
  }

  if (withCaliper) {
    const rotor = new THREE.Mesh(
      new THREE.CylinderGeometry(rRim * 0.78, rRim * 0.78, 0.035, 20),
      rotorMat,
    );
    rotor.rotation.z = Math.PI / 2;
    const caliper = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, rRim * 0.36, rRim * 0.28),
      caliperMat,
    );
    caliper.position.set(0, rRim * 0.48, -rRim * 0.4);
    wheel.add(rotor, caliper);
  }

  return wheel;
}

function createInteriorCabin(
  width: number,
  seatZ: number,
  dashZ: number,
  floorY: number,
  steeringWheelX: number,
): THREE.Group {
  const interior = new THREE.Group();
  interior.name = 'interior';

  const leatherMat = makeRoleMat('interior', 0x1e1e24, 0.64, 0.08);
  const trimMat = makeRoleMat('carbon', 0x27272a, 0.46, 0.28);
  const gaugeMat = makeRoleMat('dash', 0x38bdf8, 0.2, 0.1);

  const floor = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.06, 1.85), trimMat);
  floor.position.set(0, floorY, seatZ + 0.35);
  const centerTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 1.45), leatherMat);
  centerTunnel.position.set(0, floorY + 0.16, seatZ + 0.45);
  interior.add(floor, centerTunnel);

  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.16, 8), trimMat);
  stalk.position.set(0, floorY + 0.34, seatZ + 0.65);
  stalk.rotation.x = 0.2;
  const knob = new THREE.Mesh(
    new THREE.SphereGeometry(0.032, 10, 8),
    makeRoleMat('chrome', 0xe4e4e7, 0.2, 0.9),
  );
  knob.position.set(0, floorY + 0.42, seatZ + 0.67);
  interior.add(stalk, knob);

  for (const sx of [-width * 0.24, width * 0.24]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.46), leatherMat);
    base.position.set(sx, floorY + 0.14, seatZ + 0.12);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.56, 0.12), leatherMat);
    back.position.set(sx, floorY + 0.44, seatZ - 0.1);
    back.rotation.x = -0.22;
    const headRest = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.095, 0.17, 10), leatherMat);
    headRest.position.set(sx, floorY + 0.77, seatZ - 0.18);
    interior.add(base, back, headRest);
  }

  const dash = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.24, 0.34), trimMat);
  dash.position.set(0, floorY + 0.44, dashZ);
  const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.04), gaugeMat);
  cluster.position.set(steeringWheelX, floorY + 0.52, dashZ - 0.16);
  const centerNav = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.13, 0.04), gaugeMat);
  centerNav.position.set(0, floorY + 0.49, dashZ - 0.17);
  interior.add(dash, cluster, centerNav);

  const steeringPivot = new THREE.Group();
  steeringPivot.name = 'steeringWheel';
  steeringPivot.position.set(steeringWheelX, floorY + 0.52, dashZ - 0.26);
  steeringPivot.rotation.x = -0.35;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.019, 8, 22), leatherMat);
  const centerPad = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12), trimMat);
  centerPad.rotation.x = Math.PI / 2;
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.024, 0.018), trimMat);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.14, 0.018), trimMat);
  spokeV.position.y = -0.07;
  steeringPivot.add(rim, centerPad, spokeH, spokeV);
  interior.add(steeringPivot);

  return interior;
}

function buildSportsCarTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0xff2a85, 0.18, 0.72);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.48, 0.25);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.06, 0.2);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.16, 0.92);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  const lowerHullGeo = buildLoftedGeometry([
    { z: -2.22, ring: [[-0.86, 0.34], [0.86, 0.34], [0.92, 0.72], [0.76, 0.88], [-0.76, 0.88], [-0.92, 0.72]] },
    { z: -1.45, ring: [[-0.95, 0.23], [0.95, 0.23], [0.99, 0.68], [0.84, 0.88], [-0.84, 0.88], [-0.99, 0.68]] },
    { z: 0.0, ring: [[-0.93, 0.21], [0.93, 0.21], [0.98, 0.64], [0.86, 0.84], [-0.86, 0.84], [-0.98, 0.64]] },
    { z: 1.38, ring: [[-0.93, 0.21], [0.93, 0.21], [0.97, 0.62], [0.82, 0.78], [-0.82, 0.78], [-0.97, 0.62]] },
    { z: 2.22, ring: [[-0.84, 0.22], [0.84, 0.22], [0.88, 0.46], [0.68, 0.56], [-0.68, 0.56], [-0.88, 0.46]] },
  ]);
  bodyTilt.add(new THREE.Mesh(lowerHullGeo, paintMat));

  const glassCanopyGeo = buildLoftedGeometry([
    { z: -1.35, ring: [[-0.78, 0.84], [0.78, 0.84], [0.62, 1.16], [-0.62, 1.16]] },
    { z: -0.55, ring: [[-0.76, 0.84], [0.76, 0.84], [0.62, 1.28], [-0.62, 1.28]] },
    { z: 0.28, ring: [[-0.76, 0.84], [0.76, 0.84], [0.62, 1.26], [-0.62, 1.26]] },
    { z: 0.98, ring: [[-0.78, 0.78], [0.78, 0.78], [0.66, 0.84], [-0.66, 0.84]] },
  ]);
  bodyTilt.add(new THREE.Mesh(glassCanopyGeo, glassMat));

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.05, 0.92), paintMat);
  roof.position.set(0, 1.27, -0.14);
  bodyTilt.add(roof);

  for (const sx of [-0.68, 0.68]) {
    const aPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.78, 8), carbonMat);
    aPillar.position.set(sx, 1.03, 0.62);
    aPillar.rotation.x = 0.94;
    aPillar.rotation.z = sx > 0 ? 0.18 : -0.18;
    const cPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.92, 8), paintMat);
    cPillar.position.set(sx, 1.02, -0.94);
    cPillar.rotation.x = -1.08;
    cPillar.rotation.z = sx > 0 ? 0.16 : -0.16;
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.12), paintMat);
    mirror.position.set(sx * 1.46, 0.88, 0.66);
    bodyTilt.add(aPillar, cPillar, mirror);
  }

  bodyTilt.add(createInteriorCabin(1.56, -0.22, 0.72, 0.34, -0.36));

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.06, 0.38), carbonMat);
  splitter.position.set(0, 0.22, 2.15);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.12, 0.25), carbonMat);
  diffuser.position.set(0, 0.3, -2.2);
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.05, 0.28), carbonMat);
  wingBlade.position.set(0, 1.08, -2.02);
  const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.18), carbonMat);
  strutL.position.set(-0.52, 0.95, -2.02);
  const strutR = strutL.clone();
  strutR.position.x = 0.52;
  bodyTilt.add(splitter, diffuser, wingBlade, strutL, strutR);

  for (const ex of [-0.56, -0.44, 0.44, 0.56]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 10), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(ex, 0.32, -2.25);
    bodyTilt.add(tip);
  }

  for (const hx of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.1, 0.09), hlMat);
    hl.position.set(hx, 0.5, 2.17);
    bodyTilt.add(hl);
  }
  const tlBar = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.08, 0.08), tlMat);
  tlBar.position.set(0, 0.72, -2.23);
  bodyTilt.add(tlBar);

  const wheelSpecs: Array<[string, number, number, boolean]> = [
    ['frontPivot_L', -0.92, 1.38, true],
    ['frontPivot_R', 0.92, 1.38, true],
    ['rear_L', -0.92, -1.36, false],
    ['rear_R', 0.92, -1.36, false],
  ];
  wheelSpecs.forEach(([wName, wx, wz, isFront], idx) => {
    const pivot = new THREE.Group();
    pivot.name = isFront ? wName : `rearPivot_${idx}`;
    pivot.position.set(wx, 0.36, wz);
    pivot.add(createSpokedWheel(0.36, 0.25, `wheel_${idx}`, true));
    root.add(pivot);
  });

  return root;
}

function buildSedanTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0x64748b, 0.2, 0.68);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.52, 0.24);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.16, 0.92);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.06, 0.22);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  const hullGeo = buildLoftedGeometry([
    { z: -2.28, ring: [[-0.86, 0.34], [0.86, 0.34], [0.9, 0.84], [0.78, 0.94], [-0.78, 0.94], [-0.9, 0.84]] },
    { z: -1.4, ring: [[-0.9, 0.28], [0.9, 0.28], [0.94, 0.88], [0.82, 0.96], [-0.82, 0.96], [-0.94, 0.88]] },
    { z: 0.9, ring: [[-0.9, 0.28], [0.9, 0.28], [0.94, 0.84], [0.84, 0.9], [-0.84, 0.9], [-0.94, 0.84]] },
    { z: 2.24, ring: [[-0.82, 0.29], [0.82, 0.29], [0.86, 0.64], [0.7, 0.74], [-0.7, 0.74], [-0.86, 0.64]] },
  ]);
  bodyTilt.add(new THREE.Mesh(hullGeo, paintMat));

  const glassGeo = buildLoftedGeometry([
    { z: -1.32, ring: [[-0.78, 0.92], [0.78, 0.92], [0.66, 1.38], [-0.66, 1.38]] },
    { z: -0.65, ring: [[-0.76, 0.92], [0.76, 0.92], [0.66, 1.44], [-0.66, 1.44]] },
    { z: 0.35, ring: [[-0.76, 0.92], [0.76, 0.92], [0.66, 1.42], [-0.66, 1.42]] },
    { z: 1.02, ring: [[-0.78, 0.88], [0.78, 0.88], [0.68, 0.94], [-0.68, 0.94]] },
  ]);
  bodyTilt.add(new THREE.Mesh(glassGeo, glassMat));

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.06, 1.1), paintMat);
  roof.position.set(0, 1.44, -0.18);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 0.08), chromeMat);
  grille.position.set(0, 0.55, 2.24);
  const bumperTrim = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.12, 0.12), carbonMat);
  bumperTrim.position.set(0, 0.32, 2.23);
  bodyTilt.add(roof, grille, bumperTrim);

  bodyTilt.add(createInteriorCabin(1.56, -0.18, 0.76, 0.36, -0.36));

  for (const hx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.08), hlMat);
    hl.position.set(hx, 0.62, 2.23);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.08), tlMat);
    tl.position.set(hx, 0.78, -2.28);
    bodyTilt.add(hl, tl);
  }

  const wheelSpecs: Array<[string, number, number, boolean]> = [
    ['frontPivot_L', -0.9, 1.4, true],
    ['frontPivot_R', 0.9, 1.4, true],
    ['rear_L', -0.9, -1.38, false],
    ['rear_R', 0.9, -1.38, false],
  ];
  wheelSpecs.forEach(([wName, wx, wz, isFront], idx) => {
    const pivot = new THREE.Group();
    pivot.name = isFront ? wName : `rearPivot_${idx}`;
    pivot.position.set(wx, 0.35, wz);
    pivot.add(createSpokedWheel(0.35, 0.24, `wheel_${idx}`, true));
    root.add(pivot);
  });

  return root;
}

function buildSuvTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0x2563eb, 0.22, 0.65);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.55, 0.2);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.08, 0.2);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  const hullGeo = buildLoftedGeometry([
    { z: -2.35, ring: [[-0.96, 0.42], [0.96, 0.42], [1.0, 0.96], [0.92, 1.04], [-0.92, 1.04], [-1.0, 0.96]] },
    { z: 1.25, ring: [[-0.98, 0.4], [0.98, 0.4], [1.02, 0.98], [0.94, 1.06], [-0.94, 1.06], [-1.02, 0.98]] },
    { z: 2.32, ring: [[-0.9, 0.42], [0.9, 0.42], [0.94, 0.82], [0.84, 0.94], [-0.84, 0.94], [-0.94, 0.82]] },
  ]);
  bodyTilt.add(new THREE.Mesh(hullGeo, paintMat));

  const greenhouse = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.62, 2.7), glassMat);
  greenhouse.position.set(0, 1.34, -0.45);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.08, 2.65), paintMat);
  roof.position.set(0, 1.66, -0.5);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.1), carbonMat);
  grille.position.set(0, 0.68, 2.33);
  bodyTilt.add(greenhouse, roof, grille);

  bodyTilt.add(createInteriorCabin(1.66, -0.15, 0.82, 0.48, -0.4));

  for (const hx of [-0.74, 0.74]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.08), hlMat);
    hl.position.set(hx, 0.76, 2.34);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.08), tlMat);
    tl.position.set(hx, 0.86, -2.36);
    bodyTilt.add(hl, tl);
  }

  const wheelSpecs: Array<[string, number, number, boolean]> = [
    ['frontPivot_L', -0.98, 1.5, true],
    ['frontPivot_R', 0.98, 1.5, true],
    ['rear_L', -0.98, -1.5, false],
    ['rear_R', 0.98, -1.5, false],
  ];
  wheelSpecs.forEach(([wName, wx, wz, isFront], idx) => {
    const pivot = new THREE.Group();
    pivot.name = isFront ? wName : `rearPivot_${idx}`;
    pivot.position.set(wx, 0.42, wz);
    pivot.add(createSpokedWheel(0.42, 0.28, `wheel_${idx}`, true));
    root.add(pivot);
  });

  return root;
}

function buildSemiTruckTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0xdc2626, 0.24, 0.62);
  const trailerMat = makeRoleMat('trailer', 0xe4e4e7, 0.42, 0.28);
  const darkMat = makeRoleMat('carbon', 0x18181b, 0.65, 0.25);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.14, 0.95);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.06, 0.25);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 8.6), darkMat);
  frame.position.set(0, 0.56, -0.4);
  bodyTilt.add(frame);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.92, 1.05, 1.65), paintMat);
  hood.position.set(0, 1.25, 3.15);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.92, 0.1), chromeMat);
  grille.position.set(0, 1.24, 3.98);
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(2.26, 1.85, 2.0), paintMat);
  cabBody.position.set(0, 1.68, 1.45);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.68, 1.3), glassMat);
  windshield.position.set(0, 2.02, 1.85);
  const sleeperRoof = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.45, 1.9), paintMat);
  sleeperRoof.position.set(0, 2.75, 1.42);
  bodyTilt.add(hood, grille, cabBody, windshield, sleeperRoof);

  bodyTilt.add(createInteriorCabin(1.85, 1.55, 2.15, 1.32, -0.45));

  for (const sx of [-1.05, 1.05]) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 2.6, 10), chromeMat);
    stack.position.set(sx, 2.15, 0.55);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.35, 12), chromeMat);
    tank.rotation.x = Math.PI / 2;
    tank.position.set(sx * 0.92, 0.65, 1.15);
    bodyTilt.add(stack, tank);
  }

  const trailer = new THREE.Mesh(new THREE.BoxGeometry(2.42, 2.65, 5.4), trailerMat);
  trailer.position.set(0, 2.08, -2.45);
  const reefer = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 0.45), chromeMat);
  reefer.position.set(0, 2.75, 0.35);
  bodyTilt.add(trailer, reefer);

  for (const hx of [-0.78, 0.78]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), hlMat);
    hl.position.set(hx, 0.92, 3.99);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), tlMat);
    tl.position.set(hx, 0.72, -5.16);
    bodyTilt.add(hl, tl);
  }

  const wheelCoords: Array<[string, number, number, boolean]> = [
    ['frontPivot_L', -1.06, 3.1, true],
    ['frontPivot_R', 1.06, 3.1, true],
    ['rear_0', -1.06, 0.4, false],
    ['rear_1', 1.06, 0.4, false],
    ['rear_2', -1.06, -3.6, false],
    ['rear_3', 1.06, -3.6, false],
  ];
  wheelCoords.forEach(([wName, wx, wz, isFront], idx) => {
    const pivot = new THREE.Group();
    pivot.name = isFront ? wName : `rearPivot_${idx}`;
    pivot.position.set(wx, 0.48, wz);
    pivot.add(createSpokedWheel(0.48, 0.32, `wheel_${idx}`, false));
    root.add(pivot);
  });

  return root;
}

function buildBusTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0x0ea5e9, 0.28, 0.45);
  const trimMat = makeRoleMat('carbon', 0x1e293b, 0.55, 0.2);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.05, 0.25);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);
  const signMat = makeRoleMat('dash', 0xfbbf24, 0.2, 0.1);

  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.38, 1.05, 9.2), paintMat);
  lowerBody.position.set(0, 0.88, 0);
  const windows = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.15, 8.95), glassMat);
  windows.position.set(0, 1.98, 0);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.24, 9.1), paintMat);
  roof.position.set(0, 2.66, 0);
  const destSign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 0.08), signMat);
  destSign.position.set(0, 2.58, 4.58);
  const acUnit1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.24, 1.8), trimMat);
  acUnit1.position.set(0, 2.9, -1.2);
  bodyTilt.add(lowerBody, windows, roof, destSign, acUnit1);

  bodyTilt.add(createInteriorCabin(1.9, 3.4, 4.15, 0.65, -0.55));
  const seatMat = makeRoleMat('interior', 0x334155, 0.7, 0.05);
  for (let z = -3.4; z <= 2.2; z += 1.1) {
    for (const sx of [-0.72, 0.72]) {
      const pSeat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.44), seatMat);
      pSeat.position.set(sx, 1.1, z);
      bodyTilt.add(pSeat);
    }
  }

  for (const hx of [-0.85, 0.85]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.08), hlMat);
    hl.position.set(hx, 0.65, 4.62);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.08), tlMat);
    tl.position.set(hx, 0.92, -4.62);
    bodyTilt.add(hl, tl);
  }

  const wheelCoords: Array<[string, number, number, boolean]> = [
    ['frontPivot_L', -1.08, 3.1, true],
    ['frontPivot_R', 1.08, 3.1, true],
    ['rear_L', -1.08, -2.7, false],
    ['rear_R', 1.08, -2.7, false],
  ];
  wheelCoords.forEach(([wName, wx, wz, isFront], idx) => {
    const pivot = new THREE.Group();
    pivot.name = isFront ? wName : `rearPivot_${idx}`;
    pivot.position.set(wx, 0.46, wz);
    pivot.add(createSpokedWheel(0.46, 0.3, `wheel_${idx}`, false));
    root.add(pivot);
  });

  return root;
}

function buildSuperbikeTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0xef4444, 0.18, 0.72);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.15, 0.92);
  const darkMat = makeRoleMat('carbon', 0x18181b, 0.52, 0.25);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.06, 0.2);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  const fairingGeo = buildLoftedGeometry([
    { z: -0.78, ring: [[-0.1, 0.66], [0.1, 0.66], [0.13, 0.78], [-0.13, 0.78]] },
    { z: -0.2, ring: [[-0.14, 0.48], [0.14, 0.48], [0.16, 0.74], [-0.16, 0.74]] },
    { z: 0.25, ring: [[-0.17, 0.45], [0.17, 0.45], [0.19, 0.88], [-0.19, 0.88]] },
    { z: 0.68, ring: [[-0.18, 0.5], [0.18, 0.5], [0.16, 0.92], [-0.16, 0.92]] },
    { z: 0.92, ring: [[-0.08, 0.62], [0.08, 0.62], [0.09, 0.78], [-0.09, 0.78]] },
  ]);
  bodyTilt.add(new THREE.Mesh(fairingGeo, paintMat));

  const screen = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.18, 0.34, 10, 1, true, -0.8, 1.6),
    glassMat,
  );
  screen.position.set(0, 0.96, 0.68);
  screen.rotation.x = 0.75;
  const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.36, 12), chromeMat);
  engine.rotation.z = Math.PI / 2;
  engine.position.set(0, 0.44, 0.05);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.48), darkMat);
  seat.position.set(0, 0.74, -0.28);

  const exhaustCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.14, 0.38, 0.22),
    new THREE.Vector3(0.18, 0.28, -0.25),
    new THREE.Vector3(0.2, 0.48, -0.78),
  ]);
  const exhaust = new THREE.Mesh(
    new THREE.TubeGeometry(exhaustCurve, 10, 0.045, 8, false),
    chromeMat,
  );
  bodyTilt.add(screen, engine, seat, exhaust);

  const frontPivot = new THREE.Group();
  frontPivot.name = 'frontPivot_L';
  frontPivot.position.set(0, 0.78, 0.64);
  for (const fx of [-0.09, 0.09]) {
    const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.022, 0.68, 8), chromeMat);
    fork.rotation.x = -0.35;
    fork.position.set(fx, -0.22, 0.12);
    frontPivot.add(fork);
  }
  const steerBar = new THREE.Group();
  steerBar.name = 'steeringWheel';
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.62, 8), darkMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0.14, -0.02);
  const dash = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.07, 0.03),
    makeRoleMat('dash', 0x38bdf8, 0.2, 0.1),
  );
  dash.position.set(0, 0.18, 0.04);
  dash.rotation.x = -0.5;
  steerBar.add(bar, dash);
  frontPivot.add(steerBar);

  const fWheel = createSpokedWheel(0.3, 0.13, 'wheel_0', true);
  fWheel.position.set(0, -0.48, 0.24);
  frontPivot.add(fWheel);
  bodyTilt.add(frontPivot);

  const rWheel = createSpokedWheel(0.31, 0.17, 'wheel_1', true);
  rWheel.position.set(0, 0.31, -0.76);
  bodyTilt.add(rWheel);

  const hl = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), hlMat);
  hl.position.set(0, 0.72, 0.92);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.06), tlMat);
  tl.position.set(0, 0.74, -0.82);
  bodyTilt.add(hl, tl);

  return root;
}

/**
 * Photorealistic Executive Twin-Turbine Helicopter (Airbus H145 / Bell 429 style)
 * Zero bulbous sphere canopy — features flush lofted nose glazing, mullion pillars,
 * recessed turbine nacelles, brushed titanium exhausts, shrouded Fenestron tail duct,
 * curved tubular TubeGeometry landing skids, and swept airfoiled rotor blades.
 */
function buildHelicopterTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0x0f4c81, 0.18, 0.72);
  const stripeMat = makeRoleMat('stripe', 0xe4e4e7, 0.25, 0.55);
  const titaniumMat = makeRoleMat('metal', 0x3f434a, 0.28, 0.88);
  const chromeMat = makeRoleMat('chrome', 0xd4d4d8, 0.14, 0.95);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.52, 0.28);
  const glassMat = makeRoleMat('glass', 0x0b1628, 0.04, 0.16);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.08, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  // 1. Seamless 9-Station Lower & Aft Sculpted Fuselage Shell
  const fuselageGeo = buildLoftedGeometry([
    { z: -1.75, ring: [[-0.24, 1.3], [0.24, 1.3], [0.34, 1.62], [0.22, 1.92], [-0.22, 1.92], [-0.34, 1.62]] },
    { z: -0.95, ring: [[-0.78, 0.62], [0.78, 0.62], [0.98, 1.24], [0.76, 1.98], [-0.76, 1.98], [-0.98, 1.24]] },
    { z: 0.0, ring: [[-0.88, 0.54], [0.88, 0.54], [1.04, 1.15], [0.82, 2.02], [-0.82, 2.02], [-1.04, 1.15]] },
    { z: 1.05, ring: [[-0.84, 0.55], [0.84, 0.55], [0.98, 1.02], [0.74, 1.24], [-0.74, 1.24], [-0.98, 1.02]] },
    { z: 2.05, ring: [[-0.68, 0.6], [0.68, 0.6], [0.78, 0.95], [0.56, 1.12], [-0.56, 1.12], [-0.78, 0.95]] },
    { z: 2.72, ring: [[-0.36, 0.68], [0.36, 0.68], [0.42, 0.88], [0.26, 0.98], [-0.26, 0.98], [-0.42, 0.88]] },
    { z: 3.05, ring: [[-0.12, 0.74], [0.12, 0.74], [0.16, 0.84], [0.08, 0.89], [-0.08, 0.89], [-0.16, 0.84]] },
  ]);
  bodyTilt.add(new THREE.Mesh(fuselageGeo, paintMat));

  // Painted Roof Shell over cockpit & passenger cabin
  const roofShellGeo = buildLoftedGeometry([
    { z: -1.1, ring: [[-0.82, 1.88], [0.82, 1.88], [0.62, 2.12], [-0.62, 2.12]] },
    { z: 0.25, ring: [[-0.84, 1.88], [0.84, 1.88], [0.64, 2.1], [-0.64, 2.1]] },
    { z: 1.32, ring: [[-0.68, 1.84], [0.68, 1.84], [0.48, 1.98], [-0.48, 1.98]] },
  ]);
  bodyTilt.add(new THREE.Mesh(roofShellGeo, paintMat));

  // Flush Contoured Wrap-Around Cockpit Windshield & Side Canopy Glass
  const windshieldGeo = buildLoftedGeometry([
    { z: 0.95, ring: [[-0.88, 1.02], [0.88, 1.02], [0.76, 1.88], [-0.76, 1.88]] },
    { z: 1.38, ring: [[-0.82, 1.04], [0.82, 1.04], [0.64, 1.85], [-0.64, 1.85]] },
    { z: 2.05, ring: [[-0.68, 1.06], [0.68, 1.06], [0.46, 1.54], [-0.46, 1.54]] },
    { z: 2.66, ring: [[-0.36, 0.94], [0.36, 0.94], [0.22, 1.12], [-0.22, 1.12]] },
  ]);
  bodyTilt.add(new THREE.Mesh(windshieldGeo, glassMat));

  // Structural Center Windshield Spine & A-Pillars + Overhead Wiper Mount
  const centerSpineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.98, 2.66),
    new THREE.Vector3(0, 1.52, 2.02),
    new THREE.Vector3(0, 1.88, 1.28),
  ]);
  bodyTilt.add(
    new THREE.Mesh(new THREE.TubeGeometry(centerSpineCurve, 10, 0.032, 8, false), carbonMat),
  );
  for (const sx of [-1, 1]) {
    const aPillarCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx * 0.42, 0.96, 2.55),
      new THREE.Vector3(sx * 0.72, 1.48, 1.95),
      new THREE.Vector3(sx * 0.76, 1.86, 1.25),
    ]);
    bodyTilt.add(
      new THREE.Mesh(new THREE.TubeGeometry(aPillarCurve, 10, 0.034, 8, false), paintMat),
    );
    // Sliding passenger door recessed window panes & door seam handles
    const doorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.56, 1.02), glassMat);
    doorGlass.position.set(sx * 0.97, 1.48, 0.15);
    const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.16), chromeMat);
    doorHandle.position.set(sx * 1.01, 1.06, 0.48);
    const accentStripe = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.09, 2.55), stripeMat);
    accentStripe.position.set(sx * 1.01, 0.88, 0.25);
    bodyTilt.add(doorGlass, doorHandle, accentStripe);
  }

  // Detailed Interior Cockpit (Seats, Illuminated Dual-MFD Panel, Collective & Cyclic Controls)
  bodyTilt.add(createInteriorCabin(1.42, 0.72, 1.72, 0.62, -0.34));
  const cyclic = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.48, 8), carbonMat);
  cyclic.position.set(-0.34, 0.95, 1.38);
  cyclic.rotation.x = -0.25;
  const cyclicGrip = new THREE.Mesh(new THREE.SphereGeometry(0.034, 8, 6), carbonMat);
  cyclicGrip.position.set(-0.34, 1.18, 1.44);
  bodyTilt.add(cyclic, cyclicGrip);

  // FLIR Gimbal Camera & Radar Chin Pod under Nose
  const gimbalHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.16, 12), titaniumMat);
  gimbalHousing.position.set(0, 0.58, 2.48);
  const gimbalSphere = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 12), carbonMat);
  gimbalSphere.position.set(0, 0.45, 2.48);
  const flirLens = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.06, 12), glassMat);
  flirLens.rotation.x = Math.PI / 2;
  flirLens.position.set(0, 0.44, 2.61);
  bodyTilt.add(gimbalHousing, gimbalSphere, flirLens);

  // Twin-Turbine Upper Engine Cowling with Recessed Intakes & Titanium Exhausts
  const cowlingGeo = buildLoftedGeometry([
    { z: -1.65, ring: [[-0.22, 1.94], [0.22, 1.94], [0.28, 2.32], [0.16, 2.46], [-0.16, 2.46], [-0.28, 2.32]] },
    { z: -0.75, ring: [[-0.48, 1.98], [0.48, 1.98], [0.56, 2.42], [0.36, 2.66], [-0.36, 2.66], [-0.56, 2.42]] },
    { z: 0.45, ring: [[-0.52, 2.02], [0.52, 2.02], [0.58, 2.46], [0.36, 2.7], [-0.36, 2.7], [-0.58, 2.46]] },
    { z: 1.15, ring: [[-0.36, 1.95], [0.36, 1.95], [0.4, 2.28], [0.24, 2.4], [-0.24, 2.4], [-0.4, 2.28]] },
  ]);
  bodyTilt.add(new THREE.Mesh(cowlingGeo, paintMat));

  for (const sx of [-0.34, 0.34]) {
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.32), carbonMat);
    intake.position.set(sx, 2.26, 0.85);
    const exhaustPts = [
      new THREE.Vector2(0.13, 0),
      new THREE.Vector2(0.15, 0.25),
      new THREE.Vector2(0.12, 0.62),
      new THREE.Vector2(0.09, 0.62),
      new THREE.Vector2(0.11, 0.1),
    ];
    const exhaustGeo = new THREE.LatheGeometry(exhaustPts, 16);
    exhaustGeo.rotateX(-Math.PI / 2);
    const exhaustPipe = new THREE.Mesh(exhaustGeo, chromeMat);
    exhaustPipe.position.set(sx, 2.24, -1.25);
    exhaustPipe.rotation.y = sx > 0 ? 0.18 : -0.18;
    bodyTilt.add(intake, exhaustPipe);
  }

  // Tapered Sculpted Tail Boom
  const boomGeo = buildLoftedGeometry([
    { z: -5.45, ring: [[-0.08, 1.72], [0.08, 1.72], [0.1, 2.02], [-0.1, 2.02]] },
    { z: -3.55, ring: [[-0.14, 1.56], [0.14, 1.56], [0.18, 1.94], [-0.18, 1.94]] },
    { z: -1.65, ring: [[-0.26, 1.38], [0.26, 1.38], [0.3, 1.92], [-0.3, 1.92]] },
  ]);
  bodyTilt.add(new THREE.Mesh(boomGeo, paintMat));

  // Airfoil Horizontal Stabilizer + Swept Endplate Fins
  const hStabShape = new THREE.Shape();
  hStabShape.moveTo(-1.18, -0.22);
  hStabShape.lineTo(1.18, -0.22);
  hStabShape.lineTo(1.02, 0.22);
  hStabShape.lineTo(-1.02, 0.22);
  hStabShape.closePath();
  const hStabGeo = new THREE.ExtrudeGeometry(hStabShape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02 });
  hStabGeo.rotateX(Math.PI / 2);
  const hStab = new THREE.Mesh(hStabGeo, paintMat);
  hStab.position.set(0, 1.78, -4.18);
  bodyTilt.add(hStab);

  for (const sx of [-1.14, 1.14]) {
    const endFin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.42), stripeMat);
    endFin.position.set(sx, 1.82, -4.18);
    bodyTilt.add(endFin);
  }

  // Swept Vertical Tail Fin + Shrouded Fenestron Duct & Multi-Blade Fan
  const vFinShape = new THREE.Shape();
  vFinShape.moveTo(0, 0);
  vFinShape.lineTo(0.85, 0);
  vFinShape.lineTo(1.32, 1.52);
  vFinShape.lineTo(0.75, 1.52);
  vFinShape.closePath();
  const vFinGeo = new THREE.ExtrudeGeometry(vFinShape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03 });
  vFinGeo.rotateY(Math.PI / 2);
  const vFin = new THREE.Mesh(vFinGeo, paintMat);
  vFin.position.set(-0.07, 1.72, -5.65);
  bodyTilt.add(vFin);

  const ductShroud = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.09, 10, 24), titaniumMat);
  ductShroud.rotation.y = Math.PI / 2;
  ductShroud.position.set(0, 2.25, -5.42);
  bodyTilt.add(ductShroud);

  const tailRotor = new THREE.Group();
  tailRotor.name = 'tailRotor';
  tailRotor.position.set(0, 2.25, -5.42);
  const tailHub = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.16, 12), chromeMat);
  tailHub.rotation.z = Math.PI / 2;
  tailRotor.add(tailHub);
  for (let b = 0; b < 7; b++) {
    const bp = new THREE.Group();
    bp.rotation.x = (b / 7) * Math.PI * 2;
    const tb = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.075), carbonMat);
    tb.position.y = 0.2;
    bp.add(tb);
    tailRotor.add(bp);
  }
  bodyTilt.add(tailRotor);

  // Curved Tubular Landing Skids + Angled Struts + Boarding Steps
  for (const sx of [-0.98, 0.98]) {
    const skidCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.08, -1.55),
      new THREE.Vector3(sx, 0.06, 0.2),
      new THREE.Vector3(sx, 0.07, 1.95),
      new THREE.Vector3(sx, 0.28, 2.42),
    ]);
    bodyTilt.add(new THREE.Mesh(new THREE.TubeGeometry(skidCurve, 16, 0.052, 10, false), titaniumMat));

    const strutFCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.08, 1.35),
      new THREE.Vector3(sx * 0.72, 0.65, 1.35),
    ]);
    const strutBCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sx, 0.08, -0.72),
      new THREE.Vector3(sx * 0.72, 0.65, -0.72),
    ]);
    bodyTilt.add(
      new THREE.Mesh(new THREE.TubeGeometry(strutFCurve, 6, 0.038, 8, false), titaniumMat),
      new THREE.Mesh(new THREE.TubeGeometry(strutBCurve, 6, 0.038, 8, false), titaniumMat),
    );

    const stepPlate = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.03, 0.85), chromeMat);
    stepPlate.position.set(sx * 0.94, 0.24, 0.35);
    bodyTilt.add(stepPlate);
  }

  // Detailed Articulated Rotor Mast, Swashplate & 4 Swept Airfoil Blades
  const mainRotor = new THREE.Group();
  mainRotor.name = 'mainRotor';
  mainRotor.position.set(0, 2.98, 0.12);

  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.56, 14), titaniumMat);
  mast.position.y = -0.22;
  const swashplate = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.06, 16), chromeMat);
  swashplate.position.y = -0.15;
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 0.18, 16), carbonMat);
  hubCap.position.y = 0.04;
  mainRotor.add(mast, swashplate, hubCap);

  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.28, -0.11);
  bladeShape.lineTo(4.05, -0.1);
  bladeShape.lineTo(4.32, 0.04);
  bladeShape.lineTo(4.24, 0.13);
  bladeShape.lineTo(0.28, 0.11);
  bladeShape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.022,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.01,
  });
  bladeGeo.rotateX(Math.PI / 2);

  for (let b = 0; b < 4; b++) {
    const bPivot = new THREE.Group();
    bPivot.rotation.y = (b / 4) * Math.PI * 2;
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 0.13), titaniumMat);
    grip.position.set(0.28, 0, 0);
    const blade = new THREE.Mesh(bladeGeo, carbonMat);
    blade.position.set(0.15, 0.01, 0);
    const tipPaint = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.028, 0.19), stripeMat);
    tipPaint.position.set(4.15, 0, 0);
    bPivot.add(grip, blade, tipPaint);
    mainRotor.add(bPivot);
  }
  bodyTilt.add(mainRotor);

  // Nose Searchlight & Tail Anti-Collision Beacon
  const search = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.14, 12), hlMat);
  search.rotation.x = Math.PI / 2;
  search.position.set(0, 0.65, 2.76);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), tlMat);
  strobe.position.set(0, 3.28, -5.02);
  bodyTilt.add(search, strobe);

  return root;
}

function buildAirplaneTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0xf8fafc, 0.18, 0.48);
  const stripeMat = makeRoleMat('stripe', 0x0284c7, 0.24, 0.55);
  const metalMat = makeRoleMat('chrome', 0xd4d4d8, 0.18, 0.94);
  const darkMat = makeRoleMat('carbon', 0x18181b, 0.52, 0.28);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.05, 0.22);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  const fusePts = [
    new THREE.Vector2(0.01, -5.8),
    new THREE.Vector2(0.24, -5.4),
    new THREE.Vector2(0.55, -3.5),
    new THREE.Vector2(0.88, -1.2),
    new THREE.Vector2(0.92, 1.6),
    new THREE.Vector2(0.82, 3.0),
    new THREE.Vector2(0.52, 4.1),
    new THREE.Vector2(0.22, 4.65),
    new THREE.Vector2(0.01, 4.82),
  ];
  const fuseGeo = new THREE.LatheGeometry(fusePts, 24);
  fuseGeo.rotateX(Math.PI / 2);
  const fuselage = new THREE.Mesh(fuseGeo, paintMat);
  fuselage.position.y = 1.65;
  bodyTilt.add(fuselage);

  // Flush contoured cockpit windshield + side passenger cabin windows
  const cockpitGlassGeo = buildLoftedGeometry([
    { z: 2.35, ring: [[-0.64, 1.84], [0.64, 1.84], [0.46, 2.32], [-0.46, 2.32]] },
    { z: 3.1, ring: [[-0.58, 1.84], [0.58, 1.84], [0.38, 2.18], [-0.38, 2.18]] },
    { z: 3.85, ring: [[-0.38, 1.76], [0.38, 1.76], [0.22, 1.94], [-0.22, 1.94]] },
  ]);
  bodyTilt.add(new THREE.Mesh(cockpitGlassGeo, glassMat));
  bodyTilt.add(createInteriorCabin(1.25, 2.55, 3.35, 1.25, -0.28));

  for (const sx of [-0.9, 0.9]) {
    for (let wz = -1.6; wz <= 1.6; wz += 0.65) {
      const pWin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 0.34), glassMat);
      pWin.position.set(sx, 1.84, wz);
      bodyTilt.add(pWin);
    }
  }

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.7, 1.1);
  wingShape.lineTo(6.4, -1.2);
  wingShape.lineTo(6.4, -2.0);
  wingShape.lineTo(0.7, -1.35);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.04,
  });
  wingGeo.rotateX(Math.PI / 2);

  const wingR = new THREE.Mesh(wingGeo, paintMat);
  wingR.position.set(0, 1.32, 0);
  const wingL = wingR.clone();
  wingL.scale.x = -1;
  bodyTilt.add(wingR, wingL);

  for (const wx of [-6.35, 6.35]) {
    const winglet = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 0.78), stripeMat);
    winglet.position.set(wx, 1.62, -1.62);
    winglet.rotation.z = wx > 0 ? -0.25 : 0.25;
    bodyTilt.add(winglet);
  }

  const vTail = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, 1.35), stripeMat);
  vTail.position.set(0, 2.8, -4.85);
  vTail.rotation.x = -0.45;
  const hTail = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.1, 0.85), paintMat);
  hTail.position.set(0, 3.65, -5.25);
  bodyTilt.add(vTail, hTail);

  [-2.35, 2.35].forEach((ex, idx) => {
    const nacelle = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.38, 1.75, 18), paintMat);
    nacelle.rotation.x = Math.PI / 2;
    nacelle.position.set(ex, 0.96, 0.25);
    const intakeRim = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.045, 8, 20), metalMat);
    intakeRim.position.set(ex, 0.96, 1.12);

    const fan = new THREE.Group();
    fan.name = `propeller_${idx}`;
    fan.position.set(ex, 0.96, 1.04);
    for (let b = 0; b < 8; b++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.68, 0.03), darkMat);
      blade.rotation.z = (b / 8) * Math.PI;
      fan.add(blade);
    }
    bodyTilt.add(nacelle, intakeRim, fan);
  });

  const noseGear = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.95, 8), metalMat);
  noseGear.position.set(0, 0.65, 3.35);
  bodyTilt.add(noseGear);
  const nWheel = createSpokedWheel(0.24, 0.16, 'wheel_0', false);
  nWheel.position.set(0, 0.24, 3.35);
  root.add(nWheel);

  [
    [-1.4, -0.55],
    [1.4, -0.55],
  ].forEach(([gx, gz], idx) => {
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 1.0, 8), metalMat);
    strut.position.set(gx, 0.72, gz);
    bodyTilt.add(strut);
    const gearWheel = createSpokedWheel(0.3, 0.2, `wheel_${idx + 1}`, false);
    gearWheel.position.set(gx, 0.3, gz);
    root.add(gearWheel);
  });

  const hl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), hlMat);
  hl.position.set(0, 0.75, 3.45);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), tlMat);
  strobe.position.set(0, 3.72, -5.25);
  bodyTilt.add(hl, strobe);

  return root;
}

export async function createGltfAssetLibrary(): Promise<GltfAssetLibrary> {
  const exporter = new GLTFExporter();
  const loader = new GLTFLoader();

  const builders: Record<GltfModelKey, () => THREE.Group> = {
    car_coupe: buildSportsCarTemplate,
    car_suv: buildSuvTemplate,
    car_sedan: buildSedanTemplate,
    truck_semi: buildSemiTruckTemplate,
    bus_metro: buildBusTemplate,
    moto_superbike: buildSuperbikeTemplate,
    heli_twin: buildHelicopterTemplate,
    plane_jet: buildAirplaneTemplate,
  };

  const cachedScenes = new Map<GltfModelKey, THREE.Group>();

  const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
  const entries = Object.entries(builders) as Array<[GltfModelKey, () => THREE.Group]>;
  for (let i = 0; i < entries.length; i++) {
    const [key, buildFn] = entries[i];
    const sourceGroup = buildFn();
    const glb = (await exporter.parseAsync(sourceGroup, { binary: true })) as ArrayBuffer;
    const gltf = await loader.parseAsync(glb, '');
    cachedScenes.set(key, gltf.scene);

    sourceGroup.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      if (m.material) {
        if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
        else m.material.dispose();
      }
    });
    if (i < entries.length - 1) await yieldFrame();
  }

  return {
    getClone: (key: GltfModelKey): THREE.Group => {
      const template = cachedScenes.get(key);
      if (!template) return new THREE.Group();
      return template.clone(true);
    },
    dispose: () => {
      cachedScenes.forEach((sceneGroup) => {
        sceneGroup.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.geometry) m.geometry.dispose();
          if (m.material) {
            if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
            else m.material.dispose();
          }
        });
      });
      cachedScenes.clear();
    },
  };
}
