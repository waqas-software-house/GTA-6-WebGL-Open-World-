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
  };
  rainPoints: THREE.Points;
  setRainQuality: (fraction: number) => void;
  updateWeather: (
    dt: number,
    elapsed: number,
    weather: WeatherType,
    centerPos: THREE.Vector3,
    isInterior: boolean,
  ) => number;
  dispose: () => void;
}

export function createWeatherAndSky(scene: THREE.Scene, isSoftwareGl: boolean): WeatherAndSkySystem {
  const skyUniforms = {
    uTopColor: { value: new THREE.Color(0x1f3668) },
    uHorizonColor: { value: new THREE.Color(0xe68b76) },
    uSunDir: { value: new THREE.Vector3(0.6, 0.3, -0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffc98b) },
    uStarIntensity: { value: 0.0 },
    uCloudCover: { value: 0.44 },
    uTime: { value: 0.0 },
  };

  // Photorealistic Rayleigh/Mie Atmospheric Scattering + Volumetric FBM Cloud Strata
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
      varying vec3 vWorldDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float hash2(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash2(i);
        float b = hash2(i + vec2(1.0, 0.0));
        float c = hash2(i + vec2(0.0, 1.0));
        float d = hash2(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbmClouds(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise2(p);
          p = rot * p * 2.03;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rayleigh vertical atmospheric gradient
        vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.52));

        // Mie forward scattering lobe + crisp solar corona + horizon golden belt
        vec3 sunN = normalize(uSunDir);
        float sunDot = max(dot(dir, sunN), 0.0);
        float mie = pow(sunDot, 5.0) * 0.32 + pow(sunDot, 28.0) * 0.55;
        float horizonHaze = exp(-abs(dir.y) * 9.0) * (0.28 + 0.42 * pow(sunDot, 2.0));
        col += uSunColor * (mie + horizonHaze * 0.35);
        col += uSunColor * smoothstep(0.9972, 0.9994, sunDot) * 2.4;

        // Subtle Lunar disc opposite sun at night
        if (uStarIntensity > 0.1) {
          vec3 moonDir = normalize(vec3(-sunN.x, max(0.28, -sunN.y), -sunN.z));
          float moonDot = max(dot(dir, moonDir), 0.0);
          col += vec3(0.75, 0.84, 1.0) * smoothstep(0.9975, 0.9991, moonDot) * uStarIntensity * 1.4;
          col += vec3(0.28, 0.38, 0.6) * pow(moonDot, 16.0) * uStarIntensity * 0.4;
        }

        float starMask = 1.0;

        // Dual-layer Volumetric Cloud Strata with backlit silver-lining & sunset bounce
        if (dir.y > 0.015) {
          vec2 uv = dir.xz / (dir.y + 0.14);
          vec2 drift1 = uv * 0.68 + vec2(uTime * 0.011, uTime * 0.006);
          vec2 drift2 = uv * 1.48 + vec2(-uTime * 0.008, uTime * 0.015);

          float d1 = fbmClouds(drift1);
          float d2 = fbmClouds(drift2);
          float rawCloud = d1 * 0.65 + d2 * 0.35;
          float density = smoothstep(1.0 - uCloudCover - 0.16, 1.0 - uCloudCover + 0.24, rawCloud);

          // Self-shadowing directional raymarch approximation toward sun
          float shadowSample = fbmClouds(drift1 + sunN.xz * 0.16);
          float lit = clamp(1.12 - (shadowSample - d1) * 2.7, 0.18, 1.0);
          float silverLining = pow(sunDot, 7.0) * (1.0 - density * 0.68) * 1.1;

          vec3 cloudLitBase = mix(uHorizonColor * 1.18, vec3(0.98, 0.97, 0.99), 0.58) + uSunColor * silverLining;
          vec3 cloudShadowBase = mix(uTopColor * 0.45, vec3(0.18, 0.21, 0.28), 0.55);
          vec3 cloudCol = mix(cloudShadowBase, cloudLitBase, lit);

          float horizonFade = smoothstep(0.015, 0.22, dir.y);
          float alpha = density * horizonFade * 0.94;
          col = mix(col, cloudCol, alpha);
          starMask = 1.0 - alpha;
        }

        // Crisp Night Starfield + Milky Way Band
        if (uStarIntensity > 0.01 && dir.y > 0.04) {
          float mw = fbmClouds(dir.xz * 1.2 + vec2(dir.y * 2.0));
          col += vec3(0.14, 0.18, 0.3) * pow(mw, 2.2) * uStarIntensity * starMask * smoothstep(0.04, 0.4, dir.y);
          vec3 grid = floor(dir * 290.0);
          float n = hash(grid);
          if (n > 0.992) {
            float twinkle = 0.6 + 0.4 * sin(uTime * 3.2 + n * 120.0);
            col += vec3(0.95, 0.97, 1.0) * uStarIntensity * starMask * twinkle * smoothstep(0.04, 0.28, dir.y);
          }
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1050, 32, 20), skyMat);
  scene.add(skyMesh);

  // GPU-Friendly Rain Particle System
  const rainCount = isSoftwareGl ? 600 : 2200;
  const rainPos = new Float32Array(rainCount * 3);
  for (let i = 0; i < rainCount; i++) {
    rainPos[i * 3] = (Math.random() - 0.5) * 68;
    rainPos[i * 3 + 1] = Math.random() * 28;
    rainPos[i * 3 + 2] = (Math.random() - 0.5) * 68;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainMat = new THREE.PointsMaterial({
    color: 0xcbe7ff,
    size: 0.22,
    transparent: true,
    opacity: 0.55,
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
    activeRainCount = Math.max(120, Math.round(rainCount * THREE.MathUtils.clamp(fraction, 0.15, 1)));
    rainGeo.setDrawRange(0, activeRainCount);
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
        rx = cx + (Math.random() - 0.5) * 68;
        rz = cz + (Math.random() - 0.5) * 68;
      }
      rx = cx + ((((rx - cx + 34) % 68) + 68) % 68) - 34;
      rz = cz + ((((rz - cz + 34) % 68) + 68) % 68) - 34;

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
    updateWeather,
    dispose: () => {
      skyMat.dispose();
      skyMesh.geometry.dispose();
      rainGeo.dispose();
      rainMat.dispose();
    },
  };
}
