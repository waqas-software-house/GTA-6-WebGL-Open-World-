import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

export const WORLD_PLAY_MIN_X = -680;
export const WORLD_PLAY_MAX_X = 360;
export const WORLD_PLAY_MIN_Z = -680;
export const WORLD_PLAY_MAX_Z = 620;

export const ROAD_CENTERS_X = [-340, -240, -112, -60, 0, 60];
export const ROAD_CENTERS_Z = [-520, -360, -172, -112, -60, 0, 60, 180, 320, 460];
export const ROAD_HALF_WIDTH = 7.5;

export const CANAL_Z_MIN = 118;
export const CANAL_Z_MAX = 146;
export const BRIDGE_CENTERS_X = [-240, -112, 0, 60];

export const TUNNEL_MIN_Z = -318;
export const TUNNEL_MAX_Z = -175;
export const TUNNEL_HALF_WIDTH = 8.4;

export function isInsideMountainTunnel(x: number, z: number): boolean {
  return Math.abs(x) <= TUNNEL_HALF_WIDTH && z >= TUNNEL_MIN_Z && z <= TUNNEL_MAX_Z;
}

export function isInsideMilitaryBase(x: number, z: number): boolean {
  return x >= -435 && x <= -265 && z >= -435 && z <= -255;
}

export function getInteriorAt(x: number, z: number): string | null {
  if (x >= 68 && x <= 83.5 && z >= -13 && z <= 13) return 'Ocean Crown Hotel Lobby';
  if (x >= -46 && x <= -26 && z >= 9 && z <= 25) return 'Vice Mart & Apparel';
  if (x >= -49 && x <= -11 && z >= 71 && z <= 109) return 'Vice Galleria Shopping Mall';
  if (x >= -176 && x <= -156 && z >= 50 && z <= 72) return 'Airport Hangar 01';
  if (x >= -207 && x <= -184 && z >= 122 && z <= 188) return 'Vice Intl Terminal Concourse';
  if (x >= -364 && x <= -336 && z >= -346 && z <= -324) return 'Fort Horizon Command Bunker';
  if (x >= -44 && x <= -22 && z >= -408 && z <= -386) return 'Pinewood Route Diner';
  return null;
}

function hash2D(ix: number, iz: number): number {
  const n = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbmTerrain(x: number, z: number): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < 5; i++) {
    val += amp * valueNoise2D(x * freq, z * freq);
    freq *= 2.04;
    amp *= 0.48;
  }
  return val;
}

export function mountainRoadCenterX(z: number): number {
  const t = THREE.MathUtils.clamp((-120 - z) / 115, 0, 1);
  return -24 * Math.sin(t * Math.PI * 0.85) - 22 * t * t;
}

export function isOnMountainRoad(x: number, z: number): boolean {
  if (z > -118 || z < -244) return false;
  const rx = mountainRoadCenterX(z);
  if (Math.abs(x - rx) <= 6.2) return true;
  const dx = x - -46;
  const dz = z - -235;
  return dx * dx + dz * dz <= 16 * 16;
}

export function isOnBridgeSpan(x: number, z: number): boolean {
  if (z < 107 || z > 157) return false;
  for (let i = 0; i < BRIDGE_CENTERS_X.length; i++) {
    if (Math.abs(x - BRIDGE_CENTERS_X[i]) <= ROAD_HALF_WIDTH + 1.2) return true;
  }
  return false;
}

export function bridgeDeckHeight(z: number): number {
  const t = THREE.MathUtils.clamp((z - 108) / (156 - 108), 0, 1);
  return Math.sin(t * Math.PI) * 3.85;
}

export function isOnOuterHighway(x: number, z: number): boolean {
  // Tunnel corridor & approaches along x = 0 from z = -540 to -120
  if (Math.abs(x) <= ROAD_HALF_WIDTH + 1.2 && z >= -540 && z <= -120) return true;
  // North valley routes & Fort Horizon approach
  if (z >= -532 && z <= -508 && x >= -480 && x <= 84) return true;
  if (z >= -370 && z <= -350 && x >= -460 && x <= 84) return true;
  if (z >= -182 && z <= -162 && x >= -260 && x <= 84) return true;
  if (x >= -250 && x <= -230 && z >= -460 && z <= 480) return true;
  if (x >= -350 && x <= -330 && z >= -540 && z <= 260) return true;
  if (z >= 310 && z <= 330 && x >= -255 && x <= 84) return true;
  if (z >= 450 && z <= 470 && x >= -255 && x <= 84) return true;
  return false;
}

export function groundHeightAt(x: number, z: number): number {
  if (getInteriorAt(x, z)) return 0.2;

  // Tunnel interior and portal highway approaches are completely flat road grade
  if (Math.abs(x) <= 10.5 && z >= -368 && z <= -120) {
    return 0;
  }

  // Ocean pier
  if (x >= 91 && x <= 138 && z >= -20 && z <= -12) return 0.55;

  // Suspension bridges
  if (isOnBridgeSpan(x, z)) {
    return bridgeDeckHeight(z);
  }

  // Canal water channel (extended west to x = -270)
  if (x >= -270 && x <= 120 && z >= CANAL_Z_MIN && z <= CANAL_Z_MAX) {
    const edgeDist = Math.min(z - CANAL_Z_MIN, CANAL_Z_MAX - z);
    const bankT = THREE.MathUtils.clamp(edgeDist / 4.5, 0, 1);
    return THREE.MathUtils.lerp(0.0, -2.4, bankT);
  }

  // Beach and ocean slope along full extended east coast
  if (x > 84) {
    if (x < 91) return 0.35;
    if (x < 130) {
      const t = (x - 91) / (130 - 91);
      return THREE.MathUtils.lerp(0.28, -0.58, t);
    }
    return -0.65;
  }

  // Bayfront Park lawn
  if (x >= -52.5 && x <= -7.5 && z >= -52.5 && z <= -7.5) {
    return 0.14;
  }

  // Vice Intl Airport tarmac
  if (x >= -225 && x <= -122 && z >= 32 && z <= 225) {
    return 0.02;
  }

  // Fort Horizon Military Base flat compound
  if (x >= -445 && x <= -255 && z >= -445 && z <= -250) {
    return 0.12;
  }

  // Flat urban / industrial metro grid & outer suburbs (z: -185..495, x: -260..84)
  if (z >= -185 && z <= 495 && x >= -260 && x <= 84) {
    for (let i = 0; i < ROAD_CENTERS_X.length; i++) {
      if (Math.abs(x - ROAD_CENTERS_X[i]) <= ROAD_HALF_WIDTH) return 0;
    }
    for (let i = 0; i < ROAD_CENTERS_Z.length; i++) {
      if (Math.abs(z - ROAD_CENTERS_Z[i]) <= ROAD_HALF_WIDTH) return 0;
    }
    return 0.16;
  }

  // Outer highway corridors stay level at grade
  if (isOnOuterHighway(x, z)) {
    return 0.04;
  }

  // Northern Emerald Ridge Mountains (peaks between z = -315 and z = -180)
  if (z < -180 && z > -355 && x >= -245 && x <= 84) {
    const ridgeCenter = -248;
    const ridgeSpan = 68;
    const distFromRidge = Math.abs(z - ridgeCenter);
    const ridgeProfile = Math.max(0, 1 - distFromRidge / ridgeSpan);
    if (ridgeProfile > 0.001) {
      const shaped = ridgeProfile * ridgeProfile * (3 - 2 * ridgeProfile);
      const noise = fbmTerrain((x + 300) * 0.012, (z + 300) * 0.012);
      const rawMountainY = shaped * (26 + noise * 34);

      // Preserve scenic winding overlook road up Emerald Ridge
      if (z <= -118 && z >= -252 && x > -120 && x < -14) {
        const roadDist = Math.abs(x - mountainRoadCenterX(z));
        const padDist = Math.hypot(x - -46, z - -235);
        const effectiveDist = Math.min(roadDist, Math.max(0, padDist - 10));
        const smoothProgress = THREE.MathUtils.clamp((-120 - z) / 115, 0, 1);
        const roadTargetY = smoothProgress * smoothProgress * (3 - 2 * smoothProgress) * 21.5;
        if (effectiveDist < 18) {
          const blend = THREE.MathUtils.smoothstep(effectiveDist, 5.5, 18.0);
          return THREE.MathUtils.lerp(roadTargetY, rawMountainY, blend);
        }
      }
      return rawMountainY;
    }
  }

  // Rolling countryside, Pinewood Valley (z < -350), and Far West Hills (x < -445)
  const countryNoise = fbmTerrain((x + 800) * 0.006, (z + 800) * 0.006);
  const farWestRise = Math.max(0, (-455 - x) / 180);
  const farNorthRise = Math.max(0, (-540 - z) / 180);
  const farSouthRise = Math.max(0, (z - 505) / 160);
  const edgeRise = Math.pow(Math.max(farWestRise, farNorthRise, farSouthRise), 1.35) * 32;

  // Flat pads for countryside diner and farm pockets
  if (Math.abs(x + 33) < 28 && Math.abs(z + 397) < 26) return 0.14;
  if (z < -350 && x >= -240 && x <= 84) {
    return Math.max(0.15, (countryNoise - 0.35) * 8.5 + edgeRise);
  }
  if (x < -260 || z > 495) {
    return Math.max(0.16, (countryNoise - 0.32) * 10 + edgeRise);
  }

  return 0.16;
}

export function getSurfaceAt(
  x: number,
  z: number,
): 'asphalt' | 'sand' | 'marble' | 'grass' | 'rock' {
  if (getInteriorAt(x, z)) return 'marble';
  if (x > 91 && !(z >= -20 && z <= -12)) return 'sand';
  if (x >= -52.5 && x <= -7.5 && z >= -52.5 && z <= -7.5) return 'grass';
  if (isInsideMountainTunnel(x, z) || isOnMountainRoad(x, z) || isOnBridgeSpan(x, z) || isOnOuterHighway(x, z)) {
    return 'asphalt';
  }
  if (isInsideMilitaryBase(x, z)) return 'asphalt';
  if (z < -325 || x < -265 || z > 495) {
    const h = groundHeightAt(x, z);
    return h > 14 ? 'rock' : 'grass';
  }
  if (z < -180 && z >= -325 && !isInsideMountainTunnel(x, z)) {
    const h = groundHeightAt(x, z);
    return h > 12 ? 'rock' : 'grass';
  }
  return 'asphalt';
}

export function getDistrictAt(x: number, z: number): string {
  if (isInsideMountainTunnel(x, z)) return 'Emerald Mountain Tunnel';
  if (isInsideMilitaryBase(x, z)) return 'Fort Horizon Military Base';
  if (z < -335 && x > -250) {
    return x < -100 ? 'Pinewood Valley Countryside' : 'North Pinewood Farms';
  }
  if (x < -265 && z > -245) return 'West Valley Farmlands';
  if (z < -180 && z >= -335 && x > -250) {
    return isOnMountainRoad(x, z) ? 'Emerald Overlook Road' : 'Emerald Ridge Mountains';
  }
  if (x < -120 && x >= -240 && z >= 30 && z <= 235) return 'Vice Intl Airport';
  if (isOnBridgeSpan(x, z)) return 'Vice Bay Suspension Bridge';
  if (z >= 260 && z <= 450 && x >= -245 && x <= 75) return 'Vice Seaport & Industrial Docks';
  if (z > 450) return 'South Bay Estates';
  if (z >= 148 && z < 260) return 'Starfish Estates';
  if (x <= -175) return 'Westgate Metro';
  if (x <= -102) return 'Vice Expressway';
  if (x > 91) return 'Vice Beach';
  if (x > 66) return 'Ocean Drive';
  if (x >= -54 && x <= -7 && z >= -54 && z <= -7) return 'Bayfront Park';
  if (x >= 6 && x <= 55 && z >= 66 && z <= 115) return 'Vice Medical Center';
  if (x >= -55 && x <= -6 && z >= 66 && z <= 115) return 'Vice Galleria Plaza';
  if (Math.abs(x) < 35 && Math.abs(z) < 35) return 'Downtown Vice';
  if (z < -35) return 'Coral District';
  return 'Midtown Keys';
}

export interface OceanUniforms {
  uTime: { value: number };
  uSkyHorizon: { value: THREE.Color };
  uSunDir: { value: THREE.Vector3 };
  uSunColor: { value: THREE.Color };
}

export function buildContinuousTerrainAndOcean(
  root: THREE.Group,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): { oceanUniforms: OceanUniforms; asphaltMat: THREE.MeshStandardMaterial } {
  // 1. Massive 2,400m x 2,400m Continuous Terrain with Tri-Planar Biome Blending
  const terrainW = 2400;
  const terrainD = 2400;
  const segX = isSoftwareGl ? 108 : 200;
  const segZ = isSoftwareGl ? 108 : 200;
  const tGeo = new THREE.PlaneGeometry(terrainW, terrainD, segX, segZ);
  tGeo.rotateX(-Math.PI / 2);

  const posAttr = tGeo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(posAttr.count * 3);
  const offsetX = -150;
  const offsetZ = -40;

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i) + offsetX;
    const wz = posAttr.getZ(i) + offsetZ;

    const inMetroFlat =
      wx >= -262 &&
      wx <= 88 &&
      ((wz >= -184 && wz <= 116) || (wz >= 148 && wz <= 496));

    let wy = groundHeightAt(wx, wz);
    if (inMetroFlat && !(wx >= -225 && wx <= -122 && wz >= 32 && wz <= 225)) {
      wy = Math.min(wy, -0.05);
    }
    if (isInsideMilitaryBase(wx, wz)) {
      wy = Math.min(wy, -0.04);
    }
    // Keep terrain cleanly below the sculpted highway tunnel mouth & interior corridor
    if (Math.abs(wx) <= 13 && wz >= -332 && wz <= -166) {
      wy = -0.22;
    }
    if (isOnBridgeSpan(wx, wz)) {
      wy = -2.4;
    }
    posAttr.setY(i, wy);

    const isSand = wx > 87 || wy < 0.12 ? 1.0 : 0.0;
    const isRoad = isOnMountainRoad(wx, wz) || isOnOuterHighway(wx, wz) ? 1.0 : 0.0;
    colors[i * 3] = isRoad;
    colors[i * 3 + 1] = isSand;
    colors[i * 3 + 2] = THREE.MathUtils.clamp((wy - 12) / 28, 0, 1);
  }

  tGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  tGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: textures.grassMap,
    normalMap: textures.rockNormal,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughness: 0.9,
    metalness: 0.03,
  });

  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uGrassMap = { value: textures.grassMap };
    shader.uniforms.uSandMap = { value: textures.sandMap };
    shader.uniforms.uRockMap = { value: textures.rockMap };
    shader.uniforms.uAsphaltMap = { value: textures.asphaltMap };

    shader.vertexShader =
      `varying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNorm;\n` +
      shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader =
      `uniform sampler2D uGrassMap;
       uniform sampler2D uSandMap;
       uniform sampler2D uRockMap;
       uniform sampler2D uAsphaltMap;
       varying vec3 vTerrainWorldPos;
       varying vec3 vTerrainWorldNorm;\n` +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
         vec3 nAbs = abs(normalize(vTerrainWorldNorm));
         float slopeSteep = 1.0 - smoothstep(0.68, 0.88, clamp(vTerrainWorldNorm.y, 0.0, 1.0));
         float elevRock = smoothstep(0.25, 0.72, vColor.b);
         float rockMask = clamp(max(slopeSteep, elevRock), 0.0, 1.0);

         vec2 grassUv = vTerrainWorldPos.xz * 0.055;
         vec2 sandUv = vTerrainWorldPos.xz * 0.048;
         vec2 rockUvX = vTerrainWorldPos.zy * 0.04;
         vec2 rockUvZ = vTerrainWorldPos.xy * 0.04;
         vec2 rockUvY = vTerrainWorldPos.xz * 0.038;

         vec3 grassTex = texture2D(uGrassMap, grassUv).rgb;
         vec3 sandTex = texture2D(uSandMap, sandUv).rgb;
         vec3 rockTex = (
           texture2D(uRockMap, rockUvX).rgb * nAbs.x +
           texture2D(uRockMap, rockUvY).rgb * nAbs.y +
           texture2D(uRockMap, rockUvZ).rgb * nAbs.z
         ) / max(0.001, nAbs.x + nAbs.y + nAbs.z);

         float alpineSnow = smoothstep(34.0, 52.0, vTerrainWorldPos.y) * smoothstep(0.55, 0.85, vTerrainWorldNorm.y);
         rockTex = mix(rockTex, vec3(0.78, 0.80, 0.84), alpineSnow * 0.55);

         vec3 biomeCol = mix(grassTex * 0.92, rockTex * 0.95, rockMask);
         biomeCol = mix(biomeCol, sandTex, vColor.g);
         vec3 roadCol = texture2D(uAsphaltMap, vTerrainWorldPos.xz * 0.08).rgb;
         biomeCol = mix(biomeCol, roadCol, vColor.r);

         diffuseColor.rgb = biomeCol;
        `,
      );
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '');
  };

  const terrainMesh = new THREE.Mesh(tGeo, terrainMat);
  terrainMesh.position.set(offsetX, 0, offsetZ);
  terrainMesh.receiveShadow = !isSoftwareGl;
  terrainMesh.castShadow = false;
  root.add(terrainMesh);

  // 2. Expanded Metro Asphalt Ground Beds, Military Tarmac & Highways
  const asphaltMat = new THREE.MeshStandardMaterial({
    map: textures.asphaltMap,
    normalMap: textures.asphaltNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    roughnessMap: textures.asphaltRoughness,
    roughness: 0.84,
    metalness: 0.08,
  });

  // North Metro + Midtown + Westgate
  const northMetroAsphalt = new THREE.Mesh(new THREE.PlaneGeometry(355, 304), asphaltMat);
  northMetroAsphalt.rotation.x = -Math.PI / 2;
  northMetroAsphalt.position.set(-90, 0, -34);
  northMetroAsphalt.receiveShadow = !isSoftwareGl;
  root.add(northMetroAsphalt);

  // South Metro + Seaport + South Estates
  const southMetroAsphalt = new THREE.Mesh(new THREE.PlaneGeometry(355, 355), asphaltMat);
  southMetroAsphalt.rotation.x = -Math.PI / 2;
  southMetroAsphalt.position.set(-90, 0, 323);
  southMetroAsphalt.receiveShadow = !isSoftwareGl;
  root.add(southMetroAsphalt);

  // Airport Apron
  const airportApron = new THREE.Mesh(new THREE.PlaneGeometry(106, 195), asphaltMat);
  airportApron.rotation.x = -Math.PI / 2;
  airportApron.position.set(-173, 0.015, 128);
  airportApron.receiveShadow = !isSoftwareGl;
  root.add(airportApron);

  // Fort Horizon Military Base Compound Pad
  const militaryApron = new THREE.Mesh(new THREE.PlaneGeometry(188, 194), asphaltMat);
  militaryApron.rotation.x = -Math.PI / 2;
  militaryApron.position.set(-350, 0.06, -346);
  militaryApron.receiveShadow = !isSoftwareGl;
  root.add(militaryApron);

  // Outer Highway Asphalt Ribbons
  const addHighwayStrip = (cx: number, cz: number, w: number, d: number, y = 0.045) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), asphaltMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(cx, y, cz);
    m.receiveShadow = !isSoftwareGl;
    root.add(m);
  };
  addHighwayStrip(0, -330, 16.5, 425); // North Tunnel Expressway
  addHighwayStrip(-190, -360, 540, 15.5); // North Valley & Fort Horizon Hwy
  addHighwayStrip(-198, -520, 560, 15.5); // Rural Countryside Loop
  addHighwayStrip(-340, -150, 15.5, 800); // West Military/Countryside Highway
  addHighwayStrip(-240, 10, 15.5, 950); // West Metro Interstate

  // Winding Mountain Overlook Road Ribbon Geometry
  const roadVerts: number[] = [];
  const roadUvs: number[] = [];
  const roadIdx: number[] = [];
  const steps = 56;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const z = THREE.MathUtils.lerp(-118, -238, t);
    const cx = mountainRoadCenterX(z);
    const y = groundHeightAt(cx, z) + 0.04;
    roadVerts.push(cx - 5.4, y, z, cx + 5.4, y, z);
    roadUvs.push(0, t * 14, 1, t * 14);
    if (i < steps) {
      const a = i * 2;
      const b = i * 2 + 1;
      const c = (i + 1) * 2;
      const d = (i + 1) * 2 + 1;
      roadIdx.push(a, c, b, b, c, d);
    }
  }
  const mRoadGeo = new THREE.BufferGeometry();
  mRoadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadVerts, 3));
  mRoadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
  mRoadGeo.setIndex(roadIdx);
  mRoadGeo.computeVertexNormals();
  const mRoadMesh = new THREE.Mesh(mRoadGeo, asphaltMat);
  mRoadMesh.receiveShadow = !isSoftwareGl;
  root.add(mRoadMesh);

  // 3. Photorealistic Animated Ocean & Extended Canal Water
  const oceanUniforms: OceanUniforms = {
    uTime: { value: 0 },
    uSkyHorizon: { value: new THREE.Color(0x9bd3f2) },
    uSunDir: { value: new THREE.Vector3(0.6, 0.35, -0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffe0b0) },
  };
  const oceanMat = new THREE.MeshPhysicalMaterial({
    color: 0x07526c,
    roughness: 0.07,
    metalness: 0.14,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.92,
  });

  oceanMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanUniforms.uTime;
    shader.uniforms.uSkyHorizon = oceanUniforms.uSkyHorizon;
    shader.uniforms.uSunDir = oceanUniforms.uSunDir;
    shader.uniforms.uSunColor = oceanUniforms.uSunColor;

    shader.vertexShader =
      `uniform float uTime;\nvarying vec3 vWaterWorldPos;\n` +
      shader.vertexShader
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 wTmp = modelMatrix * vec4(transformed, 1.0);
           float w1 = sin(wTmp.x * 0.13 + uTime * 1.95) * 0.22;
           float w2 = cos(wTmp.z * 0.11 + uTime * 1.4) * 0.16;
           float w3 = sin((wTmp.x + wTmp.z) * 0.22 - uTime * 2.4) * 0.08;
           transformed.z += w1 + w2 + w3;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
           vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );

    shader.fragmentShader =
      `uniform float uTime;
       uniform vec3 uSkyHorizon;
       uniform vec3 uSunDir;
       uniform vec3 uSunColor;
       varying vec3 vWaterWorldPos;\n` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
         float wx = vWaterWorldPos.x;
         float wz = vWaterWorldPos.z;
         float rX = cos(wx * 0.52 + uTime * 2.4) * 0.14 + sin(wz * 0.85 - uTime * 1.9) * 0.09;
         float rZ = sin(wz * 0.58 + uTime * 2.1) * 0.14 + cos(wx * 0.92 + uTime * 1.6) * 0.09;
         vec3 waveN = normalize(vec3(rX, 1.0, rZ));
         vec3 viewDirW = normalize(cameraPosition - vWaterWorldPos);
         float fresnel = pow(1.0 - clamp(dot(viewDirW, waveN), 0.0, 1.0), 4.2);

         float shallow = 1.0 - smoothstep(106.0, 175.0, wx);
         vec3 deepCol = vec3(0.015, 0.14, 0.25);
         vec3 shallowCol = vec3(0.05, 0.42, 0.48);
         vec3 waterBody = mix(deepCol, shallowCol, shallow * 0.78);

         vec3 halfVec = normalize(normalize(uSunDir) + viewDirW);
         float specGlint = pow(max(dot(waveN, halfVec), 0.0), 160.0) * 1.65;

         float shoreDist = abs(wx - 113.0);
         float surfWave = sin(shoreDist * 0.7 - uTime * 2.6 + sin(wz * 0.14) * 1.5);
         float foamMask = (1.0 - smoothstep(1.5, 11.5, shoreDist)) * smoothstep(0.25, 0.85, surfWave);

         vec3 reflWater = mix(waterBody, uSkyHorizon * 0.92, clamp(fresnel * 0.85 + 0.08, 0.0, 0.92));
         reflWater += uSunColor * specGlint;
         reflWater = mix(reflWater, vec3(0.92, 0.96, 1.0), clamp(foamMask * 0.68, 0.0, 0.75));
         diffuseColor.rgb = reflWater;
        `,
      );
  };

  const oceanMesh = new THREE.Mesh(new THREE.PlaneGeometry(1400, 2400, 72, 84), oceanMat);
  oceanMesh.rotation.x = -Math.PI / 2;
  oceanMesh.position.set(810, -0.22, -40);
  root.add(oceanMesh);

  const canalWater = new THREE.Mesh(new THREE.PlaneGeometry(400, 29, 36, 8), oceanMat);
  canalWater.rotation.x = -Math.PI / 2;
  canalWater.position.set(-70, -0.24, 132);
  root.add(canalWater);

  return { oceanUniforms, asphaltMat };
}
