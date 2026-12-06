import * as THREE from 'three';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  asphaltNormal: THREE.CanvasTexture;
  asphaltRoughness: THREE.CanvasTexture;
  sidewalkMap: THREE.CanvasTexture;
  sidewalkNormal: THREE.CanvasTexture;
  marbleMap: THREE.CanvasTexture;
  grassMap: THREE.CanvasTexture;
  grassNormal: THREE.CanvasTexture;
  sandMap: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  rockMap: THREE.CanvasTexture;
  rockNormal: THREE.CanvasTexture;
  runwayMap: THREE.CanvasTexture;
  buildingWindowMap: THREE.CanvasTexture;
  buildingWindowNormal: THREE.CanvasTexture;
  buildingWindowEmissive: THREE.CanvasTexture;
  buildingStoneMap: THREE.CanvasTexture;
  buildingStoneNormal: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  foliageMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  brushedMetalNormal: THREE.CanvasTexture;
  skinNormal: THREE.CanvasTexture;
  fabricNormal: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  crateMap: THREE.CanvasTexture;
  dispose: () => void;
}

function createCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function makeTex(
  canvas: HTMLCanvasElement,
  anisotropy: number,
  srgb: boolean,
  rx = 1,
  ry = 1,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

// Fast packed ABGR pixel helper (little-endian Uint32Array over ImageData)
function packRgba(r: number, g: number, b: number, a = 255): number {
  return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
}

/**
 * Generates an equirectangular sky & ground bounce reflection texture
 * so PMREMGenerator gives realistic golden-hour, noon, or starlit reflections
 * on vehicle clearcoats, glass facades, chrome, helicopter titanium, and water.
 */
export function createEquirectSkyReflectionTexture(
  topColor: THREE.Color,
  horizonColor: THREE.Color,
  sunColor: THREE.Color,
  sunElevationNorm: number,
  groundTint: THREE.Color,
): THREE.CanvasTexture {
  const [canvas, ctx] = createCanvas(256, 128);
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  const topCss = `#${topColor.getHexString()}`;
  const horCss = `#${horizonColor.getHexString()}`;
  const gndCss = `#${groundTint.getHexString()}`;

  grad.addColorStop(0.0, topCss);
  grad.addColorStop(0.45, horCss);
  grad.addColorStop(0.51, horCss);
  grad.addColorStop(0.62, gndCss);
  grad.addColorStop(1.0, gndCss);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 128);

  const sunY = THREE.MathUtils.clamp(64 - sunElevationNorm * 48, 8, 66);
  const sunGrad = ctx.createRadialGradient(170, sunY, 2, 170, sunY, 48);
  sunGrad.addColorStop(0, `rgba(${Math.round(sunColor.r * 255)}, ${Math.round(sunColor.g * 255)}, ${Math.round(sunColor.b * 255)}, 0.95)`);
  sunGrad.addColorStop(0.35, `rgba(${Math.round(sunColor.r * 255)}, ${Math.round(sunColor.g * 255)}, ${Math.round(sunColor.b * 255)}, 0.38)`);
  sunGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, 256, 80);

  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let i = 0; i < 14; i++) {
    const cx = ((i * 41) % 240) + 8;
    const cy = 14 + ((i * 17) % 36);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 23, 5, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  let rngState = 0x9e3779b9;
  const randInt = (max: number) => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState % max;
  };
  const randFloat = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  // 1. Photorealistic Urban Asphalt (512x512 Albedo + 256x256 Normal & Roughness via direct pixel buffer)
  const [asphaltCanvas, aCtx] = createCanvas(512, 512);
  {
    const img = aCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    const base = packRgba(29, 32, 38);
    u32.fill(base);
    for (let i = 0; i < u32.length; i++) {
      if ((randInt(4)) === 0) {
        const v = 18 + randInt(36);
        u32[i] = packRgba(v, v + 1, v + 4);
      }
    }
    aCtx.putImageData(img, 0, 0);
  }
  aCtx.fillStyle = 'rgba(10,12,16,0.22)';
  aCtx.fillRect(88, 0, 77, 512);
  aCtx.fillRect(344, 0, 77, 512);
  for (let p = 0; p < 6; p++) {
    aCtx.fillStyle = 'rgba(28,31,38,0.35)';
    aCtx.fillRect(randFloat() * 380, randFloat() * 410, 45 + randFloat() * 70, 40 + randFloat() * 80);
  }
  aCtx.strokeStyle = 'rgba(7,8,10,0.48)';
  aCtx.lineWidth = 1.4;
  for (let c = 0; c < 18; c++) {
    aCtx.beginPath();
    let cx = randFloat() * 512;
    let cy = randFloat() * 512;
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (randFloat() - 0.5) * 36;
      cy += randFloat() * 36;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }
  const asphaltMap = makeTex(asphaltCanvas, maxAnisotropy, true, 76, 76);

  const [normCanvas, nCtx] = createCanvas(256, 256);
  {
    const img = nCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const nx = 110 + randInt(36);
      const ny = 110 + randInt(36);
      u32[i] = packRgba(nx, ny, 255);
    }
    nCtx.putImageData(img, 0, 0);
  }
  const asphaltNormal = makeTex(normCanvas, maxAnisotropy, false, 76, 76);

  const [roughCanvas, rCtx] = createCanvas(256, 256);
  {
    const img = rCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const g = 148 + randInt(92);
      u32[i] = packRgba(g, g, g);
    }
    rCtx.putImageData(img, 0, 0);
  }
  for (let p = 0; p < 14; p++) {
    const px = randFloat() * 256;
    const py = randFloat() * 256;
    const rad = 16 + randFloat() * 32;
    const grd = rCtx.createRadialGradient(px, py, 2, px, py, rad);
    grd.addColorStop(0, 'rgba(28,28,28,0.72)');
    grd.addColorStop(1, 'rgba(200,200,200,0)');
    rCtx.fillStyle = grd;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }
  const asphaltRoughness = makeTex(roughCanvas, maxAnisotropy, false, 76, 76);

  // 2. Sidewalk Travertine Pavers + Tactile Grout Normal
  const [sideCanvas, sCtx] = createCanvas(256, 256);
  const [sideNCanvas, snCtx] = createCanvas(256, 256);
  {
    const img = sCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 186 + randInt(28);
      u32[i] = packRgba(v, v - 5, v - 13);
    }
    sCtx.putImageData(img, 0, 0);
  }
  snCtx.fillStyle = 'rgb(128,128,255)';
  snCtx.fillRect(0, 0, 256, 256);
  sCtx.strokeStyle = 'rgba(52, 45, 38, 0.34)';
  sCtx.lineWidth = 2;
  snCtx.strokeStyle = 'rgb(92, 92, 224)';
  snCtx.lineWidth = 2;
  for (let p = 0; p <= 256; p += 64) {
    sCtx.strokeRect(p, 0, 64, 256);
    sCtx.strokeRect(0, p, 256, 64);
    snCtx.strokeRect(p, 0, 64, 256);
    snCtx.strokeRect(0, p, 256, 64);
  }
  const sidewalkMap = makeTex(sideCanvas, maxAnisotropy, true, 7, 7);
  const sidewalkNormal = makeTex(sideNCanvas, maxAnisotropy, false, 7, 7);

  // 3. Luxury Interior Calacatta Vein Marble
  const [marbCanvas, mCtx] = createCanvas(512, 512);
  mCtx.fillStyle = '#ede8e0';
  mCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 36; i++) {
    mCtx.strokeStyle = i % 3 === 0 ? 'rgba(176, 146, 108, 0.35)' : 'rgba(128, 122, 118, 0.22)';
    mCtx.lineWidth = 1.2 + randFloat() * 1.8;
    mCtx.beginPath();
    let mx = randFloat() * 512;
    let my = randFloat() * 512;
    mCtx.moveTo(mx, my);
    for (let s = 0; s < 6; s++) {
      mx += (randFloat() - 0.5) * 120;
      my += (randFloat() - 0.5) * 120;
      mCtx.lineTo(mx, my);
    }
    mCtx.stroke();
  }
  mCtx.strokeStyle = 'rgba(95, 86, 78, 0.25)';
  mCtx.lineWidth = 1.5;
  for (let p = 0; p <= 512; p += 128) {
    mCtx.strokeRect(p, 0, 128, 512);
    mCtx.strokeRect(0, p, 512, 128);
  }
  const marbleMap = makeTex(marbCanvas, maxAnisotropy, true, 5, 5);

  // 4. Lush Natural Turf Grass + Normal (512x512 / 256x256 via ImageData)
  const [grassCanvas, gCtx] = createCanvas(512, 512);
  {
    const img = gCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const g = 68 + randInt(64);
      u32[i] = packRgba((g * 45) / 100, g, (g * 36) / 100);
    }
    gCtx.putImageData(img, 0, 0);
  }
  const [grassNCanvas, gnCtx] = createCanvas(256, 256);
  {
    const img = gnCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const nx = 108 + randInt(40);
      const ny = 108 + randInt(40);
      u32[i] = packRgba(nx, ny, 255);
    }
    gnCtx.putImageData(img, 0, 0);
  }
  const grassMap = makeTex(grassCanvas, maxAnisotropy, true, 14, 14);
  const grassNormal = makeTex(grassNCanvas, maxAnisotropy, false, 14, 14);

  // 5. Rippled Coastal Sand + Wind Dune Normal
  const [sandCanvas, sandCtx] = createCanvas(512, 512);
  {
    const img = sandCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 204 + randInt(38);
      u32[i] = packRgba(v, v - 18, v - 48);
    }
    sandCtx.putImageData(img, 0, 0);
  }
  const [sandNCanvas, sndCtx] = createCanvas(256, 256);
  {
    const img = sndCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let y = 0; y < 256; y++) {
      const wave = Math.round(128 + Math.sin(y * 0.32) * 18);
      const col = packRgba(wave, 128, 255);
      const rowOff = y * 256;
      u32.fill(col, rowOff, rowOff + 256);
    }
    sndCtx.putImageData(img, 0, 0);
  }
  const sandMap = makeTex(sandCanvas, maxAnisotropy, true, 24, 60);
  const sandNormal = makeTex(sandNCanvas, maxAnisotropy, false, 24, 60);

  // 6. Stratified Granite & Cliff Rock
  const [rockCanvas, rkCtx] = createCanvas(512, 512);
  {
    const img = rkCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let y = 0; y < 512; y++) {
      const strata = 64 + Math.sin(y * 0.09) * 20 + Math.cos(y * 0.28) * 10;
      const rowOff = y * 512;
      for (let x = 0; x < 512; x++) {
        const grit = strata + randInt(28) - 8;
        const t = grit < 32 ? 32 : grit > 150 ? 150 : grit | 0;
        u32[rowOff + x] = packRgba(t + 6, t + 2, t - 4);
      }
    }
    rkCtx.putImageData(img, 0, 0);
  }
  const [rockNCanvas, rknCtx] = createCanvas(256, 256);
  {
    const img = rknCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const nx = 96 + randInt(64);
      const ny = 96 + randInt(64);
      u32[i] = packRgba(nx, ny, 255);
    }
    rknCtx.putImageData(img, 0, 0);
  }
  const rockMap = makeTex(rockCanvas, maxAnisotropy, true, 16, 16);
  const rockNormal = makeTex(rockNCanvas, maxAnisotropy, false, 16, 16);

  // 7. Airport Runway Tarmac + Markings
  const [runCanvas, runCtx] = createCanvas(512, 512);
  {
    const img = runCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 22 + randInt(22);
      u32[i] = packRgba(v, v, v + 4);
    }
    runCtx.putImageData(img, 0, 0);
  }
  runCtx.fillStyle = '#e4e4e7';
  runCtx.fillRect(19, 0, 11, 512);
  runCtx.fillRect(482, 0, 11, 512);
  for (let y = 16; y < 512; y += 86) {
    runCtx.fillRect(246, y, 20, 48);
  }
  runCtx.fillStyle = 'rgba(8,8,10,0.42)';
  runCtx.fillRect(175, 0, 28, 512);
  runCtx.fillRect(309, 0, 28, 512);
  const runwayMap = makeTex(runCanvas, maxAnisotropy, true, 1, 8);

  // 8. Architectural Curtain-Wall Facade (512x512)
  const [winCanvas, wCtx] = createCanvas(512, 512);
  const [winNCanvas, wnCtx] = createCanvas(256, 256);
  const [emCanvas, eCtx] = createCanvas(512, 512);
  wCtx.fillStyle = '#9aa3b2';
  wCtx.fillRect(0, 0, 512, 512);
  wnCtx.fillStyle = 'rgb(128,128,255)';
  wnCtx.fillRect(0, 0, 256, 256);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 512, 512);

  const cols = 10;
  const rows = 14;
  const cellW = 512 / cols;
  const cellH = 512 / rows;

  for (let r = 0; r < rows; r++) {
    wCtx.fillStyle = '#475569';
    wCtx.fillRect(0, r * cellH, 512, 5);
    wnCtx.fillStyle = 'rgb(128, 178, 245)';
    wnCtx.fillRect(0, r * (256 / rows), 256, 3);

    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 3.5;
      const y = r * cellH + 6;
      const ww = cellW - 7;
      const wh = cellH - 8.5;

      const litSeed = Math.sin(r * 19.7 + c * 37.3) * 0.5 + 0.5;
      if (litSeed > 0.34) {
        const warm = litSeed > 0.64;
        const grad = wCtx.createLinearGradient(x, y, x, y + wh);
        grad.addColorStop(0, warm ? '#52657c' : '#2e455e');
        grad.addColorStop(0.55, '#1d2b3b');
        grad.addColorStop(1, '#101824');
        wCtx.fillStyle = grad;
        wCtx.fillRect(x, y, ww, wh);

        eCtx.fillStyle = warm ? '#ffd18b' : '#8ddbff';
        eCtx.fillRect(x + 2, y + 1.5, ww - 4, wh * 0.52);
        eCtx.fillStyle = 'rgba(0,0,0,0.38)';
        for (let b = y + 4; b < y + wh * 0.5; b += 3.5) {
          eCtx.fillRect(x + 2, b, ww - 4, 1);
        }
      } else {
        const darkGrad = wCtx.createLinearGradient(x, y, x + ww, y + wh);
        darkGrad.addColorStop(0, '#1e2c40');
        darkGrad.addColorStop(1, '#101826');
        wCtx.fillStyle = darkGrad;
        wCtx.fillRect(x, y, ww, wh);
      }

      wCtx.strokeStyle = 'rgba(226,232,240,0.32)';
      wCtx.lineWidth = 1;
      wCtx.strokeRect(x, y, ww, wh);

      wnCtx.strokeStyle = 'rgb(164,164,230)';
      wnCtx.lineWidth = 1;
      wnCtx.strokeRect(x * 0.5, y * 0.5, ww * 0.5, wh * 0.5);
    }
  }

  const buildingWindowMap = makeTex(winCanvas, maxAnisotropy, true, 1, 1);
  const buildingWindowNormal = makeTex(winNCanvas, maxAnisotropy, false, 1, 1);
  const buildingWindowEmissive = makeTex(emCanvas, maxAnisotropy, true, 1, 1);

  // 9. Limestone & Travertine Cladding
  const [stoneCanvas, stCtx] = createCanvas(256, 256);
  const [stoneNCanvas, stnCtx] = createCanvas(256, 256);
  {
    const img = stCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 198 + randInt(32);
      u32[i] = packRgba(v, v - 6, v - 14);
    }
    stCtx.putImageData(img, 0, 0);
  }
  stnCtx.fillStyle = 'rgb(128,128,255)';
  stnCtx.fillRect(0, 0, 256, 256);
  stCtx.strokeStyle = 'rgba(82, 74, 65, 0.25)';
  stCtx.lineWidth = 1.5;
  stnCtx.strokeStyle = 'rgb(100, 100, 230)';
  stnCtx.lineWidth = 1.5;
  for (let y = 0; y < 256; y += 32) {
    stCtx.beginPath();
    stCtx.moveTo(0, y);
    stCtx.lineTo(256, y);
    stCtx.stroke();
    stnCtx.beginPath();
    stnCtx.moveTo(0, y);
    stnCtx.lineTo(256, y);
    stnCtx.stroke();
    const off = (y / 32) % 2 === 0 ? 0 : 32;
    for (let x = off; x < 256; x += 64) {
      stCtx.strokeRect(x, y, 64, 32);
      stnCtx.strokeRect(x, y, 64, 32);
    }
  }
  const buildingStoneMap = makeTex(stoneCanvas, maxAnisotropy, true, 3, 3);
  const buildingStoneNormal = makeTex(stoneNCanvas, maxAnisotropy, false, 3, 3);

  // 10. Furrowed Tree Bark Albedo + Normal
  const [barkCanvas, bCtx] = createCanvas(256, 256);
  const [barkNCanvas, bnCtx] = createCanvas(256, 256);
  bCtx.fillStyle = '#5a4433';
  bCtx.fillRect(0, 0, 256, 256);
  bnCtx.fillStyle = 'rgb(128,128,255)';
  bnCtx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const bx = randFloat() * 256;
    const by = randFloat() * 256;
    const bh = 12 + randFloat() * 34;
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(38,26,18,0.58)' : 'rgba(118,92,68,0.38)';
    bCtx.fillRect(bx, by, 2, bh);
    bnCtx.fillStyle = i % 2 === 0 ? 'rgb(90,128,238)' : 'rgb(164,128,238)';
    bnCtx.fillRect(bx, by, 2, bh);
  }
  const barkMap = makeTex(barkCanvas, maxAnisotropy, true, 2, 4);
  const barkNormal = makeTex(barkNCanvas, maxAnisotropy, false, 2, 4);

  // 11. Alpha-Tested Foliage Leaf Cluster Texture
  const [folCanvas, fCtx] = createCanvas(256, 256);
  fCtx.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const ang = randFloat() * Math.PI * 2;
    const r = randFloat() * 96;
    const lx = 128 + Math.cos(ang) * r;
    const ly = 128 + Math.sin(ang) * r;
    const g = 88 + randInt(82);
    fCtx.fillStyle = `rgb(${Math.floor(g * 0.44)},${g},${Math.floor(g * 0.34)})`;
    fCtx.beginPath();
    fCtx.ellipse(lx, ly, 12 + randFloat() * 12, 6 + randFloat() * 7, ang, 0, Math.PI * 2);
    fCtx.fill();
  }
  const foliageMap = makeTex(folCanvas, maxAnisotropy, true, 1, 1);

  // 12. Carbon Fiber & Brushed Titanium Normal
  const [carbCanvas, cbCtx] = createCanvas(128, 128);
  cbCtx.fillStyle = '#18181b';
  cbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      cbCtx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#27272a' : '#121215';
      cbCtx.fillRect(x, y, 7, 7);
    }
  }
  const carbonMap = makeTex(carbCanvas, maxAnisotropy, true, 8, 8);

  const [brushNCanvas, brCtx] = createCanvas(128, 128);
  brCtx.fillStyle = 'rgb(128,128,255)';
  brCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    const n = 114 + randInt(28);
    brCtx.fillStyle = `rgb(128,${n},255)`;
    brCtx.fillRect(0, y, 128, 1);
  }
  const brushedMetalNormal = makeTex(brushNCanvas, maxAnisotropy, false, 4, 4);

  // 13. Skin & Fabric Normals
  const [skinNCanvas, skCtx] = createCanvas(128, 128);
  {
    const img = skCtx.createImageData(128, 128);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 122 + randInt(13);
      u32[i] = packRgba(v, v, 255);
    }
    skCtx.putImageData(img, 0, 0);
  }
  const skinNormal = makeTex(skinNCanvas, maxAnisotropy, false, 4, 4);

  const [fabNCanvas, fbCtx] = createCanvas(128, 128);
  fbCtx.fillStyle = 'rgb(128,128,255)';
  fbCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    fbCtx.fillStyle = y % 8 === 0 ? 'rgb(128,142,250)' : 'rgb(128,114,250)';
    fbCtx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 4) {
    fbCtx.fillStyle = x % 8 === 0 ? 'rgba(142,128,250,0.5)' : 'rgba(114,128,250,0.5)';
    fbCtx.fillRect(x, 0, 2, 128);
  }
  const fabricNormal = makeTex(fabNCanvas, maxAnisotropy, false, 6, 6);

  // 14. Soft Radial Contact Shadow & Crate
  const [shadCanvas, shCtx] = createCanvas(128, 128);
  const grad = shCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.82)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = new THREE.CanvasTexture(shadCanvas);

  const [crateCanvas, cCtx] = createCanvas(256, 256);
  cCtx.fillStyle = '#a87644';
  cCtx.fillRect(0, 0, 256, 256);
  cCtx.strokeStyle = '#6c4824';
  cCtx.lineWidth = 14;
  cCtx.strokeRect(7, 7, 242, 242);
  cCtx.beginPath();
  cCtx.moveTo(14, 14);
  cCtx.lineTo(242, 242);
  cCtx.moveTo(242, 14);
  cCtx.lineTo(14, 242);
  cCtx.stroke();
  cCtx.fillStyle = '#8b5e32';
  for (let y = 24; y < 230; y += 36) {
    cCtx.fillRect(16, y, 224, 3);
  }
  const crateMap = makeTex(crateCanvas, maxAnisotropy, true, 1, 1);

  const allTex = [
    asphaltMap,
    asphaltNormal,
    asphaltRoughness,
    sidewalkMap,
    sidewalkNormal,
    marbleMap,
    grassMap,
    grassNormal,
    sandMap,
    sandNormal,
    rockMap,
    rockNormal,
    runwayMap,
    buildingWindowMap,
    buildingWindowNormal,
    buildingWindowEmissive,
    buildingStoneMap,
    buildingStoneNormal,
    barkMap,
    barkNormal,
    foliageMap,
    carbonMap,
    brushedMetalNormal,
    skinNormal,
    fabricNormal,
    contactShadowMap,
    crateMap,
  ];

  return {
    asphaltMap,
    asphaltNormal,
    asphaltRoughness,
    sidewalkMap,
    sidewalkNormal,
    marbleMap,
    grassMap,
    grassNormal,
    sandMap,
    sandNormal,
    rockMap,
    rockNormal,
    runwayMap,
    buildingWindowMap,
    buildingWindowNormal,
    buildingWindowEmissive,
    buildingStoneMap,
    buildingStoneNormal,
    barkMap,
    barkNormal,
    foliageMap,
    carbonMap,
    brushedMetalNormal,
    skinNormal,
    fabricNormal,
    contactShadowMap,
    crateMap,
    dispose: () => allTex.forEach((t) => t.dispose()),
  };
}
