import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type GltfModelKey =
  | 'car_coupe'
  | 'car_suv'
  | 'car_sedan'
  | 'truck_semi'
  | 'bus_metro'
  | 'moto_superbike'
  | 'heli_twin'
  | 'plane_jet'
  | 'boat_speedboat';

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

const SKIP_MERGE_PREFIXES = [
  'steeringWheel',
  'driverDoorPivot',
  'mainRotor',
  'tailRotor',
  'propeller_',
  'frontPivot_',
  'wheel_',
];

function shouldSkipMerge(name: string): boolean {
  if (!name) return false;
  for (let i = 0; i < SKIP_MERGE_PREFIXES.length; i++) {
    if (name === SKIP_MERGE_PREFIXES[i] || name.startsWith(SKIP_MERGE_PREFIXES[i])) return true;
  }
  return false;
}

function normalizeForMerge(raw: THREE.BufferGeometry, mat4: THREE.Matrix4): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  g.applyMatrix4(mat4);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  const pos = g.getAttribute('position');
  if (!g.getAttribute('uv') && pos) {
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
  }
  for (const attrName of Object.keys(g.attributes)) {
    if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
      g.deleteAttribute(attrName);
    }
  }
  return g;
}

function mergeRoleMeshes(container: THREE.Group, skipAnimated = true): void {
  const batches = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
  const toRemove: THREE.Mesh[] = [];
  const identity = new THREE.Matrix4();

  const visit = (node: THREE.Object3D, parentRel: THREE.Matrix4) => {
    node.updateMatrix();
    const rel = node === container ? identity : new THREE.Matrix4().multiplyMatrices(parentRel, node.matrix);
    if (node !== container && skipAnimated && shouldSkipMerge(node.name)) {
      return;
    }
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && mesh.geometry && !Array.isArray(mesh.material)) {
      const matName = mesh.material.name || 'default';
      let batch = batches.get(matName);
      if (!batch) {
        batch = { mat: mesh.material, geos: [] };
        batches.set(matName, batch);
      }
      batch.geos.push(normalizeForMerge(mesh.geometry, rel));
      toRemove.push(mesh);
      return;
    }
    for (let i = 0; i < node.children.length; i++) {
      visit(node.children[i], rel);
    }
  };

  visit(container, identity);

  for (let i = 0; i < toRemove.length; i++) {
    const m = toRemove[i];
    m.parent?.remove(m);
    m.geometry.dispose();
  }

  batches.forEach(({ mat, geos }, matName) => {
    if (geos.length === 0) return;
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (geos.length > 1) {
      for (let i = 0; i < geos.length; i++) geos[i].dispose();
    }
    if (merged) {
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `merged_${matName}`;
      container.add(mesh);
    }
  });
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
  const tireGeo = new THREE.LatheGeometry(tirePts, 24);
  tireGeo.rotateZ(Math.PI / 2);
  wheel.add(new THREE.Mesh(tireGeo, tireMat));

  const barrel = new THREE.Mesh(
    new THREE.CylinderGeometry(rRim, rRim, width * 0.78, 20, 1, true),
    alloyMat,
  );
  barrel.rotation.z = Math.PI / 2;
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(rRim * 0.27, rRim * 0.27, width * 0.48, 12),
    alloyMat,
  );
  hub.rotation.z = Math.PI / 2;
  wheel.add(barrel, hub);

  // Twin-5 performance split-spokes
  const spokeGeo = new THREE.BoxGeometry(width * 0.1, rRim * 0.82, rRim * 0.085);
  for (let i = 0; i < 5; i++) {
    const baseA = (i / 5) * Math.PI * 2;
    for (const sOff of [-0.13, 0.13]) {
      const a = baseA + sOff;
      const spoke = new THREE.Mesh(spokeGeo, alloyMat);
      spoke.position.set(0, Math.cos(a) * rRim * 0.49, Math.sin(a) * rRim * 0.49);
      spoke.rotation.x = -a + sOff * 0.4;
      wheel.add(spoke);
    }
  }

  if (withCaliper) {
    const rotor = new THREE.Mesh(
      new THREE.CylinderGeometry(rRim * 0.78, rRim * 0.78, 0.035, 16),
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

  mergeRoleMeshes(wheel, false);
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

  const leatherMat = makeRoleMat('interior', 0x1b1c22, 0.58, 0.1);
  const trimMat = makeRoleMat('carbon', 0x27272a, 0.44, 0.3);
  const chromeMat = makeRoleMat('chrome', 0xd4d4d8, 0.16, 0.92);
  const gaugeMat = makeRoleMat('dash', 0x38bdf8, 0.16, 0.12);

  const floor = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.06, 1.85), trimMat);
  floor.position.set(0, floorY, seatZ + 0.35);
  const centerTunnel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 1.5), leatherMat);
  centerTunnel.position.set(0, floorY + 0.16, seatZ + 0.45);
  const armrest = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.09, 0.42), leatherMat);
  armrest.position.set(0, floorY + 0.32, seatZ - 0.02);
  interior.add(floor, centerTunnel, armrest);

  const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.16, 8), trimMat);
  stalk.position.set(0, floorY + 0.34, seatZ + 0.65);
  stalk.rotation.x = 0.2;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 8), chromeMat);
  knob.position.set(0, floorY + 0.42, seatZ + 0.67);
  interior.add(stalk, knob);

  // Sport-bolstered bucket seats with side bolsters & dual headrest posts
  for (const sx of [-width * 0.24, width * 0.24]) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.11, 0.46), leatherMat);
    base.position.set(sx, floorY + 0.14, seatZ + 0.12);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.56, 0.11), leatherMat);
    back.position.set(sx, floorY + 0.44, seatZ - 0.1);
    back.rotation.x = -0.22;
    for (const bx of [-0.18, 0.18]) {
      const bolster = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.48, 0.14), leatherMat);
      bolster.position.set(sx + bx, floorY + 0.42, seatZ - 0.06);
      bolster.rotation.x = -0.22;
      interior.add(bolster);
    }
    const headRest = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.092, 0.17, 10), leatherMat);
    headRest.position.set(sx, floorY + 0.78, seatZ - 0.18);
    interior.add(base, back, headRest);
  }

  // Contoured Dashboard, Instrument Hood Binnacle & Twin Gauges + Infotainment
  const dash = new THREE.Mesh(new THREE.BoxGeometry(width * 0.86, 0.22, 0.36), trimMat);
  dash.position.set(0, floorY + 0.44, dashZ);
  const binnacle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.17, 0.19, 0.24, 12, 1, false, 0, Math.PI),
    trimMat,
  );
  binnacle.rotation.z = Math.PI / 2;
  binnacle.rotation.y = Math.PI / 2;
  binnacle.position.set(steeringWheelX, floorY + 0.56, dashZ - 0.1);
  const cluster = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.095, 0.03), gaugeMat);
  cluster.position.set(steeringWheelX, floorY + 0.52, dashZ - 0.16);
  const centerNav = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.035), gaugeMat);
  centerNav.position.set(0, floorY + 0.5, dashZ - 0.175);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.26, 8), trimMat);
  column.rotation.x = Math.PI / 2 - 0.35;
  column.position.set(steeringWheelX, floorY + 0.47, dashZ - 0.18);
  interior.add(dash, binnacle, cluster, centerNav, column);

  const steeringPivot = new THREE.Group();
  steeringPivot.name = 'steeringWheel';
  steeringPivot.position.set(steeringWheelX, floorY + 0.52, dashZ - 0.28);
  steeringPivot.rotation.x = -0.35;

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.019, 8, 24), leatherMat);
  const centerPad = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12), trimMat);
  centerPad.rotation.x = Math.PI / 2;
  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.024, 0.018), chromeMat);
  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.14, 0.018), chromeMat);
  spokeV.position.y = -0.07;
  steeringPivot.add(rim, centerPad, spokeH, spokeV);
  interior.add(steeringPivot);

  return interior;
}

function buildAeroMirror(sx: number, y: number, z: number, paintMat: THREE.Material, stemMat: THREE.Material) {
  const g = new THREE.Group();
  const stem = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.045), stemMat);
  stem.position.set(sx * 0.94, y - 0.015, z);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), paintMat);
  cap.scale.set(1.28, 0.68, 0.95);
  cap.position.set(sx, y, z);
  g.add(stem, cap);
  return g;
}

function buildSportsCarTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0xff2a85, 0.14, 0.78);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.44, 0.28);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.04, 0.22);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.14, 0.94);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.08, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.1, 0.1);

  const lowerHullGeo = buildLoftedGeometry([
    { z: -2.24, ring: [[-0.86, 0.34], [0.86, 0.34], [0.93, 0.72], [0.76, 0.89], [-0.76, 0.89], [-0.93, 0.72]] },
    { z: -1.45, ring: [[-0.96, 0.22], [0.96, 0.22], [1.01, 0.68], [0.84, 0.88], [-0.84, 0.88], [-1.01, 0.68]] },
    { z: 0.0, ring: [[-0.93, 0.2], [0.93, 0.2], [0.99, 0.64], [0.86, 0.84], [-0.86, 0.84], [-0.99, 0.64]] },
    { z: 1.38, ring: [[-0.94, 0.2], [0.94, 0.2], [0.99, 0.62], [0.82, 0.79], [-0.82, 0.79], [-0.99, 0.62]] },
    { z: 2.24, ring: [[-0.82, 0.22], [0.82, 0.22], [0.88, 0.44], [0.64, 0.55], [-0.64, 0.55], [-0.88, 0.44]] },
  ]);
  bodyTilt.add(new THREE.Mesh(lowerHullGeo, paintMat));

  const glassCanopyGeo = buildLoftedGeometry([
    { z: -1.35, ring: [[-0.78, 0.84], [0.78, 0.84], [0.62, 1.16], [-0.62, 1.16]] },
    { z: -0.55, ring: [[-0.76, 0.84], [0.76, 0.84], [0.62, 1.28], [-0.62, 1.28]] },
    { z: 0.28, ring: [[-0.76, 0.84], [0.76, 0.84], [0.62, 1.26], [-0.62, 1.26]] },
    { z: 0.98, ring: [[-0.78, 0.78], [0.78, 0.78], [0.66, 0.84], [-0.66, 0.84]] },
  ]);
  bodyTilt.add(new THREE.Mesh(glassCanopyGeo, glassMat));

  // Contoured curved sports roof dome instead of flat slab
  const roofGeo = buildLoftedGeometry([
    { z: -0.72, ring: [[-0.63, 1.25], [0.63, 1.25], [0.56, 1.31], [-0.56, 1.31]] },
    { z: -0.15, ring: [[-0.63, 1.27], [0.63, 1.27], [0.56, 1.34], [-0.56, 1.34]] },
    { z: 0.34, ring: [[-0.62, 1.24], [0.62, 1.24], [0.55, 1.29], [-0.55, 1.29]] },
  ]);
  bodyTilt.add(new THREE.Mesh(roofGeo, paintMat));

  for (const sx of [-0.68, 0.68]) {
    const aPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.032, 0.78, 8), carbonMat);
    aPillar.position.set(sx, 1.03, 0.62);
    aPillar.rotation.x = 0.94;
    aPillar.rotation.z = sx > 0 ? 0.18 : -0.18;
    const cPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.92, 8), paintMat);
    cPillar.position.set(sx, 1.02, -0.94);
    cPillar.rotation.x = -1.08;
    cPillar.rotation.z = sx > 0 ? 0.16 : -0.16;
    bodyTilt.add(aPillar, cPillar, buildAeroMirror(sx * 1.48, 0.89, 0.64, paintMat, carbonMat));
  }

  bodyTilt.add(createInteriorCabin(1.56, -0.22, 0.72, 0.34, -0.36));

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.055, 0.38), carbonMat);
  splitter.position.set(0, 0.22, 2.16);
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.12, 0.25), carbonMat);
  diffuser.position.set(0, 0.3, -2.21);
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.045, 0.28), carbonMat);
  wingBlade.position.set(0, 1.09, -2.02);
  const strutL = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.24, 0.18), carbonMat);
  strutL.position.set(-0.52, 0.95, -2.02);
  const strutR = strutL.clone();
  strutR.position.x = 0.52;
  bodyTilt.add(splitter, diffuser, wingBlade, strutL, strutR);

  for (const ex of [-0.56, -0.44, 0.44, 0.56]) {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.16, 10), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(ex, 0.32, -2.26);
    bodyTilt.add(tip);
  }

  // Articulated Left-Side Driver Door (hinged at front A-pillar)
  const driverDoor = new THREE.Group();
  driverDoor.name = 'driverDoorPivot';
  driverDoor.position.set(-0.94, 0.56, 0.44);
  const cDoorSkin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.48, 1.06), paintMat);
  cDoorSkin.position.set(0, 0, -0.53);
  const cDoorGlass = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.86), glassMat);
  cDoorGlass.position.set(0.03, 0.34, -0.54);
  const cDoorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.16), chromeMat);
  cDoorHandle.position.set(-0.04, 0.14, -0.82);
  driverDoor.add(cDoorSkin, cDoorGlass, cDoorHandle);
  bodyTilt.add(driverDoor);

  for (const sx of [-0.94, 0.94]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.075, 1.98), carbonMat);
    skirt.position.set(sx, 0.22, 0.02);
    if (sx > 0) {
      const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.18), chromeMat);
      doorHandle.position.set(sx * 1.04, 0.7, -0.08);
      bodyTilt.add(doorHandle);
    }
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.26, 0.42), carbonMat);
    intake.position.set(sx * 1.0, 0.5, -0.78);
    bodyTilt.add(skirt, intake);
  }
  const frontGrille = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.2, 0.08), carbonMat);
  frontGrille.position.set(0, 0.34, 2.23);
  bodyTilt.add(frontGrille);

  for (const hx of [-0.66, 0.66]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.078, 0.09), hlMat);
    hl.position.set(hx, 0.49, 2.18);
    const hlBezel = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.125, 0.06), carbonMat);
    hlBezel.position.set(hx, 0.49, 2.16);
    bodyTilt.add(hl, hlBezel);
  }
  const tlBar = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.07, 0.08), tlMat);
  tlBar.position.set(0, 0.72, -2.24);
  bodyTilt.add(tlBar);

  mergeRoleMeshes(bodyTilt, true);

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

  const paintMat = makeRoleMat('paint', 0x64748b, 0.16, 0.72);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.5, 0.26);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.15, 0.94);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.04, 0.22);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.08, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.1, 0.1);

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

  const roofGeo = buildLoftedGeometry([
    { z: -0.82, ring: [[-0.66, 1.4], [0.66, 1.4], [0.58, 1.48], [-0.58, 1.48]] },
    { z: -0.15, ring: [[-0.67, 1.42], [0.67, 1.42], [0.58, 1.5], [-0.58, 1.5]] },
    { z: 0.42, ring: [[-0.66, 1.39], [0.66, 1.39], [0.56, 1.46], [-0.56, 1.46]] },
  ]);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.28, 0.08), chromeMat);
  grille.position.set(0, 0.55, 2.24);
  const grilleInner = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.22, 0.09), carbonMat);
  grilleInner.position.set(0, 0.55, 2.25);
  const bumperTrim = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.12, 0.12), carbonMat);
  bumperTrim.position.set(0, 0.32, 2.23);
  const rearDiffuser = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.14, 0.12), carbonMat);
  rearDiffuser.position.set(0, 0.36, -2.27);
  bodyTilt.add(new THREE.Mesh(roofGeo, paintMat), grille, grilleInner, bumperTrim, rearDiffuser);

  const sDoor = new THREE.Group();
  sDoor.name = 'driverDoorPivot';
  sDoor.position.set(-0.92, 0.64, 0.54);
  const sDoorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.54, 1.02), paintMat);
  sDoorPanel.position.set(0, 0, -0.51);
  const sDoorWindow = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 0.86), glassMat);
  sDoorWindow.position.set(0.03, 0.42, -0.52);
  const sDoorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.16), chromeMat);
  sDoorHandle.position.set(-0.04, 0.16, -0.78);
  sDoor.add(sDoorPanel, sDoorWindow, sDoorHandle);
  bodyTilt.add(sDoor);

  for (const sx of [-0.72, 0.72]) {
    const aPillar = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.72, 8), carbonMat);
    aPillar.position.set(sx, 1.16, 0.7);
    aPillar.rotation.x = 0.85;
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.52, 0.12), carbonMat);
    bPillar.position.set(sx * 1.06, 1.18, -0.12);
    if (sx > 0) {
      const doorHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.035, 0.18), chromeMat);
      doorHandle.position.set(sx * 1.3, 0.82, 0.05);
      bodyTilt.add(doorHandle);
    }
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.14, 10), chromeMat);
    exhaust.rotation.x = Math.PI / 2;
    exhaust.position.set(sx * 0.72, 0.35, -2.31);
    bodyTilt.add(aPillar, bPillar, buildAeroMirror(sx * 1.4, 0.96, 0.62, paintMat, carbonMat), exhaust);
  }

  bodyTilt.add(createInteriorCabin(1.56, -0.18, 0.76, 0.36, -0.36));

  for (const hx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.11, 0.08), hlMat);
    hl.position.set(hx, 0.62, 2.23);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.11, 0.08), tlMat);
    tl.position.set(hx, 0.78, -2.28);
    bodyTilt.add(hl, tl);
  }

  mergeRoleMeshes(bodyTilt, true);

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

  const paintMat = makeRoleMat('paint', 0x2563eb, 0.18, 0.7);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.52, 0.24);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.05, 0.22);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.15, 0.94);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.08, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.1, 0.1);

  const hullGeo = buildLoftedGeometry([
    { z: -2.35, ring: [[-0.96, 0.42], [0.96, 0.42], [1.01, 0.96], [0.92, 1.05], [-0.92, 1.05], [-1.01, 0.96]] },
    { z: 1.25, ring: [[-0.98, 0.4], [0.98, 0.4], [1.02, 0.98], [0.94, 1.06], [-0.94, 1.06], [-1.02, 0.98]] },
    { z: 2.32, ring: [[-0.88, 0.42], [0.88, 0.42], [0.94, 0.8], [0.8, 0.93], [-0.8, 0.93], [-0.94, 0.8]] },
  ]);
  bodyTilt.add(new THREE.Mesh(hullGeo, paintMat));

  // Tapered contoured SUV greenhouse & rounded roof shell (no blocky cube!)
  const greenhouseGeo = buildLoftedGeometry([
    { z: -2.1, ring: [[-0.88, 1.02], [0.88, 1.02], [0.76, 1.66], [-0.76, 1.66]] },
    { z: -0.6, ring: [[-0.88, 1.02], [0.88, 1.02], [0.77, 1.69], [-0.77, 1.69]] },
    { z: 0.42, ring: [[-0.88, 1.02], [0.88, 1.02], [0.76, 1.68], [-0.76, 1.68]] },
    { z: 1.12, ring: [[-0.86, 0.98], [0.86, 0.98], [0.72, 1.08], [-0.72, 1.08]] },
  ]);
  const roofGeo = buildLoftedGeometry([
    { z: -2.02, ring: [[-0.78, 1.64], [0.78, 1.64], [0.68, 1.74], [-0.68, 1.74]] },
    { z: -0.6, ring: [[-0.79, 1.66], [0.79, 1.66], [0.7, 1.76], [-0.7, 1.76]] },
    { z: 0.46, ring: [[-0.77, 1.65], [0.77, 1.65], [0.68, 1.73], [-0.68, 1.73]] },
  ]);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.34, 0.1), carbonMat);
  grille.position.set(0, 0.68, 2.33);
  const grilleBar = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.045, 0.11), chromeMat);
  grilleBar.position.set(0, 0.72, 2.34);
  const frontSkid = new THREE.Mesh(new THREE.BoxGeometry(1.24, 0.14, 0.22), chromeMat);
  frontSkid.position.set(0, 0.42, 2.28);
  bodyTilt.add(
    new THREE.Mesh(greenhouseGeo, glassMat),
    new THREE.Mesh(roofGeo, paintMat),
    grille,
    grilleBar,
    frontSkid,
  );

  const suvDoor = new THREE.Group();
  suvDoor.name = 'driverDoorPivot';
  suvDoor.position.set(-1.0, 0.74, 0.6);
  const suvPanel = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.58, 1.04), paintMat);
  suvPanel.position.set(0, 0, -0.52);
  const suvWin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.38, 0.88), glassMat);
  suvWin.position.set(0.03, 0.45, -0.52);
  suvDoor.add(suvPanel, suvWin);
  bodyTilt.add(suvDoor);

  for (const sx of [-0.94, 0.94]) {
    const roofRail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, 2.25), chromeMat);
    roofRail.position.set(sx * 0.74, 1.76, -0.78);
    const sideStep = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.055, 2.1), carbonMat);
    sideStep.position.set(sx * 1.07, 0.38, -0.02);
    const bPillar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.14), carbonMat);
    bPillar.position.set(sx * 0.91, 1.34, -0.15);
    const cPillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.64, 0.22), paintMat);
    cPillar.position.set(sx * 0.89, 1.34, -1.96);
    cPillar.rotation.x = -0.18;
    bodyTilt.add(
      roofRail,
      sideStep,
      bPillar,
      cPillar,
      buildAeroMirror(sx * 1.12, 1.08, 0.75, paintMat, carbonMat),
    );
  }

  bodyTilt.add(createInteriorCabin(1.66, -0.15, 0.82, 0.48, -0.4));

  for (const hx of [-0.74, 0.74]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.08), hlMat);
    hl.position.set(hx, 0.76, 2.34);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.28, 0.08), tlMat);
    tl.position.set(hx, 0.86, -2.36);
    bodyTilt.add(hl, tl);
  }

  mergeRoleMeshes(bodyTilt, true);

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

  const paintMat = makeRoleMat('paint', 0xdc2626, 0.2, 0.65);
  const trailerMat = makeRoleMat('trailer', 0xe4e4e7, 0.4, 0.3);
  const darkMat = makeRoleMat('carbon', 0x18181b, 0.6, 0.26);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.14, 0.95);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.05, 0.25);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.08, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.1, 0.1);

  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.22, 8.6), darkMat);
  frame.position.set(0, 0.56, -0.4);
  bodyTilt.add(frame);

  // Sloped aerodynamic tractor hood + contoured cab + wind-deflector sleeper roof
  const hoodGeo = buildLoftedGeometry([
    { z: 2.35, ring: [[-0.98, 0.72], [0.98, 0.72], [0.94, 1.66], [0.72, 1.78], [-0.72, 1.78], [-0.94, 1.66]] },
    { z: 3.35, ring: [[-0.96, 0.7], [0.96, 0.7], [0.9, 1.56], [0.68, 1.66], [-0.68, 1.66], [-0.9, 1.56]] },
    { z: 4.0, ring: [[-0.86, 0.72], [0.86, 0.72], [0.82, 1.38], [0.62, 1.48], [-0.62, 1.48], [-0.82, 1.38]] },
  ]);
  const cabGeo = buildLoftedGeometry([
    { z: 0.45, ring: [[-1.13, 0.76], [1.13, 0.76], [1.13, 2.52], [0.92, 3.04], [-0.92, 3.04], [-1.13, 2.52]] },
    { z: 1.6, ring: [[-1.13, 0.76], [1.13, 0.76], [1.12, 2.52], [0.9, 2.94], [-0.9, 2.94], [-1.12, 2.52]] },
    { z: 2.42, ring: [[-1.08, 0.76], [1.08, 0.76], [1.02, 2.42], [0.84, 2.66], [-0.84, 2.66], [-1.02, 2.42]] },
  ]);
  const windshieldGeo = buildLoftedGeometry([
    { z: 1.45, ring: [[-1.05, 1.72], [1.05, 1.72], [0.96, 2.42], [-0.96, 2.42]] },
    { z: 2.45, ring: [[-0.98, 1.72], [0.98, 1.72], [0.84, 2.28], [-0.84, 2.28]] },
  ]);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.86, 0.1), chromeMat);
  grille.position.set(0, 1.18, 4.02);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.28, 0.22), chromeMat);
  bumper.position.set(0, 0.64, 4.04);
  bodyTilt.add(
    new THREE.Mesh(hoodGeo, paintMat),
    new THREE.Mesh(cabGeo, paintMat),
    new THREE.Mesh(windshieldGeo, glassMat),
    grille,
    bumper,
  );

  bodyTilt.add(createInteriorCabin(1.85, 1.55, 2.15, 1.32, -0.45));

  const truckDoor = new THREE.Group();
  truckDoor.name = 'driverDoorPivot';
  truckDoor.position.set(-1.14, 1.56, 2.2);
  const tPanel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.12, 0.96), paintMat);
  tPanel.position.set(0, 0, -0.48);
  const tHandle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.32, 0.05), chromeMat);
  tHandle.position.set(-0.05, -0.12, -0.82);
  truckDoor.add(tPanel, tHandle);
  bodyTilt.add(truckDoor);

  for (const sx of [-1.05, 1.05]) {
    const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.08, 2.6, 10), chromeMat);
    stack.position.set(sx, 2.15, 0.55);
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 1.35, 12), chromeMat);
    tank.rotation.x = Math.PI / 2;
    tank.position.set(sx * 0.92, 0.65, 1.15);
    const tMirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.38, 0.08), chromeMat);
    tMirror.position.set(sx * 1.16, 1.98, 2.16);
    bodyTilt.add(stack, tank, tMirror);
  }

  // Beveled corrugated-style trailer box + aero bottom side skirts
  const trailerGeo = buildLoftedGeometry([
    { z: -5.15, ring: [[-1.21, 0.78], [1.21, 0.78], [1.21, 3.34], [1.14, 3.42], [-1.14, 3.42], [-1.21, 3.34]] },
    { z: 0.25, ring: [[-1.21, 0.78], [1.21, 0.78], [1.21, 3.34], [1.14, 3.42], [-1.14, 3.42], [-1.21, 3.34]] },
  ]);
  const reefer = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 0.45), chromeMat);
  reefer.position.set(0, 2.75, 0.35);
  bodyTilt.add(new THREE.Mesh(trailerGeo, trailerMat), reefer);

  for (const sx of [-1.14, 1.14]) {
    const aeroSkirt = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 3.4), darkMat);
    aeroSkirt.position.set(sx, 0.62, -1.7);
    bodyTilt.add(aeroSkirt);
  }

  for (const hx of [-0.78, 0.78]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), hlMat);
    hl.position.set(hx, 0.92, 4.01);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.08), tlMat);
    tl.position.set(hx, 0.72, -5.16);
    bodyTilt.add(hl, tl);
  }

  mergeRoleMeshes(bodyTilt, true);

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

  const paintMat = makeRoleMat('paint', 0x0ea5e9, 0.24, 0.5);
  const trimMat = makeRoleMat('carbon', 0x1e293b, 0.52, 0.24);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.16, 0.92);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.04, 0.24);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.08, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.1, 0.1);
  const signMat = makeRoleMat('dash', 0xfbbf24, 0.2, 0.1);

  // Smoothly tapered transit coach hull + panoramic flush glazing + beveled roof
  const lowerHullGeo = buildLoftedGeometry([
    { z: -4.6, ring: [[-1.16, 0.36], [1.16, 0.36], [1.2, 1.38], [-1.2, 1.38]] },
    { z: 4.35, ring: [[-1.16, 0.36], [1.16, 0.36], [1.2, 1.38], [-1.2, 1.38]] },
    { z: 4.68, ring: [[-1.06, 0.38], [1.06, 0.38], [1.12, 1.28], [-1.12, 1.28]] },
  ]);
  const glassGeo = buildLoftedGeometry([
    { z: -4.48, ring: [[-1.16, 1.38], [1.16, 1.38], [1.14, 2.52], [-1.14, 2.52]] },
    { z: 4.35, ring: [[-1.16, 1.38], [1.16, 1.38], [1.12, 2.52], [-1.12, 2.52]] },
    { z: 4.62, ring: [[-1.06, 1.28], [1.06, 1.28], [0.98, 2.42], [-0.98, 2.42]] },
  ]);
  const roofGeo = buildLoftedGeometry([
    { z: -4.55, ring: [[-1.14, 2.52], [1.14, 2.52], [0.98, 2.78], [-0.98, 2.78]] },
    { z: 4.35, ring: [[-1.14, 2.52], [1.14, 2.52], [0.98, 2.78], [-0.98, 2.78]] },
    { z: 4.6, ring: [[-1.02, 2.42], [1.02, 2.42], [0.88, 2.66], [-0.88, 2.66]] },
  ]);
  const destSign = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.22, 0.08), signMat);
  destSign.position.set(0, 2.52, 4.58);
  const acUnit1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.22, 1.9), trimMat);
  acUnit1.position.set(0, 2.86, -1.2);
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.26, 0.22, 0.14), trimMat);
  frontBumper.position.set(0, 0.44, 4.68);
  bodyTilt.add(
    new THREE.Mesh(lowerHullGeo, paintMat),
    new THREE.Mesh(glassGeo, glassMat),
    new THREE.Mesh(roofGeo, paintMat),
    destSign,
    acUnit1,
    frontBumper,
  );

  for (const sx of [-1.22, 1.22]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.09), chromeMat);
    mirror.position.set(sx, 1.72, 4.46);
    bodyTilt.add(mirror);
  }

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
    hl.position.set(hx, 0.65, 4.66);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.08), tlMat);
    tl.position.set(hx, 0.92, -4.62);
    bodyTilt.add(hl, tl);
  }

  mergeRoleMeshes(bodyTilt, true);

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

  mergeRoleMeshes(bodyTilt, true);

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
  const heliDoor = new THREE.Group();
  heliDoor.name = 'driverDoorPivot';
  heliDoor.position.set(-0.96, 1.18, 1.24);
  const hDoorLower = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.44, 0.88), paintMat);
  hDoorLower.position.set(0, -0.12, -0.44);
  const hDoorWin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 0.82), glassMat);
  hDoorWin.position.set(0.02, 0.28, -0.44);
  heliDoor.add(hDoorLower, hDoorWin);
  bodyTilt.add(heliDoor);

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
  mergeRoleMeshes(mainRotor, false);
  mergeRoleMeshes(tailRotor, false);
  bodyTilt.add(mainRotor);

  // Wire-strike cutter & Nose Searchlight & Tail Anti-Collision Beacon
  const wireCutterTop = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.36, 0.14), titaniumMat);
  wireCutterTop.position.set(0, 2.08, 1.24);
  wireCutterTop.rotation.x = 0.42;
  const search = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.14, 12), hlMat);
  search.rotation.x = Math.PI / 2;
  search.position.set(0, 0.65, 2.76);
  const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), tlMat);
  strobe.position.set(0, 3.28, -5.02);
  bodyTilt.add(wireCutterTop, search, strobe);

  mergeRoleMeshes(bodyTilt, true);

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

  mergeRoleMeshes(bodyTilt, true);

  return root;
}

function buildSpeedboatTemplate(): THREE.Group {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  bodyTilt.name = 'bodyTiltGroup';
  root.add(bodyTilt);

  const paintMat = makeRoleMat('paint', 0xf8fafc, 0.16, 0.52);
  const stripeMat = makeRoleMat('stripe', 0x06b6d4, 0.22, 0.55);
  const interiorMat = makeRoleMat('interior', 0xfef3c7, 0.62, 0.08);
  const chromeMat = makeRoleMat('chrome', 0xe4e4e7, 0.14, 0.94);
  const carbonMat = makeRoleMat('carbon', 0x18181b, 0.5, 0.28);
  const glassMat = makeRoleMat('glass', 0x0f172a, 0.05, 0.2);
  const hlMat = makeRoleMat('headlight', 0xffffff, 0.1, 0.1);
  const tlMat = makeRoleMat('taillight', 0xef4444, 0.12, 0.1);

  // V-hull speedboat (pointed bow at +Z = +3.3, wide transom at -Z = -2.8)
  const hullGeo = buildLoftedGeometry([
    { z: -2.85, ring: [[-0.92, 0.1], [0, -0.18], [0.92, 0.1], [1.04, 0.78], [-1.04, 0.78]] },
    { z: -1.1, ring: [[-0.96, 0.06], [0, -0.24], [0.96, 0.06], [1.08, 0.84], [-1.08, 0.84]] },
    { z: 0.95, ring: [[-0.78, 0.08], [0, -0.2], [0.78, 0.08], [0.96, 0.92], [-0.96, 0.92]] },
    { z: 2.35, ring: [[-0.36, 0.18], [0, -0.04], [0.36, 0.18], [0.54, 1.02], [-0.54, 1.02]] },
    { z: 3.35, ring: [[-0.04, 0.58], [0, 0.48], [0.04, 0.58], [0.08, 1.08], [-0.08, 1.08]] },
  ]);
  bodyTilt.add(new THREE.Mesh(hullGeo, paintMat));

  // Accent hull stripe along both flanks
  for (const sx of [-1.05, 1.05]) {
    const flank = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 3.6), stripeMat);
    flank.position.set(sx, 0.56, -0.7);
    bodyTilt.add(flank);
  }

  // Forward foredeck & cockpit floor
  const deckGeo = buildLoftedGeometry([
    { z: 0.75, ring: [[-0.94, 0.88], [0.94, 0.88], [0.84, 0.98], [-0.84, 0.98]] },
    { z: 2.25, ring: [[-0.52, 0.98], [0.52, 0.98], [0.42, 1.08], [-0.42, 1.08]] },
    { z: 3.3, ring: [[-0.06, 1.05], [0.06, 1.05], [0.04, 1.1], [-0.04, 1.1]] },
  ]);
  bodyTilt.add(new THREE.Mesh(deckGeo, paintMat));

  // Open cockpit well, helm console, steering wheel & rear sunpad lounge
  const cabin = createInteriorCabin(1.56, -0.45, 0.62, 0.34, -0.38);
  bodyTilt.add(cabin);
  const sunpad = new THREE.Mesh(new THREE.BoxGeometry(1.76, 0.24, 1.15), interiorMat);
  sunpad.position.set(0, 0.68, -2.05);
  bodyTilt.add(sunpad);

  // Swept marine windshield
  const windshieldGeo = buildLoftedGeometry([
    { z: 0.25, ring: [[-0.92, 0.88], [0.92, 0.88], [0.82, 1.24], [-0.82, 1.24]] },
    { z: 0.82, ring: [[-0.86, 0.9], [0.86, 0.9], [0.68, 1.28], [-0.68, 1.28]] },
    { z: 1.15, ring: [[-0.74, 0.92], [0.74, 0.92], [0.64, 0.98], [-0.64, 0.98]] },
  ]);
  bodyTilt.add(new THREE.Mesh(windshieldGeo, glassMat));

  // Bow chrome railing & dual outboard engines + underwater propeller
  const railL = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.9, 6), chromeMat);
  railL.rotation.x = Math.PI / 2;
  railL.position.set(-0.56, 1.08, 1.85);
  const railR = railL.clone();
  railR.position.x = 0.56;
  bodyTilt.add(railL, railR);

  for (const ex of [-0.36, 0.36]) {
    const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.58, 0.52), carbonMat);
    cowl.position.set(ex, 0.72, -3.05);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.62, 0.22), carbonMat);
    leg.position.set(ex, 0.22, -3.08);
    bodyTilt.add(cowl, leg);
  }

  const prop = new THREE.Group();
  prop.name = 'propeller_0';
  prop.position.set(0, -0.05, -3.22);
  for (let b = 0; b < 3; b++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.025), chromeMat);
    blade.rotation.z = (b / 3) * Math.PI * 2;
    prop.add(blade);
  }
  bodyTilt.add(prop);

  const bowLamp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.1), hlMat);
  bowLamp.position.set(0, 0.88, 3.12);
  const sternLight = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), tlMat);
  sternLight.position.set(0, 1.18, -2.72);
  bodyTilt.add(bowLamp, sternLight);

  mergeRoleMeshes(bodyTilt, true);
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
    boat_speedboat: buildSpeedboatTemplate,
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
