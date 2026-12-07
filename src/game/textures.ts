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
  buildingWindowRoughness: THREE.CanvasTexture;
  buildingStoneMap: THREE.CanvasTexture;
  buildingStoneNormal: THREE.CanvasTexture;
  barkMap: THREE.CanvasTexture;
  barkNormal: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodNormal: THREE.CanvasTexture;
  foliageMap: THREE.CanvasTexture;
  carbonMap: THREE.CanvasTexture;
  brushedMetalNormal: THREE.CanvasTexture;
  skinMap: THREE.CanvasTexture;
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

function packRgba(r: number, g: number, b: number, a = 255): number {
  return ((a & 0xff) << 24) | ((b & 0xff) << 16) | ((g & 0xff) << 8) | (r & 0xff);
}

/**
 * Generates an HDR-style equirectangular sky, coastal skyline silhouette, and ground-bounce
 * reflection dome so PMREMGenerator yields realistic Unreal Engine 5 / GTA VI specular reflections
 * on automotive clearcoats, curtain-wall glass, chrome, aircraft titanium, and ocean waves.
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
  const midSky = topColor.clone().lerp(horizonColor, 0.56);
  const horCss = `#${horizonColor.getHexString()}`;
  const gndCss = `#${groundTint.getHexString()}`;
  const deepGnd = groundTint.clone().multiplyScalar(0.58);

  grad.addColorStop(0.0, topCss);
  grad.addColorStop(0.28, `#${midSky.getHexString()}`);
  grad.addColorStop(0.49, horCss);
  grad.addColorStop(0.515, horCss);
  grad.addColorStop(0.62, gndCss);
  grad.addColorStop(1.0, `#${deepGnd.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Intense solar disc + Mie bloom halo for crisp car-paint & glass specular glints
  const sunY = THREE.MathUtils.clamp(128 - sunElevationNorm * 96, 16, 132);
  const sunX = 340;
  const sunHalo = ctx.createRadialGradient(sunX, sunY, 3, sunX, sunY, 96);
  const sr = Math.round(sunColor.r * 255);
  const sg = Math.round(sunColor.g * 255);
  const sb = Math.round(sunColor.b * 255);
  sunHalo.addColorStop(0, 'rgba(255,255,255,1.0)');
  sunHalo.addColorStop(0.08, `rgba(${sr},${sg},${sb},0.96)`);
  sunHalo.addColorStop(0.32, `rgba(${sr},${sg},${sb},0.42)`);
  sunHalo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sunHalo;
  ctx.fillRect(0, 0, 512, 168);

  // Subtle reflected volumetric cloud wisps in upper hemisphere
  for (let i = 0; i < 22; i++) {
    const cx = ((i * 53) % 480) + 16;
    const cy = 22 + ((i * 23) % 80);
    const rw = 36 + ((i * 19) % 44);
    const rh = 7 + (i % 5) * 2.5;
    const clGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, rw);
    clGrad.addColorStop(0, 'rgba(255,255,255,0.22)');
    clGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = clGrad;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle distant metropolitan horizon silhouette for realistic glossy vehicle side reflections
  ctx.fillStyle = 'rgba(18, 24, 38, 0.34)';
  for (let x = 0; x < 512; x += 12) {
    const h = 4 + ((Math.sin(x * 0.17) * 0.5 + 0.5) * 14);
    ctx.fillRect(x, 128 - h, 10, h);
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

  // 1. Ultra-High-Res Urban Asphalt (1024x1024 Albedo + 512x512 Normal & Roughness/Puddle map)
  const [asphaltCanvas, aCtx] = createCanvas(1024, 1024);
  {
    const img = aCtx.createImageData(1024, 1024);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const r = randInt(12);
      if (r === 0) {
        // Light quartz aggregate glint
        const v = 54 + randInt(26);
        u32[i] = packRgba(v, v + 1, v + 3);
      } else if (r <= 3) {
        // Dark basalt mineral grain
        const v = 16 + randInt(16);
        u32[i] = packRgba(v, v + 1, v + 3);
      } else {
        const v = 27 + randInt(15);
        u32[i] = packRgba(v, v + 1, v + 4);
      }
    }
    aCtx.putImageData(img, 0, 0);
  }
  // Subtle polished tire track lanes + bitumen patches + tar-sealed cracks
  for (const laneX of [175, 330, 690, 845]) {
    const laneGrad = aCtx.createLinearGradient(laneX - 55, 0, laneX + 55, 0);
    laneGrad.addColorStop(0, 'rgba(10,12,16,0)');
    laneGrad.addColorStop(0.5, 'rgba(9,11,15,0.28)');
    laneGrad.addColorStop(1, 'rgba(10,12,16,0)');
    aCtx.fillStyle = laneGrad;
    aCtx.fillRect(laneX - 55, 0, 110, 1024);
  }
  for (let p = 0; p < 12; p++) {
    aCtx.fillStyle = p % 2 === 0 ? 'rgba(21,24,30,0.34)' : 'rgba(38,41,49,0.24)';
    aCtx.fillRect(randFloat() * 880, randFloat() * 880, 60 + randFloat() * 110, 55 + randFloat() * 120);
  }
  aCtx.strokeStyle = 'rgba(6,7,9,0.62)';
  aCtx.lineWidth = 1.6;
  for (let c = 0; c < 34; c++) {
    aCtx.beginPath();
    let cx = randFloat() * 1024;
    let cy = randFloat() * 1024;
    aCtx.moveTo(cx, cy);
    for (let s = 0; s < 9; s++) {
      cx += (randFloat() - 0.5) * 44;
      cy += randFloat() * 44;
      aCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
  }
  const asphaltMap = makeTex(asphaltCanvas, maxAnisotropy, true, 76, 76);

  const [normCanvas, nCtx] = createCanvas(512, 512);
  {
    const img = nCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const nx = 104 + randInt(48);
      const ny = 104 + randInt(48);
      u32[i] = packRgba(nx, ny, 255);
    }
    nCtx.putImageData(img, 0, 0);
  }
  const asphaltNormal = makeTex(normCanvas, maxAnisotropy, false, 76, 76);

  const [roughCanvas, rCtx] = createCanvas(512, 512);
  {
    const img = rCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const g = 166 + randInt(72);
      u32[i] = packRgba(g, g, g);
    }
    rCtx.putImageData(img, 0, 0);
  }
  // Organic puddle depression basins (low roughness pools)
  for (let p = 0; p < 24; p++) {
    const px = randFloat() * 512;
    const py = randFloat() * 512;
    const rad = 26 + randFloat() * 58;
    const grd = rCtx.createRadialGradient(px, py, 4, px, py, rad);
    grd.addColorStop(0, 'rgba(18,18,18,0.88)');
    grd.addColorStop(0.65, 'rgba(42,42,42,0.52)');
    grd.addColorStop(1, 'rgba(200,200,200,0)');
    rCtx.fillStyle = grd;
    rCtx.beginPath();
    rCtx.arc(px, py, rad, 0, Math.PI * 2);
    rCtx.fill();
  }
  const asphaltRoughness = makeTex(roughCanvas, maxAnisotropy, false, 76, 76);

  // 2. Sidewalk Travertine & Granite Pavers (512x512 Albedo + Normal)
  const [sideCanvas, sCtx] = createCanvas(512, 512);
  const [sideNCanvas, snCtx] = createCanvas(512, 512);
  {
    const img = sCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 182 + randInt(34);
      u32[i] = packRgba(v, v - 5, v - 14);
    }
    sCtx.putImageData(img, 0, 0);
  }
  snCtx.fillStyle = 'rgb(128,128,255)';
  snCtx.fillRect(0, 0, 512, 512);
  // Subtle slab tint variations
  for (let y = 0; y < 512; y += 128) {
    for (let x = 0; x < 512; x += 128) {
      const tint = (randFloat() - 0.5) * 18;
      sCtx.fillStyle = tint > 0 ? `rgba(255,250,240,${tint / 255})` : `rgba(40,36,32,${-tint / 255})`;
      sCtx.fillRect(x, y, 128, 128);
    }
  }
  sCtx.strokeStyle = 'rgba(46, 40, 34, 0.42)';
  sCtx.lineWidth = 3;
  snCtx.strokeStyle = 'rgb(76, 76, 215)';
  snCtx.lineWidth = 3.5;
  for (let p = 0; p <= 512; p += 128) {
    sCtx.strokeRect(p, 0, 128, 512);
    sCtx.strokeRect(0, p, 512, 128);
    snCtx.strokeRect(p, 0, 128, 512);
    snCtx.strokeRect(0, p, 512, 128);
  }
  const sidewalkMap = makeTex(sideCanvas, maxAnisotropy, true, 7, 7);
  const sidewalkNormal = makeTex(sideNCanvas, maxAnisotropy, false, 7, 7);

  // 3. Luxury Interior Calacatta Gold-Vein Marble (1024x1024)
  const [marbCanvas, mCtx] = createCanvas(1024, 1024);
  mCtx.fillStyle = '#efeae2';
  mCtx.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 64; i++) {
    mCtx.strokeStyle = i % 3 === 0 ? 'rgba(180, 146, 102, 0.36)' : 'rgba(122, 118, 114, 0.22)';
    mCtx.lineWidth = 1.4 + randFloat() * 2.6;
    mCtx.beginPath();
    let mx = randFloat() * 1024;
    let my = randFloat() * 1024;
    mCtx.moveTo(mx, my);
    for (let s = 0; s < 8; s++) {
      mx += (randFloat() - 0.5) * 180;
      my += (randFloat() - 0.5) * 180;
      mCtx.lineTo(mx, my);
    }
    mCtx.stroke();
  }
  mCtx.strokeStyle = 'rgba(85, 76, 68, 0.28)';
  mCtx.lineWidth = 2.5;
  for (let p = 0; p <= 1024; p += 256) {
    mCtx.strokeRect(p, 0, 256, 1024);
    mCtx.strokeRect(0, p, 1024, 256);
  }
  const marbleMap = makeTex(marbCanvas, maxAnisotropy, true, 5, 5);

  // 4. Lush Natural Turf Grass + Blade Normal (512x512)
  const [grassCanvas, gCtx] = createCanvas(512, 512);
  {
    const img = gCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        const patch = Math.sin(x * 0.045) * Math.cos(y * 0.045) * 14;
        const g = Math.max(42, Math.min(156, (76 + patch + randInt(54)) | 0));
        u32[y * 512 + x] = packRgba((g * 0.44) | 0, g, (g * 0.34) | 0);
      }
    }
    gCtx.putImageData(img, 0, 0);
  }
  const [grassNCanvas, gnCtx] = createCanvas(256, 256);
  {
    const img = gnCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const nx = 104 + randInt(48);
      const ny = 104 + randInt(48);
      u32[i] = packRgba(nx, ny, 255);
    }
    gnCtx.putImageData(img, 0, 0);
  }
  const grassMap = makeTex(grassCanvas, maxAnisotropy, true, 16, 16);
  const grassNormal = makeTex(grassNCanvas, maxAnisotropy, false, 16, 16);

  // 5. Rippled Coastal Sand + Wind Dune Normal (512x512)
  const [sandCanvas, sandCtx] = createCanvas(512, 512);
  {
    const img = sandCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let y = 0; y < 512; y++) {
      const ripple = Math.sin(y * 0.16) * 8;
      for (let x = 0; x < 512; x++) {
        const v = Math.min(246, Math.max(185, (208 + ripple + randInt(28)) | 0));
        u32[y * 512 + x] = packRgba(v, v - 17, v - 45);
      }
    }
    sandCtx.putImageData(img, 0, 0);
  }
  const [sandNCanvas, sndCtx] = createCanvas(256, 256);
  {
    const img = sndCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let y = 0; y < 256; y++) {
      const wave = Math.round(128 + Math.sin(y * 0.32) * 20);
      const rowOff = y * 256;
      for (let x = 0; x < 256; x++) {
        const jitter = randInt(10) - 5;
        u32[rowOff + x] = packRgba(wave + jitter, 128 + jitter, 255);
      }
    }
    sndCtx.putImageData(img, 0, 0);
  }
  const sandMap = makeTex(sandCanvas, maxAnisotropy, true, 24, 60);
  const sandNormal = makeTex(sandNCanvas, maxAnisotropy, false, 24, 60);

  // 6. Stratified Granite & Cliff Rock (512x512 Albedo + Normal)
  const [rockCanvas, rkCtx] = createCanvas(512, 512);
  const [rockNCanvas, rknCtx] = createCanvas(512, 512);
  {
    const img = rkCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    const nImg = rknCtx.createImageData(512, 512);
    const n32 = new Uint32Array(nImg.data.buffer);
    for (let y = 0; y < 512; y++) {
      const strata = 66 + Math.sin(y * 0.085) * 24 + Math.cos(y * 0.24) * 12;
      const strataSlope = Math.round(128 + Math.cos(y * 0.085) * 26);
      const rowOff = y * 512;
      for (let x = 0; x < 512; x++) {
        const crack = Math.sin(x * 0.04 + y * 0.07) * 9;
        const grit = strata + crack + randInt(26) - 10;
        const t = grit < 30 ? 30 : grit > 162 ? 162 : grit | 0;
        u32[rowOff + x] = packRgba(t + 7, t + 3, t - 4);
        n32[rowOff + x] = packRgba(102 + randInt(52), Math.max(40, Math.min(220, strataSlope + randInt(32) - 16)), 255);
      }
    }
    rkCtx.putImageData(img, 0, 0);
    rknCtx.putImageData(nImg, 0, 0);
  }
  const rockMap = makeTex(rockCanvas, maxAnisotropy, true, 16, 16);
  const rockNormal = makeTex(rockNCanvas, maxAnisotropy, false, 16, 16);

  // 7. Airport Runway Tarmac + Markings (1024x1024)
  const [runCanvas, runCtx] = createCanvas(1024, 1024);
  {
    const img = runCtx.createImageData(1024, 1024);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 22 + randInt(22);
      u32[i] = packRgba(v, v, v + 4);
    }
    runCtx.putImageData(img, 0, 0);
  }
  runCtx.fillStyle = '#e4e4e7';
  runCtx.fillRect(38, 0, 22, 1024);
  runCtx.fillRect(964, 0, 22, 1024);
  for (let y = 32; y < 1024; y += 172) {
    runCtx.fillRect(492, y, 40, 96);
  }
  runCtx.fillStyle = 'rgba(8,8,10,0.46)';
  runCtx.fillRect(348, 0, 56, 1024);
  runCtx.fillRect(620, 0, 56, 1024);
  const runwayMap = makeTex(runCanvas, maxAnisotropy, true, 1, 8);

  // 8. Architectural Curtain-Wall Facade (1024x1024 Albedo/Emissive + 512x512 Normal/Roughness)
  const [winCanvas, wCtx] = createCanvas(1024, 1024);
  const [winNCanvas, wnCtx] = createCanvas(512, 512);
  const [winRCanvas, wrCtx] = createCanvas(512, 512);
  const [emCanvas, eCtx] = createCanvas(1024, 1024);

  wCtx.fillStyle = '#8b95a5';
  wCtx.fillRect(0, 0, 1024, 1024);
  wnCtx.fillStyle = 'rgb(128,128,255)';
  wnCtx.fillRect(0, 0, 512, 512);
  wrCtx.fillStyle = '#9e9e9e'; // Mullions/spandrels satin matte
  wrCtx.fillRect(0, 0, 512, 512);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, 1024, 1024);

  const cols = 10;
  const rows = 14;
  const cellW = 1024 / cols;
  const cellH = 1024 / rows;

  for (let r = 0; r < rows; r++) {
    // Structural spandrel slab band
    wCtx.fillStyle = '#475569';
    wCtx.fillRect(0, r * cellH, 1024, 11);
    wnCtx.fillStyle = 'rgb(128, 196, 240)';
    wnCtx.fillRect(0, r * (512 / rows), 512, 5);

    for (let c = 0; c < cols; c++) {
      const x = c * cellW + 7;
      const y = r * cellH + 12;
      const ww = cellW - 14;
      const wh = cellH - 17;

      // Glass roughness is ultra-low (mirror specular)
      wrCtx.fillStyle = '#141414';
      wrCtx.fillRect(x * 0.5, y * 0.5, ww * 0.5, wh * 0.5);

      const litSeed = Math.sin(r * 19.7 + c * 37.3) * 0.5 + 0.5;
      if (litSeed > 0.34) {
        const warm = litSeed > 0.64;
        const grad = wCtx.createLinearGradient(x, y, x, y + wh);
        grad.addColorStop(0, warm ? '#586d85' : '#2e4863');
        grad.addColorStop(0.52, '#1d2d3e');
        grad.addColorStop(1, '#0f1722');
        wCtx.fillStyle = grad;
        wCtx.fillRect(x, y, ww, wh);

        // Interior depth silhouette & warm/cool lighting gradient
        const emGrad = eCtx.createLinearGradient(x, y, x, y + wh * 0.68);
        emGrad.addColorStop(0, warm ? '#ffe0a3' : '#a5e5ff');
        emGrad.addColorStop(0.65, warm ? '#f5b864' : '#5bbbe6');
        emGrad.addColorStop(1, 'rgba(0,0,0,0)');
        eCtx.fillStyle = emGrad;
        eCtx.fillRect(x + 4, y + 3, ww - 8, wh * 0.62);

        // Interior ceiling blinds
        eCtx.fillStyle = 'rgba(0,0,0,0.42)';
        for (let b = y + 7; b < y + wh * 0.54; b += 6.5) {
          eCtx.fillRect(x + 4, b, ww - 8, 2);
        }
      } else {
        const darkGrad = wCtx.createLinearGradient(x, y, x + ww, y + wh);
        darkGrad.addColorStop(0, '#22334a');
        darkGrad.addColorStop(0.45, '#162133');
        darkGrad.addColorStop(1, '#0d1420');
        wCtx.fillStyle = darkGrad;
        wCtx.fillRect(x, y, ww, wh);
      }

      // Subtle diagonal sky sheen across pane
      wCtx.fillStyle = 'rgba(220, 238, 255, 0.08)';
      wCtx.beginPath();
      wCtx.moveTo(x, y);
      wCtx.lineTo(x + ww * 0.65, y);
      wCtx.lineTo(x, y + wh * 0.65);
      wCtx.closePath();
      wCtx.fill();

      wCtx.strokeStyle = 'rgba(226,232,240,0.38)';
      wCtx.lineWidth = 2;
      wCtx.strokeRect(x, y, ww, wh);

      wnCtx.strokeStyle = 'rgb(174,174,230)';
      wnCtx.lineWidth = 1.5;
      wnCtx.strokeRect(x * 0.5, y * 0.5, ww * 0.5, wh * 0.5);
    }
  }

  const buildingWindowMap = makeTex(winCanvas, maxAnisotropy, true, 1, 1);
  const buildingWindowNormal = makeTex(winNCanvas, maxAnisotropy, false, 1, 1);
  const buildingWindowEmissive = makeTex(emCanvas, maxAnisotropy, true, 1, 1);
  const buildingWindowRoughness = makeTex(winRCanvas, maxAnisotropy, false, 1, 1);

  // 9. Limestone & Travertine Cladding (512x512)
  const [stoneCanvas, stCtx] = createCanvas(512, 512);
  const [stoneNCanvas, stnCtx] = createCanvas(512, 512);
  {
    const img = stCtx.createImageData(512, 512);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const v = 196 + randInt(34);
      u32[i] = packRgba(v, v - 6, v - 15);
    }
    stCtx.putImageData(img, 0, 0);
  }
  stnCtx.fillStyle = 'rgb(128,128,255)';
  stnCtx.fillRect(0, 0, 512, 512);
  stCtx.strokeStyle = 'rgba(72, 64, 55, 0.30)';
  stCtx.lineWidth = 2.5;
  stnCtx.strokeStyle = 'rgb(94, 94, 224)';
  stnCtx.lineWidth = 2.5;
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

  // 10. Furrowed Tree Bark Albedo + Normal (512x512)
  const [barkCanvas, bCtx] = createCanvas(512, 512);
  const [barkNCanvas, bnCtx] = createCanvas(512, 512);
  bCtx.fillStyle = '#5a4433';
  bCtx.fillRect(0, 0, 512, 512);
  bnCtx.fillStyle = 'rgb(128,128,255)';
  bnCtx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 820; i++) {
    const bx = randFloat() * 512;
    const by = randFloat() * 512;
    const bw = 2 + randFloat() * 3;
    const bh = 20 + randFloat() * 68;
    bCtx.fillStyle = i % 2 === 0 ? 'rgba(34,22,14,0.62)' : 'rgba(124,96,70,0.42)';
    bCtx.fillRect(bx, by, bw, bh);
    bnCtx.fillStyle = i % 2 === 0 ? 'rgb(84,128,236)' : 'rgb(172,128,236)';
    bnCtx.fillRect(bx, by, bw, bh);
  }
  const barkMap = makeTex(barkCanvas, maxAnisotropy, true, 2, 4);
  const barkNormal = makeTex(barkNCanvas, maxAnisotropy, false, 2, 4);

  // 10B. Boardwalk & Pier Sun-Bleached Coastal Timber Planks (512x512)
  const [woodCanvas, wdCtx] = createCanvas(512, 512);
  const [woodNCanvas, wdnCtx] = createCanvas(512, 512);
  wdCtx.fillStyle = '#9a7552';
  wdCtx.fillRect(0, 0, 512, 512);
  wdnCtx.fillStyle = 'rgb(128,128,255)';
  wdnCtx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) {
    const shade = (randFloat() - 0.5) * 24;
    wdCtx.fillStyle = shade > 0 ? `rgba(255,244,220,${shade / 255})` : `rgba(38,24,12,${-shade / 255})`;
    wdCtx.fillRect(0, y, 512, 32);
    for (let g = 0; g < 16; g++) {
      wdCtx.fillStyle = 'rgba(56,38,22,0.22)';
      wdCtx.fillRect(0, y + randFloat() * 30, 512, 1.2);
    }
    wdCtx.fillStyle = 'rgba(36,24,14,0.6)';
    wdCtx.fillRect(0, y, 512, 2.5);
    wdnCtx.fillStyle = 'rgb(128,82,226)';
    wdnCtx.fillRect(0, y, 512, 2.5);
  }
  const woodMap = makeTex(woodCanvas, maxAnisotropy, true, 4, 24);
  const woodNormal = makeTex(woodNCanvas, maxAnisotropy, false, 4, 24);

  // 11. Alpha-Tested Foliage Leaf Cluster Texture (512x512 with central midrib detail)
  const [folCanvas, fCtx] = createCanvas(512, 512);
  fCtx.clearRect(0, 0, 512, 512);
  for (let i = 0; i < 160; i++) {
    const ang = randFloat() * Math.PI * 2;
    const r = randFloat() * 195;
    const lx = 256 + Math.cos(ang) * r;
    const ly = 256 + Math.sin(ang) * r;
    const g = 86 + randInt(92);
    const rx = 20 + randFloat() * 24;
    const ry = 10 + randFloat() * 12;
    fCtx.fillStyle = `rgb(${Math.floor(g * 0.42)},${g},${Math.floor(g * 0.32)})`;
    fCtx.beginPath();
    fCtx.ellipse(lx, ly, rx, ry, ang, 0, Math.PI * 2);
    fCtx.fill();
    // Leaf midrib highlight
    fCtx.strokeStyle = `rgba(${Math.min(255, Math.floor(g * 0.62))},${Math.min(255, g + 28)},${Math.floor(g * 0.42)},0.45)`;
    fCtx.lineWidth = 1.6;
    fCtx.beginPath();
    fCtx.moveTo(lx - Math.cos(ang) * rx * 0.75, ly - Math.sin(ang) * rx * 0.75);
    fCtx.lineTo(lx + Math.cos(ang) * rx * 0.75, ly + Math.sin(ang) * rx * 0.75);
    fCtx.stroke();
  }
  const foliageMap = makeTex(folCanvas, maxAnisotropy, true, 1, 1);

  // 12. Carbon Fiber & Brushed Titanium Normal (256x256)
  const [carbCanvas, cbCtx] = createCanvas(256, 256);
  cbCtx.fillStyle = '#18181b';
  cbCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 8) {
    for (let x = 0; x < 256; x += 8) {
      cbCtx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#2a2a30' : '#111114';
      cbCtx.fillRect(x, y, 7, 7);
    }
  }
  const carbonMap = makeTex(carbCanvas, maxAnisotropy, true, 8, 8);

  const [brushNCanvas, brCtx] = createCanvas(256, 256);
  brCtx.fillStyle = 'rgb(128,128,255)';
  brCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 2) {
    const n = 112 + randInt(32);
    brCtx.fillStyle = `rgb(128,${n},255)`;
    brCtx.fillRect(0, y, 256, 1);
  }
  const brushedMetalNormal = makeTex(brushNCanvas, maxAnisotropy, false, 4, 4);

  // 13. Photorealistic Skin Albedo Detail + Micro-Pore Normal & Tailored Fabric Weave
  const [skinACanvas, skaCtx] = createCanvas(256, 256);
  {
    const img = skaCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const micro = randInt(11);
      const r = 246 - micro;
      const g = 238 - micro;
      const b = 234 - micro;
      u32[i] = packRgba(r, g, b);
    }
    skaCtx.putImageData(img, 0, 0);
  }
  const skinMap = makeTex(skinACanvas, maxAnisotropy, true, 2, 2);

  const [skinNCanvas, skCtx] = createCanvas(256, 256);
  {
    const img = skCtx.createImageData(256, 256);
    const u32 = new Uint32Array(img.data.buffer);
    for (let i = 0; i < u32.length; i++) {
      const nx = 121 + randInt(15);
      const ny = 121 + randInt(15);
      u32[i] = packRgba(nx, ny, 255);
    }
    skCtx.putImageData(img, 0, 0);
  }
  const skinNormal = makeTex(skinNCanvas, maxAnisotropy, false, 4, 4);

  const [fabNCanvas, fbCtx] = createCanvas(256, 256);
  fbCtx.fillStyle = 'rgb(128,128,255)';
  fbCtx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 4) {
    fbCtx.fillStyle = y % 8 === 0 ? 'rgb(128,144,250)' : 'rgb(128,112,250)';
    fbCtx.fillRect(0, y, 256, 2);
  }
  for (let x = 0; x < 256; x += 4) {
    fbCtx.fillStyle = x % 8 === 0 ? 'rgba(144,128,250,0.52)' : 'rgba(112,128,250,0.52)';
    fbCtx.fillRect(x, 0, 2, 256);
  }
  const fabricNormal = makeTex(fabNCanvas, maxAnisotropy, false, 6, 6);

  // 14. Soft Radial Contact Shadow & Crate
  const [shadCanvas, shCtx] = createCanvas(128, 128);
  const grad = shCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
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
    buildingWindowRoughness,
    buildingStoneMap,
    buildingStoneNormal,
    barkMap,
    barkNormal,
    woodMap,
    woodNormal,
    foliageMap,
    carbonMap,
    brushedMetalNormal,
    skinMap,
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
    buildingWindowRoughness,
    buildingStoneMap,
    buildingStoneNormal,
    barkMap,
    barkNormal,
    woodMap,
    woodNormal,
    foliageMap,
    carbonMap,
    brushedMetalNormal,
    skinMap,
    skinNormal,
    fabricNormal,
    contactShadowMap,
    crateMap,
    dispose: () => allTex.forEach((t) => t.dispose()),
  };
}
