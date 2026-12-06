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
  return tex;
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
  const [canvas, ctx] = createCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  const topCss = `#${topColor.getHexString()}`;
  const horCss = `#${horizonColor.getHexString()}`;
  const gndCss = `#${groundTint.getHexString()}`;

  grad.addColorStop(0.0, topCss);
  grad.addColorStop(0.45, horCss);
  grad.addColorStop(0.51, horCss);
  grad.addColorStop(0.62, gndCss);
  grad.addColorStop(1.0, gndCss);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Soft sunlit atmospheric lobe near sun azimuth
  const sunY = THREE.MathUtils.clamp(128 - sunElevationNorm * 95, 16, 132);
  const sunGrad = ctx.createRadialGradient(340, sunY, 4, 340, sunY, 95);
  sunGrad.addColorStop(0, `rgba(${Math.round(sunColor.r * 255)}, ${Math.round(sunColor.g * 255)}, ${Math.round(sunColor.b * 255)}, 0.95)`);
  sunGrad.addColorStop(0.35, `rgba(${Math.round(sunColor.r * 255)}, ${Math.round(sunColor.g * 255)}, ${Math.round(sunColor.b * 255)}, 0.38)`);
  sunGrad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sunGrad;
  ctx.fillRect(0, 0, 512, 160);

  // Soft cloud reflection bands in upper hemisphere
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  for (let i = 0; i < 18; i++) {
    const cx = ((i * 79) % 480) + 16;
    const cy = 28 + ((i * 29) % 72);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 46, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.needsUpdate = true;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Photorealistic Urban Asphalt (1024x1024 Albedo + 512x512 Normal & Roughness)
  const [asphaltCanvas, aCtx] = createCanvas(1024, 1024);
  aCtx.fillStyle = '#1d2026';
  aCtx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 72000; i++) {
    const x = Math.random() * 1024;
    const y = Math.random() * 1024;
    const v = 18 + Math.floor(Math.random() * 36);
    aCtx.fillStyle = `rgb(${v},${v + 1},${v + 4})`;
    aCtx.fillRect(x, y, 2, 2);
  }
  // Longitudinal polished tire tracks & subtle patching
  aCtx.fillStyle = 'rgba(10,12,16,0.22)';
  aCtx.fillRect(176, 0, 154, 1024);
  aCtx.fillRect(688, 0, 154, 1024);
  for (let p = 0; p < 6; p++) {
    aCtx.fillStyle = 'rgba(28,31,38,0.35)';
    aCtx.fillRect(Math.random() * 760, Math.random() * 820, 90 + Math.random() * 140, 80 + Math.random() * 160);
  }
  aCtx.strokeStyle = 'rgba(7,8,10,0.48)';
  aCtx.lineWidth = 1.6;
  for (let c = 0; c < 22; c++) {
    aCtx.beginPath();
    let cx = Math.random() * 1024;
    let cy = Math.random() * 1024;
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 8; s++) {
      cx += (Math.random() - 0.5) * 65;
      cy += Math.random() * 64;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }
  const asphaltMap = makeTex(asphaltCanvas, maxAnisotropy, true, 76, 76);

  const [normCanvas, nCtx] = createCanvas(512, 512);
  nCtx.fillStyle = 'rgb(128, 128, 255)';
  nCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 24000; i++) {
    const nx = 104 + Math.floor(Math.random() * 48);
    const ny = 104 + Math.floor(Math.random() * 48);
    nCtx.fillStyle = `rgb(${nx},${ny},255)`;
    nCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  const asphaltNormal = makeTex(normCanvas, maxAnisotropy, false, 76, 76);

  const [roughCanvas, rCtx] = createCanvas(512, 512);
  rCtx.fillStyle = '#c8c8c8';
  rCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const g = 140 + Math.floor(Math.random() * 100);
    rCtx.fillStyle = `rgb(${g},${g},${g})`;
    rCtx.fillRect(Math.random() * 512, Math.random() * 512, 3, 3);
  }
  for (let p = 0; p < 18; p++) {
    const px = Math.random() * 512;
    const py = Math.random() * 512;
    const rad = 28 + Math.random() * 52;
    const grd = rCtx.createRadialGradient(px, py, 3, px, py, rad);
    grd.addColorStop(0, 'rgba(28,28,28,0.72)');
    grd.addColorStop(1, 'rgba(200,200,200,0)');
    rCtx.fillStyle = grd;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }
  const asphaltRoughness = makeTex(roughCanvas, maxAnisotropy, false, 76, 76);

  // 2. Sidewalk Travertine Pavers + Tactile Grout Normal
  const [sideCanvas, sCtx] = createCanvas(512, 512);
  const [sideNCanvas, snCtx] = createCanvas(512, 512);
  sCtx.fillStyle = '#c8c0b4';
  sCtx.fillRect(0, 0, 512, 512);
  snCtx.fillStyle = 'rgb(128,128,255)';
  snCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 14000; i++) {
    const v = 180 + Math.floor(Math.random() * 34);
    sCtx.fillStyle = `rgb(${v},${v - 5},${v - 13})`;
    sCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
  }
  sCtx.strokeStyle = 'rgba(52, 45, 38, 0.34)';
  sCtx.lineWidth = 3;
  snCtx.strokeStyle = 'rgb(92, 92, 224)';
  snCtx.lineWidth = 3;
  for (let p = 0; p <= 512; p += 128) {
    sCtx.strokeRect(p, 0, 128, 512);
    sCtx.strokeRect(0, p, 512, 128);
    snCtx.strokeRect(p, 0, 128, 512);
    snCtx.strokeRect(0, p, 512, 128);
  }
  const sidewalkMap = makeTex(sideCanvas, maxAnisotropy, true, 7, 7);
  const sidewalkNormal = makeTex(sideNCanvas, maxAnisotropy, false, 7, 7);

  // 3. Luxury Interior Calacatta Vein Marble
  const [marbCanvas, mCtx] = createCanvas(1024, 1024);
  mCtx.fillStyle = '#ede8e0';
  mCtx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 42; i++) {
    mCtx.strokeStyle = i % 3 === 0 ? 'rgba(176, 146, 108, 0.35)' : 'rgba(128, 122, 118, 0.22)';
    mCtx.lineWidth = 1.5 + Math.random() * 2.5;
    mCtx.beginPath();
    let mx = Math.random() * 1024;
    let my = Math.random() * 1024;
    mCtx.moveTo(mx, my);
    for (let s = 0; s < 7; s++) {
      mx += (Math.random() - 0.5) * 220;
      my += (Math.random() - 0.5) * 220;
      mCtx.lineTo(mx, my);
    }
    mCtx.stroke();
  }
  mCtx.strokeStyle = 'rgba(95, 86, 78, 0.25)';
  mCtx.lineWidth = 2;
  for (let p = 0; p <= 1024; p += 256) {
    mCtx.strokeRect(p, 0, 256, 1024);
    mCtx.strokeRect(0, p, 1024, 256);
  }
  const marbleMap = makeTex(marbCanvas, maxAnisotropy, true, 5, 5);

  // 4. Lush Natural Turf Grass + Normal (1024x1024)
  const [grassCanvas, gCtx] = createCanvas(1024, 1024);
  const [grassNCanvas, gnCtx] = createCanvas(512, 512);
  gCtx.fillStyle = '#2d5c32';
  gCtx.fillRect(0, 0, 1024, 1024);
  gnCtx.fillStyle = 'rgb(128,128,255)';
  gnCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 65000; i++) {
    const gx = Math.random() * 1024;
    const gy = Math.random() * 1024;
    const g = 68 + Math.floor(Math.random() * 68);
    gCtx.fillStyle = `rgb(${Math.floor(g * 0.45)},${g},${Math.floor(g * 0.36)})`;
    gCtx.fillRect(gx, gy, 2, 4);
  }
  for (let i = 0; i < 18000; i++) {
    const nx = 102 + Math.floor(Math.random() * 52);
    const ny = 102 + Math.floor(Math.random() * 52);
    gnCtx.fillStyle = `rgb(${nx},${ny},255)`;
    gnCtx.fillRect(Math.random() * 512, Math.random() * 512, 2, 3);
  }
  const grassMap = makeTex(grassCanvas, maxAnisotropy, true, 14, 14);
  const grassNormal = makeTex(grassNCanvas, maxAnisotropy, false, 14, 14);

  // 5. Rippled Coastal Sand + Wind Dune Normal (1024x1024)
  const [sandCanvas, sandCtx] = createCanvas(1024, 1024);
  const [sandNCanvas, sndCtx] = createCanvas(512, 512);
  sandCtx.fillStyle = '#e4cda7';
  sandCtx.fillRect(0, 0, 1024, 1024);
  sndCtx.fillStyle = 'rgb(128,128,255)';
  sndCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.16) * 18;
    sndCtx.fillStyle = `rgb(${Math.round(128 + wave)},128,255)`;
    sndCtx.fillRect(0, y, 512, 2);
  }
  for (let i = 0; i < 42000; i++) {
    const v = 198 + Math.floor(Math.random() * 44);
    sandCtx.fillStyle = `rgb(${v},${v - 18},${v - 48})`;
    sandCtx.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
  }
  const sandMap = makeTex(sandCanvas, maxAnisotropy, true, 24, 60);
  const sandNormal = makeTex(sandNCanvas, maxAnisotropy, false, 24, 60);

  // 6. Stratified Granite & Cliff Rock (1024x1024 Albedo + 512x512 Normal)
  const [rockCanvas, rkCtx] = createCanvas(1024, 1024);
  const [rockNCanvas, rknCtx] = createCanvas(512, 512);
  rkCtx.fillStyle = '#56575c';
  rkCtx.fillRect(0, 0, 1024, 1024);
  rknCtx.fillStyle = 'rgb(128,128,255)';
  rknCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 1024; y += 6) {
    const tone = 64 + Math.floor(Math.sin(y * 0.045) * 20 + Math.cos(y * 0.14) * 10 + Math.random() * 16);
    rkCtx.fillStyle = `rgb(${tone + 6},${tone + 2},${tone - 4})`;
    rkCtx.fillRect(0, y, 1024, 6);
  }
  for (let i = 0; i < 45000; i++) {
    const v = 45 + Math.floor(Math.random() * 82);
    rkCtx.fillStyle = `rgba(${v},${v},${v},0.48)`;
    rkCtx.fillRect(Math.random() * 1024, Math.random() * 1024, 4, 2);
  }
  for (let i = 0; i < 22000; i++) {
    const nx = 92 + Math.floor(Math.random() * 72);
    const ny = 92 + Math.floor(Math.random() * 72);
    rknCtx.fillStyle = `rgb(${nx},${ny},255)`;
    rknCtx.fillRect(Math.random() * 512, Math.random() * 512, 4, 2);
  }
  const rockMap = makeTex(rockCanvas, maxAnisotropy, true, 16, 16);
  const rockNormal = makeTex(rockNCanvas, maxAnisotropy, false, 16, 16);

  // 7. Airport Runway Tarmac + Markings (1024x1024)
  const [runCanvas, runCtx] = createCanvas(1024, 1024);
  runCtx.fillStyle = '#1b1d22';
  runCtx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 28000; i++) {
    const v = 22 + Math.floor(Math.random() * 26);
    runCtx.fillStyle = `rgb(${v},${v},${v + 4})`;
    runCtx.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2);
  }
  runCtx.fillStyle = '#e4e4e7';
  runCtx.fillRect(38, 0, 22, 1024);
  runCtx.fillRect(964, 0, 22, 1024);
  for (let y = 32; y < 1024; y += 172) {
    runCtx.fillRect(492, y, 40, 96);
  }
  // Runway threshold piano keys & rubber skid marks
  runCtx.fillStyle = 'rgba(8,8,10,0.42)';
  runCtx.fillRect(350, 0, 56, 1024);
  runCtx.fillRect(618, 0, 56, 1024);
  const runwayMap = makeTex(runCanvas, maxAnisotropy, true, 1, 8);

  // 8. Photorealistic Architectural Curtain-Wall Facade (1024x1024)
  const [winCanvas, wCtx] = createCanvas(1024, 1024);
  const [winNCanvas, wnCtx] = createCanvas(512, 512);
  const [emCanvas, eCtx] = createCanvas(1024, 1024);
  wCtx.fillStyle = '#9aa3b2';
  wCtx.fillRect(0, 0, 1024, 1024);
  wnCtx.fillStyle = 'rgb(128,128,255)';
  wnCtx.fillRect(0, 0, 512, 512);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 1024, 1024);

  const cols = 10;
  const rows = 14;
  const cellW = 1024 / cols;
  const cellH = 1024 / rows;

  for (let r = 0; r < rows; r++) {
    // Structural floor slab spandrel band
    wCtx.fillStyle = '#475569';
    wCtx.fillRect(0, r * cellH, 1024, 10);
    wnCtx.fillStyle = 'rgb(128, 178, 245)';
    wnCtx.fillRect(0, r * (512 / rows), 512, 5);

    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 7;
      const y = r * cellH + 12;
      const ww = cellW - 14;
      const wh = cellH - 17;

      const litSeed = Math.sin(r * 19.7 + c * 37.3) * 0.5 + 0.5;
      if (litSeed > 0.34) {
        const warm = litSeed > 0.64;
        const grad = wCtx.createLinearGradient(x, y, x, y + wh);
        grad.addColorStop(0, warm ? '#52657c' : '#2e455e');
        grad.addColorStop(0.55, '#1d2b3b');
        grad.addColorStop(1, '#101824');
        wCtx.fillStyle = grad;
        wCtx.fillRect(x, y, ww, wh);

        // Interior Venetian blind / ceiling light strips
        eCtx.fillStyle = warm ? '#ffd18b' : '#8ddbff';
        eCtx.fillRect(x + 4, y + 3, ww - 8, wh * 0.52);
        eCtx.fillStyle = 'rgba(0,0,0,0.38)';
        for (let b = y + 8; b < y + wh * 0.5; b += 7) {
          eCtx.fillRect(x + 4, b, ww - 8, 2);
        }
      } else {
        const darkGrad = wCtx.createLinearGradient(x, y, x + ww, y + wh);
        darkGrad.addColorStop(0, '#1e2c40');
        darkGrad.addColorStop(1, '#101826');
        wCtx.fillStyle = darkGrad;
        wCtx.fillRect(x, y, ww, wh);
      }

      // Aluminum mullion bevel & depth normal
      wCtx.strokeStyle = 'rgba(226,232,240,0.32)';
      wCtx.lineWidth = 2;
      wCtx.strokeRect(x, y, ww, wh);

      wnCtx.strokeStyle = 'rgb(164,164,230)';
      wnCtx.lineWidth = 2;
      wnCtx.strokeRect(x * 0.5, y * 0.5, ww * 0.5, wh * 0.5);
    }
  }

  const buildingWindowMap = makeTex(winCanvas, maxAnisotropy, true, 1, 1);
  const buildingWindowNormal = makeTex(winNCanvas, maxAnisotropy, false, 1, 1);
  const buildingWindowEmissive = makeTex(emCanvas, maxAnisotropy, true, 1, 1);

  // 9. Limestone & Travertine Cladding for Podiums / Art Deco Facades
  const [stoneCanvas, stCtx] = createCanvas(512, 512);
  const [stoneNCanvas, stnCtx] = createCanvas(512, 512);
  stCtx.fillStyle = '#ddd4c8';
  stCtx.fillRect(0, 0, 512, 512);
  stnCtx.fillStyle = 'rgb(128,128,255)';
  stnCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 16000; i++) {
    const v = 195 + Math.floor(Math.random() * 35);
    stCtx.fillStyle = `rgb(${v},${v - 6},${v - 14})`;
    stCtx.fillRect(Math.random() * 512, Math.random() * 512, 3, 2);
  }
  stCtx.strokeStyle = 'rgba(82, 74, 65, 0.25)';
  stCtx.lineWidth = 2;
  stnCtx.strokeStyle = 'rgb(100, 100, 230)';
  stnCtx.lineWidth = 2;
  for (let y = 0; y < 512; y += 64) {
    stCtx.beginPath();
    stCtx.moveTo(0, y);
    stCtx.lineTo(512, y);
    stCtx.stroke();
    stnCtx.beginPath();
    stnCtx.moveTo(0, y);
    stnCtx.lineTo(512, y);
    stnCtx.stroke();
    const off = (y / 64) % 2 === 0 ? 0 : 64;
    for (let x = off; x < 512; x += 128) {
      stCtx.strokeRect(x, y, 128, 64);
      stnCtx.strokeRect(x, y, 128, 64);
    }
  }
  const buildingStoneMap = makeTex(stoneCanvas, maxAnisotropy, true, 3, 3);
  const buildingStoneNormal = makeTex(stoneNCanvas, maxAnisotropy, false, 3, 3);

  // 10. Furrowed Tree Bark Albedo + Normal
  const [barkCanvas, bCtx] = createCanvas(512, 512);
  const [barkNCanvas, bnCtx] = createCanvas(512, 512);
  bCtx.fillStyle = '#5a4433';
  bCtx.fillRect(0, 0, 512, 512);
  bnCtx.fillStyle = 'rgb(128,128,255)';
  bnCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 950; i++) {
    const bx = Math.random() * 512;
    const by = Math.random() * 512;
    const bh = 22 + Math.random() * 68;
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(38,26,18,0.58)' : 'rgba(118,92,68,0.38)';
    bCtx.fillRect(bx, by, 4, bh);
    bnCtx.fillStyle = i % 2 === 0 ? 'rgb(90,128,238)' : 'rgb(164,128,238)';
    bnCtx.fillRect(bx, by, 4, bh);
  }
  const barkMap = makeTex(barkCanvas, maxAnisotropy, true, 2, 4);
  const barkNormal = makeTex(barkNCanvas, maxAnisotropy, false, 2, 4);

  // 11. Alpha-Tested Foliage Leaf Cluster Texture
  const [folCanvas, fCtx] = createCanvas(512, 512);
  fCtx.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 120; i++) {
    const ang = Math.random() * Math.PI * 2;
    const r = Math.random() * 190;
    const lx = 256 + Math.cos(ang) * r;
    const ly = 256 + Math.sin(ang) * r;
    const g = 88 + Math.floor(Math.random() * 82);
    fCtx.fillStyle = `rgb(${Math.floor(g * 0.44)},${g},${Math.floor(g * 0.34)})`;
    fCtx.beginPath();
    fCtx.ellipse(lx, ly, 24 + Math.random() * 24, 12 + Math.random() * 14, ang, 0, Math.PI * 2);
    fCtx.fill();
  }
  const foliageMap = makeTex(folCanvas, maxAnisotropy, true, 1, 1);

  // 12. Carbon Fiber & Brushed Titanium Normal (Vehicles & Helicopter)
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

  const [brushNCanvas, brCtx] = createCanvas(256, 256);
  brCtx.fillStyle = 'rgb(128,128,255)';
  brCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const n = 114 + Math.floor(Math.random() * 28);
    brCtx.fillStyle = `rgb(128,${n},255)`;
    brCtx.fillRect(0, y, 256, 1);
  }
  const brushedMetalNormal = makeTex(brushNCanvas, maxAnisotropy, false, 4, 4);

  // 13. Skin & Fabric Normals
  const [skinNCanvas, skCtx] = createCanvas(128, 128);
  skCtx.fillStyle = 'rgb(128,128,255)';
  skCtx.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2400; i++) {
    const v = 120 + Math.floor(Math.random() * 17);
    skCtx.fillStyle = `rgb(${v},${v},255)`;
    skCtx.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5);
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
