import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GltfAssetLibrary } from './gltfAssets';
import {
  AsphaltUniforms,
  BRIDGE_CENTERS_X,
  CANAL_Z_MAX,
  CANAL_Z_MIN,
  OceanUniforms,
  ROAD_CENTERS_X,
  ROAD_CENTERS_Z,
  ROAD_HALF_WIDTH,
  bridgeDeckHeight,
  buildContinuousTerrainAndOcean,
  getDistrictAt,
  getInteriorAt,
  getSurfaceAt,
  groundHeightAt,
  mountainRoadCenterX,
} from './terrain';
import { SpatialColliderIndex } from './physics';
import { ProceduralTextureSet } from './textures';
import { AABB, BuildingFootprint, DynamicProp, PickupData } from './types';

export {
  BRIDGE_CENTERS_X,
  CANAL_Z_MAX,
  CANAL_Z_MIN,
  ROAD_CENTERS_X,
  ROAD_CENTERS_Z,
  ROAD_HALF_WIDTH,
  getDistrictAt,
  getInteriorAt,
  getSurfaceAt,
  groundHeightAt,
};
export type { BuildingFootprint };

interface SectorBucket {
  group: THREE.Group;
  cx: number;
  cz: number;
}

interface LightAnchor {
  x: number;
  y: number;
  z: number;
  color: number;
  intensity: number;
  distance: number;
}

export interface CityDoor {
  panels: Array<{
    mesh: THREE.Object3D;
    closedX: number;
    closedZ: number;
    openX: number;
    openZ: number;
    closedRotY?: number;
    openRotY?: number;
  }>;
  triggerX: number;
  triggerY: number;
  triggerZ: number;
  openAmount: number;
}

export interface CityInteractable {
  id: string;
  kind: 'elevator' | 'customs' | 'gunshop' | 'wardrobe' | 'hospital' | 'realestate';
  label: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  targetPos?: [number, number, number];
  propertyName?: string;
  propertyPrice?: number;
  propertyIncome?: number;
}

export interface CityWorld {
  root: THREE.Group;
  colliders: AABB[];
  spatialGrid: SpatialColliderIndex;
  walkableSurfaces: AABB[];
  dynamicProps: DynamicProp[];
  pickups: PickupData[];
  buildings: BuildingFootprint[];
  doors: CityDoor[];
  interactables: CityInteractable[];
  asphaltMat: THREE.MeshStandardMaterial;
  asphaltUniforms: AsphaltUniforms;
  oceanUniforms: OceanUniforms;
  windowEmissiveMaterials: THREE.MeshStandardMaterial[];
  neonMaterials: THREE.MeshStandardMaterial[];
  streetLampMaterials: THREE.MeshStandardMaterial[];
  radarDish: THREE.Object3D;
  fountainJet: THREE.Object3D;
  interiorLights: THREE.PointLight[];
  groundHeightAt: (x: number, z: number) => number;
  getDistrictAt: (x: number, z: number) => string;
  getInteriorAt: (x: number, z: number) => string | null;
  getSurfaceAt: (x: number, z: number) => 'asphalt' | 'sand' | 'marble' | 'grass' | 'rock';
  updateStreaming: (camera: THREE.Camera, focusPos: THREE.Vector3, streamRadius?: number) => void;
  updateDoors: (dt: number, playerPos: THREE.Vector3) => void;
  setOuterShadowsEnabled: (enabled: boolean) => void;
}

export function createCityWorld(
  textures: ProceduralTextureSet,
  gltfAssets: GltfAssetLibrary,
  isSoftwareGl: boolean,
): CityWorld {
  const root = new THREE.Group();
  const colliders: AABB[] = [];
  const walkableSurfaces: AABB[] = [];
  const dynamicProps: DynamicProp[] = [];
  const pickups: PickupData[] = [];
  const buildings: BuildingFootprint[] = [];
  const windowEmissiveMaterials: THREE.MeshStandardMaterial[] = [];
  const neonMaterials: THREE.MeshStandardMaterial[] = [];
  const streetLampMaterials: THREE.MeshStandardMaterial[] = [];
  const interiorLights: THREE.PointLight[] = [];
  const lightAnchors: LightAnchor[] = [];
  const doors: CityDoor[] = [];
  const interactables: CityInteractable[] = [];
  const outerShadowObjects: THREE.Object3D[] = [];

  // Single pooled dynamic interior PointLight (eliminates 9 global PBR fragment loops -> massive FPS boost!)
  const pooledInteriorLight = new THREE.PointLight(0xffdfb0, 18, 26, 1.4);
  pooledInteriorLight.visible = false;
  root.add(pooledInteriorLight);
  interiorLights.push(pooledInteriorLight);

  const registerLightAnchor = (
    x: number,
    y: number,
    z: number,
    color: number,
    intensity: number,
    distance: number,
  ) => {
    lightAnchors.push({ x, y, z, color, intensity, distance });
  };

  const doorGlassMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.42,
  });

  const addSlidingGlassDoor = (
    parent: THREE.Group,
    cx: number,
    cy: number,
    cz: number,
    axis: 'x' | 'z',
    panelWidth: number,
    doorHeight: number,
    slideOffset: number,
  ) => {
    const panels: CityDoor['panels'] = [];
    for (const side of [-1, 1]) {
      const geo =
        axis === 'x'
          ? new THREE.BoxGeometry(panelWidth, doorHeight, 0.12)
          : new THREE.BoxGeometry(0.12, doorHeight, panelWidth);
      const mesh = new THREE.Mesh(geo, doorGlassMat);
      const closedX = axis === 'x' ? cx + side * (panelWidth * 0.5) : cx;
      const closedZ = axis === 'z' ? cz + side * (panelWidth * 0.5) : cz;
      const openX = axis === 'x' ? closedX + side * slideOffset : cx;
      const openZ = axis === 'z' ? closedZ + side * slideOffset : cz;
      mesh.position.set(closedX, cy, closedZ);
      parent.add(mesh);
      panels.push({ mesh, closedX, closedZ, openX, openZ });
    }
    doors.push({ panels, triggerX: cx, triggerY: cy, triggerZ: cz, openAmount: 0 });
  };

  // Sector Streaming (160m x 160m sectors) + THREE.LOD Registry
  const sectors = new Map<string, SectorBucket>();
  const lodNodes: THREE.LOD[] = [];
  const SECTOR_SIZE = 160;

  const getSectorGroup = (x: number, z: number): THREE.Group => {
    const sx = Math.floor(x / SECTOR_SIZE);
    const sz = Math.floor(z / SECTOR_SIZE);
    const key = `${sx}_${sz}`;
    let entry = sectors.get(key);
    if (!entry) {
      const group = new THREE.Group();
      group.name = `sector_${key}`;
      root.add(group);
      entry = {
        group,
        cx: (sx + 0.5) * SECTOR_SIZE,
        cz: (sz + 0.5) * SECTOR_SIZE,
      };
      sectors.set(key, entry);
    }
    return entry.group;
  };

  // 1. Continuous Mountain Terrain, Metro Ground, Road Ribbon & Animated Ocean/Canal
  const { oceanUniforms, asphaltMat, asphaltUniforms } = buildContinuousTerrainAndOcean(
    root,
    textures,
    isSoftwareGl,
  );

  // 2. Beach, Extended Boardwalk & Ocean Pier
  const sandMat = new THREE.MeshStandardMaterial({
    map: textures.sandMap,
    normalMap: textures.sandNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.92,
    metalness: 0.02,
  });
  const beachGeo = new THREE.PlaneGeometry(66, 1320, 14, 1);
  beachGeo.rotateX(-Math.PI / 2);
  const bPos = beachGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const wx = bPos.getX(i) + 117;
    if (wx < 91) bPos.setY(i, 0.16);
    else if (wx < 130) {
      const t = (wx - 91) / (130 - 91);
      bPos.setY(i, THREE.MathUtils.lerp(0.28, -0.58, t));
    } else {
      bPos.setY(i, -0.65);
    }
  }
  beachGeo.computeVertexNormals();
  const beachMesh = new THREE.Mesh(beachGeo, sandMat);
  beachMesh.position.set(117, 0, -20);
  beachMesh.receiveShadow = !isSoftwareGl;
  root.add(beachMesh);

  const woodMat = new THREE.MeshStandardMaterial({
    map: textures.woodMap,
    normalMap: textures.woodNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    color: 0xb9936a,
    roughness: 0.78,
    metalness: 0.04,
  });
  const boardwalk = new THREE.Mesh(new THREE.BoxGeometry(7, 0.35, 680), woodMat);
  boardwalk.position.set(87.5, 0.175, 160);
  boardwalk.receiveShadow = !isSoftwareGl;
  root.add(boardwalk);
  walkableSurfaces.push({
    minX: 84,
    maxX: 91,
    minY: 0,
    maxY: 0.35,
    minZ: -185,
    maxZ: 500,
    tag: 'boardwalk',
  });

  // Ocean Pier & Pier Helipad
  const pierDeck = new THREE.Mesh(new THREE.BoxGeometry(47, 0.28, 8), woodMat);
  pierDeck.position.set(114.5, 0.41, -16);
  pierDeck.receiveShadow = !isSoftwareGl;
  pierDeck.castShadow = !isSoftwareGl;
  root.add(pierDeck);
  walkableSurfaces.push({
    minX: 91,
    maxX: 138,
    minY: 0,
    maxY: 0.55,
    minZ: -20,
    maxZ: -12,
    tag: 'pier',
  });

  const pilingGeos: THREE.BufferGeometry[] = [];
  for (let px = 95; px <= 135; px += 8) {
    for (const pz of [-19.4, -12.6]) {
      const g = new THREE.CylinderGeometry(0.22, 0.25, 2.2, 8);
      g.translate(px, -0.55, pz);
      pilingGeos.push(g);
    }
  }
  const mergedPilings = mergeGeometries(pilingGeos, false);
  pilingGeos.forEach((g) => g.dispose());
  if (mergedPilings) root.add(new THREE.Mesh(mergedPilings, woodMat));

  // Beach Lifeguard Towers & Umbrellas
  const buildLifeguardTower = (lx: number, lz: number) => {
    const g = new THREE.Group();
    g.position.set(lx, groundHeightAt(lx, lz), lz);
    const whitePaint = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
    const tealPaint = new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.5 });
    for (const sx of [-1.2, 1.2]) {
      for (const sz of [-1.2, 1.2]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.5, 0.18), woodMat);
        leg.position.set(sx, 1.25, sz);
        g.add(leg);
      }
    }
    const deck = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.2, 3.2), woodMat);
    deck.position.y = 2.5;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.7, 2.2), whitePaint);
    cabin.position.y = 3.45;
    cabin.castShadow = !isSoftwareGl;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.0, 0.9, 4), tealPaint);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 4.7;
    g.add(deck, cabin, roof);
    getSectorGroup(lx, lz).add(g);
    colliders.push({
      minX: lx - 1.5,
      maxX: lx + 1.5,
      minY: 0,
      maxY: 5,
      minZ: lz - 1.5,
      maxZ: lz + 1.5,
      tag: 'prop',
    });
  };
  buildLifeguardTower(104, 24);
  buildLifeguardTower(104, -52);
  buildLifeguardTower(104, 175);

  const umbColors = [0xff2a85, 0x06b6d4, 0xf59e0b, 0x10b981];
  for (let i = 0; i < 16; i++) {
    const ux = 96.5 + (i % 3) * 4.2;
    const uz = -100 + i * 21;
    if (uz > 112 && uz < 152) continue;
    const gy = groundHeightAt(ux, uz);
    const ug = new THREE.Group();
    ug.position.set(ux, gy, uz);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6),
      new THREE.MeshStandardMaterial({ color: 0xe4e4e7, metalness: 0.7, roughness: 0.3 }),
    );
    pole.position.y = 1.15;
    const canopy = new THREE.Mesh(
      new THREE.ConeGeometry(1.45, 0.55, 8),
      new THREE.MeshStandardMaterial({
        color: umbColors[i % umbColors.length],
        roughness: 0.7,
        side: THREE.DoubleSide,
      }),
    );
    canopy.position.y = 2.2;
    canopy.castShadow = !isSoftwareGl;
    const lounger = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.22, 0.72),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 }),
    );
    lounger.position.set(0.6, 0.15, 0.9);
    ug.add(pole, canopy, lounger);
    getSectorGroup(ux, uz).add(ug);
  }

  // 3. Sidewalk City Blocks (Downtown + Midtown + Starfish Estates)
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: textures.sidewalkMap,
    normalMap: textures.sidewalkNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.82,
    metalness: 0.04,
  });

  const colRanges: Array<[number, number]> = [
    [-104.5, -67.5],
    [-52.5, -7.5],
    [7.5, 52.5],
    [67.5, 84],
  ];
  const northRows: Array<[number, number]> = [
    [-104.5, -67.5],
    [-52.5, -7.5],
    [7.5, 52.5],
    [67.5, 114],
  ];
  const southRows: Array<[number, number]> = [
    [150, 172.5],
    [187.5, 232],
  ];

  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassMap,
    normalMap: textures.grassNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.9,
  });

  for (const [x0, x1] of colRanges) {
    for (const [z0, z1] of [...northRows, ...southRows]) {
      const isPark = x0 === -52.5 && z0 === -52.5;
      const isResidential = z0 >= 150;
      const w = x1 - x0;
      const d = z1 - z0;
      const cx = (x0 + x1) * 0.5;
      const cz = (z0 + z1) * 0.5;
      const block = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.16, d),
        isPark || isResidential ? grassMat : sidewalkMat,
      );
      block.position.set(cx, 0.08, cz);
      block.receiveShadow = !isSoftwareGl;
      getSectorGroup(cx, cz).add(block);
    }
  }

  // 4. Bayfront Botanical Park (x: -30, z: -30) — Fountain + Neoclassical Gazebo + Pergolas
  const parkCenterX = -30;
  const parkCenterZ = -30;
  buildings.push({ x: parkCenterX, z: parkCenterZ, w: 45, d: 45, h: 1, category: 'park', isPark: true });

  const pathH = new THREE.Mesh(new THREE.BoxGeometry(44, 0.04, 3.8), sidewalkMat);
  pathH.position.set(parkCenterX, 0.17, parkCenterZ);
  const pathV = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.04, 44), sidewalkMat);
  pathV.position.set(parkCenterX, 0.17, parkCenterZ);
  getSectorGroup(parkCenterX, parkCenterZ).add(pathH, pathV);

  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.buildingStoneMap,
    normalMap: textures.buildingStoneNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: 0xf4eee4,
    roughness: 0.52,
  });
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    roughness: 0.08,
    metalness: 0.35,
    transparent: true,
    opacity: 0.85,
  });
  const basin = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.5, 0.65, 24), stoneMat);
  basin.position.set(parkCenterX, 0.48, parkCenterZ);
  const pool = new THREE.Mesh(new THREE.CylinderGeometry(3.8, 3.8, 0.15, 24), waterMat);
  pool.position.set(parkCenterX, 0.72, parkCenterZ);
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.75, 2.2, 14), stoneMat);
  spire.position.set(parkCenterX, 1.5, parkCenterZ);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 0.4, 0.45, 16), stoneMat);
  bowl.position.set(parkCenterX, 2.1, parkCenterZ);
  const fountainJet = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.55, 1.6, 10),
    new THREE.MeshBasicMaterial({ color: 0xbae6fd, transparent: true, opacity: 0.65 }),
  );
  fountainJet.position.set(parkCenterX, 2.9, parkCenterZ);
  getSectorGroup(parkCenterX, parkCenterZ).add(basin, pool, spire, bowl, fountainJet);
  colliders.push({
    minX: parkCenterX - 4.3,
    maxX: parkCenterX + 4.3,
    minY: 0,
    maxY: 2.5,
    minZ: parkCenterZ - 4.3,
    maxZ: parkCenterZ + 4.3,
    tag: 'prop',
  });

  // Park Gazebo (x: -44, z: -18)
  const gzGroup = new THREE.Group();
  gzGroup.position.set(-44, 0.14, -18);
  const gzFloor = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.6, 0.35, 8), stoneMat);
  gzFloor.position.y = 0.175;
  gzGroup.add(gzFloor);
  for (let p = 0; p < 6; p++) {
    const a = (p / 6) * Math.PI * 2;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 3.0, 10), stoneMat);
    col.position.set(Math.cos(a) * 2.8, 1.75, Math.sin(a) * 2.8);
    col.castShadow = !isSoftwareGl;
    gzGroup.add(col);
  }
  const gzDome = new THREE.Mesh(
    new THREE.ConeGeometry(3.8, 1.65, 8),
    new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.5, metalness: 0.25 }),
  );
  gzDome.position.y = 4.0;
  gzDome.castShadow = !isSoftwareGl;
  gzGroup.add(gzDome);
  getSectorGroup(-44, -18).add(gzGroup);

  // 5. Vice Bay Cable-Stayed Suspension Bridges (z: 108..156 over Coastal Canal)
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.65 });
  const cableMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f5, roughness: 0.35, metalness: 0.7 });
  const railMat = new THREE.MeshStandardMaterial({ color: 0x52525b, roughness: 0.4, metalness: 0.8 });

  for (const bx of BRIDGE_CENTERS_X) {
    const bridgeGroup = new THREE.Group();
    const halfW = ROAD_HALF_WIDTH + 0.9;
    const isMainSuspension = bx === 0 || bx === 60;

    const deckVerts: number[] = [];
    const deckUvs: number[] = [];
    const deckIndices: number[] = [];
    const segs = 24;
    for (let i = 0; i <= segs; i++) {
      const z = THREE.MathUtils.lerp(108, 156, i / segs);
      const y = bridgeDeckHeight(z);
      deckVerts.push(bx - halfW, y, z, bx + halfW, y, z);
      deckUvs.push(0, (i / segs) * 6, 1, (i / segs) * 6);
      if (i < segs) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        deckIndices.push(a, c, b, b, c, d);
      }
    }
    const deckGeo = new THREE.BufferGeometry();
    deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckVerts, 3));
    deckGeo.setAttribute('uv', new THREE.Float32BufferAttribute(deckUvs, 2));
    deckGeo.setIndex(deckIndices);
    deckGeo.computeVertexNormals();
    const deckMesh = new THREE.Mesh(deckGeo, asphaltMat);
    deckMesh.receiveShadow = !isSoftwareGl;
    deckMesh.castShadow = !isSoftwareGl;
    bridgeGroup.add(deckMesh);

    const curbGeos: THREE.BufferGeometry[] = [];
    const railGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < segs; i++) {
      const z0 = THREE.MathUtils.lerp(108, 156, i / segs);
      const z1 = THREE.MathUtils.lerp(108, 156, (i + 1) / segs);
      const y0 = bridgeDeckHeight(z0);
      const y1 = bridgeDeckHeight(z1);
      const midZ = (z0 + z1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const slope = Math.atan2(y1 - y0, z1 - z0);
      const len = Math.hypot(z1 - z0, y1 - y0);

      for (const sx of [-halfW + 0.15, halfW - 0.15]) {
        const cg = new THREE.BoxGeometry(0.45, 0.72, len + 0.05);
        cg.rotateX(-slope);
        cg.translate(bx + sx, midY + 0.15, midZ);
        curbGeos.push(cg);

        const rg = new THREE.BoxGeometry(0.14, 0.12, len + 0.05);
        rg.rotateX(-slope);
        rg.translate(bx + sx, midY + 0.85, midZ);
        railGeos.push(rg);
      }
    }
    const mergedCurbs = mergeGeometries(curbGeos, false);
    curbGeos.forEach((g) => g.dispose());
    if (mergedCurbs) bridgeGroup.add(new THREE.Mesh(mergedCurbs, concreteMat));
    const mergedRails = mergeGeometries(railGeos, false);
    railGeos.forEach((g) => g.dispose());
    if (mergedRails) bridgeGroup.add(new THREE.Mesh(mergedRails, railMat));

    colliders.push(
      { minX: bx - halfW - 0.5, maxX: bx - halfW + 0.35, minY: 0, maxY: 6.5, minZ: 109, maxZ: 155, tag: 'bridge' },
      { minX: bx + halfW - 0.35, maxX: bx + halfW + 0.5, minY: 0, maxY: 6.5, minZ: 109, maxZ: 155, tag: 'bridge' },
    );

    if (isMainSuspension) {
      const pylonMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f5, roughness: 0.45 });
      const beaconMat = new THREE.MeshStandardMaterial({
        color: 0xff2a85,
        emissive: 0xff2a85,
        emissiveIntensity: 2.0,
      });
      neonMaterials.push(beaconMat);

      const cableGeos: THREE.BufferGeometry[] = [];
      for (const pz of [120, 144]) {
        const pylonH = 26;
        for (const sx of [-halfW - 0.45, halfW + 0.45]) {
          const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.85, pylonH, 8), pylonMat);
          tower.position.set(bx + sx, pylonH * 0.5 - 1.5, pz);
          tower.castShadow = !isSoftwareGl;
          const capLight = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), beaconMat);
          capLight.position.set(bx + sx, pylonH - 1.3, pz);
          bridgeGroup.add(tower, capLight);

          for (const dz of [-10, -6.5, -3.5, 3.5, 6.5, 10]) {
            const anchorZ = pz + dz;
            const anchorY = bridgeDeckHeight(anchorZ) + 0.3;
            const curve = new THREE.LineCurve3(
              new THREE.Vector3(bx + sx, pylonH - 3.0, pz),
              new THREE.Vector3(bx + sx * 0.92, anchorY, anchorZ),
            );
            cableGeos.push(new THREE.TubeGeometry(curve, 1, 0.045, 5, false));
          }
        }
        const cross1 = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 1.4, 1.1, 1.1), pylonMat);
        cross1.position.set(bx, pylonH - 4.2, pz);
        const cross2 = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 + 1.4, 0.8, 0.9), pylonMat);
        cross2.position.set(bx, pylonH - 9.5, pz);
        bridgeGroup.add(cross1, cross2);
      }
      const mergedCables = mergeGeometries(cableGeos, false);
      cableGeos.forEach((g) => g.dispose());
      if (mergedCables) bridgeGroup.add(new THREE.Mesh(mergedCables, cableMat));

      buildings.push({ x: bx, z: 132, w: halfW * 2, d: 46, h: 25, category: 'bridge' });
    }

    getSectorGroup(bx, 132).add(bridgeGroup);
  }

  const seawallMat = new THREE.MeshStandardMaterial({ color: 0x71717a, roughness: 0.8 });
  for (const sz of [CANAL_Z_MIN + 0.4, CANAL_Z_MAX - 0.4]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(360, 2.2, 0.8), seawallMat);
    wall.position.set(-92, -0.7, sz);
    root.add(wall);
  }

  // 6. Vice International Airport (x: -225..-122, z: 32..225)
  const runwayMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 174),
    new THREE.MeshStandardMaterial({ map: textures.runwayMap, roughness: 0.82 }),
  );
  runwayMesh.rotation.x = -Math.PI / 2;
  runwayMesh.position.set(-142, 0.03, 128);
  runwayMesh.receiveShadow = !isSoftwareGl;
  root.add(runwayMesh);
  buildings.push({ x: -158, z: 128, w: 68, d: 175, h: 4, category: 'airport', isAirport: true });

  // Walk-In Concourse Terminal & Glass Jetbridges (x: -207..-184, z: 122..188)
  const buildAirportTerminal = () => {
    const cx = -195.5;
    const cz = 155;
    const w = 23;
    const d = 66;
    const termH = 8.4;
    const termGroup = new THREE.Group();

    const marbleMat = new THREE.MeshStandardMaterial({ map: textures.marbleMap, roughness: 0.18, metalness: 0.12 });
    const termMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.42, metalness: 0.18 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.34, metalness: 0.72 });
    const termGlass = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      roughness: 0.08,
      metalness: 0.35,
      transparent: true,
      opacity: 0.46,
    });
    const fidsMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.5,
    });
    neonMaterials.push(fidsMat);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), marbleMat);
    floor.position.set(cx, 0.11, cz);
    floor.receiveShadow = !isSoftwareGl;
    termGroup.add(floor);

    const roofCurve = new THREE.Mesh(
      new THREE.CylinderGeometry(13.5, 13.5, d + 4, 16, 1, false, 0, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.32, metalness: 0.55 }),
    );
    roofCurve.rotation.x = Math.PI / 2;
    roofCurve.scale.set(1, 0.28, 1);
    roofCurve.position.set(cx, termH, cz);
    termGroup.add(roofCurve);

    // Walls with open East Walk-In Portal (z: 147..163) & South Portal (x: -200..-191)
    const wallSpecs: Array<[number, number, number, number, boolean]> = [
      [cx, cz + d * 0.5 - 0.35, w, 0.7, false], // North back wall
      [cx - w * 0.5 + 0.35, cz, 0.7, d, false], // West wall
      [-203.5, cz - d * 0.5 + 0.35, 7, 0.7, false], // South-West
      [-187.5, cz - d * 0.5 + 0.35, 7, 0.7, false], // South-East
      [cx + w * 0.5 - 0.35, 134.5, 0.7, 25, true], // East-South Glass Curtain Wall
      [cx + w * 0.5 - 0.35, 175.5, 0.7, 25, true], // East-North Glass Curtain Wall
    ];
    for (const [wx, wz, ww, wd, isGlass] of wallSpecs) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, termH, wd), isGlass ? termGlass : termMat);
      wall.position.set(wx, termH * 0.5, wz);
      if (!isGlass) wall.castShadow = !isSoftwareGl;
      termGroup.add(wall);
      colliders.push({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minY: 0,
        maxY: termH,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
        tag: 'building',
      });
    }

    // Interior Check-In Desk, Departure Screens & Gate Lounge Seating
    const checkIn = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.15, 14), steelMat);
    checkIn.position.set(cx - 6.5, 0.75, cz);
    const fidsBoard = new THREE.Mesh(new THREE.BoxGeometry(0.25, 1.4, 11), fidsMat);
    fidsBoard.position.set(cx - 7.1, 3.8, cz);
    termGroup.add(checkIn, fidsBoard);
    colliders.push({ minX: cx - 7.3, maxX: cx - 5.7, minY: 0, maxY: 1.4, minZ: cz - 7, maxZ: cz + 7, tag: 'prop' });

    for (const sz of [136, 143, 167, 174]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.75, 1.1), steelMat);
      bench.position.set(cx + 2.5, 0.55, sz);
      termGroup.add(bench);
      colliders.push({ minX: cx + 0.4, maxX: cx + 4.6, minY: 0, maxY: 0.9, minZ: sz - 0.55, maxZ: sz + 0.55, tag: 'prop' });
    }

    for (const jz of [138, 170]) {
      const jb = new THREE.Mesh(new THREE.BoxGeometry(14, 2.2, 2.4), termMat);
      jb.position.set(-178, 4.2, jz);
      termGroup.add(jb);
    }

    registerLightAnchor(cx, 6.8, cz, 0xe0f2fe, 20, 34);

    getSectorGroup(cx, cz).add(termGroup);
  };
  buildAirportTerminal();

  // Parked Executive Jetliner at Gate 1 (using GLB template!)
  const parkedJet = gltfAssets.getClone('plane_jet');
  parkedJet.position.set(-168, 0.02, 138);
  parkedJet.rotation.y = Math.PI * 0.5;
  parkedJet.scale.setScalar(1.25);
  getSectorGroup(-168, 138).add(parkedJet);
  colliders.push({ minX: -175, maxX: -161, minY: 0, maxY: 4.5, minZ: 132, maxZ: 144, tag: 'building' });

  // Air Traffic Control Tower
  const atcX = -172;
  const atcZ = 104;
  const atcGroup = new THREE.Group();
  atcGroup.position.set(atcX, 0, atcZ);
  const atcShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(2.1, 3.0, 24, 10),
    new THREE.MeshStandardMaterial({ color: 0xd4d4d8, roughness: 0.6 }),
  );
  atcShaft.position.y = 12;
  atcShaft.castShadow = !isSoftwareGl;
  const atcDeck = new THREE.Mesh(
    new THREE.CylinderGeometry(4.4, 2.6, 1.5, 10),
    new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.5 }),
  );
  atcDeck.position.y = 24.7;
  const atcCab = new THREE.Mesh(
    new THREE.CylinderGeometry(4.8, 3.9, 3.0, 10),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.55 }),
  );
  atcCab.position.y = 26.8;
  const atcRoof = new THREE.Mesh(
    new THREE.CylinderGeometry(4.0, 4.9, 0.9, 10),
    new THREE.MeshStandardMaterial({ color: 0xe4e4e7, roughness: 0.4 }),
  );
  atcRoof.position.y = 28.6;
  const radarDish = new THREE.Group();
  radarDish.position.y = 30.1;
  const radarBar = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.48, 0.28),
    new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.7, roughness: 0.3 }),
  );
  radarDish.add(radarBar);
  atcGroup.add(atcShaft, atcDeck, atcCab, atcRoof, radarDish);
  getSectorGroup(atcX, atcZ).add(atcGroup);
  colliders.push({ minX: atcX - 3.2, maxX: atcX + 3.2, minY: 0, maxY: 30, minZ: atcZ - 3.2, maxZ: atcZ + 3.2, tag: 'building' });

  // Open Drive-Through Airport Hangar 01
  const hX = -166;
  const hZ = 61;
  const hangarGroup = new THREE.Group();
  const hangarFloor = new THREE.Mesh(
    new THREE.BoxGeometry(22, 0.2, 22),
    new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.7 }),
  );
  hangarFloor.position.set(hX, 0.1, hZ);
  const hangarRoof = new THREE.Mesh(
    new THREE.CylinderGeometry(11.2, 11.2, 22, 16, 1, false, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.45, metalness: 0.5, side: THREE.DoubleSide }),
  );
  hangarRoof.rotation.z = Math.PI / 2;
  hangarRoof.rotation.y = Math.PI / 2;
  hangarRoof.position.set(hX, 7.5, hZ);
  const hWallL = new THREE.Mesh(new THREE.BoxGeometry(1.0, 7.6, 22), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 }));
  hWallL.position.set(hX - 10.5, 3.8, hZ);
  const hWallR = new THREE.Mesh(new THREE.BoxGeometry(1.0, 7.6, 22), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 }));
  hWallR.position.set(hX + 10.5, 3.8, hZ);
  const workbench = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 6.5), new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.5 }));
  workbench.position.set(hX - 9.0, 0.6, hZ);
  hangarGroup.add(hangarFloor, hangarRoof, hWallL, hWallR, workbench);
  registerLightAnchor(hX, 6.5, hZ, 0xfef3c7, 16, 26);
  getSectorGroup(hX, hZ).add(hangarGroup);
  colliders.push(
    { minX: hX - 11, maxX: hX - 10, minY: 0, maxY: 8, minZ: hZ - 11, maxZ: hZ + 11, tag: 'building' },
    { minX: hX + 10, maxX: hX + 11, minY: 0, maxY: 8, minZ: hZ - 11, maxZ: hZ + 11, tag: 'building' },
  );

  // Helper: Helipad Marking
  const buildHelipad = (hx: number, hy: number, hz: number) => {
    const padGroup = new THREE.Group();
    const padMat = new THREE.MeshStandardMaterial({
      color: 0x27272a,
      roughness: 0.75,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.8, 0.16, 24), padMat);
    pad.position.set(hx, hy + 0.08, hz);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.2, 4.7, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(hx, hy + 0.17, hz);
    const barL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.04, 3.6), ringMat);
    barL.position.set(hx - 1.2, hy + 0.17, hz);
    const barR = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.04, 3.6), ringMat);
    barR.position.set(hx + 1.2, hy + 0.17, hz);
    const barC = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.04, 0.55), ringMat);
    barC.position.set(hx, hy + 0.17, hz);
    padGroup.add(pad, ring, barL, barR, barC);
    getSectorGroup(hx, hz).add(padGroup);
    walkableSurfaces.push({
      minX: hx - 5.5,
      maxX: hx + 5.5,
      minY: hy,
      maxY: hy + 0.16,
      minZ: hz - 5.5,
      maxZ: hz + 5.5,
      tag: 'platform',
    });
  };
  buildHelipad(-160, 0.02, 45);
  buildHelipad(132, 0.55, -16);

  // 7. Accessible Walk-In Landmarks
  // A. Ocean Crown Luxury Hotel Lobby (x: 68..83.5, z: -13..13)
  const buildOceanCrownHotel = () => {
    const cx = 75.75;
    const cz = 0;
    const w = 15.5;
    const d = 26;
    const lobbyH = 5.6;
    const g = new THREE.Group();

    const marbleMat = new THREE.MeshStandardMaterial({ map: textures.marbleMap, roughness: 0.16, metalness: 0.14 });
    const stuccoMat = new THREE.MeshStandardMaterial({
      map: textures.buildingStoneMap,
      normalMap: textures.buildingStoneNormal,
      color: 0xf6e6d9,
      roughness: 0.56,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.2, metalness: 0.9 });
    const velvetMat = new THREE.MeshStandardMaterial({ color: 0x9f1239, roughness: 0.85 });
    const neonPink = new THREE.MeshStandardMaterial({ color: 0xff2a85, emissive: 0xff2a85, emissiveIntensity: 1.8 });
    neonMaterials.push(neonPink);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), marbleMat);
    floor.position.set(cx, 0.1, cz);
    floor.receiveShadow = !isSoftwareGl;
    g.add(floor);

    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(w + 0.8, 0.6, d + 0.8), stuccoMat);
    ceiling.position.set(cx, lobbyH, cz);
    g.add(ceiling);

    // Fluted interior marble columns framing lobby entrance
    for (const px of [cx - 4.2, cx + 1.2]) {
      for (const pz of [-5.8, 5.8]) {
        const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, lobbyH - 0.3, 14), marbleMat);
        col.position.set(px, lobbyH * 0.5, pz);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.34, 0.35, 14), brassMat);
        cap.position.set(px, lobbyH - 0.45, pz);
        g.add(col, cap);
      }
    }

    const winTex = textures.buildingWindowMap.clone();
    winTex.needsUpdate = true;
    winTex.repeat.set(2, 3);
    const winEm = textures.buildingWindowEmissive.clone();
    winEm.needsUpdate = true;
    winEm.repeat.set(2, 3);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0xf7d6cb,
      map: winTex,
      normalMap: textures.buildingWindowNormal,
      emissive: 0xffffff,
      emissiveMap: winEm,
      emissiveIntensity: 0.6,
      roughness: 0.45,
    });
    windowEmissiveMaterials.push(towerMat);
    const upperTower = new THREE.Mesh(new THREE.BoxGeometry(w - 1.2, 22, d - 2), towerMat);
    upperTower.position.set(cx, lobbyH + 11.3, cz);
    upperTower.castShadow = !isSoftwareGl;
    const crownCap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.65, 2.5, d * 0.65), stuccoMat);
    crownCap.position.set(cx, lobbyH + 23.2, cz);
    g.add(upperTower, crownCap);
    colliders.push({
      minX: cx - (w - 1.2) * 0.5,
      maxX: cx + (w - 1.2) * 0.5,
      minY: lobbyH + 0.3,
      maxY: lobbyH + 22.3,
      minZ: cz - (d - 2) * 0.5,
      maxZ: cz + (d - 2) * 0.5,
      tag: 'building',
    });

    const crownNeon = new THREE.Mesh(new THREE.BoxGeometry(w, 0.35, d), neonPink);
    crownNeon.position.set(cx, lobbyH + 0.4, cz);
    g.add(crownNeon);

    const wallSpecs: Array<[number, number, number, number]> = [
      [cx, cz - d * 0.5 + 0.3, w, 0.6],
      [cx, cz + d * 0.5 - 0.3, w, 0.6],
      [cx + w * 0.5 - 0.3, cz, 0.6, d],
      [cx - w * 0.5 + 0.3, -8.5, 0.6, 9],
      [cx - w * 0.5 + 0.3, 8.5, 0.6, 9],
    ];
    for (const [wx, wz, ww, wd] of wallSpecs) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, lobbyH, wd), stuccoMat);
      wall.position.set(wx, lobbyH * 0.5, wz);
      wall.castShadow = !isSoftwareGl;
      wall.receiveShadow = !isSoftwareGl;
      g.add(wall);
      colliders.push({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minY: 0,
        maxY: lobbyH,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
        tag: 'building',
      });
    }

    const desk = new THREE.Mesh(
      new THREE.BoxGeometry(1.4, 1.15, 7.5),
      new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.35 }),
    );
    desk.position.set(cx + 4.2, 0.77, cz);
    const deskTop = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 7.7), brassMat);
    deskTop.position.set(cx + 4.2, 1.38, cz);
    g.add(desk, deskTop);
    colliders.push({ minX: cx + 3.4, maxX: cx + 5.0, minY: 0, maxY: 1.5, minZ: cz - 3.8, maxZ: cz + 3.8, tag: 'prop' });

    for (const sz of [-7.5, 7.5]) {
      const sofa = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.75, 1.2), velvetMat);
      sofa.position.set(cx + 0.5, 0.58, sz);
      g.add(sofa);
      colliders.push({ minX: cx - 0.8, maxX: cx + 1.8, minY: 0, maxY: 1.0, minZ: sz - 0.6, maxZ: sz + 0.6, tag: 'prop' });
    }

    const chandRing = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.08, 8, 20), brassMat);
    chandRing.rotation.x = Math.PI / 2;
    chandRing.position.set(cx, 4.1, cz);
    const chandBulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xfffbeb, emissive: 0xfde68a, emissiveIntensity: 2.2 }),
    );
    chandBulb.position.set(cx, 4.1, cz);
    g.add(chandRing, chandBulb);

    registerLightAnchor(cx, 3.8, cz, 0xffdfb0, 18, 24);
    addSlidingGlassDoor(g, cx - w * 0.5 + 0.3, 1.9, cz, 'z', 3.6, 3.4, 3.2);

    // Rooftop Penthouse Deck (y = 27.85) accessible by Elevator!
    const pentY = lobbyH + 22.45;
    const pentDeck = new THREE.Mesh(new THREE.BoxGeometry(w - 1.4, 0.3, d - 2.2), marbleMat);
    pentDeck.position.set(cx, pentY, cz);
    const pentSofa = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.7, 1.3), velvetMat);
    pentSofa.position.set(cx - 2.5, pentY + 0.5, cz - 5);
    const pentPool = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 5.5), waterMat);
    pentPool.position.set(cx - 1.5, pentY + 0.12, cz + 4.5);
    const elevCab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.8, 2.2), brassMat);
    elevCab.position.set(cx + 5.2, 1.5, cz);
    g.add(pentDeck, pentSofa, pentPool, elevCab);

    walkableSurfaces.push({
      minX: cx - (w - 1.4) * 0.5,
      maxX: cx + (w - 1.4) * 0.5,
      minY: lobbyH + 20,
      maxY: pentY + 0.15,
      minZ: cz - (d - 2.2) * 0.5,
      maxZ: cz + (d - 2.2) * 0.5,
      tag: 'platform',
    });
    interactables.push(
      {
        id: 'hotel_elev_up',
        kind: 'elevator',
        label: 'Take Elevator to Penthouse Terrace',
        x: cx + 4.5,
        y: 0.2,
        z: cz,
        radius: 2.6,
        targetPos: [cx + 4.2, pentY + 0.2, cz],
      },
      {
        id: 'hotel_elev_down',
        kind: 'elevator',
        label: 'Take Elevator to Hotel Lobby',
        x: cx + 4.5,
        y: pentY + 0.2,
        z: cz,
        radius: 2.8,
        targetPos: [cx + 3.2, 0.25, cz],
      },
      {
        id: 'buy_penthouse',
        kind: 'realestate',
        label: 'Buy Ocean Crown Penthouse ($25,000 | +$650/min)',
        x: cx - 2.0,
        y: pentY + 0.2,
        z: cz - 6.5,
        radius: 3.2,
        propertyName: 'Ocean Crown Penthouse',
        propertyPrice: 25000,
        propertyIncome: 650,
      },
    );

    getSectorGroup(cx, cz).add(g);
    buildings.push({ x: cx, z: cz, w, d, h: 27, category: 'hotel' });
  };
  buildOceanCrownHotel();

  // B. Vice Mart & Apparel Shop (x: -46..-26, z: 9..25)
  const buildViceMartShop = () => {
    const cx = -36;
    const cz = 17;
    const w = 20;
    const d = 16;
    const shopH = 4.6;
    const g = new THREE.Group();

    const floorMat = new THREE.MeshStandardMaterial({ map: textures.marbleMap, roughness: 0.24 });
    const wallMat = new THREE.MeshStandardMaterial({
      map: textures.buildingStoneMap,
      normalMap: textures.buildingStoneNormal,
      color: 0xe2e8f0,
      roughness: 0.62,
    });
    const neonCyan = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x06b6d4, emissiveIntensity: 1.8 });
    neonMaterials.push(neonCyan);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.2, d), floorMat);
    floor.position.set(cx, 0.1, cz);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.6, d + 0.6), wallMat);
    roof.position.set(cx, shopH, cz);
    roof.castShadow = !isSoftwareGl;
    const signBar = new THREE.Mesh(new THREE.BoxGeometry(10, 0.6, 0.35), neonCyan);
    signBar.position.set(cx, shopH - 0.1, cz - d * 0.5 - 0.2);
    g.add(floor, roof, signBar);

    const wallSpecs: Array<[number, number, number, number]> = [
      [cx, cz + d * 0.5 - 0.3, w, 0.6],
      [cx - w * 0.5 + 0.3, cz, 0.6, d],
      [cx + w * 0.5 - 0.3, cz, 0.6, d],
      [cx - 6.5, cz - d * 0.5 + 0.3, 7, 0.6],
      [cx + 6.5, cz - d * 0.5 + 0.3, 7, 0.6],
    ];
    for (const [wx, wz, ww, wd] of wallSpecs) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, shopH, wd), wallMat);
      wall.position.set(wx, shopH * 0.5, wz);
      wall.castShadow = !isSoftwareGl;
      g.add(wall);
      colliders.push({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minY: 0,
        maxY: shopH,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
        tag: 'building',
      });
    }

    const counter = new THREE.Mesh(
      new THREE.BoxGeometry(5.0, 1.05, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }),
    );
    counter.position.set(cx - 4.5, 0.72, cz + 4.5);
    g.add(counter);
    colliders.push({ minX: cx - 7, maxX: cx - 2, minY: 0, maxY: 1.3, minZ: cz + 3.9, maxZ: cz + 5.1, tag: 'prop' });

    for (const sx of [cx + 2, cx + 6]) {
      const rack = new THREE.Mesh(
        new THREE.BoxGeometry(1.1, 1.8, 6.2),
        new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.6 }),
      );
      rack.position.set(sx, 1.1, cz + 1.5);
      g.add(rack);
      colliders.push({ minX: sx - 0.6, maxX: sx + 0.6, minY: 0, maxY: 2.0, minZ: cz - 1.6, maxZ: cz + 4.6, tag: 'prop' });
    }

    registerLightAnchor(cx, 3.6, cz, 0xa5f3fc, 14, 18);
    addSlidingGlassDoor(g, cx, 1.75, cz - d * 0.5 + 0.3, 'x', 2.8, 3.2, 2.4);

    const fittingBooth = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 2.4, 0.2),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.3, emissive: 0x0284c7, emissiveIntensity: 0.4 }),
    );
    fittingBooth.position.set(cx + 4.0, 1.3, cz + 5.5);
    g.add(fittingBooth);
    interactables.push({
      id: 'vicemart_wardrobe',
      kind: 'wardrobe',
      label: 'Change Outfit at Vice Apparel',
      x: cx + 4.0,
      y: 0.2,
      z: cz + 4.2,
      radius: 2.8,
    });

    getSectorGroup(cx, cz).add(g);
    buildings.push({ x: cx, z: cz, w, d, h: 6, category: 'mall' });
  };
  buildViceMartShop();

  // C. Vice Galleria Shopping Mall (x: -50..-10, z: 70..110, grand glass atrium interior!)
  const buildViceGalleriaMall = () => {
    const cx = -30;
    const cz = 90;
    const w = 40;
    const d = 40;
    const hallH = 9.5;
    const g = new THREE.Group();

    const marbleMat = new THREE.MeshStandardMaterial({ map: textures.marbleMap, roughness: 0.16, metalness: 0.14 });
    const facadeMat = new THREE.MeshStandardMaterial({
      map: textures.buildingStoneMap,
      normalMap: textures.buildingStoneNormal,
      color: 0xf1f5f9,
      roughness: 0.48,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.35, metalness: 0.7 });
    const skylightGlass = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      roughness: 0.08,
      metalness: 0.28,
      transparent: true,
      opacity: 0.42,
    });
    const mallNeon = new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0xa855f7,
      emissiveIntensity: 1.8,
    });
    neonMaterials.push(mallNeon);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(w, 0.22, d), marbleMat);
    floor.position.set(cx, 0.11, cz);
    floor.receiveShadow = !isSoftwareGl;
    g.add(floor);

    const roofRimL = new THREE.Mesh(new THREE.BoxGeometry(10, 0.8, d), facadeMat);
    roofRimL.position.set(cx - 15, hallH, cz);
    const roofRimR = new THREE.Mesh(new THREE.BoxGeometry(10, 0.8, d), facadeMat);
    roofRimR.position.set(cx + 15, hallH, cz);
    const skylight = new THREE.Mesh(
      new THREE.CylinderGeometry(10.5, 10.5, d - 2, 16, 1, false, 0, Math.PI),
      skylightGlass,
    );
    skylight.rotation.x = Math.PI / 2;
    skylight.rotation.y = Math.PI / 2;
    skylight.scale.set(1, 0.45, 1);
    skylight.position.set(cx, hallH + 0.3, cz);
    const mallMarquee = new THREE.Mesh(new THREE.BoxGeometry(16, 0.9, 0.45), mallNeon);
    mallMarquee.position.set(cx, 6.2, cz - d * 0.5 - 0.3);
    g.add(roofRimL, roofRimR, skylight, mallMarquee);

    const wallSpecs: Array<[number, number, number, number]> = [
      [cx, cz + d * 0.5 - 0.4, w, 0.8],
      [cx - w * 0.5 + 0.4, cz, 0.8, d],
      [cx + w * 0.5 - 0.4, cz, 0.8, d],
      [cx - 13, cz - d * 0.5 + 0.4, 14, 0.8],
      [cx + 13, cz - d * 0.5 + 0.4, 14, 0.8],
    ];
    for (const [wx, wz, ww, wd] of wallSpecs) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(ww, hallH, wd), facadeMat);
      wall.position.set(wx, hallH * 0.5, wz);
      wall.castShadow = !isSoftwareGl;
      wall.receiveShadow = !isSoftwareGl;
      g.add(wall);
      colliders.push({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minY: 0,
        maxY: hallH,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
        tag: 'building',
      });
    }

    // Walkable 2nd Floor Galleries + Rear Connecting Skybridge + Walkable Escalator Steps
    const rearBridge = new THREE.Mesh(new THREE.BoxGeometry(22, 0.4, 5.2), facadeMat);
    rearBridge.position.set(cx, 4.8, cz + 15.2);
    g.add(rearBridge);
    walkableSurfaces.push(
      { minX: cx - 19.8, maxX: cx - 10.2, minY: 4.5, maxY: 5.02, minZ: cz - 18, maxZ: cz + 18, tag: 'platform' },
      { minX: cx + 10.2, maxX: cx + 19.8, minY: 4.5, maxY: 5.02, minZ: cz - 18, maxZ: cz + 18, tag: 'platform' },
      { minX: cx - 11, maxX: cx + 11, minY: 4.5, maxY: 5.02, minZ: cz + 12.5, maxZ: cz + 18, tag: 'platform' },
    );
    for (const sx of [cx - 6.5, cx + 6.5]) {
      for (let st = 0; st < 8; st++) {
        const frac = (st + 0.5) / 8;
        const stepZ = cz + 5.8 + frac * 8.4;
        const stepY = 0.22 + frac * 4.8;
        walkableSurfaces.push({
          minX: sx - 1.1,
          maxX: sx + 1.1,
          minY: 0,
          maxY: stepY,
          minZ: stepZ - 0.8,
          maxZ: stepZ + 0.8,
          tag: 'platform',
        });
      }
    }

    // Ammu-Horizon Gun & Armor Counter on Galleria East Wing
    const gunCounter = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 1.05, 5.2),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }),
    );
    gunCounter.position.set(cx + 12.2, 0.7, cz - 4);
    const gunNeon = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.5, 4.2), mallNeon);
    gunNeon.position.set(cx + 12.2, 2.8, cz - 4);
    g.add(gunCounter, gunNeon);
    interactables.push(
      {
        id: 'mall_gunshop',
        kind: 'gunshop',
        label: 'Resupply All Ammo & Armor ($600)',
        x: cx + 10.5,
        y: 0.2,
        z: cz - 4,
        radius: 3.0,
      },
      {
        id: 'mall_elev_up',
        kind: 'elevator',
        label: 'Mall Scenic Elevator to Floor 2',
        x: cx,
        y: 0.2,
        z: cz + 12.0,
        radius: 2.6,
        targetPos: [cx, 5.1, cz + 14.5],
      },
      {
        id: 'mall_elev_down',
        kind: 'elevator',
        label: 'Mall Scenic Elevator to Floor 1',
        x: cx,
        y: 5.05,
        z: cz + 14.5,
        radius: 2.8,
        targetPos: [cx, 0.25, cz + 11.2],
      },
    );

    addSlidingGlassDoor(g, cx, 1.9, cz - d * 0.5 + 0.4, 'x', 5.8, 3.6, 4.8);
    registerLightAnchor(cx, 7.6, cz, 0xe0e7ff, 22, 34);

    getSectorGroup(cx, cz).add(g);
    buildings.push({ x: cx, z: cz, w, d, h: hallH, category: 'mall' });
  };
  buildViceGalleriaMall();

  // D. Vice General Hospital (x: 8..52, z: 68..112) — Walk-In ER Lobby + Elevator to Rooftop Helipad
  const buildViceHospital = () => {
    const cx = 30;
    const cz = 90;
    const g = new THREE.Group();

    const hospMat = new THREE.MeshStandardMaterial({
      map: textures.buildingStoneMap,
      normalMap: textures.buildingStoneNormal,
      color: 0xf8fafc,
      roughness: 0.45,
      metalness: 0.08,
    });
    const marbleMat = new THREE.MeshStandardMaterial({ map: textures.marbleMap, roughness: 0.2 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      map: textures.buildingWindowMap,
      normalMap: textures.buildingWindowNormal,
      roughness: 0.14,
      metalness: 0.55,
    });
    const redCrossMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
    });
    neonMaterials.push(redCrossMat);

    // Walk-In ER Floor (x: 16..44, z: 73..94) + Solid Rear Core & Upper Ceiling Slab
    const erFloor = new THREE.Mesh(new THREE.BoxGeometry(28, 0.2, 22), marbleMat);
    erFloor.position.set(cx, 0.1, 83.5);
    const erCeiling = new THREE.Mesh(new THREE.BoxGeometry(36, 1.9, 34), hospMat);
    erCeiling.position.set(cx, 6.55, cz);
    const rearCore = new THREE.Mesh(new THREE.BoxGeometry(36, 5.6, 13), hospMat);
    rearCore.position.set(cx, 2.8, 100.5);
    g.add(erFloor, erCeiling, rearCore);
    colliders.push(
      { minX: cx - 18, maxX: cx + 18, minY: 5.5, maxY: 22.5, minZ: cz - 17, maxZ: cz + 17, tag: 'building' },
      { minX: cx - 18, maxX: cx + 18, minY: 0, maxY: 5.6, minZ: 94, maxZ: cz + 17, tag: 'building' },
    );

    const hospWalls: Array<[number, number, number, number]> = [
      [cx - 16, 83.5, 4, 21], // West Wing wall
      [cx + 16, 83.5, 4, 21], // East Wing wall
      [19, 73.4, 7, 0.8],     // Front-West ER wall
      [37.5, 73.4, 13, 0.8],  // Front-East ER wall
    ];
    for (const [wx, wz, ww, wd] of hospWalls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 5.6, wd), hospMat);
      m.position.set(wx, 2.8, wz);
      m.castShadow = !isSoftwareGl;
      g.add(m);
      colliders.push({ minX: wx - ww * 0.5, maxX: wx + ww * 0.5, minY: 0, maxY: 5.6, minZ: wz - wd * 0.5, maxZ: wz + wd * 0.5, tag: 'building' });
    }
    addSlidingGlassDoor(g, 26, 1.9, 73.4, 'x', 4.4, 3.6, 3.6);

    // ER Triage Counter & Medical Beds
    const triage = new THREE.Mesh(new THREE.BoxGeometry(5.5, 1.05, 1.1), hospMat);
    triage.position.set(34, 0.7, 81);
    const bedMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.6 });
    for (const bx of [21, 25]) {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.65, 2.2), bedMat);
      bed.position.set(bx, 0.5, 90);
      g.add(bed);
    }
    g.add(triage);
    registerLightAnchor(cx, 4.5, 83, 0xe0f2fe, 18, 26);

    const tower = new THREE.Mesh(new THREE.BoxGeometry(24, 15, 22), glassMat);
    tower.position.set(cx, 15, cz + 2);
    tower.castShadow = !isSoftwareGl;

    const canopy = new THREE.Mesh(new THREE.BoxGeometry(14, 0.55, 7), hospMat);
    canopy.position.set(cx - 4, 4.4, cz - 20);
    for (const px of [cx - 10, cx + 2]) {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 4.3, 10), hospMat);
      col.position.set(px, 2.15, cz - 22.8);
      g.add(col);
    }

    const crossH = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.4, 0.4), redCrossMat);
    crossH.position.set(cx, 18.5, cz - 9.2);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(1.4, 5.2, 0.4), redCrossMat);
    crossV.position.set(cx, 18.5, cz - 9.2);

    g.add(tower, canopy, crossH, crossV);
    getSectorGroup(cx, cz).add(g);

    interactables.push(
      {
        id: 'hosp_heal',
        kind: 'hospital',
        label: 'Emergency Trauma Care ($150 -> Full Health)',
        x: 34,
        y: 0.2,
        z: 79,
        radius: 3.0,
      },
      {
        id: 'hosp_elev_up',
        kind: 'elevator',
        label: 'Take Hospital Elevator to Rooftop Helipad',
        x: 20,
        y: 0.2,
        z: 84,
        radius: 2.6,
        targetPos: [25, 22.7, 92],
      },
      {
        id: 'hosp_elev_down',
        kind: 'elevator',
        label: 'Take Hospital Elevator to ER Lobby',
        x: 24,
        y: 22.66,
        z: 92,
        radius: 2.8,
        targetPos: [21, 0.25, 83],
      },
    );

    buildings.push({ x: cx, z: cz, w: 36, d: 34, h: 22.5, category: 'hospital' });
    buildHelipad(cx, 22.5, cz + 2);
  };
  buildViceHospital();

  // 8. Starfish Estates Luxury Residential District (z: 152..234)
  const villaRoofs = [0xb45309, 0x9a3412, 0x7c2d12, 0x334155];
  const villaStucco = [0xfef3c7, 0xf5ebe0, 0xe2e8f0, 0xfde6d8];
  const buildResidentialVilla = (cx: number, cz: number, idx: number) => {
    const lod = new THREE.LOD();
    lod.position.set(cx, 0.16, cz);

    const stuccoMat = new THREE.MeshStandardMaterial({ color: villaStucco[idx % villaStucco.length], roughness: 0.68 });
    const roofMat = new THREE.MeshStandardMaterial({ color: villaRoofs[idx % villaRoofs.length], roughness: 0.62 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.1, metalness: 0.5 });

    const high = new THREE.Group();
    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(13, 4.4, 11), stuccoMat);
    mainBody.position.y = 2.2;
    mainBody.castShadow = !isSoftwareGl;
    mainBody.receiveShadow = !isSoftwareGl;
    const upperWing = new THREE.Mesh(new THREE.BoxGeometry(7.5, 3.2, 8.2), stuccoMat);
    upperWing.position.set(-1.5, 5.8, 0);
    upperWing.castShadow = !isSoftwareGl;

    const roofLower = new THREE.Mesh(new THREE.ConeGeometry(9.6, 2.2, 4), roofMat);
    roofLower.rotation.y = Math.PI / 4;
    roofLower.position.y = 5.5;
    const roofUpper = new THREE.Mesh(new THREE.ConeGeometry(6.2, 2.0, 4), roofMat);
    roofUpper.rotation.y = Math.PI / 4;
    roofUpper.position.set(-1.5, 8.4, 0);

    const patioGlass = new THREE.Mesh(new THREE.BoxGeometry(8, 2.8, 0.25), glassMat);
    patioGlass.position.set(0, 1.8, 5.55);
    const poolDeck = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.12, 5.5), sidewalkMat);
    poolDeck.position.set(0, 0.06, 9.5);
    const poolBlue = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 3.5), waterMat);
    poolBlue.position.set(0, 0.09, 9.5);
    high.add(mainBody, upperWing, roofLower, roofUpper, patioGlass, poolDeck, poolBlue);

    const low = new THREE.Group();
    const lowBox = new THREE.Mesh(new THREE.BoxGeometry(13, 6.2, 11), stuccoMat);
    lowBox.position.y = 3.1;
    const lowRoof = new THREE.Mesh(new THREE.ConeGeometry(9.6, 2.4, 4), roofMat);
    lowRoof.rotation.y = Math.PI / 4;
    lowRoof.position.y = 7.4;
    low.add(lowBox, lowRoof);

    lod.addLevel(high, 0);
    lod.addLevel(low, 160);
    lodNodes.push(lod);
    getSectorGroup(cx, cz).add(lod);

    colliders.push({ minX: cx - 6.6, maxX: cx + 6.6, minY: 0, maxY: 9.2, minZ: cz - 5.6, maxZ: cz + 5.6, tag: 'building' });
    buildings.push({ x: cx, z: cz, w: 13, d: 11, h: 9, category: 'residential' });
  };

  const buildEnterableStarfishVilla = (cx: number, cz: number) => {
    const g = new THREE.Group();
    const stuccoMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.62 });
    const marbleMat = new THREE.MeshStandardMaterial({ map: textures.marbleMap, roughness: 0.2 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.55 });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.62 });

    const floor1 = new THREE.Mesh(new THREE.BoxGeometry(14, 0.22, 12), marbleMat);
    floor1.position.set(cx, 0.2, cz);
    const floor2 = new THREE.Mesh(new THREE.BoxGeometry(14, 0.28, 12), stuccoMat);
    floor2.position.set(cx, 4.15, cz);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(9.8, 2.2, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(cx, 9.2, cz);
    const poolDeck = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.12, 5.5), sidewalkMat);
    poolDeck.position.set(cx, 0.2, cz + 9.5);
    const poolBlue = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.16, 3.5), waterMat);
    poolBlue.position.set(cx, 0.23, cz + 9.5);
    g.add(floor1, floor2, roof, poolDeck, poolBlue);

    // Open-door ground & 2nd floor walls (front entry at z = cz - 5.7, rear patio opening z = cz + 5.7)
    const vWalls: Array<[number, number, number, number, number, number]> = [
      [cx - 6.7, 4.1, cz, 0.6, 8.0, 12],
      [cx + 6.7, 4.1, cz, 0.6, 8.0, 12],
      [cx - 4.2, 4.1, cz - 5.7, 5.4, 8.0, 0.6],
      [cx + 4.2, 4.1, cz - 5.7, 5.4, 8.0, 0.6],
      [cx, 6.2, cz + 5.7, 13.4, 3.8, 0.6],
      [cx - 4.2, 2.1, cz + 5.7, 5.2, 4.0, 0.6],
      [cx + 4.2, 2.1, cz + 5.7, 5.2, 4.0, 0.6],
    ];
    for (const [wx, wy, wz, ww, wh, wd] of vWalls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, wh, wd), stuccoMat);
      m.position.set(wx, wy, wz);
      m.castShadow = !isSoftwareGl;
      g.add(m);
      colliders.push({ minX: wx - ww * 0.5, maxX: wx + ww * 0.5, minY: wy - wh * 0.5, maxY: wy + wh * 0.5, minZ: wz - wd * 0.5, maxZ: wz + wd * 0.5, tag: 'building' });
    }

    // Hinged Entry Door
    const villaDoorPivot = new THREE.Group();
    villaDoorPivot.position.set(cx - 1.4, 1.5, cz - 5.7);
    const vDoorLeaf = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 0.14), trimMat);
    vDoorLeaf.position.set(1.3, 0, 0);
    villaDoorPivot.add(vDoorLeaf);
    g.add(villaDoorPivot);
    doors.push({
      panels: [{ mesh: villaDoorPivot, closedX: cx - 1.4, closedZ: cz - 5.7, openX: cx - 1.4, openZ: cz - 5.7, closedRotY: 0, openRotY: -1.35 }],
      triggerX: cx,
      triggerY: 1.5,
      triggerZ: cz - 5.7,
      openAmount: 0,
    });

    // Interior Staircase up to 2nd Floor Master Suite (x = cx - 4.5, z = cz - 3 .. cz + 3.5)
    for (let s = 0; s < 8; s++) {
      const frac = (s + 1) / 8;
      const sy = 0.25 + frac * 4.0;
      const sz = cz - 3.2 + frac * 6.2;
      const tread = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.45, 0.85), trimMat);
      tread.position.set(cx - 4.5, sy - 0.2, sz);
      g.add(tread);
      walkableSurfaces.push({ minX: cx - 5.6, maxX: cx - 3.4, minY: 0, maxY: sy + 0.05, minZ: sz - 0.5, maxZ: sz + 0.5, tag: 'platform' });
    }
    walkableSurfaces.push({ minX: cx - 6.4, maxX: cx + 6.4, minY: 3.9, maxY: 4.35, minZ: cz - 5.4, maxZ: cz + 5.4, tag: 'platform' });

    const sofa = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.72, 1.2), roofMat);
    sofa.position.set(cx + 2.5, 0.65, cz);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.65, 3.0), new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.7 }));
    bed.position.set(cx + 2.8, 4.65, cz + 1.5);
    const closet = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.2, 0.8), trimMat);
    closet.position.set(cx + 2.8, 5.3, cz - 3.8);
    g.add(sofa, bed, closet);

    registerLightAnchor(cx, 3.6, cz, 0xfef3c7, 16, 22);
    interactables.push(
      {
        id: 'villa_wardrobe',
        kind: 'wardrobe',
        label: 'Villa Walk-In Closet (Switch Outfit)',
        x: cx + 2.8,
        y: 4.35,
        z: cz - 2.6,
        radius: 2.8,
      },
      {
        id: 'buy_villa',
        kind: 'realestate',
        label: 'Buy Starfish Estates Villa ($18,000 | +$450/min)',
        x: cx,
        y: 0.25,
        z: cz - 7.8,
        radius: 3.0,
        propertyName: 'Starfish Estates Villa',
        propertyPrice: 18000,
        propertyIncome: 450,
      },
    );

    getSectorGroup(cx, cz).add(g);
    buildings.push({ x: cx, z: cz, w: 14, d: 12, h: 9.5, category: 'residential' });
  };

  const villaCoords: Array<[number, number]> = [
    [-95, 160], [-76, 160], [-42, 160], [-18, 160], [18, 160], [42, 160], [75, 160],
    [-95, 206], [-76, 206], [-42, 206], [-18, 206], [18, 206], [42, 206], [75, 206],
    [-86, 224], [-30, 224], [30, 224], [75, 224],
  ];
  villaCoords.forEach(([vx, vz], idx) => {
    if (idx === 2) buildEnterableStarfishVilla(vx, vz);
    else buildResidentialVilla(vx, vz, idx);
  });

  // 8B. VCPD Downtown Precinct (-38, -88), Vice Auto Customs (-40, 41), & 2-Story Parking Deck (28, 36)
  const buildAdditionalInteriors = () => {
    // 1. VCPD Downtown Precinct (cx = -38, cz = -88)
    {
      const cx = -38;
      const cz = -88;
      const g = new THREE.Group();
      const pdMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
      const pdBlue = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, emissive: 0x1e40af, emissiveIntensity: 1.4 });
      neonMaterials.push(pdBlue);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(22, 0.22, 22), stoneMat);
      floor.position.set(cx, 0.11, cz);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(22.6, 3.8, 22.6), pdMat);
      roof.position.set(cx, 7.1, cz);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(10, 0.9, 0.35), pdBlue);
      sign.position.set(cx, 5.6, cz + 11.4);
      g.add(floor, roof, sign);

      const pdWalls: Array<[number, number, number, number]> = [
        [cx, cz - 10.6, 22, 0.8],
        [cx - 10.6, cz, 0.8, 22],
        [cx + 10.6, cz, 0.8, 22],
        [cx - 7.5, cz + 10.6, 7, 0.8],
        [cx + 7.5, cz + 10.6, 7, 0.8],
      ];
      for (const [wx, wz, ww, wd] of pdWalls) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 5.2, wd), pdMat);
        m.position.set(wx, 2.6, wz);
        g.add(m);
        colliders.push({ minX: wx - ww * 0.5, maxX: wx + ww * 0.5, minY: 0, maxY: 9.0, minZ: wz - wd * 0.5, maxZ: wz + wd * 0.5, tag: 'building' });
      }
      addSlidingGlassDoor(g, cx, 1.9, cz + 10.6, 'x', 4.0, 3.6, 3.2);
      const desk = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.1, 1.2), pdBlue);
      desk.position.set(cx, 0.72, cz - 3.5);
      g.add(desk);
      registerLightAnchor(cx, 4.2, cz, 0xdbeafe, 18, 24);
      interactables.push({
        id: 'vcpd_armory',
        kind: 'gunshop',
        label: 'VCPD Armory Rack (Body Armor & Ammo $500)',
        x: cx,
        y: 0.2,
        z: cz - 1.5,
        radius: 3.0,
      });
      getSectorGroup(cx, cz).add(g);
      buildings.push({ x: cx, z: cz, w: 22, d: 22, h: 9, category: 'skyscraper' });
    }

    // 2. Vice Auto Customs Drive-In Garage (cx = -40, cz = 41)
    {
      const cx = -40;
      const cz = 41;
      const g = new THREE.Group();
      const bayMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65 });
      const custNeon = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.8 });
      neonMaterials.push(custNeon);
      const floor = new THREE.Mesh(new THREE.BoxGeometry(20, 0.2, 18), concreteMat);
      floor.position.set(cx, 0.1, cz);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(20.6, 0.8, 18.6), bayMat);
      roof.position.set(cx, 5.4, cz);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(11, 0.85, 0.35), custNeon);
      sign.position.set(cx, 5.0, cz + 9.4);
      g.add(floor, roof, sign);
      for (const [wx, wz, ww, wd] of [
        [cx, cz - 8.6, 20, 0.8],
        [cx - 9.6, cz, 0.8, 18],
        [cx + 9.6, cz, 0.8, 18],
      ]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 5.2, wd), bayMat);
        m.position.set(wx, 2.6, wz);
        g.add(m);
        colliders.push({ minX: wx - ww * 0.5, maxX: wx + ww * 0.5, minY: 0, maxY: 5.8, minZ: wz - wd * 0.5, maxZ: wz + wd * 0.5, tag: 'building' });
      }
      registerLightAnchor(cx, 4.4, cz, 0xfef3c7, 20, 24);
      interactables.push({
        id: 'auto_customs',
        kind: 'customs',
        label: 'Vice Auto Customs (Repair & Respray Vehicle $300)',
        x: cx,
        y: 0.2,
        z: cz,
        radius: 6.5,
      });
      getSectorGroup(cx, cz).add(g);
      buildings.push({ x: cx, z: cz, w: 20, d: 18, h: 5.8, category: 'industrial' });
    }

    // 3. Downtown Drive-Up 2-Level Parking Deck (cx = 28, cz = 36)
    {
      const cx = 28;
      const cz = 36;
      const g = new THREE.Group();
      const deckFloor = new THREE.Mesh(new THREE.BoxGeometry(26, 0.35, 22), concreteMat);
      deckFloor.position.set(cx, 4.2, cz);
      const rampGeo = new THREE.BoxGeometry(6.5, 0.35, 16.5);
      const ramp = new THREE.Mesh(rampGeo, concreteMat);
      ramp.position.set(cx - 10, 2.1, cz);
      ramp.rotation.x = 0.26;
      g.add(deckFloor, ramp);
      for (const px of [cx - 12, cx, cx + 12]) {
        for (const pz of [cz - 10, cz + 10]) {
          const col = new THREE.Mesh(new THREE.BoxGeometry(0.8, 4.2, 0.8), concreteMat);
          col.position.set(px, 2.1, pz);
          g.add(col);
        }
      }
      walkableSurfaces.push({ minX: cx - 7, maxX: cx + 13, minY: 3.9, maxY: 4.38, minZ: cz - 11, maxZ: cz + 11, tag: 'platform' });
      for (let st = 0; st < 8; st++) {
        const frac = (st + 0.5) / 8;
        const sz = cz - 7.5 + frac * 15;
        const sy = 0.16 + frac * 4.22;
        walkableSurfaces.push({ minX: cx - 13.5, maxX: cx - 6.5, minY: 0, maxY: sy, minZ: sz - 1.1, maxZ: sz + 1.1, tag: 'platform' });
      }
      getSectorGroup(cx, cz).add(g);
      buildings.push({ x: cx, z: cz, w: 26, d: 22, h: 4.4, category: 'industrial' });
    }
  };
  buildAdditionalInteriors();

  // 9. Multi-Tier LOD Skyscrapers & Art Deco Hotels (Stone Podiums, Balconies, Storefronts, HVAC)
  const neonPalette = [0xff2a85, 0x06b6d4, 0xf59e0b, 0xa855f7, 0x10b981];
  const stuccoPalette = [0xf4e8dc, 0xf7d6cb, 0xd9eef2, 0xe7e1d8, 0xf2dfc4, 0xc7d2df];
  const storefrontGlassMat = new THREE.MeshStandardMaterial({
    color: 0x162c47,
    roughness: 0.06,
    metalness: 0.62,
    envMapIntensity: 1.5,
  });
  const sharedSpireMat = new THREE.MeshStandardMaterial({ color: 0xe4e4e7, roughness: 0.2, metalness: 0.92 });
  const sharedLowBuildingMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
  const podiumMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const towerMatCache = new Map<string, THREE.MeshStandardMaterial>();
  const crownMatCache = new Map<number, THREE.MeshStandardMaterial>();
  const neonMatCache = new Map<number, THREE.MeshStandardMaterial>();

  const createLodSkyscraper = (
    cx: number,
    cz: number,
    w: number,
    d: number,
    h: number,
    styleIdx: number,
    category: BuildingFootprint['category'],
  ) => {
    const lod = new THREE.LOD();
    lod.position.set(cx, 0.16, cz);

    const baseColor = stuccoPalette[styleIdx % stuccoPalette.length];
    const neonHex = neonPalette[styleIdx % neonPalette.length];
    const isGlassTower = h > 25;

    const podiumH = Math.min(4.8, h * 0.24);
    const podiumColor = category === 'hotel' ? baseColor : 0x52525b;
    let podiumMat = podiumMatCache.get(podiumColor);
    if (!podiumMat) {
      podiumMat = new THREE.MeshStandardMaterial({
        map: textures.buildingStoneMap,
        normalMap: textures.buildingStoneNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        color: podiumColor,
        roughness: 0.62,
        metalness: 0.16,
      });
      podiumMatCache.set(podiumColor, podiumMat);
    }

    const towerW = w * 0.9;
    const towerD = d * 0.9;
    const towerH = h - podiumH;
    const repX = Math.max(1, Math.round(towerW / 8));
    const repY = Math.max(1, Math.round(towerH / 10));
    const towerKey = `${isGlassTower ? 1 : 0}_${baseColor}_${repX}_${repY}`;
    let towerMat = towerMatCache.get(towerKey);
    if (!towerMat) {
      const winColorTex = textures.buildingWindowMap.clone();
      winColorTex.needsUpdate = true;
      winColorTex.repeat.set(repX, repY);

      const winEmTex = textures.buildingWindowEmissive.clone();
      winEmTex.needsUpdate = true;
      winEmTex.repeat.copy(winColorTex.repeat);

      const winRoughTex = textures.buildingWindowRoughness.clone();
      winRoughTex.needsUpdate = true;
      winRoughTex.repeat.copy(winColorTex.repeat);

      towerMat = new THREE.MeshStandardMaterial({
        color: isGlassTower ? 0x6b84a6 : baseColor,
        map: winColorTex,
        normalMap: textures.buildingWindowNormal,
        normalScale: new THREE.Vector2(0.45, 0.45),
        roughnessMap: winRoughTex,
        emissive: 0xffffff,
        emissiveMap: winEmTex,
        emissiveIntensity: 0.45,
        roughness: isGlassTower ? 0.78 : 0.92,
        metalness: isGlassTower ? 0.72 : 0.22,
        envMapIntensity: isGlassTower ? 1.5 : 1.05,
      });
      windowEmissiveMaterials.push(towerMat);
      towerMatCache.set(towerKey, towerMat);
    }

    let crownMat = crownMatCache.get(baseColor);
    if (!crownMat) {
      crownMat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.48, metalness: 0.22 });
      crownMatCache.set(baseColor, crownMat);
    }
    let neonMat = neonMatCache.get(neonHex);
    if (!neonMat) {
      neonMat = new THREE.MeshStandardMaterial({
        color: neonHex,
        emissive: neonHex,
        emissiveIntensity: 1.5,
        roughness: 0.25,
      });
      neonMaterials.push(neonMat);
      neonMatCache.set(neonHex, neonMat);
    }

    // LOD 0: HIGH DETAIL (merged static sub-batches by material -> 5 draw calls per hero tower)
    const high = new THREE.Group();
    const pentH = 2.8 + (styleIdx % 3) * 0.8;
    const podiumGeos: THREE.BufferGeometry[] = [];
    const podiumGeo = new THREE.BoxGeometry(w, podiumH, d);
    podiumGeo.translate(0, podiumH * 0.5, 0);
    podiumGeos.push(podiumGeo);
    const pentGeo = new THREE.BoxGeometry(towerW * 0.44, pentH, towerD * 0.44);
    pentGeo.translate(0, h + 1.2 + pentH * 0.5, 0);
    podiumGeos.push(pentGeo);
    const mergedPodium = mergeGeometries(podiumGeos, false);
    podiumGeos.forEach((g) => g.dispose());
    if (mergedPodium) {
      const podiumMesh = new THREE.Mesh(mergedPodium, podiumMat);
      podiumMesh.castShadow = !isSoftwareGl;
      podiumMesh.receiveShadow = !isSoftwareGl;
      high.add(podiumMesh);
    }

    // Street-level Wraparound Glass Storefront Windows
    const shopGlass = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, podiumH * 0.64, d - 1.2), storefrontGlassMat);
    shopGlass.position.y = podiumH * 0.44;
    high.add(shopGlass);

    const tier1H = towerH * 0.68;
    const tier2H = towerH * 0.32;
    const t1Geo = new THREE.BoxGeometry(towerW, tier1H, towerD);
    t1Geo.translate(0, podiumH + tier1H * 0.5, 0);
    const t2Geo = new THREE.BoxGeometry(towerW * 0.82, tier2H, towerD * 0.82);
    t2Geo.translate(0, podiumH + tier1H + tier2H * 0.5, 0);
    const mergedTower = mergeGeometries([t1Geo, t2Geo], false);
    t1Geo.dispose();
    t2Geo.dispose();
    if (mergedTower) {
      const towerMesh = new THREE.Mesh(mergedTower, towerMat);
      towerMesh.castShadow = !isSoftwareGl;
      towerMesh.receiveShadow = !isSoftwareGl;
      high.add(towerMesh);
    }

    const crownGeos: THREE.BufferGeometry[] = [];
    const awningGeo = new THREE.BoxGeometry(w + 1.1, 0.28, d * 0.35);
    awningGeo.translate(0, podiumH * 0.85, 0);
    crownGeos.push(awningGeo);

    if (category === 'hotel' || (!isGlassTower && h > 14)) {
      const floors = Math.min(6, Math.floor(tier1H / 3.4));
      for (let fl = 1; fl <= floors; fl++) {
        const ledgeGeo = new THREE.BoxGeometry(towerW + 0.9, 0.22, towerD + 0.9);
        ledgeGeo.translate(0, podiumH + fl * 3.4, 0);
        crownGeos.push(ledgeGeo);
      }
    }
    if (isGlassTower) {
      for (const fx of [-towerW * 0.48, towerW * 0.48]) {
        for (const fz of [-towerD * 0.48, towerD * 0.48]) {
          const finGeo = new THREE.BoxGeometry(0.55, tier1H, 0.55);
          finGeo.translate(fx, podiumH + tier1H * 0.5, fz);
          crownGeos.push(finGeo);
        }
      }
    }
    const crownCapGeo = new THREE.BoxGeometry(towerW * 0.86, 1.2, towerD * 0.86);
    crownCapGeo.translate(0, h + 0.6, 0);
    crownGeos.push(crownCapGeo);
    const hvacGeo = new THREE.BoxGeometry(towerW * 0.2, 1.1, towerD * 0.16);
    hvacGeo.translate(-towerW * 0.24, h + 1.75, towerD * 0.24);
    crownGeos.push(hvacGeo);

    const mergedCrown = mergeGeometries(crownGeos, false);
    crownGeos.forEach((g) => g.dispose());
    if (mergedCrown) high.add(new THREE.Mesh(mergedCrown, crownMat));

    const podNeonGeo = new THREE.BoxGeometry(w + 0.24, 0.24, d + 0.24);
    podNeonGeo.translate(0, podiumH + 0.1, 0);
    const roofNeonGeo = new THREE.BoxGeometry(towerW * 0.84, 0.28, towerD * 0.84);
    roofNeonGeo.translate(0, h + 1.25, 0);
    const mergedNeon = mergeGeometries([podNeonGeo, roofNeonGeo], false);
    podNeonGeo.dispose();
    roofNeonGeo.dispose();
    if (mergedNeon) high.add(new THREE.Mesh(mergedNeon, neonMat));

    if (isGlassTower) {
      const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.24, 9.5, 8), sharedSpireMat);
      spire.position.y = h + 1.2 + pentH + 4.75;
      high.add(spire);
    }

    // LOD 1: MEDIUM DETAIL
    const med = new THREE.Group();
    const mBody = new THREE.Mesh(new THREE.BoxGeometry(towerW, h, towerD), towerMat);
    mBody.position.y = h * 0.5;
    const mNeon = new THREE.Mesh(new THREE.BoxGeometry(towerW + 0.2, 0.4, towerD + 0.2), neonMat);
    mNeon.position.y = h + 0.2;
    med.add(mBody, mNeon);

    // LOD 2: LOW SILHOUETTE
    const low = new THREE.Mesh(new THREE.BoxGeometry(towerW, h, towerD), sharedLowBuildingMat);
    low.position.y = h * 0.5;

    lod.addLevel(high, 0);
    lod.addLevel(med, 95);
    lod.addLevel(low, 210);
    lodNodes.push(lod);
    getSectorGroup(cx, cz).add(lod);

    colliders.push({
      minX: cx - w * 0.5,
      maxX: cx + w * 0.5,
      minY: 0,
      maxY: h + 1.3,
      minZ: cz - d * 0.5,
      maxZ: cz + d * 0.5,
      tag: 'building',
    });
    buildings.push({ x: cx, z: cz, w, d, h, category });
  };

  // Densely Populated Metropolitan District Skyline (44+ buildings across every urban quadrant)
  const buildingSpecs: Array<[number, number, number, number, number, number, BuildingFootprint['category']]> = [
    // Block Col 3 x Row B (Downtown NE: x 7.5..52.5, z -52.5..-7.5)
    [34, -36, 22, 20, 62, 3, 'skyscraper'],
    [16, -38, 12, 13, 38, 1, 'skyscraper'],
    [17, -17, 13, 13, 24, 4, 'skyscraper'],
    [39, -16, 15, 13, 32, 0, 'skyscraper'],

    // Block Col 3 x Row C (Downtown SE: x 7.5..52.5, z 7.5..52.5 — [28,36] is 2-Level Parking Deck)
    [38, 14, 15, 11, 28, 2, 'skyscraper'],

    // Block Col 2 x Row C (Downtown SW: around Vice Mart [-36, 17], Auto Customs [-40, 41], Stepped Plaza [-21, 38])
    [-15, 18, 11, 15, 29, 2, 'skyscraper'],

    // Block Col 1 x Row A (Expressway North-West: x -104.5..-67.5, z -104.5..-67.5)
    [-92, -92, 18, 18, 42, 3, 'skyscraper'],
    [-75, -92, 12, 16, 26, 0, 'skyscraper'],
    [-86, -75, 28, 13, 32, 4, 'skyscraper'],

    // Block Col 2 x Row A (Coral North-Center: [-38, -88] is VCPD Downtown Precinct)
    [-16, -88, 13, 22, 29, 1, 'skyscraper'],

    // Block Col 3 x Row A (Coral North-East: x 7.5..52.5, z -104.5..-67.5)
    [34, -88, 22, 24, 54, 0, 'skyscraper'],
    [15, -88, 11, 20, 34, 3, 'skyscraper'],

    // Block Col 1 x Row B (Expressway West-Center: x -104.5..-67.5, z -52.5..-7.5)
    [-91, -38, 18, 18, 46, 0, 'skyscraper'],
    [-74, -38, 11, 16, 24, 2, 'skyscraper'],
    [-86, -18, 28, 14, 34, 4, 'skyscraper'],

    // Block Col 1 x Row C (Expressway South-Center: x -104.5..-67.5, z 7.5..52.5)
    [-91, 20, 18, 18, 36, 4, 'skyscraper'],
    [-74, 20, 11, 16, 22, 1, 'skyscraper'],
    [-86, 41, 28, 14, 29, 3, 'skyscraper'],

    // Block Col 1 x Row D (Airport Approach Plaza: x -104.5..-67.5, z 67.5..114)
    [-91, 82, 18, 20, 44, 1, 'skyscraper'],
    [-74, 82, 11, 18, 27, 2, 'skyscraper'],
    [-86, 102, 28, 13, 31, 0, 'skyscraper'],

    // Ocean Drive Luxury Art Deco Boutique Hotels (Col 4: x 67.5..84)
    [75.5, -93, 12, 17, 19, 1, 'hotel'],
    [75.5, -74, 12, 12, 14, 4, 'hotel'],
    [75.5, -40, 12, 16, 22, 0, 'hotel'],
    [75.5, -21, 12, 12, 16, 2, 'hotel'],
    [75.5, 22, 12, 12, 18, 4, 'hotel'],
    [75.5, 41, 12, 16, 21, 1, 'hotel'],
    [75.5, 78, 12, 15, 17, 2, 'hotel'],
    [75.5, 98, 12, 16, 23, 0, 'hotel'],
  ];
  for (const [bx, bz, bw, bd, bh, style, cat] of buildingSpecs) {
    createLodSkyscraper(bx, bz, bw, bd, bh, style, cat);
  }

  // Emerald Summit Overlook Timber Observation Deck (-46, -235)
  const ovX = -46;
  const ovZ = -235;
  const ovY = groundHeightAt(ovX, ovZ);
  const overlookGroup = new THREE.Group();
  overlookGroup.position.set(ovX, ovY, ovZ);
  const deckPad = new THREE.Mesh(new THREE.CylinderGeometry(11, 11.4, 0.35, 16), woodMat);
  deckPad.position.y = 0.175;
  deckPad.receiveShadow = !isSoftwareGl;
  const railRing = new THREE.Mesh(new THREE.TorusGeometry(10.6, 0.1, 6, 24), railMat);
  railRing.rotation.x = Math.PI / 2;
  railRing.position.y = 1.1;
  const monument = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.65, 2.2, 8), stoneMat);
  monument.position.set(0, 1.1, -6);
  overlookGroup.add(deckPad, railRing, monument);
  getSectorGroup(ovX, ovZ).add(overlookGroup);
  walkableSurfaces.push({
    minX: ovX - 11,
    maxX: ovX + 11,
    minY: ovY,
    maxY: ovY + 0.35,
    minZ: ovZ - 11,
    maxZ: ovZ + 11,
    tag: 'platform',
  });

  // 10. Climbable Stepped Plaza
  const plazaMat = new THREE.MeshStandardMaterial({ color: 0xd6cfc7, roughness: 0.72 });
  const steps: Array<[number, number, number, number, number]> = [
    [-16, 38, 5, 1.0, 5],
    [-21, 38, 5, 2.0, 5],
    [-26, 38, 5, 3.0, 5],
  ];
  for (const [sx, sz, sw, sh, sd] of steps) {
    const stepMesh = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sd), plazaMat);
    stepMesh.position.set(sx, 0.16 + sh * 0.5, sz);
    stepMesh.castShadow = !isSoftwareGl;
    stepMesh.receiveShadow = !isSoftwareGl;
    getSectorGroup(sx, sz).add(stepMesh);
    const topY = 0.16 + sh;
    colliders.push({ minX: sx - sw * 0.5, maxX: sx + sw * 0.5, minY: 0.16, maxY: topY, minZ: sz - sd * 0.5, maxZ: sz + sd * 0.5, tag: 'platform' });
    walkableSurfaces.push({ minX: sx - sw * 0.5, maxX: sx + sw * 0.5, minY: 0.16, maxY: topY, minZ: sz - sd * 0.5, maxZ: sz + sd * 0.5, tag: 'platform' });
  }

  // 11. GPU-Instanced Road Markings & Crosswalks
  const stripeGeo = new THREE.PlaneGeometry(1, 1);
  stripeGeo.rotateX(-Math.PI / 2);
  const stripeMat = new THREE.MeshStandardMaterial({
    color: 0xf4f4f5,
    roughness: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const yellowMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.55,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  const whiteMatrices: THREE.Matrix4[] = [];
  const yellowMatrices: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  for (const rx of ROAD_CENTERS_X) {
    for (let z = -120; z <= 232; z += 7.5) {
      if (z >= 107 && z <= 157) continue;
      const inInt = ROAD_CENTERS_Z.some((rz) => Math.abs(z - rz) <= ROAD_HALF_WIDTH + 3);
      if (!inInt) {
        dummy.position.set(rx, 0.025, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.28, 1, 3.4);
        dummy.updateMatrix();
        yellowMatrices.push(dummy.matrix.clone());
      }
    }
    for (const rz of ROAD_CENTERS_Z) {
      for (const offset of [-ROAD_HALF_WIDTH - 2.2, ROAD_HALF_WIDTH + 2.2]) {
        for (let sx = -5.2; sx <= 5.2; sx += 1.7) {
          dummy.position.set(rx + sx, 0.028, rz + offset);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(0.75, 1, 2.6);
          dummy.updateMatrix();
          whiteMatrices.push(dummy.matrix.clone());
        }
      }
    }
  }

  for (const rz of ROAD_CENTERS_Z) {
    for (let x = -122; x <= 76; x += 7.5) {
      const inInt = ROAD_CENTERS_X.some((rx) => Math.abs(x - rx) <= ROAD_HALF_WIDTH + 3);
      if (!inInt) {
        dummy.position.set(x, 0.025, rz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(3.4, 1, 0.28);
        dummy.updateMatrix();
        yellowMatrices.push(dummy.matrix.clone());
      }
    }
    for (const rx of ROAD_CENTERS_X) {
      for (const offset of [-ROAD_HALF_WIDTH - 2.2, ROAD_HALF_WIDTH + 2.2]) {
        for (let sz = -5.2; sz <= 5.2; sz += 1.7) {
          dummy.position.set(rx + offset, 0.028, rz + sz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(2.6, 1, 0.75);
          dummy.updateMatrix();
          whiteMatrices.push(dummy.matrix.clone());
        }
      }
    }
  }

  const whiteInst = new THREE.InstancedMesh(stripeGeo, stripeMat, whiteMatrices.length);
  whiteMatrices.forEach((m, i) => whiteInst.setMatrixAt(i, m));
  whiteInst.instanceMatrix.needsUpdate = true;
  whiteInst.computeBoundingSphere();
  root.add(whiteInst);

  const yellowInst = new THREE.InstancedMesh(stripeGeo, yellowMat, yellowMatrices.length);
  yellowMatrices.forEach((m, i) => yellowInst.setMatrixAt(i, m));
  yellowInst.instanceMatrix.needsUpdate = true;
  yellowInst.computeBoundingSphere();
  root.add(yellowInst);

  // 12. GPU-Instanced Vegetation (Royal Palms, Live Oaks, Shrub Planters, Alpine Pines, Cliff Boulders)
  const palmPositions: Array<[number, number]> = [];
  for (let z = -102; z <= 228; z += 16) {
    if (z >= 108 && z <= 156) continue;
    palmPositions.push([83.0, z]);
    if (Math.abs(z) > 15 && z < 110) palmPositions.push([68.5, z]);
  }
  for (let p = -98; p <= 98; p += 22) {
    if (Math.abs(p) > 12 && Math.abs(Math.abs(p) - 60) > 10) {
      palmPositions.push([-8.8, p], [8.8, p], [p, -8.8], [p, 8.8]);
    }
  }
  palmPositions.push(
    [-44, -44], [-16, -44], [-16, -16],
    [-68, 168], [68, 168], [-68, 195], [68, 195],
    [-106, 48], [-106, 96], [-106, -48], [-106, -96],
  );

  const trunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0.25, 2.2, 0.08),
    new THREE.Vector3(0.45, 4.6, 0.14),
    new THREE.Vector3(0.32, 6.8, 0.1),
  ]);
  const trunkGeo = new THREE.TubeGeometry(trunkCurve, 10, 0.22, 8, false);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormal,
    roughness: 0.9,
  });
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, palmPositions.length);
  trunkInst.castShadow = !isSoftwareGl;
  outerShadowObjects.push(trunkInst);

  // Sculpted gracefully arching feather-palm fronds
  const frondSegs = 8;
  const frondVerts: number[] = [];
  const frondUvs: number[] = [];
  const frondIdx: number[] = [];
  for (let i = 0; i <= frondSegs; i++) {
    const t = i / frondSegs;
    const z = t * 3.35;
    const archY = Math.sin(t * Math.PI * 0.75) * 0.62 - t * t * 1.18;
    const halfW = Math.sin(Math.pow(t, 0.65) * Math.PI) * 0.52 + 0.04;
    const droop = -0.11 * halfW;
    frondVerts.push(-halfW, archY + droop, z, 0, archY + 0.05, z, halfW, archY + droop, z);
    frondUvs.push(0, t, 0.5, t, 1, t);
    if (i < frondSegs) {
      const r0 = i * 3;
      const r1 = (i + 1) * 3;
      frondIdx.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1, r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
    }
  }
  const frondGeo = new THREE.BufferGeometry();
  frondGeo.setAttribute('position', new THREE.Float32BufferAttribute(frondVerts, 3));
  frondGeo.setAttribute('uv', new THREE.Float32BufferAttribute(frondUvs, 2));
  frondGeo.setIndex(frondIdx);
  frondGeo.computeVertexNormals();
  const frondMat = new THREE.MeshStandardMaterial({
    map: textures.foliageMap,
    color: 0x4ca656,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });

  const frondsPerTree = 10;
  const frondInst = new THREE.InstancedMesh(frondGeo, frondMat, palmPositions.length * frondsPerTree);
  frondInst.castShadow = false;

  const tintColor = new THREE.Color();
  const frondDummy = new THREE.Object3D();
  const upAxis = new THREE.Vector3(0, 1, 0);
  palmPositions.forEach(([px, pz], idx) => {
    const gy = groundHeightAt(px, pz);
    const scale = 0.88 + ((idx * 17) % 10) * 0.026;
    const yaw = (idx * 2.39996) % (Math.PI * 2);

    dummy.position.set(px, gy, pz);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(idx, dummy.matrix);

    colliders.push({
      minX: px - 0.35,
      maxX: px + 0.35,
      minY: gy,
      maxY: gy + 6.5 * scale,
      minZ: pz - 0.35,
      maxZ: pz + 0.35,
      tag: 'palm',
    });

    const topLocal = new THREE.Vector3(0.32, 6.8, 0.1).multiplyScalar(scale).applyAxisAngle(upAxis, yaw);
    for (let f = 0; f < frondsPerTree; f++) {
      const fYaw = yaw + (f / frondsPerTree) * Math.PI * 2 + (idx % 3) * 0.12;
      frondDummy.position.set(px + topLocal.x, gy + topLocal.y, pz + topLocal.z);
      frondDummy.rotation.set(0.22 + (f % 2) * 0.2, fYaw, 0);
      frondDummy.scale.setScalar(scale);
      frondDummy.updateMatrix();
      const fIndex = idx * frondsPerTree + f;
      frondInst.setMatrixAt(fIndex, frondDummy.matrix);
      tintColor.setHSL(0.33 + ((f + idx) % 5) * 0.015, 0.48, 0.36 + (f % 3) * 0.04);
      frondInst.setColorAt(fIndex, tintColor);
    }
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  trunkInst.computeBoundingSphere();
  frondInst.instanceMatrix.needsUpdate = true;
  if (frondInst.instanceColor) frondInst.instanceColor.needsUpdate = true;
  frondInst.computeBoundingSphere();
  root.add(trunkInst, frondInst);

  // Lush Branching Live Oak / Street Canopy Trees (Bayfront Park, Sidewalks, Hospital, Starfish Estates)
  const oakCoords: Array<[number, number]> = [
    [-42, -26], [-18, -26], [-42, -35], [-18, -35], [-24, -46], [-36, -14], [-48, -30],
    [-98, 174], [-68, 174], [-52, 174], [-8, 174], [8, 174], [52, 174], [68, 174],
    [-98, 186], [-52, 186], [-8, 186], [8, 186], [52, 186], [68, 186],
    [-51, -96], [-51, -76], [-9, -96], [-9, -76], [9, -96], [9, -76], [51, -96], [51, -76],
    [9, 68], [51, 68], [9, 110], [51, 110], [-51, 68], [-9, 68],
    [-68, -42], [-68, -18], [-68, 18], [-68, 42], [-68, 72], [-68, 98],
    [-52, -48], [-52, 48], [52, -48], [52, 48],
  ];
  const oakTrunkGeo = new THREE.CylinderGeometry(0.16, 0.28, 2.8, 8);
  oakTrunkGeo.translate(0, 1.4, 0);
  const oakTrunkInst = new THREE.InstancedMesh(oakTrunkGeo, trunkMat, oakCoords.length);
  const oakCrownGeo = new THREE.IcosahedronGeometry(1.75, 1);
  oakCrownGeo.scale(1.18, 0.88, 1.18);
  const oakCrownMat = new THREE.MeshStandardMaterial({
    map: textures.foliageMap,
    alphaTest: 0.2,
    color: 0x3f8f45,
    roughness: 0.84,
    side: THREE.DoubleSide,
  });
  const oakCrownInst = new THREE.InstancedMesh(oakCrownGeo, oakCrownMat, oakCoords.length * 2);
  oakTrunkInst.castShadow = !isSoftwareGl;
  oakCrownInst.castShadow = !isSoftwareGl;
  outerShadowObjects.push(oakTrunkInst, oakCrownInst);

  oakCoords.forEach(([ox, oz], idx) => {
    const gy = groundHeightAt(ox, oz);
    const sc = 0.88 + (idx % 5) * 0.08;
    dummy.position.set(ox, gy, oz);
    dummy.rotation.set(0, idx * 1.3, 0);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    oakTrunkInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(ox, gy + 3.4 * sc, oz);
    dummy.scale.setScalar(sc);
    dummy.updateMatrix();
    oakCrownInst.setMatrixAt(idx * 2, dummy.matrix);
    tintColor.setHSL(0.32 + (idx % 5) * 0.018, 0.44, 0.34 + (idx % 3) * 0.04);
    oakCrownInst.setColorAt(idx * 2, tintColor);

    dummy.position.set(ox + 0.55 * sc, gy + 2.85 * sc, oz - 0.35 * sc);
    dummy.scale.setScalar(sc * 0.72);
    dummy.updateMatrix();
    oakCrownInst.setMatrixAt(idx * 2 + 1, dummy.matrix);
    oakCrownInst.setColorAt(idx * 2 + 1, tintColor);
  });
  oakTrunkInst.instanceMatrix.needsUpdate = true;
  oakCrownInst.instanceMatrix.needsUpdate = true;
  if (oakCrownInst.instanceColor) oakCrownInst.instanceColor.needsUpdate = true;
  oakTrunkInst.computeBoundingSphere();
  oakCrownInst.computeBoundingSphere();
  root.add(oakTrunkInst, oakCrownInst);

  // Tropical Shrubs & Sidewalk Hedge Planters
  const shrubCoords: Array<[number, number]> = [];
  for (let z = -100; z <= 104; z += 18) {
    if (Math.abs(z) < 10 || Math.abs(Math.abs(z) - 60) < 10) continue;
    shrubCoords.push([67.8, z], [-8.2, z], [8.2, z]);
  }
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2;
    shrubCoords.push([-30 + Math.cos(ang) * 18, -30 + Math.sin(ang) * 18]);
  }
  const shrubGeo = new THREE.DodecahedronGeometry(0.68, 1);
  shrubGeo.scale(1.2, 0.72, 1.2);
  const shrubInst = new THREE.InstancedMesh(shrubGeo, oakCrownMat, shrubCoords.length);
  shrubCoords.forEach(([sx, sz], idx) => {
    const gy = groundHeightAt(sx, sz) + 0.38;
    dummy.position.set(sx, gy, sz);
    dummy.rotation.set(0, idx * 0.8, 0);
    dummy.scale.setScalar(0.85 + (idx % 4) * 0.15);
    dummy.updateMatrix();
    shrubInst.setMatrixAt(idx, dummy.matrix);
    tintColor.setHSL(0.34 + (idx % 3) * 0.02, 0.52, 0.32);
    shrubInst.setColorAt(idx, tintColor);
  });
  shrubInst.instanceMatrix.needsUpdate = true;
  if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
  shrubInst.computeBoundingSphere();
  root.add(shrubInst);

  // Alpine Pines (Mountains, Emerald Ridge, Pinewood Valley Countryside - 420+ trees)
  const treeCoords: Array<[number, number]> = [];
  for (let i = 0; i < 420; i++) {
    const tx = -580 + ((i * 73) % 660);
    const tz = -590 + ((i * 41) % 425);
    if (Math.abs(tx) < 15 && tz < -118) continue; // Keep I-95 Tunnel highway clear
    if (Math.abs(tz + 360) < 14 || Math.abs(tz + 520) < 14) continue; // Keep valley highways clear
    if (Math.abs(tx + 240) < 14 || Math.abs(tx + 340) < 14) continue;
    if (tx >= -445 && tx <= -255 && tz >= -445 && tz <= -250) continue; // Keep Military Base tarmac clear
    if (Math.abs(tx + 33) < 28 && Math.abs(tz + 397) < 24) continue; // Keep Countryside Diner clear
    if (Math.abs(tx - mountainRoadCenterX(tz)) < 11) continue;
    if (Math.hypot(tx - -46, tz - -235) < 16) continue;
    if (tx > 72) continue;
    treeCoords.push([tx, tz]);
  }
  const pineTrunkGeo = new THREE.CylinderGeometry(0.18, 0.32, 3.6, 7);
  pineTrunkGeo.translate(0, 1.8, 0);
  const pineTier1 = new THREE.ConeGeometry(2.35, 2.8, 9);
  pineTier1.translate(0, 3.8, 0);
  const pineTier2 = new THREE.ConeGeometry(1.85, 2.6, 9);
  pineTier2.translate(0, 5.2, 0);
  const pineTier3 = new THREE.ConeGeometry(1.25, 2.4, 9);
  pineTier3.translate(0, 6.6, 0);
  const pineCrownGeo = mergeGeometries([pineTier1, pineTier2, pineTier3], false) ?? pineTier1;
  pineTier1.dispose();
  pineTier2.dispose();
  pineTier3.dispose();

  // Bucket alpine pines into 160m streaming sectors so distant forests cull completely
  const pineBuckets = new Map<string, Array<{ tx: number; tz: number; idx: number }>>();
  treeCoords.forEach(([tx, tz], idx) => {
    const key = `${Math.floor(tx / SECTOR_SIZE)}_${Math.floor(tz / SECTOR_SIZE)}`;
    let bucket = pineBuckets.get(key);
    if (!bucket) {
      bucket = [];
      pineBuckets.set(key, bucket);
    }
    bucket.push({ tx, tz, idx });
  });
  pineBuckets.forEach((items) => {
    const secGroup = getSectorGroup(items[0].tx, items[0].tz);
    const trunkChunk = new THREE.InstancedMesh(pineTrunkGeo, trunkMat, items.length);
    const crownChunk = new THREE.InstancedMesh(pineCrownGeo, oakCrownMat, items.length);
    trunkChunk.castShadow = false;
    crownChunk.castShadow = !isSoftwareGl;
    outerShadowObjects.push(crownChunk);
    for (let k = 0; k < items.length; k++) {
      const { tx, tz, idx } = items[k];
      const gy = groundHeightAt(tx, tz);
      const sc = 0.85 + ((idx * 13) % 10) * 0.065;
      dummy.position.set(tx, gy, tz);
      dummy.rotation.set(0, idx * 1.1, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      trunkChunk.setMatrixAt(k, dummy.matrix);
      crownChunk.setMatrixAt(k, dummy.matrix);
      tintColor.setHSL(0.36 + (idx % 4) * 0.02, 0.42, 0.28 + (idx % 3) * 0.05);
      crownChunk.setColorAt(k, tintColor);
    }
    trunkChunk.instanceMatrix.needsUpdate = true;
    crownChunk.instanceMatrix.needsUpdate = true;
    if (crownChunk.instanceColor) crownChunk.instanceColor.needsUpdate = true;
    trunkChunk.computeBoundingSphere();
    crownChunk.computeBoundingSphere();
    secGroup.add(trunkChunk, crownChunk);
  });

  // Stratified Mountain & Coastal Boulders (Chunked InstancedMesh)
  const boulderCoords: Array<[number, number, number]> = [];
  for (let i = 0; i < 110; i++) {
    const bx = -540 + ((i * 67) % 615);
    const bz = -560 + ((i * 43) % 390);
    if (Math.abs(bx) < 16) continue;
    if (Math.abs(bz + 360) < 14 || Math.abs(bz + 520) < 14) continue;
    if (bx >= -445 && bx <= -255 && bz >= -445 && bz <= -250) continue;
    if (Math.abs(bx - mountainRoadCenterX(bz)) < 10) continue;
    if (Math.hypot(bx - -46, bz - -235) < 14) continue;
    boulderCoords.push([bx, bz, 1.1 + (i % 5) * 0.48]);
  }
  const boulderGeo = new THREE.DodecahedronGeometry(1.0, 1);
  const boulderMat = new THREE.MeshStandardMaterial({
    map: textures.rockMap,
    normalMap: textures.rockNormal,
    roughness: 0.88,
  });
  const boulderBuckets = new Map<string, Array<{ bx: number; bz: number; sc: number; idx: number }>>();
  boulderCoords.forEach(([bx, bz, sc], idx) => {
    const key = `${Math.floor(bx / SECTOR_SIZE)}_${Math.floor(bz / SECTOR_SIZE)}`;
    let bucket = boulderBuckets.get(key);
    if (!bucket) {
      bucket = [];
      boulderBuckets.set(key, bucket);
    }
    bucket.push({ bx, bz, sc, idx });
  });
  boulderBuckets.forEach((items) => {
    const secGroup = getSectorGroup(items[0].bx, items[0].bz);
    const bInst = new THREE.InstancedMesh(boulderGeo, boulderMat, items.length);
    for (let k = 0; k < items.length; k++) {
      const { bx, bz, sc, idx } = items[k];
      const gy = groundHeightAt(bx, bz);
      dummy.position.set(bx, gy + sc * 0.35, bz);
      dummy.rotation.set(idx * 0.4, idx * 1.2, idx * 0.3);
      dummy.scale.set(sc * 1.3, sc * 0.75, sc);
      dummy.updateMatrix();
      bInst.setMatrixAt(k, dummy.matrix);
    }
    bInst.instanceMatrix.needsUpdate = true;
    bInst.computeBoundingSphere();
    secGroup.add(bInst);
  });

  // 12B. Emerald Mountain Highway Tunnel (x = 0, z = -318..-175), Highway Gantries, Fort Horizon Military Base, Seaport & Countryside
  const buildMountainTunnel = () => {
    const tunnelLen = 143; // z = -318 to -175
    const centerZ = -246.5;
    const tunGroup = new THREE.Group();

    const tunConcreteMat = new THREE.MeshStandardMaterial({
      map: textures.buildingStoneMap,
      color: 0x64748b,
      roughness: 0.78,
    });
    const cliffRockMat = new THREE.MeshStandardMaterial({
      map: textures.rockMap,
      normalMap: textures.rockNormal,
      color: 0x78716c,
      roughness: 0.9,
    });
    const stripLightMat = new THREE.MeshStandardMaterial({
      color: 0xffedd5,
      emissive: 0xfdba74,
      emissiveIntensity: 2.0,
      roughness: 0.2,
    });
    neonMaterials.push(stripLightMat);

    // Side concrete retaining walls & ceiling vault slab
    for (const sx of [-9.4, 9.4]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(2.0, 7.2, tunnelLen), tunConcreteMat);
      wall.position.set(sx, 3.6, centerZ);
      wall.receiveShadow = !isSoftwareGl;
      tunGroup.add(wall);
      colliders.push({
        minX: sx - 1.0,
        maxX: sx + 1.0,
        minY: 0,
        maxY: 7.4,
        minZ: -318,
        maxZ: -175,
        tag: 'building',
      });
    }

    const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(21.2, 2.4, tunnelLen), tunConcreteMat);
    roofSlab.position.set(0, 7.2, centerZ);
    tunGroup.add(roofSlab);
    colliders.push({
      minX: -10.8,
      maxX: 10.8,
      minY: 6.0,
      maxY: 26,
      minZ: -318,
      maxZ: -175,
      tag: 'building',
    });

    // Sculpted rock ridge cap spanning cleanly over the tunnel so mountain ridge looks unbroken overhead
    for (let rz = -306; rz <= -186; rz += 18) {
      const ridgeH = 14 + Math.sin(((rz + 318) / 143) * Math.PI) * 14;
      const cap = new THREE.Mesh(new THREE.DodecahedronGeometry(13.5, 1), cliffRockMat);
      cap.position.set((rz % 12) - 4, 8.2 + ridgeH * 0.35, rz);
      cap.scale.set(1.35, 0.72, 1.25);
      tunGroup.add(cap);
    }

    // Portal arches & illuminated highway overhead gantries
    const signMat = new THREE.MeshStandardMaterial({
      color: 0x065f46,
      emissive: 0x047857,
      emissiveIntensity: 0.7,
      roughness: 0.4,
    });
    for (const pz of [-175.4, -317.6]) {
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(21.6, 2.2, 1.6), tunConcreteMat);
      lintel.position.set(0, 7.3, pz);
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(11.5, 1.6, 0.3), signMat);
      signBoard.position.set(0, 7.4, pz + (pz > -200 ? 0.95 : -0.95));
      tunGroup.add(lintel, signBoard);
    }

    // Overhead tunnel ceiling LED strip fixtures
    for (let lz = -308; lz <= -184; lz += 16) {
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.22, 1.8), stripLightMat);
      fixture.position.set(0, 5.95, lz);
      tunGroup.add(fixture);
    }
    for (const plZ of [-205, -246, -288]) {
      registerLightAnchor(0, 5.3, plZ, 0xfdba74, 24, 46);
    }

    root.add(tunGroup);
    buildings.push({ x: 0, z: centerZ, w: 20, d: tunnelLen, h: 12, category: 'bridge' });
  };
  buildMountainTunnel();

  const buildFortHorizonMilitaryBase = () => {
    const cx = -350;
    const cz = -345;
    const g = new THREE.Group();

    const milWallMat = new THREE.MeshStandardMaterial({
      map: textures.buildingStoneMap,
      color: 0x57534e,
      roughness: 0.84,
    });
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f4a3c, roughness: 0.72, metalness: 0.25 });
    const steelTowerMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.45, metalness: 0.75 });
    const beaconRedMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 2.0,
    });
    neonMaterials.push(beaconRedMat);

    // Perimeter blast walls with wide East Entry Gate (z: -372..-348) & South Gate (x: -352..-328)
    const perimWalls: Array<[number, number, number, number]> = [
      [-350, -434, 170, 2.2], // North blast wall
      [-434, -345, 2.2, 178], // West blast wall
      [-392, -256, 84, 2.2], // South-West blast wall
      [-298, -256, 68, 2.2], // South-East blast wall
      [-266, -404, 2.2, 62], // East-North blast wall
      [-266, -300, 2.2, 88], // East-South blast wall
    ];
    for (const [wx, wz, ww, wd] of perimWalls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 4.6, wd), milWallMat);
      m.position.set(wx, 2.3, wz);
      m.castShadow = !isSoftwareGl;
      m.receiveShadow = !isSoftwareGl;
      g.add(m);
      colliders.push({
        minX: wx - ww * 0.5,
        maxX: wx + ww * 0.5,
        minY: 0,
        maxY: 4.8,
        minZ: wz - wd * 0.5,
        maxZ: wz + wd * 0.5,
        tag: 'building',
      });
    }

    // Guard Watchtowers
    for (const [tx, tz] of [
      [-428, -428],
      [-272, -428],
      [-428, -262],
      [-272, -262],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(3.2, 10.5, 3.2), steelTowerMat);
      leg.position.set(tx, 5.25, tz);
      const cabin = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.8, 4.6), oliveMat);
      cabin.position.set(tx, 11.8, tz);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.32, 8, 6), beaconRedMat);
      beacon.position.set(tx, 13.6, tz);
      g.add(leg, cabin, beacon);
      colliders.push({ minX: tx - 1.8, maxX: tx + 1.8, minY: 0, maxY: 13.2, minZ: tz - 1.8, maxZ: tz + 1.8, tag: 'building' });
      buildings.push({ x: tx, z: tz, w: 4.6, d: 4.6, h: 13.2, category: 'industrial' });
    }

    // Twin Camo Hangars on West Side of Compound
    for (const hz of [-396, -296]) {
      const hx = -398;
      const hangarShell = new THREE.Mesh(new THREE.BoxGeometry(28, 9.2, 24), oliveMat);
      hangarShell.position.set(hx, 4.6, hz);
      hangarShell.castShadow = !isSoftwareGl;
      g.add(hangarShell);
      colliders.push({ minX: hx - 14, maxX: hx + 14, minY: 0, maxY: 9.4, minZ: hz - 12, maxZ: hz + 12, tag: 'building' });
      buildings.push({ x: hx, z: hz, w: 28, d: 24, h: 9.2, category: 'airport' });
    }

    // Walk-In Fort Horizon Command Bunker (x: -364..-336, z: -346..-324, South Door open)
    const bx = -350;
    const bz = -335;
    const bw = 28;
    const bd = 22;
    const bh = 5.4;
    const bunkerFloor = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.24, bd), concreteMat);
    bunkerFloor.position.set(bx, 0.14, bz);
    const bunkerRoof = new THREE.Mesh(new THREE.BoxGeometry(bw + 1.2, 0.9, bd + 1.2), milWallMat);
    bunkerRoof.position.set(bx, bh, bz);
    g.add(bunkerFloor, bunkerRoof);

    const bunkerWalls: Array<[number, number, number, number]> = [
      [bx, bz - bd * 0.5 + 0.5, bw, 1.0],
      [bx - bw * 0.5 + 0.5, bz, 1.0, bd],
      [bx + bw * 0.5 - 0.5, bz, 1.0, bd],
      [bx - 9, bz + bd * 0.5 - 0.5, 10, 1.0],
      [bx + 9, bz + bd * 0.5 - 0.5, 10, 1.0],
    ];
    for (const [wx, wz, ww, wd] of bunkerWalls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, bh, wd), milWallMat);
      m.position.set(wx, bh * 0.5, wz);
      m.castShadow = !isSoftwareGl;
      g.add(m);
      colliders.push({ minX: wx - ww * 0.5, maxX: wx + ww * 0.5, minY: 0, maxY: bh, minZ: wz - wd * 0.5, maxZ: wz + wd * 0.5, tag: 'building' });
    }
    // Tactical War Table inside Bunker
    const holoMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0ea5e9, emissiveIntensity: 1.5 });
    neonMaterials.push(holoMat);
    const warTable = new THREE.Mesh(new THREE.BoxGeometry(6.2, 1.05, 3.2), steelTowerMat);
    warTable.position.set(bx, 0.72, bz);
    const holoScreen = new THREE.Mesh(new THREE.BoxGeometry(5.2, 0.08, 2.4), holoMat);
    holoScreen.position.set(bx, 1.28, bz);
    g.add(warTable, holoScreen);
    registerLightAnchor(bx, 4.1, bz, 0x7dd3fc, 16, 24);
    colliders.push({ minX: bx - 3.2, maxX: bx + 3.2, minY: 0, maxY: 1.4, minZ: bz - 1.7, maxZ: bz + 1.7, tag: 'prop' });
    buildings.push({ x: bx, z: bz, w: bw, d: bd, h: bh, category: 'industrial' });

    // Military Helipad
    buildHelipad(-302, 0.14, -296);

    getSectorGroup(cx, cz).add(g);
  };
  buildFortHorizonMilitaryBase();

  // Pinewood Route Diner (Walk-In Interior at x: -44..-22, z: -408..-386) & Countryside Farms
  const buildCountrysideDistrict = () => {
    const g = new THREE.Group();
    const dx = -33;
    const dz = -397;
    const dw = 22;
    const dd = 22;
    const dh = 4.6;

    const dinerCream = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.65 });
    const dinerRed = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
    const dinerNeon = new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0xf43f5e, emissiveIntensity: 1.8 });
    neonMaterials.push(dinerNeon);

    const floor = new THREE.Mesh(new THREE.BoxGeometry(dw, 0.22, dd), concreteMat);
    floor.position.set(dx, 0.15, dz);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(dw + 1.6, 0.65, dd + 1.6), dinerRed);
    roof.position.set(dx, dh, dz);
    const sign = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.9, 0.4), dinerNeon);
    sign.position.set(dx, dh + 0.9, dz + dd * 0.5 + 0.4);
    g.add(floor, roof, sign);

    const dWalls: Array<[number, number, number, number]> = [
      [dx, dz - dd * 0.5 + 0.35, dw, 0.7],
      [dx - dw * 0.5 + 0.35, dz, 0.7, dd],
      [dx + dw * 0.5 - 0.35, dz, 0.7, dd],
      [dx - 7.5, dz + dd * 0.5 - 0.35, 7, 0.7],
      [dx + 7.5, dz + dd * 0.5 - 0.35, 7, 0.7],
    ];
    for (const [wx, wz, ww, wd] of dWalls) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, dh, wd), dinerCream);
      m.position.set(wx, dh * 0.5, wz);
      g.add(m);
      colliders.push({ minX: wx - ww * 0.5, maxX: wx + ww * 0.5, minY: 0, maxY: dh, minZ: wz - wd * 0.5, maxZ: wz + wd * 0.5, tag: 'building' });
    }
    const counter = new THREE.Mesh(new THREE.BoxGeometry(10, 1.0, 1.4), dinerRed);
    counter.position.set(dx, 0.7, dz - 4.5);
    g.add(counter);
    registerLightAnchor(dx, 3.6, dz, 0xfde68a, 14, 22);
    buildings.push({ x: dx, z: dz, w: dw, d: dd, h: dh, category: 'mall' });

    // Countryside Red Barns & Steel Grain Silos
    const barnMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.76 });
    const siloMat = new THREE.MeshStandardMaterial({ color: 0xd4d4d8, metalness: 0.75, roughness: 0.32 });
    const barns: Array<[number, number]> = [
      [-155, -455],
      [35, -445],
      [-295, -80],
      [-395, 110],
    ];
    for (const [bx, bz] of barns) {
      const gy = groundHeightAt(bx, bz);
      const body = new THREE.Mesh(new THREE.BoxGeometry(14, 6.2, 18), barnMat);
      body.position.set(bx, gy + 3.1, bz);
      body.castShadow = !isSoftwareGl;
      const barnRoof = new THREE.Mesh(new THREE.ConeGeometry(12.2, 3.6, 4), railMat);
      barnRoof.rotation.y = Math.PI / 4;
      barnRoof.position.set(bx, gy + 8.0, bz);
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 12.5, 14), siloMat);
      silo.position.set(bx + 10.5, gy + 6.25, bz - 4);
      g.add(body, barnRoof, silo);
      colliders.push({ minX: bx - 7, maxX: bx + 7, minY: gy, maxY: gy + 8, minZ: bz - 9, maxZ: bz + 9, tag: 'building' });
      colliders.push({ minX: bx + 7.9, maxX: bx + 13.1, minY: gy, maxY: gy + 12.5, minZ: bz - 6.6, maxZ: bz - 1.4, tag: 'building' });
      buildings.push({ x: bx, z: bz, w: 14, d: 18, h: 9.5, category: 'residential' });
    }

    getSectorGroup(dx, dz).add(g);
  };
  buildCountrysideDistrict();

  // 12C. Industrial Seaport Cargo Cranes & Instanced Steel Containers (z: 270..430)
  const buildSeaportAndOuterCityInstancing = () => {
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.45, metalness: 0.45 });
    for (const cx of [-190, -142, -78, 28]) {
      const cz = 352;
      const leg1 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 24, 1.4), craneMat);
      leg1.position.set(cx - 4, 12, cz);
      const leg2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 24, 1.4), craneMat);
      leg2.position.set(cx + 4, 12, cz);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.2, 34), craneMat);
      boom.position.set(cx, 23.5, cz + 4);
      getSectorGroup(cx, cz).add(leg1, leg2, boom);
      colliders.push({ minX: cx - 5, maxX: cx + 5, minY: 0, maxY: 24, minZ: cz - 2, maxZ: cz + 2, tag: 'building' });
    }

    // 1,150+ GPU-Instanced Outer Metro, Commercial, Residential & Industrial Buildings
    interface InstBuildingSpec {
      x: number;
      z: number;
      w: number;
      d: number;
      h: number;
      colorHex: number;
      cat: BuildingFootprint['category'];
    }
    const instSpecs: InstBuildingSpec[] = [];
    const metroPalette = [0x64748b, 0x475569, 0x94a3b8, 0x78716c, 0x3b82f6, 0x0f766e, 0xd97706, 0xe2e8f0];
    const subPalette = [0xfef3c7, 0xe2e8f0, 0xfde6d8, 0xd9eef2, 0xe7e1d8];

    const isClearLot = (lx: number, lz: number, lw: number, ld: number): boolean => {
      const hx = lw * 0.5 + 2.2;
      const hz = ld * 0.5 + 2.2;
      // Avoid East Beach & Ocean
      if (lx + hx > 82) return false;
      // Avoid Coastal Canal
      if (lz + hz > CANAL_Z_MIN - 4 && lz - hz < CANAL_Z_MAX + 4) return false;
      // Avoid Roads
      for (const rx of ROAD_CENTERS_X) {
        if (Math.abs(lx - rx) < hx + ROAD_HALF_WIDTH + 1.5) return false;
      }
      for (const rz of ROAD_CENTERS_Z) {
        if (Math.abs(lz - rz) < hz + ROAD_HALF_WIDTH + 1.5) return false;
      }
      // Avoid Airport Runway & Concourse
      if (lx + hx > -226 && lx - hx < -120 && lz + hz > 28 && lz - hz < 228) return false;
      // Avoid Fort Horizon Military Base
      if (lx + hx > -445 && lx - hx < -255 && lz + hz > -445 && lz - hz < -248) return false;
      // Avoid Core Downtown / Bayfront / Galleria / Hospital / Estates hero zone
      if (lx > -115 && lx < 85 && lz > -120 && lz < 240) return false;
      // Avoid Mountain Ridge & Tunnel corridor
      if (Math.abs(lx) < 18) return false;
      if (lz > -328 && lz < -170 && lx > -245 && lx < 85) return false;
      // Avoid Countryside Diner
      if (Math.abs(lx + 33) < 24 && Math.abs(lz + 397) < 24) return false;
      return true;
    };

    // Grid generator across Westgate, North Midtown/Coral Extension, Seaport Industrial, South Bay Estates, and Rural Villages
    let seed = 1337;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let gx = -425; gx <= 68; gx += 13) {
      for (let gz = -570; gz <= 575; gz += 13) {
        const jx = gx + (nextRand() - 0.5) * 3.2;
        const jz = gz + (nextRand() - 0.5) * 3.2;
        const isIndustrial = jz >= 252 && jz <= 448 && jx >= -245 && jx <= 75;
        const isRural = jz < -330 || jx < -252 || jz > 465;
        const w = isRural ? 7 + nextRand() * 3.8 : isIndustrial ? 9 + nextRand() * 3.5 : 8.5 + nextRand() * 3.5;
        const d = isRural ? 7 + nextRand() * 3.8 : isIndustrial ? 9 + nextRand() * 3.5 : 8.5 + nextRand() * 3.5;

        if (!isClearLot(jx, jz, w, d)) continue;
        // Skip random lots in rural areas so countryside stays scenic and green
        if (isRural && nextRand() < 0.78) continue;

        const h = isRural
          ? 4.2 + nextRand() * 4.5
          : isIndustrial
            ? 6.5 + nextRand() * 11
            : 14 + nextRand() * 46;
        const cat: BuildingFootprint['category'] = isRural
          ? 'residential'
          : isIndustrial
            ? 'industrial'
            : h > 24
              ? 'skyscraper'
              : 'residential';
        const colorHex =
          isRural || cat === 'residential'
            ? subPalette[Math.floor(nextRand() * subPalette.length)]
            : metroPalette[Math.floor(nextRand() * metroPalette.length)];
        instSpecs.push({ x: jx, z: jz, w, d, h, colorHex, cat });
        if (instSpecs.length >= 1220) break;
      }
      if (instSpecs.length >= 1220) break;
    }

    if (instSpecs.length > 0) {
      const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
      unitBoxGeo.translate(0, 0.5, 0);
      const instBodyMat = new THREE.MeshStandardMaterial({
        map: textures.buildingWindowMap,
        normalMap: textures.buildingWindowNormal,
        emissive: 0xffffff,
        emissiveMap: textures.buildingWindowEmissive,
        emissiveIntensity: 0.35,
        roughness: 0.45,
        metalness: 0.25,
      });
      windowEmissiveMaterials.push(instBodyMat);

      const instPodiumMat = new THREE.MeshStandardMaterial({
        map: textures.buildingStoneMap,
        color: 0xcbd5e1,
        roughness: 0.6,
        metalness: 0.14,
      });

      // Bucket outer instanced buildings into 160m streaming sectors for aggressive frustum & distance culling
      const specBuckets = new Map<string, InstBuildingSpec[]>();
      for (let i = 0; i < instSpecs.length; i++) {
        const b = instSpecs[i];
        const key = `${Math.floor(b.x / SECTOR_SIZE)}_${Math.floor(b.z / SECTOR_SIZE)}`;
        let bucket = specBuckets.get(key);
        if (!bucket) {
          bucket = [];
          specBuckets.set(key, bucket);
        }
        bucket.push(b);
      }

      const tmpCol = new THREE.Color();
      specBuckets.forEach((items) => {
        const secGroup = getSectorGroup(items[0].x, items[0].z);
        const bodyInst = new THREE.InstancedMesh(unitBoxGeo, instBodyMat, items.length);
        const roofInst = new THREE.InstancedMesh(unitBoxGeo, instPodiumMat, items.length);
        bodyInst.castShadow = !isSoftwareGl;
        bodyInst.receiveShadow = !isSoftwareGl;
        outerShadowObjects.push(bodyInst);

        for (let idx = 0; idx < items.length; idx++) {
          const b = items[idx];
          const gy = groundHeightAt(b.x, b.z);
          dummy.position.set(b.x, gy, b.z);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(b.w, b.h, b.d);
          dummy.updateMatrix();
          bodyInst.setMatrixAt(idx, dummy.matrix);
          tmpCol.setHex(b.colorHex);
          bodyInst.setColorAt(idx, tmpCol);

          dummy.position.set(b.x, gy + b.h, b.z);
          dummy.scale.set(b.w * 0.84, 1.0, b.d * 0.84);
          dummy.updateMatrix();
          roofInst.setMatrixAt(idx, dummy.matrix);

          colliders.push({
            minX: b.x - b.w * 0.5,
            maxX: b.x + b.w * 0.5,
            minY: gy,
            maxY: gy + b.h + 1.0,
            minZ: b.z - b.d * 0.5,
            maxZ: b.z + b.d * 0.5,
            tag: 'building',
          });
          buildings.push({ x: b.x, z: b.z, w: b.w, d: b.d, h: b.h, category: b.cat });
        }

        bodyInst.instanceMatrix.needsUpdate = true;
        if (bodyInst.instanceColor) bodyInst.instanceColor.needsUpdate = true;
        bodyInst.computeBoundingSphere();
        roofInst.instanceMatrix.needsUpdate = true;
        roofInst.computeBoundingSphere();
        secGroup.add(bodyInst, roofInst);
      });
    }
  };
  buildSeaportAndOuterCityInstancing();

  // Instanced Cobra-Head Street Lamps
  const lampPositions: Array<[number, number]> = [];
  for (let z = -96; z <= 216; z += 24) {
    if (z >= 106 && z <= 158) continue;
    if (Math.abs(Math.abs(z) - 60) > 10 && Math.abs(z) > 10 && Math.abs(z - 180) > 10) {
      lampPositions.push([-8.2, z], [8.2, z], [-51.8, z], [68.2, z]);
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.14, 5.4, 8);
  poleGeo.translate(0, 2.7, 0);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x272a30, roughness: 0.38, metalness: 0.78 });
  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const bulbGeo = new THREE.SphereGeometry(0.28, 10, 8);
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d1,
    emissive: 0xffc978,
    emissiveIntensity: 1.3,
    roughness: 0.2,
  });
  streetLampMaterials.push(bulbMat);
  const bulbInst = new THREE.InstancedMesh(bulbGeo, bulbMat, lampPositions.length);

  lampPositions.forEach(([lx, lz], idx) => {
    const gy = groundHeightAt(lx, lz);
    dummy.position.set(lx, gy, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    poleInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(lx, gy + 5.45, lz);
    dummy.updateMatrix();
    bulbInst.setMatrixAt(idx, dummy.matrix);

    colliders.push({
      minX: lx - 0.25,
      maxX: lx + 0.25,
      minY: gy,
      maxY: gy + 5.4,
      minZ: lz - 0.25,
      maxZ: lz + 0.25,
      tag: 'pole',
    });
  });
  poleInst.instanceMatrix.needsUpdate = true;
  bulbInst.instanceMatrix.needsUpdate = true;
  poleInst.computeBoundingSphere();
  bulbInst.computeBoundingSphere();
  root.add(poleInst, bulbInst);

  // Intersection Traffic Light Gantries (Instanced)
  const signalCoords: Array<[number, number]> = [];
  for (const rx of [-60, 0, 60]) {
    for (const rz of [-60, 0, 60]) {
      signalCoords.push([rx + 8.3, rz + 8.3]);
    }
  }
  const sigPoleGeo = new THREE.CylinderGeometry(0.11, 0.14, 5.2, 8);
  sigPoleGeo.translate(0, 2.6, 0);
  const sigArmGeo = new THREE.BoxGeometry(4.6, 0.16, 0.16);
  sigArmGeo.translate(-2.2, 5.0, 0);
  const sigBoxGeo = new THREE.BoxGeometry(0.42, 1.1, 0.36);
  sigBoxGeo.translate(-3.4, 4.7, 0);
  const sigPoleInst = new THREE.InstancedMesh(sigPoleGeo, poleMat, signalCoords.length);
  const sigArmInst = new THREE.InstancedMesh(sigArmGeo, poleMat, signalCoords.length);
  const sigBoxInst = new THREE.InstancedMesh(sigBoxGeo, poleMat, signalCoords.length);
  const greenLensMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x22c55e,
    emissiveIntensity: 1.8,
  });
  neonMaterials.push(greenLensMat);
  const sigLensGeo = new THREE.SphereGeometry(0.14, 8, 6);
  sigLensGeo.translate(-3.4, 4.35, -0.18);
  const sigLensInst = new THREE.InstancedMesh(sigLensGeo, greenLensMat, signalCoords.length);

  signalCoords.forEach(([sx, sz], idx) => {
    const gy = groundHeightAt(sx, sz);
    dummy.position.set(sx, gy, sz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    sigPoleInst.setMatrixAt(idx, dummy.matrix);
    sigArmInst.setMatrixAt(idx, dummy.matrix);
    sigBoxInst.setMatrixAt(idx, dummy.matrix);
    sigLensInst.setMatrixAt(idx, dummy.matrix);
  });
  [sigPoleInst, sigArmInst, sigBoxInst, sigLensInst].forEach((inst) => {
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    root.add(inst);
  });

  // Sidewalk Benches (Instanced)
  const benchCoords: Array<[number, number, number]> = [
    [-35, -28, 0], [-25, -28, 0], [-28, -35, Math.PI / 2],
    [85.2, -10, Math.PI / 2], [85.2, 10, Math.PI / 2], [85.2, 36, Math.PI / 2],
    [8.8, 12, Math.PI / 2], [-8.8, 28, Math.PI / 2], [-20, 68.5, 0],
  ];
  const benchGeo = new THREE.BoxGeometry(2.1, 0.52, 0.65);
  benchGeo.translate(0, 0.26, 0);
  const benchInst = new THREE.InstancedMesh(benchGeo, woodMat, benchCoords.length);
  benchCoords.forEach(([bx, bz, rot], idx) => {
    dummy.position.set(bx, groundHeightAt(bx, bz), bz);
    dummy.rotation.set(0, rot, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    benchInst.setMatrixAt(idx, dummy.matrix);
  });
  benchInst.instanceMatrix.needsUpdate = true;
  benchInst.computeBoundingSphere();
  root.add(benchInst);

  // Airport Runway Edge Lights (InstancedMesh)
  const rLightGeo = new THREE.SphereGeometry(0.18, 8, 6);
  const rLightMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 2.0,
  });
  neonMaterials.push(rLightMat);
  const runwayLightCoords: Array<[number, number]> = [];
  for (let rz = 44; rz <= 212; rz += 12) {
    runwayLightCoords.push([-154.5, rz], [-129.5, rz]);
  }
  const rLightInst = new THREE.InstancedMesh(rLightGeo, rLightMat, runwayLightCoords.length);
  runwayLightCoords.forEach(([rx, rz], idx) => {
    dummy.position.set(rx, 0.2, rz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    rLightInst.setMatrixAt(idx, dummy.matrix);
  });
  rLightInst.instanceMatrix.needsUpdate = true;
  rLightInst.computeBoundingSphere();
  root.add(rLightInst);

  // 13. Dynamic Physics Props (Crates, Cones, and Explosive Fuel Barrels)
  const crateGeo = new THREE.BoxGeometry(0.95, 0.95, 0.95);
  const crateMat = new THREE.MeshStandardMaterial({ map: textures.crateMap, roughness: 0.78 });
  const crateTrimGeo = new THREE.BoxGeometry(1.0, 0.14, 1.0);
  const crateTrimMat = new THREE.MeshStandardMaterial({ color: 0x5c3c1e, roughness: 0.85 });

  const crateSpots: Array<[number, number]> = [
    [10, 12],
    [11.3, 12.1],
    [10.5, 13.3],
    [-12, 14],
    [-13.2, 14.2],
    [14, -14],
    [82.5, 8],
    [82.5, -18],
    [-156, 62],
    [-157.5, 62],
  ];

  let propId = 1;
  for (const [cx, cz] of crateSpots) {
    const group = new THREE.Group();
    const box = new THREE.Mesh(crateGeo, crateMat);
    box.castShadow = !isSoftwareGl;
    const bandTop = new THREE.Mesh(crateTrimGeo, crateTrimMat);
    bandTop.position.y = 0.35;
    const bandBot = new THREE.Mesh(crateTrimGeo, crateTrimMat);
    bandBot.position.y = -0.35;
    group.add(box, bandTop, bandBot);
    const gy = groundHeightAt(cx, cz) + 0.475;
    group.position.set(cx, gy, cz);
    root.add(group);
    dynamicProps.push({
      id: propId++,
      mesh: group,
      position: new THREE.Vector3(cx, gy, cz),
      velocity: new THREE.Vector3(),
      angularVelocity: new THREE.Vector3(),
      radius: 0.56,
      halfHeight: 0.475,
      mass: 1.0,
      sleeping: true,
      hitFlash: 0,
    });
  }

  // Explosive Fuel Barrels (shoot or strike to detonate!)
  const barrelBodyGeo = new THREE.CylinderGeometry(0.36, 0.36, 1.05, 14);
  const barrelBandGeo = new THREE.CylinderGeometry(0.375, 0.375, 0.14, 14);
  const barrelRedMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.38,
    metalness: 0.55,
  });
  const barrelBandMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.42,
    metalness: 0.4,
  });
  const barrelSpots: Array<[number, number]> = [
    [14, 24],
    [15.4, 24.4],
    [-15, 30],
    [66, -34],
    [-165, 76],
    [-167, 77.2],
    [-150, 94],
    [-316, -290],
    [-318, -288.5],
    [-376, -385],
    [-378, -386.5],
    [-330, -340],
    [-142, 336],
    [-140.5, 337.5],
    [22, 336],
    [-35, -178],
  ];
  for (const [bx, bz] of barrelSpots) {
    const bGroup = new THREE.Group();
    const drum = new THREE.Mesh(barrelBodyGeo, barrelRedMat);
    drum.castShadow = !isSoftwareGl;
    const band = new THREE.Mesh(barrelBandGeo, barrelBandMat);
    band.position.y = 0.12;
    bGroup.add(drum, band);
    const gy = groundHeightAt(bx, bz) + 0.525;
    bGroup.position.set(bx, gy, bz);
    root.add(bGroup);
    dynamicProps.push({
      id: propId++,
      mesh: bGroup,
      position: new THREE.Vector3(bx, gy, bz),
      velocity: new THREE.Vector3(),
      angularVelocity: new THREE.Vector3(),
      radius: 0.42,
      halfHeight: 0.525,
      mass: 1.4,
      sleeping: true,
      hitFlash: 0,
      explosive: true,
      exploded: false,
      health: 35,
    });
  }

  const coneOrangeMat = new THREE.MeshStandardMaterial({ color: 0xff5a1f, roughness: 0.45 });
  const coneWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x334155 });
  const coneSpots: Array<[number, number]> = [
    [-7.5, 10],
    [-7.5, 13],
    [7.5, -12],
    [52.5, 8],
    [-132, 46],
    [-132, 54],
  ];
  for (const [cx, cz] of coneSpots) {
    const group = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.06, 0.46), coneOrangeMat);
    base.position.y = -0.28;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.19, 0.62, 12), coneOrangeMat);
    body.position.y = 0.02;
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.15, 12), coneWhiteMat);
    collar.position.y = 0.08;
    group.add(base, body, collar);
    const gy = groundHeightAt(cx, cz) + 0.31;
    group.position.set(cx, gy, cz);
    root.add(group);
    dynamicProps.push({
      id: propId++,
      mesh: group,
      position: new THREE.Vector3(cx, gy, cz),
      velocity: new THREE.Vector3(),
      angularVelocity: new THREE.Vector3(),
      radius: 0.25,
      halfHeight: 0.31,
      mass: 0.35,
      sleeping: true,
      hitFlash: 0,
    });
  }

  // 14. Pickups (Cash, Ammo Crates & Medkits across all districts & interiors)
  const cashGreenMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x15803d,
    emissiveIntensity: 0.65,
    roughness: 0.4,
  });
  const cashBandMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.75 });
  const cashRingMat = new THREE.MeshBasicMaterial({
    color: 0x4ade80,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
  });
  const ammoMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.55,
    roughness: 0.35,
    metalness: 0.45,
  });
  const healthWhiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xef4444,
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });

  const pickupSpots: Array<[number, number, number, 'cash' | 'ammo' | 'health']> = [
    [12, 10, 250, 'cash'],
    [-26, 38, 500, 'cash'],
    [76, 0, 750, 'cash'],
    [-36, 17, 600, 'cash'],
    [-30, 88, 900, 'cash'],
    [-166, 61, 800, 'cash'],
    [-195, 155, 850, 'cash'],
    [-30, -24, 400, 'cash'],
    [116, -16, 450, 'cash'],
    [104, 15, 400, 'cash'],
    [-46, -235, 1200, 'cash'],
    [0, 192, 650, 'cash'],
    [-350, -330, 1500, 'cash'],
    [-33, -395, 550, 'cash'],
    // Ammo Crates
    [9.5, 18, 1, 'ammo'],
    [-34, -22, 1, 'ammo'],
    [-162, 64, 1, 'ammo'],
    [-344, -335, 1, 'ammo'],
    [-312, -295, 1, 'ammo'],
    [-125, 332, 1, 'ammo'],
    [0, -246, 1, 'ammo'],
    // Medkits
    [22, 66, 50, 'health'],
    [74, 4, 50, 'health'],
    [-356, -335, 50, 'health'],
    [-33, -400, 50, 'health'],
  ];

  pickupSpots.forEach(([px, pz, amt, kind], idx) => {
    const group = new THREE.Group();
    if (kind === 'ammo') {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.38, 0.44), ammoMat);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.4, 0.46), cashBandMat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 20), cashRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.35;
      group.add(box, band, ring);
    } else if (kind === 'health') {
      const kit = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.36, 0.44), healthWhiteMat);
      const cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.38, 0.1), barrelRedMat);
      const cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.38, 0.32), barrelRedMat);
      group.add(kit, cross1, cross2);
    } else {
      const stack = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.25, 0.34), cashGreenMat);
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.27, 0.36), cashBandMat);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.55, 20), cashRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.35;
      group.add(stack, band, ring);
    }

    let baseY = groundHeightAt(px, pz);
    for (const s of walkableSurfaces) {
      if (px >= s.minX && px <= s.maxX && pz >= s.minZ && pz <= s.maxZ) {
        baseY = Math.max(baseY, s.maxY);
      }
    }

    const pos = new THREE.Vector3(px, baseY + 0.75, pz);
    group.position.copy(pos);
    root.add(group);
    pickups.push({
      id: idx + 1,
      kind,
      mesh: group,
      position: pos,
      amount: amt,
      collected: false,
      respawnTimer: 0,
    });
  });

  const spatialGrid = new SpatialColliderIndex(colliders);

  // 15. Sector Streaming + Interior Light Culling + THREE.LOD Distance Updater
  const updateStreaming = (camera: THREE.Camera, focusPos: THREE.Vector3, streamRadius = 560) => {
    const paddedR = streamRadius + SECTOR_SIZE * 0.72;
    const streamRadiusSq = paddedR * paddedR;
    sectors.forEach((sec) => {
      const dx = sec.cx - focusPos.x;
      const dz = sec.cz - focusPos.z;
      sec.group.visible = dx * dx + dz * dz <= streamRadiusSq;
    });

    // Activate only the single nearest interior LightAnchor within 28m
    let bestIdx = -1;
    let bestDistSq = 28 * 28;
    for (let i = 0; i < lightAnchors.length; i++) {
      const a = lightAnchors[i];
      const dx = a.x - focusPos.x;
      const dy = a.y - focusPos.y;
      const dz = a.z - focusPos.z;
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      const a = lightAnchors[bestIdx];
      pooledInteriorLight.visible = true;
      pooledInteriorLight.position.set(a.x, a.y, a.z);
      pooledInteriorLight.color.setHex(a.color);
      pooledInteriorLight.intensity = a.intensity;
      pooledInteriorLight.distance = a.distance;
    } else {
      pooledInteriorLight.visible = false;
    }

    for (let i = 0; i < lodNodes.length; i++) {
      lodNodes[i].update(camera);
    }
  };

  const updateDoors = (dt: number, playerPos: THREE.Vector3) => {
    const damp = 1 - Math.exp(-9 * dt);
    for (let i = 0; i < doors.length; i++) {
      const door = doors[i];
      const dx = door.triggerX - playerPos.x;
      const dy = door.triggerY - (playerPos.y + 1.0);
      const dz = door.triggerZ - playerPos.z;
      const shouldOpen = dx * dx + dz * dz < 4.5 * 4.5 && Math.abs(dy) < 3.2;
      door.openAmount = THREE.MathUtils.lerp(door.openAmount, shouldOpen ? 1 : 0, damp);
      for (let p = 0; p < door.panels.length; p++) {
        const panel = door.panels[p];
        panel.mesh.position.x = THREE.MathUtils.lerp(panel.closedX, panel.openX, door.openAmount);
        panel.mesh.position.z = THREE.MathUtils.lerp(panel.closedZ, panel.openZ, door.openAmount);
        if (panel.openRotY !== undefined && panel.closedRotY !== undefined) {
          panel.mesh.rotation.y = THREE.MathUtils.lerp(panel.closedRotY, panel.openRotY, door.openAmount);
        }
      }
    }
  };

  const setOuterShadowsEnabled = (enabled: boolean) => {
    for (let i = 0; i < outerShadowObjects.length; i++) {
      outerShadowObjects[i].castShadow = enabled && !isSoftwareGl;
    }
  };

  return {
    root,
    colliders,
    spatialGrid,
    walkableSurfaces,
    dynamicProps,
    pickups,
    buildings,
    doors,
    interactables,
    asphaltMat,
    asphaltUniforms,
    oceanUniforms,
    windowEmissiveMaterials,
    neonMaterials,
    streetLampMaterials,
    radarDish,
    fountainJet,
    interiorLights,
    groundHeightAt,
    getDistrictAt,
    getInteriorAt,
    getSurfaceAt,
    updateStreaming,
    updateDoors,
    setOuterShadowsEnabled,
  };
}
