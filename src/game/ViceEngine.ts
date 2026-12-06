import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { soundEngine } from './audio';
import {
  CharacterAnimState,
  CharacterRig,
  createAnimState,
  createCharacterRig,
  updateCharacterAnimation,
} from './character';
import { BuildingFootprint, CityWorld, createCityWorld } from './city';
import { createGltfAssetLibrary, GltfAssetLibrary } from './gltfAssets';
import { MissionManager } from './missions';
import { spawnNpcs } from './npcs';
import {
  clampCameraOutsideBuildings,
  getSupportHeightAt,
  resolveCylinderStaticCollisions,
  updateDynamicProps,
} from './physics';
import {
  createEquirectSkyReflectionTexture,
  createProceduralTextures,
  ProceduralTextureSet,
} from './textures';
import {
  GameMode,
  HudSnapshot,
  InputState,
  MinimapEntity,
  NpcData,
  TimeOfDay,
  VehicleData,
  WeatherType,
} from './types';
import { spawnVehicles, updateVehicles } from './vehicles';
import { VfxPool } from './vfx';
import { createWeatherAndSky, WeatherAndSkySystem } from './weather';

const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camFinal = new THREE.Vector3();
const _camRayDir = new THREE.Vector3();
const _moveVec = new THREE.Vector3();
const _punchCenter = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _cTop = new THREE.Color();
const _cHor = new THREE.Color();
const _cSun = new THREE.Color();

const CINEMATIC_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedBlur: { value: 0.0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uSpeedBlur;
    varying vec2 vUv;

    void main() {
      vec2 dir = vUv - vec2(0.5);
      float dist = length(dir);
      vec3 col = texture2D(tDiffuse, vUv).rgb;

      if (uSpeedBlur > 0.005) {
        float strength = uSpeedBlur * smoothstep(0.18, 0.72, dist) * 0.018;
        vec3 acc = col;
        acc += texture2D(tDiffuse, vUv - dir * strength * 0.45).rgb;
        acc += texture2D(tDiffuse, vUv - dir * strength * 0.9).rgb;
        acc += texture2D(tDiffuse, vUv - dir * strength * 1.35).rgb;
        col = acc * 0.25;
      }

      // Subtle natural cinema vignette & shadow-lift S-curve
      float vig = 1.0 - smoothstep(0.52, 0.98, dist) * 0.16;
      col *= vig;
      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

type SkyEnvKey = 'dawn' | 'noon' | 'sunset' | 'night';

export class ViceEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private gradePass: ShaderPass | null = null;
  private isSoftwareGl: boolean;
  private textures: ProceduralTextureSet;
  private gltfAssets: GltfAssetLibrary | null = null;
  private city: CityWorld | null = null;
  private weatherSys: WeatherAndSkySystem;
  private missions: MissionManager;
  private vfx: VfxPool;
  private envRTs: Record<SkyEnvKey, THREE.WebGLRenderTarget>;
  private activeEnvKey: SkyEnvKey = 'sunset';
  private worldReady = false;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private headlightSpot: THREE.SpotLight;

  private playerRig: CharacterRig;
  private playerAnim: CharacterAnimState;
  private playerPos = new THREE.Vector3(0, 0.16, 22);
  private playerVel = new THREE.Vector3();
  private playerHeading = Math.PI;
  private isGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;

  private health = 100;
  private maxHealth = 100;
  private armor = 50;
  private stamina = 100;
  private cash = 1500;
  private wantedLevel = 0;
  private wantedTimer = 0;
  private comboCount = 0;
  private comboResetTimer = 0;
  private actionLabel = '';
  private actionLabelTimer = 0;

  private vehicles: VehicleData[] = [];
  private activeVehicle: VehicleData | null = null;
  private npcs: NpcData[] = [];
  private updateNpcsFn: ReturnType<typeof spawnNpcs>['updateNpcs'] | null = null;

  private camYaw = Math.PI * 2;
  private camPitch = 0.24;
  private camSmoothYaw = Math.PI * 2;
  private camSmoothPitch = 0.24;
  private camZoom = 1.0;
  private camTargetZoom = 1.0;
  private camSmoothArmBase = 4.25;
  private camSmoothLookHeight = 1.52;
  private camCollisionDist = 4.25;
  private camUserOrbitTimer = 0;
  private camVehicleAlignBoost = 0;
  private reverseHoldTimer = 0;
  private camSmoothPos = new THREE.Vector3(0, 2.75, 26.2);
  private camSmoothTarget = new THREE.Vector3(0, 1.68, 22);
  private lastSpeedNorm = 0;

  private input: InputState;
  private mode: GameMode = 'menu';
  private timeOfDay: TimeOfDay = 'sunset';
  private clockHour = 18.2;
  private weather: WeatherType = 'clear';
  private lastLightningFlash = 0;

  private clock = new THREE.Clock();
  private frameId = 0;
  private disposed = false;
  private hudEmitTimer = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;

  private onHudUpdate: (snap: HudSnapshot) => void;
  private onContextLostCb: (lost: boolean) => void;
  private onWorldReadyCb?: (buildings: BuildingFootprint[]) => void;

  constructor(
    container: HTMLElement,
    input: InputState,
    onHudUpdate: (snap: HudSnapshot) => void,
    onContextLost: (lost: boolean) => void,
    onWorldReady?: (buildings: BuildingFootprint[]) => void,
  ) {
    this.container = container;
    this.input = input;
    this.onHudUpdate = onHudUpdate;
    this.onContextLostCb = onContextLost;
    this.onWorldReadyCb = onWorldReady;

    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.15, 1400);

    // Pre-bake 4 procedural equirectangular sky PMREM environment maps for realistic reflections
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    pmremGenerator.compileEquirectangularShader();
    const bakeEnv = (
      top: number,
      hor: number,
      sun: number,
      elev: number,
      gnd: number,
    ): THREE.WebGLRenderTarget => {
      const tex = createEquirectSkyReflectionTexture(
        new THREE.Color(top),
        new THREE.Color(hor),
        new THREE.Color(sun),
        elev,
        new THREE.Color(gnd),
      );
      const rt = pmremGenerator.fromEquirectangular(tex);
      tex.dispose();
      return rt;
    };
    this.envRTs = {
      dawn: bakeEnv(0x273c75, 0xf29f85, 0xffbe7b, 0.25, 0x3b2f35),
      noon: bakeEnv(0x2255a4, 0xa2d6f9, 0xfff8e7, 0.85, 0x454f46),
      sunset: bakeEnv(0x2d3266, 0xe8836b, 0xff9b5e, 0.2, 0x45302d),
      night: bakeEnv(0x090f24, 0x162244, 0x7a96d9, 0.35, 0x12151e),
    };
    pmremGenerator.dispose();
    this.scene.environment = this.envRTs.sunset.texture;

    this.sunLight = new THREE.DirectionalLight(0xffae73, 2.75);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    const d = 56;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 250;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.022;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.hemiLight = new THREE.HemisphereLight(0x9ab0ff, 0x5c3e3a, 1.0);
    this.scene.add(this.hemiLight);

    this.rimLight = new THREE.DirectionalLight(0x7dd3fc, 0.48);
    this.rimLight.position.set(-40, 25, 50);
    this.scene.add(this.rimLight);

    // Dynamic Vehicle Headlight SpotLight (non-shadow-casting for max FPS)
    this.headlightSpot = new THREE.SpotLight(0xeef6ff, 0, 56, Math.PI / 5.5, 0.45, 1.3);
    this.headlightSpot.castShadow = false;
    this.scene.add(this.headlightSpot);
    this.scene.add(this.headlightSpot.target);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.weatherSys = createWeatherAndSky(this.scene, this.isSoftwareGl);
    this.missions = new MissionManager(this.scene);
    this.vfx = new VfxPool(this.scene);

    this.playerRig = createCharacterRig(this.textures, this.isSoftwareGl);
    this.playerAnim = createAnimState();
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerHeading;
    this.scene.add(this.playerRig.root);

    this.scene.fog = new THREE.FogExp2(0xd98374, 0.0021);
    this.updateSkyAndLighting(0, 0);

    // Hardware GPU Post-Processing Composer (Bloom + Velocity Motion Blur + Filmic Output)
    if (!this.isSoftwareGl) {
      const composer = new EffectComposer(this.renderer);
      composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      composer.setSize(width, height);
      composer.addPass(new RenderPass(this.scene, this.camera));

      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(width, height),
        0.36, // subtle calibrated strength
        0.48, // radius
        0.88, // threshold (only emissive signage, lights, sun corona)
      );
      composer.addPass(bloomPass);

      const gradePass = new ShaderPass(CINEMATIC_GRADE_SHADER);
      composer.addPass(gradePass);
      this.gradePass = gradePass;

      composer.addPass(new OutputPass());
      this.composer = composer;
    }

    window.addEventListener('resize', this.handleResize);
    this.clock.start();
    this.tick();

    void this.initWorldAsync();
  }

  private async initWorldAsync(): Promise<void> {
    const library = await createGltfAssetLibrary();
    if (this.disposed) {
      library.dispose();
      return;
    }
    this.gltfAssets = library;
    this.city = createCityWorld(this.textures, library, this.isSoftwareGl);
    this.scene.add(this.city.root);

    this.playerPos.y = this.city.groundHeightAt(this.playerPos.x, this.playerPos.z);
    this.playerRig.root.position.copy(this.playerPos);
    this.camSmoothTarget.set(
      this.playerPos.x,
      this.playerPos.y + this.camSmoothLookHeight,
      this.playerPos.z,
    );
    if (this.mode === 'playing') {
      this.resetCameraBehindPlayer(true);
    }

    this.vehicles = spawnVehicles(
      this.scene,
      library,
      this.textures,
      this.isSoftwareGl,
      this.city.groundHeightAt,
    );

    const npcSystem = spawnNpcs(
      this.scene,
      this.textures,
      this.isSoftwareGl,
      this.city.groundHeightAt,
    );
    this.npcs = npcSystem.npcs;
    this.updateNpcsFn = npcSystem.updateNpcs;
    this.city.updateStreaming(this.camera, this.playerPos);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.worldReady = true;
    this.onWorldReadyCb?.(this.city.buildings);
  }

  public getBuildings(): BuildingFootprint[] {
    return this.city?.buildings ?? [];
  }

  public setMode(mode: GameMode): void {
    const prevMode = this.mode;
    this.mode = mode;
    if (mode === 'playing' && prevMode === 'menu') {
      this.resetCameraBehindPlayer(true);
    }
    if (mode !== 'playing') {
      soundEngine.updateVehicleEngine(false, null, 0, 0);
    }
  }

  public setTimeOfDay(tod: TimeOfDay): void {
    this.timeOfDay = tod;
    if (tod === 'dawn') this.clockHour = 6.25;
    else if (tod === 'noon') this.clockHour = 13.0;
    else if (tod === 'sunset') this.clockHour = 18.25;
    else if (tod === 'night') this.clockHour = 23.0;
  }

  public setWeather(w: WeatherType): void {
    this.weather = w;
  }

  public cycleMission(): void {
    const title = this.missions.cycleMission();
    this.setActionLabel(`Mission: ${title}`);
  }

  public cycleCameraZoom(): void {
    const presets = [
      { zoom: 0.78, label: 'Camera: Close' },
      { zoom: 1.0, label: 'Camera: Standard' },
      { zoom: 1.38, label: 'Camera: Wide' },
    ];
    let nearestIdx = 1;
    let bestDiff = Infinity;
    for (let i = 0; i < presets.length; i++) {
      const d = Math.abs(this.camTargetZoom - presets[i].zoom);
      if (d < bestDiff) {
        bestDiff = d;
        nearestIdx = i;
      }
    }
    const next = presets[(nearestIdx + 1) % presets.length];
    this.camTargetZoom = next.zoom;
    this.setActionLabel(next.label);
  }

  public resetCameraBehindPlayer(snap = false): void {
    const targetHeading = this.activeVehicle ? this.activeVehicle.heading : this.playerHeading;
    const desiredYaw = targetHeading + Math.PI;
    const isAir =
      this.activeVehicle?.kind === 'helicopter' || this.activeVehicle?.kind === 'airplane';
    const desiredPitch = isAir ? 0.30 : 0.24;

    this.camYaw = desiredYaw;
    this.camPitch = desiredPitch;
    this.camUserOrbitTimer = 0;
    this.camVehicleAlignBoost = 0;
    this.reverseHoldTimer = 0;

    if (snap) {
      const kind = this.activeVehicle?.kind;
      const isHeavy = kind === 'truck' || kind === 'bus';
      const armBase =
        kind === 'airplane'
          ? 14.5
          : kind === 'helicopter'
            ? 11.2
            : isHeavy
              ? 10.6
              : kind === 'car'
                ? 6.4
                : kind === 'motorcycle'
                  ? 4.9
                  : 4.25;
      const lookHeight =
        kind === 'airplane'
          ? 2.5
          : kind === 'helicopter'
            ? 2.2
            : isHeavy
              ? 2.35
              : this.activeVehicle
                ? 1.55
                : 1.52;

      this.camSmoothYaw = desiredYaw;
      this.camSmoothPitch = desiredPitch;
      this.camSmoothArmBase = armBase;
      this.camSmoothLookHeight = lookHeight;
      this.camZoom = this.camTargetZoom;
      this.camCollisionDist = armBase * this.camZoom;
      this.camSmoothTarget.set(
        this.playerPos.x,
        this.playerPos.y + lookHeight,
        this.playerPos.z,
      );
      this.updateCamera(1 / 60, 0, true);
    }
  }

  public respawnPlayer(): void {
    if (this.activeVehicle) {
      this.activeVehicle.occupiedByPlayer = false;
      this.activeVehicle = null;
      this.playerRig.root.visible = true;
    }
    const gy = this.city ? this.city.groundHeightAt(0, 22) : 0.16;
    this.playerPos.set(0, gy, 22);
    this.playerVel.set(0, 0, 0);
    this.playerHeading = Math.PI;
    this.health = this.maxHealth;
    this.armor = 50;
    this.stamina = 100;
    this.wantedLevel = 0;
    this.resetCameraBehindPlayer(true);
  }

  private updateSkyAndLighting(dt: number, lightningFlash: number): void {
    if (this.timeOfDay === 'auto' && this.mode === 'playing') {
      this.clockHour = (this.clockHour + dt * 0.085) % 24;
    }

    const desiredEnv: SkyEnvKey =
      this.clockHour >= 5 && this.clockHour < 8.5
        ? 'dawn'
        : this.clockHour >= 8.5 && this.clockHour < 16.5
          ? 'noon'
          : this.clockHour >= 16.5 && this.clockHour < 20
            ? 'sunset'
            : 'night';
    if (desiredEnv !== this.activeEnvKey) {
      this.activeEnvKey = desiredEnv;
      this.scene.environment = this.envRTs[desiredEnv].texture;
    }

    const sunAngle = ((this.clockHour - 6) / 24) * Math.PI * 2;
    const elev = Math.sin(sunAngle);
    const sunX = Math.cos(sunAngle) * 85;
    const sunY = Math.max(14, Math.abs(elev) * 95 + 16);
    const sunZ = -48;

    const dayFactor = THREE.MathUtils.clamp((elev + 0.15) / 0.85, 0, 1);
    const goldenFactor = THREE.MathUtils.clamp(1 - Math.abs(elev) * 2.6, 0, 1);
    const nightFactor = THREE.MathUtils.clamp((-elev + 0.1) / 0.45, 0, 1);

    _cTop
      .setHex(0x0b1126)
      .lerp(new THREE.Color(0x2d4b8e), dayFactor)
      .lerp(new THREE.Color(0x3f2e63), goldenFactor * 0.55);

    _cHor
      .setHex(0x111833)
      .lerp(new THREE.Color(0x9bd3f2), dayFactor)
      .lerp(new THREE.Color(0xe68872), goldenFactor * 0.85);

    const isRain = this.weather !== 'clear';
    if (isRain) {
      const overcast = new THREE.Color(nightFactor > 0.5 ? 0x161c28 : 0x566475);
      _cTop.lerp(overcast, 0.55);
      _cHor.lerp(overcast, 0.65);
    }

    if (lightningFlash > 0.05) {
      _cTop.lerp(new THREE.Color(0xdbeafe), lightningFlash * 0.7);
      _cHor.lerp(new THREE.Color(0xeff6ff), lightningFlash * 0.65);
    }

    this.weatherSys.skyUniforms.uTopColor.value.copy(_cTop);
    this.weatherSys.skyUniforms.uHorizonColor.value.copy(_cHor);
    this.weatherSys.skyUniforms.uSunDir.value.set(sunX, elev * 85, sunZ).normalize();
    this.weatherSys.skyUniforms.uStarIntensity.value = isRain ? 0 : nightFactor * 0.95;

    _cSun
      .setHex(0x818cf8)
      .lerp(new THREE.Color(0xfff5e0), dayFactor)
      .lerp(new THREE.Color(0xff9c63), goldenFactor * 0.8);
    this.weatherSys.skyUniforms.uSunColor.value.copy(_cSun);

    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(_cHor);
    fog.density = this.weather === 'storm' ? 0.0042 : this.weather === 'rain' ? 0.0032 : 0.0019;

    this.sunLight.color.copy(_cSun);
    this.sunLight.intensity =
      (0.85 + dayFactor * 2.1) * (isRain ? 0.55 : 1.0) + lightningFlash * 2.8;

    this.hemiLight.color.copy(_cTop).lerp(new THREE.Color(0xffffff), 0.25);
    this.hemiLight.groundColor.setHex(nightFactor > 0.5 ? 0x18181b : 0x5c463d);
    this.hemiLight.intensity = 0.72 + dayFactor * 0.48 + lightningFlash * 1.2;

    if (this.city) {
      this.city.oceanUniforms.uSkyHorizon.value.copy(_cHor);
      this.city.oceanUniforms.uSunDir.value.copy(this.weatherSys.skyUniforms.uSunDir.value);
      this.city.oceanUniforms.uSunColor.value.copy(_cSun);

      const nightGlow = THREE.MathUtils.clamp(nightFactor + goldenFactor * 0.45, 0.15, 1.0);
      for (const m of this.city.windowEmissiveMaterials) {
        m.emissiveIntensity = 0.12 + nightGlow * 1.35;
      }
      for (const m of this.city.neonMaterials) {
        m.emissiveIntensity = 0.7 + nightGlow * 2.0;
      }
      for (const m of this.city.streetLampMaterials) {
        m.emissiveIntensity = 0.3 + nightGlow * 2.2;
      }

      const targetRough = isRain ? 0.16 : 0.84;
      const targetMetal = isRain ? 0.32 : 0.08;
      this.city.asphaltMat.roughness = THREE.MathUtils.lerp(
        this.city.asphaltMat.roughness,
        targetRough,
        1 - Math.exp(-2 * dt),
      );
      this.city.asphaltMat.metalness = THREE.MathUtils.lerp(
        this.city.asphaltMat.metalness,
        targetMetal,
        1 - Math.exp(-2 * dt),
      );
    }

    // Active Vehicle Headlight / Searchlight beam at dusk, night, or rain
    if (this.activeVehicle && (nightFactor > 0.25 || goldenFactor > 0.4 || isRain)) {
      const v = this.activeVehicle;
      const fwdX = Math.sin(v.heading);
      const fwdZ = Math.cos(v.heading);
      this.headlightSpot.position.set(v.position.x + fwdX * 1.6, v.position.y + 1.1, v.position.z + fwdZ * 1.6);
      this.headlightSpot.target.position.set(
        v.position.x + fwdX * 26,
        Math.max(0, v.position.y - (v.kind === 'helicopter' || v.kind === 'airplane' ? 4 : 0.6)),
        v.position.z + fwdZ * 26,
      );
      this.headlightSpot.intensity = nightFactor > 0.3 ? 34 : 18;
    } else {
      this.headlightSpot.intensity = 0;
    }

    const snapX = Math.round(this.playerPos.x * 2) * 0.5;
    const snapZ = Math.round(this.playerPos.z * 2) * 0.5;
    this.sunLight.target.position.set(snapX, this.playerPos.y, snapZ);
    this.sunLight.position.set(snapX + sunX, this.playerPos.y + sunY, snapZ + sunZ);
  }

  private handleContextLost = (e: Event) => {
    e.preventDefault();
    this.onContextLostCb(true);
  };

  private handleContextRestored = () => {
    this.onContextLostCb(false);
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2);
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(pr);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
    }
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    gl.flush();
    if (!sync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const poll = () => {
      if (this.disposed) return;
      const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = () => {
    if (this.disposed) return;

    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    const elapsed = this.clock.elapsedTime;

    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    if (this.city) {
      this.city.oceanUniforms.uTime.value = elapsed;
      this.city.radarDish.rotation.y = elapsed * 1.4;
      this.city.fountainJet.scale.y = 0.85 + Math.sin(elapsed * 8) * 0.22;
      this.city.updateStreaming(this.camera, this.playerPos);
    }

    const interior = this.city ? this.city.getInteriorAt(this.playerPos.x, this.playerPos.z) : null;
    const flash = this.weatherSys.updateWeather(
      dt,
      elapsed,
      this.weather,
      this.playerPos,
      Boolean(interior),
    );
    if (flash > 0.85 && this.lastLightningFlash <= 0.85 && this.mode === 'playing') {
      soundEngine.playThunder();
    }
    this.lastLightningFlash = flash;

    this.updateSkyAndLighting(dt, flash);

    if (this.mode === 'menu') {
      this.camYaw += dt * 0.14;
      this.camPitch = 0.24;
      this.lastSpeedNorm = 0;
      updateCharacterAnimation(
        this.playerRig,
        this.playerAnim,
        dt,
        elapsed,
        0,
        0,
        true,
        false,
        false,
      );
      if (this.worldReady) this.updatePickups(dt, elapsed);
      this.updateCamera(dt, 0);
    } else if (this.mode === 'playing' && this.worldReady && this.city) {
      this.stepSimulation(dt, elapsed, Boolean(interior));
    }

    if (this.gradePass) {
      const targetBlur = this.mode === 'playing' && this.activeVehicle ? Math.max(0, (this.lastSpeedNorm - 0.38) * 1.4) : 0;
      this.gradePass.uniforms.uSpeedBlur.value = THREE.MathUtils.lerp(
        this.gradePass.uniforms.uSpeedBlur.value,
        targetBlur,
        1 - Math.exp(-8 * dt),
      );
    }

    if (this.composer && !this.isSoftwareGl) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.05) {
      this.hudEmitTimer = 0;
      this.emitHudSnapshot(interior);
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepSimulation(dt: number, elapsed: number, inInterior: boolean): void {
    const city = this.city!;

    if (this.input.lookDeltaX !== 0 || this.input.lookDeltaY !== 0) {
      this.camYaw -= this.input.lookDeltaX * 0.0052;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + this.input.lookDeltaY * 0.0044,
        -0.14,
        1.08,
      );
      this.camUserOrbitTimer = 1.9;
      this.camVehicleAlignBoost = 0;
      this.input.lookDeltaX = 0;
      this.input.lookDeltaY = 0;
    } else if (this.camUserOrbitTimer > 0) {
      this.camUserOrbitTimer = Math.max(0, this.camUserOrbitTimer - dt);
    }
    if (this.camVehicleAlignBoost > 0) {
      this.camVehicleAlignBoost = Math.max(0, this.camVehicleAlignBoost - dt);
    }

    if (this.input.zoomDelta !== 0) {
      this.camTargetZoom = THREE.MathUtils.clamp(
        this.camTargetZoom + this.input.zoomDelta * 0.0011,
        0.62,
        1.85,
      );
      this.input.zoomDelta = 0;
    }
    this.camZoom = THREE.MathUtils.lerp(this.camZoom, this.camTargetZoom, 1 - Math.exp(-10 * dt));

    soundEngine.updateAmbience(this.weather, this.playerPos.x, this.camSmoothYaw, inInterior);

    let nearestVehicle: VehicleData | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      const maxRange = v.kind === 'airplane' || v.kind === 'truck' || v.kind === 'bus' ? 6.2 : 3.9;
      const dist = v.position.distanceTo(this.playerPos);
      if (dist < maxRange && dist < bestScore) {
        bestScore = dist;
        nearestVehicle = v;
      }
    }

    if (this.input.interactPressed) {
      this.input.interactPressed = false;
      if (this.activeVehicle) {
        const exitOffset = this.activeVehicle.kind === 'airplane' ? 4.2 : 2.2;
        const exitX = this.activeVehicle.position.x - Math.cos(this.activeVehicle.heading) * exitOffset;
        const exitZ = this.activeVehicle.position.z + Math.sin(this.activeVehicle.heading) * exitOffset;
        const groundY = city.groundHeightAt(exitX, exitZ);
        this.playerPos.set(exitX, Math.max(groundY, this.activeVehicle.position.y), exitZ);
        resolveCylinderStaticCollisions(
          this.playerPos,
          0.38,
          1.75,
          city.colliders,
          this.vehicles,
        );
        this.playerVel.set(0, 0, 0);
        this.playerHeading = this.activeVehicle.heading;
        this.activeVehicle.occupiedByPlayer = false;
        this.activeVehicle = null;
        this.playerRig.root.visible = true;
        this.reverseHoldTimer = 0;
        this.camVehicleAlignBoost = 0;
        this.camUserOrbitTimer = 0.4;
        if (this.camPitch > 0.5) {
          this.camPitch = 0.28;
        }
        soundEngine.updateVehicleEngine(false, null, 0, dt);
      } else if (nearestVehicle) {
        this.activeVehicle = nearestVehicle;
        this.activeVehicle.occupiedByPlayer = true;
        this.activeVehicle.isTraffic = false;
        this.playerRig.root.visible = false;
        this.camUserOrbitTimer = 0;
        this.reverseHoldTimer = 0;
        this.camVehicleAlignBoost = 0.9;
        const verb =
          nearestVehicle.kind === 'helicopter' || nearestVehicle.kind === 'airplane'
            ? 'Flying'
            : nearestVehicle.kind === 'motorcycle'
              ? 'Riding'
              : 'Driving';
        this.setActionLabel(`${verb} ${nearestVehicle.name}`);
      }
    }

    if (this.input.hornPressed) {
      this.input.hornPressed = false;
      if (
        this.activeVehicle &&
        this.activeVehicle.kind !== 'helicopter' &&
        this.activeVehicle.kind !== 'airplane'
      ) {
        soundEngine.playHorn(this.activeVehicle.kind === 'motorcycle');
      }
    }

    let moveInputX = (this.input.right ? 1 : 0) - (this.input.left ? 1 : 0);
    let moveInputY = (this.input.forward ? 1 : 0) - (this.input.backward ? 1 : 0);
    if (this.input.joyActive) {
      moveInputX = this.input.joyX;
      moveInputY = -this.input.joyY;
    }
    const inputMag = Math.min(1, Math.hypot(moveInputX, moveInputY));
    const isNight = this.clockHour < 6 || this.clockHour > 19.5;

    if (this.activeVehicle) {
      const veh = this.activeVehicle;
      const isAircraft = veh.kind === 'helicopter' || veh.kind === 'airplane';

      updateVehicles(
        this.vehicles,
        dt,
        city.colliders,
        {
          throttle: moveInputY,
          steer: moveInputX,
          brake: this.input.jumpPressed || (veh.kind !== 'airplane' && this.input.ascend),
          ascend: this.input.ascend,
          descend: this.input.descend || this.input.sprint,
        },
        this.playerPos,
        isNight,
        city.groundHeightAt,
      );
      this.input.jumpPressed = false;
      this.input.punchPressed = false;
      this.input.kickPressed = false;
      this.input.dodgePressed = false;

      this.playerPos.copy(veh.position);
      this.playerHeading = veh.heading;

      const maxSpd = veh.kind === 'airplane' ? 60 : veh.kind === 'helicopter' ? 38 : 36;
      soundEngine.updateVehicleEngine(true, veh.kind, veh.speed / maxSpd, dt);

      if (!isAircraft && veh.speed < -1.4 && moveInputY < -0.1) {
        this.reverseHoldTimer += dt;
      } else if (veh.speed > -0.4 || moveInputY > 0.05) {
        this.reverseHoldTimer = 0;
      } else {
        this.reverseHoldTimer = Math.max(0, this.reverseHoldTimer - dt * 1.5);
      }

      if (this.camUserOrbitTimer <= 0) {
        const isSustainedReverse = !isAircraft && this.reverseHoldTimer > 0.65 && veh.speed < -2.4;
        const desiredYaw = isSustainedReverse ? veh.heading : veh.heading + Math.PI;
        const diff = Math.atan2(
          Math.sin(desiredYaw - this.camYaw),
          Math.cos(desiredYaw - this.camYaw),
        );
        const entryBoost = this.camVehicleAlignBoost > 0 ? 5.5 : 0;
        const alignRate =
          entryBoost +
          (isAircraft
            ? 4.2
            : isSustainedReverse
              ? 3.2
              : 2.4 + Math.min(4.8, Math.abs(veh.speed) * 0.16));
        this.camYaw += diff * (1 - Math.exp(-alignRate * dt));

        const aerialElevBoost = isAircraft && veh.position.y > 12 ? 0.08 : 0;
        const targetPitch = isAircraft
          ? 0.28 + aerialElevBoost
          : veh.speed < -0.8
            ? 0.34
            : 0.24 + Math.min(0.06, (Math.abs(veh.speed) / 36) * 0.06);
        this.camPitch = THREE.MathUtils.lerp(
          this.camPitch,
          targetPitch,
          1 - Math.exp(-(this.camVehicleAlignBoost > 0 ? 5.5 : 3.5) * dt),
        );
      }
    } else {
      updateVehicles(
        this.vehicles,
        dt,
        city.colliders,
        { throttle: 0, steer: 0, brake: false, ascend: false, descend: false },
        this.playerPos,
        isNight,
        city.groundHeightAt,
      );

      const wantsSprint = this.input.sprint || (this.input.joyActive && inputMag > 0.85);
      const canSprint = wantsSprint && inputMag > 0.15 && this.stamina > 2 && !this.input.blockHeld;
      const targetSpeed =
        inputMag > 0.08 ? (this.input.blockHeld ? 2.6 : canSprint ? 10.2 : 5.4) * inputMag : 0;

      if (canSprint) {
        this.stamina = Math.max(0, this.stamina - 15 * dt);
      } else {
        this.stamina = Math.min(100, this.stamina + 24 * dt);
      }

      _fwd.set(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      _right.set(Math.cos(this.camYaw), 0, -Math.sin(this.camYaw));
      _moveVec
        .set(0, 0, 0)
        .addScaledVector(_fwd, moveInputY)
        .addScaledVector(_right, moveInputX);

      if (_moveVec.lengthSq() > 0.001) {
        _moveVec.normalize();
        const desiredHeading = Math.atan2(_moveVec.x, _moveVec.z);
        const turnDiff = Math.atan2(
          Math.sin(desiredHeading - this.playerHeading),
          Math.cos(desiredHeading - this.playerHeading),
        );
        this.playerHeading += turnDiff * (1 - Math.exp(-13 * dt));
      }

      if (this.input.dodgePressed) {
        this.input.dodgePressed = false;
        if (this.playerAnim.dodgeTimer <= 0 && this.stamina >= 15 && this.isGrounded) {
          this.playerAnim.dodgeTimer = this.playerAnim.dodgeDuration;
          this.stamina -= 15;
          this.playerVel.x = Math.sin(this.playerHeading) * 12.5;
          this.playerVel.z = Math.cos(this.playerHeading) * 12.5;
          soundEngine.playPunchSwing(false);
        }
      }

      if (this.playerAnim.dodgeTimer <= 0) {
        const accelRate = this.isGrounded ? 14 : 6.5;
        this.playerVel.x = THREE.MathUtils.lerp(
          this.playerVel.x,
          _moveVec.x * targetSpeed,
          1 - Math.exp(-accelRate * dt),
        );
        this.playerVel.z = THREE.MathUtils.lerp(
          this.playerVel.z,
          _moveVec.z * targetSpeed,
          1 - Math.exp(-accelRate * dt),
        );
      }

      if (this.input.jumpPressed) {
        this.jumpBufferTimer = 0.14;
        this.input.jumpPressed = false;
      } else {
        this.jumpBufferTimer = Math.max(0, this.jumpBufferTimer - dt);
      }

      if (this.isGrounded) this.coyoteTimer = 0.12;
      else this.coyoteTimer = Math.max(0, this.coyoteTimer - dt);

      if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0) {
        this.playerVel.y = 8.8;
        this.isGrounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.stamina = Math.max(0, this.stamina - 6);
        soundEngine.playJump();
      }

      if (this.input.punchPressed) {
        this.input.punchPressed = false;
        if (this.playerAnim.punchTimer <= 0.08 && this.playerAnim.kickTimer <= 0.05) {
          this.playerAnim.punchComboIndex = (this.playerAnim.punchComboIndex + 1) % 3;
          this.playerAnim.punchDuration = this.playerAnim.punchComboIndex === 2 ? 0.34 : 0.26;
          this.playerAnim.punchTimer = this.playerAnim.punchDuration;
          this.playerAnim.strikeHitTriggered = false;
          this.stamina = Math.max(0, this.stamina - 4);
          this.playerVel.x += Math.sin(this.playerHeading) * 3.8;
          this.playerVel.z += Math.cos(this.playerHeading) * 3.8;
          soundEngine.playPunchSwing(false);
        }
      }

      if (this.input.kickPressed) {
        this.input.kickPressed = false;
        if (this.playerAnim.kickTimer <= 0.05 && this.playerAnim.punchTimer <= 0.08) {
          this.playerAnim.kickTimer = this.playerAnim.kickDuration;
          this.playerAnim.strikeHitTriggered = false;
          this.stamina = Math.max(0, this.stamina - 9);
          this.playerVel.x += Math.sin(this.playerHeading) * 5.2;
          this.playerVel.z += Math.cos(this.playerHeading) * 5.2;
          soundEngine.playPunchSwing(true);
        }
      }

      const isKicking = this.playerAnim.kickTimer > 0;
      const strikeTimer = isKicking ? this.playerAnim.kickTimer : this.playerAnim.punchTimer;
      const strikeDur = isKicking ? this.playerAnim.kickDuration : this.playerAnim.punchDuration;
      if (strikeTimer > 0 && !this.playerAnim.strikeHitTriggered && strikeTimer < strikeDur * 0.68) {
        this.playerAnim.strikeHitTriggered = true;
        this.evaluateCombatHit(isKicking || this.playerAnim.punchComboIndex === 2);
      }

      this.playerVel.y -= 22.0 * dt;
      this.playerPos.x += this.playerVel.x * dt;
      this.playerPos.z += this.playerVel.z * dt;
      this.playerPos.y += this.playerVel.y * dt;

      resolveCylinderStaticCollisions(
        this.playerPos,
        0.38,
        1.75,
        city.colliders,
        this.vehicles,
      );

      const supportY = getSupportHeightAt(
        this.playerPos.x,
        this.playerPos.y,
        this.playerPos.z,
        city.groundHeightAt,
        city.walkableSurfaces,
        this.vehicles,
      );

      if (this.playerPos.y <= supportY) {
        if (!this.isGrounded && this.playerVel.y < -3.5) {
          this.playerAnim.landSquash = THREE.MathUtils.clamp(-this.playerVel.y / 14, 0.25, 0.9);
          soundEngine.playLand();
        }
        this.playerPos.y = supportY;
        this.playerVel.y = 0;
        this.isGrounded = true;
      } else if (this.playerPos.y > supportY + 0.08) {
        this.isGrounded = false;
      }

      const horizSpeed = Math.hypot(this.playerVel.x, this.playerVel.z);
      this.playerRig.root.position.copy(this.playerPos);
      this.playerRig.root.rotation.y = this.playerHeading;

      const heightAbove = Math.max(0, this.playerPos.y - supportY);
      (this.playerRig.contactShadow.material as THREE.MeshBasicMaterial).opacity =
        THREE.MathUtils.clamp(0.56 - heightAbove * 0.15, 0.1, 0.56);

      const surf = city.getSurfaceAt(this.playerPos.x, this.playerPos.z);
      updateCharacterAnimation(
        this.playerRig,
        this.playerAnim,
        dt,
        elapsed,
        horizSpeed,
        this.playerVel.y,
        this.isGrounded,
        canSprint,
        this.input.blockHeld,
        (sp) => soundEngine.playFootstep(sp, surf),
      );

      // Gentle GTA-style on-foot automatic camera alignment when moving forward or diagonally
      if (this.camUserOrbitTimer <= 0 && inputMag > 0.18 && horizSpeed > 1.2) {
        const movingForwardOrStrafe = moveInputY >= -0.25 || Math.abs(moveInputX) > 0.4;
        if (movingForwardOrStrafe) {
          const desiredYaw = this.playerHeading + Math.PI;
          const diff = Math.atan2(
            Math.sin(desiredYaw - this.camYaw),
            Math.cos(desiredYaw - this.camYaw),
          );
          if (Math.abs(diff) < Math.PI * 0.78) {
            const alignRate = (canSprint ? 1.85 : 1.05) * Math.min(1, inputMag);
            this.camYaw += diff * (1 - Math.exp(-alignRate * dt));
            this.camPitch = THREE.MathUtils.lerp(
              this.camPitch,
              canSprint ? 0.25 : 0.22,
              1 - Math.exp(-1.1 * dt),
            );
          }
        }
      }
    }

    this.updateNpcsFn?.(
      dt,
      elapsed,
      this.playerPos,
      this.wantedLevel,
      Boolean(this.activeVehicle),
      this.weather,
      city.colliders,
      this.vehicles,
      (dmg) => this.handleIncomingDamage(dmg),
    );
    updateDynamicProps(
      city.dynamicProps,
      dt,
      this.playerPos,
      this.playerVel,
      city.colliders,
      this.vehicles,
      city.groundHeightAt,
    );
    this.updatePickups(dt, elapsed);
    this.missions.update(elapsed, this.playerPos, (label, reward, done) => {
      this.cash += reward;
      this.setActionLabel(label);
      soundEngine.playPickup(done);
    });
    this.vfx.update(dt);

    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboCount = 0;
    }
    if (this.actionLabelTimer > 0) {
      this.actionLabelTimer -= dt;
      if (this.actionLabelTimer <= 0) this.actionLabel = '';
    }
    if (this.wantedLevel > 0) {
      this.wantedTimer -= dt;
      if (this.wantedTimer <= 0) {
        this.wantedLevel = Math.max(0, this.wantedLevel - 1);
        this.wantedTimer = this.wantedLevel > 0 ? 14 : 0;
      }
    }
    this.health = Math.min(this.maxHealth, this.health + 1.4 * dt);

    const speedNorm = this.activeVehicle
      ? Math.abs(this.activeVehicle.speed) / (this.activeVehicle.kind === 'airplane' ? 56 : 34)
      : Math.hypot(this.playerVel.x, this.playerVel.z) / 10;
    this.lastSpeedNorm = speedNorm;
    this.updateCamera(dt, speedNorm);
  }

  private handleIncomingDamage(rawDmg: number): void {
    if (this.playerAnim.dodgeTimer > 0) return;
    const dmg = this.input.blockHeld ? rawDmg * 0.25 : rawDmg;
    soundEngine.playPunchImpact(false);

    if (this.armor > 0) {
      const absorb = Math.min(this.armor, dmg * 0.7);
      this.armor -= absorb;
      this.health -= dmg - absorb;
    } else {
      this.health -= dmg;
    }

    if (this.health <= 0) {
      this.setActionLabel('Hospital Respawn -$200');
      this.cash = Math.max(0, this.cash - 200);
      this.respawnPlayer();
    }
  }

  private evaluateCombatHit(isHeavy: boolean): void {
    if (!this.city) return;
    const reach = isHeavy ? 1.35 : 1.15;
    _punchCenter.set(
      this.playerPos.x + Math.sin(this.playerHeading) * reach,
      this.playerPos.y + 1.15,
      this.playerPos.z + Math.cos(this.playerHeading) * reach,
    );
    let connected = false;

    for (let i = 0; i < this.city.dynamicProps.length; i++) {
      const p = this.city.dynamicProps[i];
      const dx = p.position.x - _punchCenter.x;
      const dz = p.position.z - _punchCenter.z;
      const dy = p.position.y - _punchCenter.y;
      if (dx * dx + dz * dz < (p.radius + 0.95) ** 2 && Math.abs(dy) < 1.25) {
        const force = isHeavy ? 16 : 10;
        p.velocity.x += Math.sin(this.playerHeading) * force;
        p.velocity.z += Math.cos(this.playerHeading) * force;
        p.velocity.y += isHeavy ? 7.0 : 4.2;
        p.angularVelocity.set(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 16,
        );
        p.sleeping = false;
        p.hitFlash = 1;
        connected = true;
        this.vfx.spawnPunchImpact(p.position, 0xfbbf24);
      }
    }

    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      const dx = n.position.x - _punchCenter.x;
      const dz = n.position.z - _punchCenter.z;
      if (dx * dx + dz * dz < 1.35 * 1.35) {
        const kb = isHeavy ? 13 : 8;
        n.velocity.set(Math.sin(this.playerHeading) * kb, 0, Math.cos(this.playerHeading) * kb);
        n.stunTimer = isHeavy ? 0.95 : 0.55;
        n.fleeTimer = 8.0;
        n.health = Math.max(0, n.health - (isHeavy ? 52 : 30));
        n.hitFlash = 1;
        connected = true;
        this.vfx.spawnPunchImpact(_punchCenter.clone().setY(n.position.y + 1.25), 0xff2a85);
        if (n.health === 0) {
          this.cash += 100;
          this.setActionLabel('Knockout +$100');
        }
        this.wantedLevel = Math.min(5, Math.max(1, this.wantedLevel + (n.health === 0 ? 1 : 0)));
        this.wantedTimer = 14;
      }
    }

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.occupiedByPlayer) continue;
      const dx = v.position.x - _punchCenter.x;
      const dz = v.position.z - _punchCenter.z;
      if (dx * dx + dz * dz < (v.halfWidth + 1.1) ** 2) {
        connected = true;
        this.vfx.spawnPunchImpact(_punchCenter, 0x38bdf8);
        this.wantedLevel = Math.min(5, Math.max(1, this.wantedLevel));
        this.wantedTimer = 12;
      }
    }

    if (connected) {
      this.comboCount++;
      this.comboResetTimer = 2.6;
      soundEngine.playPunchImpact(isHeavy);
    }
  }

  private updatePickups(dt: number, elapsed: number): void {
    if (!this.city) return;
    for (let i = 0; i < this.city.pickups.length; i++) {
      const p = this.city.pickups[i];
      if (p.collected) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.collected = false;
          p.mesh.visible = true;
        }
        continue;
      }

      p.mesh.rotation.y = elapsed * 2.2 + i;
      p.mesh.position.y = p.position.y + Math.sin(elapsed * 3 + i) * 0.12;

      if (this.mode === 'playing') {
        const dx = this.playerPos.x - p.position.x;
        const dz = this.playerPos.z - p.position.z;
        const dy = Math.abs(this.playerPos.y + 0.8 - p.position.y);
        if (dx * dx + dz * dz < 1.85 * 1.85 && dy < 2.4) {
          p.collected = true;
          p.mesh.visible = false;
          p.respawnTimer = 25;
          this.cash += p.amount;
          this.armor = Math.min(100, this.armor + 15);
          soundEngine.playPickup(false);
          this.setActionLabel(`+$${p.amount}`);
        }
      }
    }
  }

  private updateCamera(dt: number, speedNorm: number, immediate = false): void {
    const kind = this.activeVehicle?.kind;
    const isAircraft = kind === 'helicopter' || kind === 'airplane';
    const isHeavy = kind === 'truck' || kind === 'bus';
    const isReversing = Boolean(
      this.activeVehicle && !isAircraft && this.activeVehicle.speed < -0.8,
    );
    const isCombat =
      !this.activeVehicle &&
      (this.playerAnim.punchTimer > 0 ||
        this.playerAnim.kickTimer > 0 ||
        this.playerAnim.dodgeTimer > 0 ||
        this.input.blockHeld);
    const isSprinting =
      !this.activeVehicle &&
      this.mode === 'playing' &&
      (this.input.sprint ||
        (this.input.joyActive && Math.hypot(this.input.joyX, this.input.joyY) > 0.85)) &&
      speedNorm > 0.62;

    const targetArmBase =
      kind === 'airplane'
        ? 14.5 + speedNorm * 4.2
        : kind === 'helicopter'
          ? 11.2 + speedNorm * 2.5
          : isHeavy
            ? 10.6 + speedNorm * 1.6 + (isReversing ? 0.9 : 0)
            : kind === 'car'
              ? 6.4 + speedNorm * 1.3 + (isReversing ? 0.85 : 0)
              : kind === 'motorcycle'
                ? 4.9 + speedNorm * 0.9 + (isReversing ? 0.65 : 0)
                : 4.25 +
                  (isSprinting ? 0.58 : 0) +
                  (isCombat ? 0.38 : 0) +
                  (!this.isGrounded ? 0.24 : 0) +
                  speedNorm * 0.22;

    const targetLookHeight =
      kind === 'airplane'
        ? 2.5
        : kind === 'helicopter'
          ? 2.2
          : isHeavy
            ? 2.35
            : this.activeVehicle
              ? 1.55
              : isSprinting
                ? 1.58
                : 1.52;

    if (immediate) {
      this.camSmoothArmBase = targetArmBase;
      this.camSmoothLookHeight = targetLookHeight;
      this.camSmoothYaw = this.camYaw;
      this.camSmoothPitch = this.camPitch;
    } else {
      const stateBlend = 1 - Math.exp(-6.5 * dt);
      this.camSmoothArmBase = THREE.MathUtils.lerp(this.camSmoothArmBase, targetArmBase, stateBlend);
      this.camSmoothLookHeight = THREE.MathUtils.lerp(
        this.camSmoothLookHeight,
        targetLookHeight,
        stateBlend,
      );

      const yawDiff = Math.atan2(
        Math.sin(this.camYaw - this.camSmoothYaw),
        Math.cos(this.camYaw - this.camSmoothYaw),
      );
      this.camSmoothYaw += yawDiff * (1 - Math.exp(-32 * dt));
      this.camSmoothPitch = THREE.MathUtils.lerp(
        this.camSmoothPitch,
        this.camPitch,
        1 - Math.exp(-26 * dt),
      );
    }

    _camTarget.set(
      this.playerPos.x,
      this.playerPos.y + this.camSmoothLookHeight,
      this.playerPos.z,
    );

    if (immediate) {
      this.camSmoothTarget.copy(_camTarget);
    } else {
      const xzDamp = 1 - Math.exp(-(this.activeVehicle ? 32 : 24) * dt);
      const yDamp = 1 - Math.exp(-(this.activeVehicle ? 18 : this.isGrounded ? 12 : 7.5) * dt);
      this.camSmoothTarget.x = THREE.MathUtils.lerp(this.camSmoothTarget.x, _camTarget.x, xzDamp);
      this.camSmoothTarget.z = THREE.MathUtils.lerp(this.camSmoothTarget.z, _camTarget.z, xzDamp);
      this.camSmoothTarget.y = THREE.MathUtils.lerp(this.camSmoothTarget.y, _camTarget.y, yDamp);
    }

    const idealArmDist = this.camSmoothArmBase * this.camZoom;
    const horizDist = Math.cos(this.camSmoothPitch) * idealArmDist;
    const vertDist = Math.sin(this.camSmoothPitch) * idealArmDist;

    _camDesired.set(
      this.camSmoothTarget.x + Math.sin(this.camSmoothYaw) * horizDist,
      this.camSmoothTarget.y + vertDist,
      this.camSmoothTarget.z + Math.cos(this.camSmoothYaw) * horizDist,
    );

    if (this.city) {
      clampCameraOutsideBuildings(
        this.camSmoothTarget,
        _camDesired,
        this.city.colliders,
        this.city.groundHeightAt,
        _camFinal,
      );
    } else {
      _camFinal.copy(_camDesired);
    }

    const hitDist = _camFinal.distanceTo(this.camSmoothTarget);
    if (immediate) {
      this.camCollisionDist = hitDist;
    } else {
      // Fast pull-in on obstruction (zero wall clipping), smooth ease-out when clear
      const armRate = hitDist < this.camCollisionDist ? 28 : 7.5;
      this.camCollisionDist = THREE.MathUtils.lerp(
        this.camCollisionDist,
        hitDist,
        1 - Math.exp(-armRate * dt),
      );
    }

    const finalDist = Math.min(hitDist, Math.max(0.45, this.camCollisionDist));
    _camRayDir.subVectors(_camFinal, this.camSmoothTarget);
    const rayLen = _camRayDir.length();
    if (rayLen > 0.001) {
      _camRayDir.multiplyScalar(finalDist / rayLen);
      this.camSmoothPos.copy(this.camSmoothTarget).add(_camRayDir);
    } else {
      this.camSmoothPos.copy(_camFinal);
    }

    if (this.city) {
      const minCamY = this.city.groundHeightAt(this.camSmoothPos.x, this.camSmoothPos.z) + 0.42;
      if (this.camSmoothPos.y < minCamY) {
        this.camSmoothPos.y = minCamY;
      }
    }

    this.camera.position.copy(this.camSmoothPos);
    this.camera.lookAt(this.camSmoothTarget);

    const targetFov = this.activeVehicle ? 64 + speedNorm * 14 : isSprinting ? 63 : 60 + speedNorm * 4;
    if (immediate) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    } else if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-6.5 * dt));
      this.camera.updateProjectionMatrix();
    }
  }

  private setActionLabel(text: string): void {
    this.actionLabel = text;
    this.actionLabelTimer = 2.4;
  }

  private formatClockHour(h: number): string {
    const hrs = Math.floor(h) % 24;
    const mins = Math.floor((h - Math.floor(h)) * 60);
    return `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
  }

  private emitHudSnapshot(interiorName: string | null): void {
    let nearbyVehicleName: string | null = null;
    let nearbyVehicleKind: VehicleData['kind'] | null = null;
    if (!this.activeVehicle) {
      let bestScore = Infinity;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        const maxRange = v.kind === 'airplane' || v.kind === 'truck' || v.kind === 'bus' ? 6.2 : 3.9;
        const dist = v.position.distanceTo(this.playerPos);
        if (dist < maxRange && dist < bestScore) {
          bestScore = dist;
          nearbyVehicleName = v.name;
          nearbyVehicleKind = v.kind;
        }
      }
    }

    const entities: MinimapEntity[] = [];
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.occupiedByPlayer) {
        const type: MinimapEntity['type'] =
          v.kind === 'airplane'
            ? 'airplane'
            : v.kind === 'helicopter'
              ? 'helicopter'
              : v.kind === 'motorcycle'
                ? 'motorcycle'
                : v.kind === 'truck'
                  ? 'truck'
                  : v.kind === 'bus'
                    ? 'bus'
                    : 'vehicle';
        entities.push({ x: v.position.x, z: v.position.z, type });
      }
    }
    if (this.city) {
      for (let i = 0; i < this.city.pickups.length; i++) {
        if (!this.city.pickups[i].collected) {
          entities.push({
            x: this.city.pickups[i].position.x,
            z: this.city.pickups[i].position.z,
            type: 'pickup',
          });
        }
      }
    }
    for (let i = 0; i < this.npcs.length; i++) {
      entities.push({
        x: this.npcs[i].position.x,
        z: this.npcs[i].position.z,
        type: this.npcs[i].isHostile ? 'hostile' : 'npc',
      });
    }

    const missionState = this.missions.getState();
    if (missionState?.target) {
      entities.push({
        x: missionState.target.x,
        z: missionState.target.z,
        type: 'mission',
      });
    }

    const speedKmh = this.activeVehicle
      ? Math.round(Math.abs(this.activeVehicle.speed) * 4.2)
      : Math.round(Math.hypot(this.playerVel.x, this.playerVel.z) * 3.6);

    const altitudeM = Math.max(0, Math.round(this.playerPos.y));

    this.onHudUpdate({
      health: Math.round(this.health),
      maxHealth: this.maxHealth,
      armor: Math.round(this.armor),
      stamina: Math.round(this.stamina),
      cash: this.cash,
      wantedLevel: this.wantedLevel,
      speedKmh,
      altitudeM,
      inVehicle: Boolean(this.activeVehicle),
      vehicleKind: this.activeVehicle ? this.activeVehicle.kind : null,
      vehicleName: this.activeVehicle ? this.activeVehicle.name : null,
      nearbyVehicleName,
      nearbyVehicleKind,
      district: this.city ? this.city.getDistrictAt(this.playerPos.x, this.playerPos.z) : 'Downtown Vice',
      interiorName,
      comboCount: this.comboCount,
      actionLabel: this.actionLabel,
      playerX: this.playerPos.x,
      playerZ: this.playerPos.z,
      playerHeading: this.playerHeading,
      cameraYaw: this.camSmoothYaw,
      entities,
      timeOfDay: this.timeOfDay,
      clockTimeStr: this.formatClockHour(this.clockHour),
      weather: this.weather,
      mission: missionState,
      muted: soundEngine.isMuted(),
      fps: this.currentFps,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.missions.dispose(this.scene);
    this.weatherSys.dispose();
    this.vfx.dispose();
    this.gltfAssets?.dispose();
    this.textures.dispose();
    Object.values(this.envRTs).forEach((rt) => rt.dispose());
    this.composer?.dispose();

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material.dispose();
      }
    });

    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
