import * as THREE from 'three';
import { WeatherType } from './types';

export interface WeatherAndSkySystem {
  skyMesh: THREE.Mesh;
  skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uStarIntensity: { value: number };
    uCloudCover: { value: number };
    uTime: { value: number };
    uCloudTex: { value: THREE.DataTexture };
    uCloudLayers: { value: number };
  };
  rainPoints: THREE.Points;
  setRainQuality: (fraction: number) => void;
  setSkyQuality: (highDetail: boolean) => void;
  updateWeather: (
    dt: number,
    elapsed: number,
    weather: WeatherType,
    centerPos: THREE.Vector3,
    isInterior: boolean,
  ) => number;
  dispose: () => void;
}

/**
 * Generates a seamless tileable 256x256 procedural FBM cloud density DataTexture once at startup,
 * eliminating expensive 15-octave per-pixel FBM loops from the sky fragment shader (~10x faster).
 */
function createTileableCloudNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);

  const hash2 = (ix: number, iy: number, period: number): number => {
    const wx = ((ix % period) + period) % period;
    const wy = ((iy % period) + period) % period;
    const s = Math.sin(wx * 127.1 + wy * 311.7) * 43758.5453123;
    return s - Math.floor(s);
  };

  const tileNoise = (u: number, v: number, period: number): number => {
    const x = u * period;
    const y = v * period;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, period);
    const b = hash2(ix + 1, iy, period);
    const c = hash2(ix, iy + 1, period);
    const d = hash2(ix + 1, iy + 1, period);
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // 4-octave tileable FBM in R channel + directional detail in G channel
      const fbm =
        tileNoise(u, v, 4) * 0.5 +
        tileNoise(u + 0.13, v + 0.29, 8) * 0.25 +
        tileNoise(u + 0.37, v + 0.11, 16) * 0.15 +
        tileNoise(u + 0.61, v + 0.43, 32) * 0.1;
      const wisps =
        tileNoise(u * 2, v * 2, 8) * 0.6 +
        tileNoise(u * 2 + 0.25, v * 2 + 0.5, 16) * 0.4;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round(THREE.MathUtils.clamp(fbm, 0, 1) * 255);
      data[idx + 1] = Math.round(THREE.MathUtils.clamp(wisps, 0, 1) * 255);
      data[idx + 2] = data[idx];
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function createRainStreakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 32, 64);

  ctx.save();
  ctx.translate(16, 32);
  ctx.rotate(-0.09);
  const grad = ctx.createLinearGradient(0, -28, 0, 28);
  grad.addColorStop(0.0, 'rgba(220, 240, 255, 0.0)');
  grad.addColorStop(0.28, 'rgba(220, 240, 255, 0.48)');
  grad.addColorStop(0.65, 'rgba(240, 249, 255, 0.92)');
  grad.addColorStop(1.0, 'rgba(240, 249, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(0, 0, 1.8, 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWeatherAndSky(scene: THREE.Scene, isSoftwareGl: boolean): WeatherAndSkySystem {
  const cloudTex = createTileableCloudNoiseTexture();
  const rainStreakTex = createRainStreakTexture();

  const skyUniforms = {
    uTopColor: { value: new THREE.Color(0x1f3668) },
    uHorizonColor: { value: new THREE.Color(0xe68b76) },
    uSunDir: { value: new THREE.Vector3(0.6, 0.3, -0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffc98b) },
    uStarIntensity: { value: 0.0 },
    uCloudCover: { value: 0.44 },
    uTime: { value: 0.0 },
    uCloudTex: { value: cloudTex },
    uCloudLayers: { value: isSoftwareGl ? 1.0 : 2.0 },
  };

  // High-FPS Rayleigh/Mie Atmospheric Scattering + Texture-Backed Volumetric Cloud Strata
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uTopColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uStarIntensity;
      uniform float uCloudCover;
      uniform float uTime;
      uniform sampler2D uCloudTex;
      uniform float uCloudLayers;
      varying vec3 vWorldDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rayleigh vertical atmospheric gradient
        vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.54));

        // Mie forward scattering lobe + solar disc + horizon haze
        vec3 sunN = normalize(uSunDir);
        float sunDot = max(dot(dir, sunN), 0.0);
        float mie = pow(sunDot, 5.0) * 0.30 + pow(sunDot, 28.0) * 0.52;
        float horizonHaze = exp(-abs(dir.y) * 9.0) * (0.24 + 0.40 * pow(sunDot, 2.0));
        col += uSunColor * (mie + horizonHaze * 0.34);
        col += uSunColor * smoothstep(0.9972, 0.9994, sunDot) * 2.2;

        // Subtle Lunar disc opposite sun at night
        if (uStarIntensity > 0.1) {
          vec3 moonDir = normalize(vec3(-sunN.x, max(0.28, -sunN.y), -sunN.z));
          float moonDot = max(dot(dir, moonDir), 0.0);
          col += vec3(0.76, 0.85, 1.0) * smoothstep(0.9975, 0.9991, moonDot) * uStarIntensity * 1.4;
          col += vec3(0.28, 0.38, 0.6) * pow(moonDot, 16.0) * uStarIntensity * 0.38;
        }

        float starMask = 1.0;

        // Pre-baked Texture-Sampled Volumetric Cloud Strata (O(1) per fragment!)
        if (dir.y > 0.015) {
          vec2 uv = dir.xz / (dir.y + 0.16);
          vec2 drift1 = uv * 0.16 + vec2(uTime * 0.0028, uTime * 0.0014);
          vec4 sample1 = texture2D(uCloudTex, drift1);
          float rawCloud = sample1.r * 0.72 + sample1.g * 0.28;
          float shadowTap = sample1.r;

          if (uCloudLayers > 1.5) {
            vec2 drift2 = uv * 0.32 + vec2(-uTime * 0.002, uTime * 0.0034);
            float wisp2 = texture2D(uCloudTex, drift2).g;
            rawCloud = rawCloud * 0.74 + wisp2 * 0.26;
            shadowTap = texture2D(uCloudTex, drift1 + sunN.xz * 0.025).r;
          }

          float density = smoothstep(1.0 - uCloudCover - 0.16, 1.0 - uCloudCover + 0.22, rawCloud);
          float anvil = smoothstep(0.32, 0.88, density);
          float lit = clamp(1.08 - (shadowTap - sample1.r) * 2.8 - anvil * 0.18, 0.20, 1.0);
          float silverLining = pow(sunDot, 7.0) * (1.0 - density * 0.62) * 1.15;
          float goldenWarmth = 1.0 - smoothstep(-0.04, 0.42, sunN.y);
          float underbellyRim = pow(sunDot, 2.5) * goldenWarmth * (1.0 - anvil * 0.5) * 0.42;

          vec3 cloudLitBase = mix(uHorizonColor * 1.18, vec3(0.99, 0.97, 0.99), 0.58)
            + uSunColor * (silverLining + underbellyRim);
          vec3 cloudShadowBase = mix(uTopColor * 0.44, vec3(0.16, 0.20, 0.27), 0.52);
          vec3 cloudCol = mix(cloudShadowBase, cloudLitBase, lit);

          float horizonFade = smoothstep(0.015, 0.20, dir.y);
          float alpha = density * horizonFade * 0.94;
          col = mix(col, cloudCol, alpha);
          starMask = 1.0 - alpha;
        }

        // Crisp Night Starfield + Milky Way Band
        if (uStarIntensity > 0.01 && dir.y > 0.04) {
          float mw = texture2D(uCloudTex, dir.xz * 0.45 + vec2(dir.y * 0.5)).r;
          col += vec3(0.14, 0.18, 0.3) * mw * mw * uStarIntensity * starMask * smoothstep(0.04, 0.4, dir.y);
          vec3 grid = floor(dir * 270.0);
          float n = hash(grid);
          if (n > 0.992) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 3.0 + n * 120.0);
            col += vec3(0.95, 0.97, 1.0) * uStarIntensity * starMask * twinkle * smoothstep(0.04, 0.28, dir.y);
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1050, 24, 14), skyMat);
  scene.add(skyMesh);

  // GPU-Friendly Rain Particle System
  const rainCount = isSoftwareGl ? 480 : 1800;
  const rainPos = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 64;
    rainPos[i * 3 + 1] = Math.random() * 28;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 64;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0xd8edff,
    map: rainStreakTex,
    size: 0.44,
    transparent: true,
    opacity: 0.64,
    alphaTest: 0.01,
    depthWrite: false,
  });
  const rainPoints = new THREE.Points(rainGeo, rainMat);
  rainPoints.visible = false;
  rainPoints.frustumCulled = false;
  scene.add(rainPoints);

  let lightningTimer = 6.0;
  let lightningFlash = 0;
  let activeRainCount = rainCount;

  const setRainQuality = (fraction: number) => {
    activeRainCount = Math.max(100, Math.round(rainCount * THREE.MathUtils.clamp(fraction, 0.15, 1)));
    rainGeo.setDrawRange(0, activeRainCount);
  };

  const setSkyQuality = (highDetail: boolean) => {
    skyUniforms.uCloudLayers.value = highDetail && !isSoftwareGl ? 2.0 : 1.0;
  };

  const updateWeather = (
    dt: number,
    elapsed: number,
    weather: WeatherType,
    centerPos: THREE.Vector3,
    isInterior: boolean,
  ) => {
    skyMesh.position.copy(centerPos);
    skyUniforms.uTime.value = elapsed;

    const targetClouds = weather === 'storm' ? 0.88 : weather === 'rain' ? 0.74 : 0.42;
    skyUniforms.uCloudCover.value = THREE.MathUtils.lerp(
      skyUniforms.uCloudCover.value,
      targetClouds,
      1 - Math.exp(-1.5 * dt),
    );

    if (weather === 'clear' || isInterior) {
      rainPoints.visible = false;
      lightningFlash = Math.max(0, lightningFlash - dt * 4);
      return lightningFlash;
    }

    rainPoints.visible = true;
    const isStorm = weather === 'storm';
    rainMat.opacity = isStorm ? 0.74 : 0.46;

    const fallSpeed = isStorm ? 36 : 25;
    const windX = isStorm ? -6.8 : -2.0;
    const posAttr = rainGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const cx = centerPos.x;
    const cy = centerPos.y;
    const cz = centerPos.z;

    for (let i = 0; i < activeRainCount; i++) {
      const idx = i * 3;
      let rx = arr[idx] + windX * dt;
      let ry = arr[idx + 1] - fallSpeed * dt;
      let rz = arr[idx + 2];

      if (ry < 0) {
        ry = cy + 26 + Math.random() * 4;
        rx = cx + (Math.random() - 0.5) * 64;
        rz = cz + (Math.random() - 0.5) * 64;
      }
      rx = cx + ((((rx - cx + 32) % 64) + 64) % 64) - 32;
      rz = cz + ((((rz - cz + 32) % 64) + 64) % 64) - 32;

      arr[idx] = rx;
      arr[idx + 1] = ry;
      arr[idx + 2] = rz;
    }
    posAttr.needsUpdate = true;

    if (isStorm) {
      lightningTimer -= dt;
      if (lightningTimer <= 0) {
        lightningTimer = 5 + Math.random() * 9;
        lightningFlash = 1.0;
      }
    }
    lightningFlash = Math.max(0, lightningFlash - dt * 3.8);
    return lightningFlash;
  };

  return {
    skyMesh,
    skyUniforms,
    rainPoints,
    setRainQuality,
    setSkyQuality,
    updateWeather,
    dispose: () => {
      cloudTex.dispose();
      rainStreakTex.dispose();
      skyMat.dispose();
      skyMesh.geometry.dispose();
      rainGeo.dispose();
      rainMat.dispose();
    },
  };
}
