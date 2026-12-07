import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { soundEngine } from './audio';
import {
  applyOutfitToRig,
  CharacterAnimState,
  CharacterRig,
  createAnimState,
  createCharacterRig,
  updateCharacterAnimation,
  updateSeatedCharacterPose,
} from './character';
import { BuildingFootprint, CityInteractable, CityWorld, createCityWorld } from './city';
import { createGltfAssetLibrary, GltfAssetLibrary } from './gltfAssets';
import { MissionManager } from './missions';
import { spawnNpcs } from './npcs';
import {
  clampCameraOutsideBuildings,
  getSupportHeightAt,
  resolveCylinderStaticCollisions,
  updateDynamicProps,
} from './physics';
import { isInsideMilitaryBase } from './terrain';
import {
  createEquirectSkyReflectionTexture,
  createProceduralTextures,
  ProceduralTextureSet,
} from './textures';
import {
  GameMode,
  GraphicsQualityMode,
  GraphicsTier,
  HudSnapshot,
  InputState,
  MinimapEntity,
  NpcData,
  TimeOfDay,
  VehicleData,
  WeaponHudState,
  WeaponId,
  WeaponSlotState,
  WeatherType,
} from './types';
import { spawnVehicles, updateVehicles } from './vehicles';
import { BulletImpactSurface, VfxPool } from './vfx';
import {
  buildWeaponArsenalMeshes,
  castBallisticRay,
  createInitialWeaponSlots,
  setEquippedWeaponMesh,
  WEAPON_ORDER,
  WEAPON_SPECS,
  WeaponMeshSet,
} from './weapons';
import { createWeatherAndSky, WeatherAndSkySystem } from './weather';

const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camFinal = new THREE.Vector3();
const _camRayDir = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camFwd = new THREE.Vector3();
const _moveVec = new THREE.Vector3();
const _punchCenter = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _muzzleWorld = new THREE.Vector3();
const _ejPortWorld = new THREE.Vector3();
const _ejRight = new THREE.Vector3();
const _ejUp = new THREE.Vector3();
const _aimTargetPoint = new THREE.Vector3();
const _shotDir = new THREE.Vector3();
const _cTop = new THREE.Color();
const _cHor = new THREE.Color();
const _cSun = new THREE.Color();
const _npcToPlayer = new THREE.Vector3();
const _npcClosest = new THREE.Vector3();
const _npcTargetCenter = new THREE.Vector3();
const _npcMissEnd = new THREE.Vector3();
const _aimNdcVec = new THREE.Vector2(0, 0);
const _rayOrigin = new THREE.Vector3();
const _rayDir = new THREE.Vector3();
const _seatWorldPos = new THREE.Vector3();
const _seatWorldQuat = new THREE.Quaternion();

const VICE_OUTFITS = [
  { name: 'Tropical Teal', shirt: 0x0ea5e9, pants: 0xf8fafc, shades: true },
  { name: 'Miami Sunset', shirt: 0xf43f5e, pants: 0x1e293b, shades: true },
  { name: 'Vice Gold Suit', shirt: 0xfbbf24, pants: 0x0f172a, shades: true },
  { name: 'Stealth Ops', shirt: 0x18181b, pants: 0x09090b, shades: false },
  { name: 'Emerald Resort', shirt: 0x10b981, pants: 0xfef3c7, shades: true },
];

const SAVE_STORAGE_KEY = 'vice_horizon_save_v1';

interface QualityConfig {
  maxDpr: number;
  shadows: boolean;
  shadowSize: number;
  shadowDist: number;
  outerShadows: boolean;
  composer: boolean;
  streamRadius: number;
  rainRatio: number;
  farClip: number;
}

const QUALITY_PRESETS: Record<GraphicsTier, QualityConfig> = {
  low: {
    maxDpr: 1.0,
    shadows: false,
    shadowSize: 1024,
    shadowDist: 36,
    outerShadows: false,
    composer: false,
    streamRadius: 220,
    rainRatio: 0.25,
    farClip: 620,
  },
  medium: {
    maxDpr: 1.25,
    shadows: true,
    shadowSize: 1024,
    shadowDist: 42,
    outerShadows: false,
    composer: false,
    streamRadius: 400,
    rainRatio: 0.55,
    farClip: 1050,
  },
  high: {
    maxDpr: 1.5,
    shadows: true,
    shadowSize: 1536,
    shadowDist: 52,
    outerShadows: true,
    composer: true,
    streamRadius: 560,
    rainRatio: 0.8,
    farClip: 1350,
  },
  ultra: {
    maxDpr: 2.0,
    shadows: true,
    shadowSize: 2048,
    shadowDist: 64,
    outerShadows: true,
    composer: true,
    streamRadius: 740,
    rainRatio: 1.0,
    farClip: 1650,
  },
};

const TIER_ORDER: GraphicsTier[] = ['low', 'medium', 'high', 'ultra'];

const CINEMATIC_GRADE_SHADER = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedBlur: { value: 0.0 },
    uDofAmount: { value: 0.0 },
    uWarmth: { value: 0.35 },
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
    uniform float uDofAmount;
    uniform float uWarmth;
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

      if (uDofAmount > 0.01 && dist > 0.24) {
        float blurR = uDofAmount * smoothstep(0.24, 0.74, dist) * 0.0042;
        vec3 dof = col;
        dof += texture2D(tDiffuse, vUv + vec2(blurR, 0.0)).rgb;
        dof += texture2D(tDiffuse, vUv - vec2(blurR, 0.0)).rgb;
        dof += texture2D(tDiffuse, vUv + vec2(0.0, blurR)).rgb;
        dof += texture2D(tDiffuse, vUv - vec2(0.0, blurR)).rgb;
        col = dof * 0.2;
      }

      // Subtle optical chromatic fringe at outer screen edges
      if (dist > 0.34) {
        float ca = smoothstep(0.34, 0.85, dist) * (0.0011 + uSpeedBlur * 0.0018);
        col.r = mix(col.r, texture2D(tDiffuse, vUv + dir * ca).r, 0.55);
        col.b = mix(col.b, texture2D(tDiffuse, vUv - dir * ca).b, 0.55);
      }

      // Subtle cinematic S-curve contrast & golden-hour/night split-tone
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 warmTint = mix(vec3(0.95, 0.98, 1.05), vec3(1.05, 0.99, 0.94), uWarmth);
      col = mix(col, col * warmTint, 0.42);
      col = mix(col, smoothstep(vec3(0.0), vec3(1.0), col), 0.08 + luma * 0.04);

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
  private envRTs: Partial<Record<SkyEnvKey, THREE.WebGLRenderTarget>> = {};
  private activeEnvKey: SkyEnvKey = 'sunset';
  private worldReady = false;
  private graphicsMode: GraphicsQualityMode = 'auto';
  private effectiveQuality: GraphicsTier = 'medium';
  private streamRadius = 400;
  private composerEnabled = false;
  private frameIdx = 0;
  private lastStreamPos = new THREE.Vector3(9999, 0, 9999);
  private lastNightGlow = -1;
  private autoEvalTime = 0;
  private autoEvalFrames = 0;
  private autoLowStreak = 0;
  private autoHighStreak = 0;
  private autoCooldown = 1.8;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;
  private headlightSpot: THREE.SpotLight;

  private playerRig: CharacterRig;
  private playerWeapons: WeaponMeshSet;
  private playerAnim: CharacterAnimState;
  private playerPos = new THREE.Vector3(0, 0.16, 22);
  private playerVel = new THREE.Vector3();
  private playerHeading = Math.PI;
  private isGrounded = true;
  private coyoteTimer = 0;
  private jumpBufferTimer = 0;

  // Combat & Weapons State
  private weaponSlots: WeaponSlotState[] = createInitialWeaponSlots();
  private equippedWeapon: WeaponId = 'pistol';
  private reloadTimer = 0;
  private fireCooldown = 0;
  private fireTriggerLatch = false;
  private muzzleFlashTimer = 0;
  private hitMarkerTimer = 0;
  private hitMarkerKill = false;
  private isAiming = false;
  private isCrouching = false;
  private combatStanceTimer = 0;
  private targetStatus: WeaponHudState['targetStatus'] = 'none';
  private lastTargetDist = 42;
  private raycaster = new THREE.Raycaster();
  private lastAimWorldYaw = Math.PI;
  private lastAimPitch = 0;
  private milTrespassWarned = false;
  private fireBurnAccum = 0;

  private health = 100;
  private maxHealth = 100;
  private armor = 50;
  private stamina = 100;
  private cash = 1500;
  private ownedProperties: string[] = [];
  private outfitIndex = 0;
  private nearbyInteractable: CityInteractable | null = null;
  private passiveIncomeTimer = 45;
  private autoSaveTimer = 10;
  private wantedLevel = 0;
  private wantedTimer = 0;
  private comboCount = 0;
  private comboResetTimer = 0;
  private actionLabel = '';
  private actionLabelTimer = 0;

  private vehicles: VehicleData[] = [];
  private activeVehicle: VehicleData | null = null;
  private npcs: NpcData[] = [];
  private triggerNpcPanicFn: ((pos: THREE.Vector3, radius: number) => void) | null = null;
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
  private camAimBlend = 0;
  private camRecoilPitch = 0;
  private camRecoilYaw = 0;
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

    this.effectiveQuality = this.detectDefaultTier();
    const qCfg = QUALITY_PRESETS[this.effectiveQuality];
    this.streamRadius = qCfg.streamRadius;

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
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, qCfg.maxDpr),
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = qCfg.shadows && !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, width / height, 0.15, qCfg.farClip);

    // Bake only active initial sunset environment synchronously; remaining envs bake asynchronously
    this.bakeSingleEnv('sunset');
    if (this.envRTs.sunset) {
      this.scene.environment = this.envRTs.sunset.texture;
    }

    this.sunLight = new THREE.DirectionalLight(0xffae73, 2.75);
    this.sunLight.castShadow = qCfg.shadows && !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = qCfg.shadowSize;
    this.sunLight.shadow.mapSize.height = qCfg.shadowSize;
    const d = qCfg.shadowDist;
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
    this.rimLight.visible = this.effectiveQuality === 'high' || this.effectiveQuality === 'ultra';
    this.scene.add(this.rimLight);

    this.headlightSpot = new THREE.SpotLight(0xeef6ff, 0, 56, Math.PI / 5.5, 0.45, 1.3);
    this.headlightSpot.castShadow = false;
    this.headlightSpot.visible = false;
    this.scene.add(this.headlightSpot);
    this.scene.add(this.headlightSpot.target);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createProceduralTextures(maxAniso);
    this.weatherSys = createWeatherAndSky(this.scene, this.isSoftwareGl);
    this.weatherSys.setRainQuality(qCfg.rainRatio);
    this.weatherSys.setSkyQuality(this.effectiveQuality === 'high' || this.effectiveQuality === 'ultra');
    this.missions = new MissionManager(this.scene);
    this.vfx = new VfxPool(this.scene);

    this.playerRig = createCharacterRig(this.textures, this.isSoftwareGl);
    this.playerWeapons = buildWeaponArsenalMeshes();
    this.playerRig.weaponMount.add(this.playerWeapons.root);
    setEquippedWeaponMesh(this.playerWeapons, this.equippedWeapon);

    this.playerAnim = createAnimState();
    this.playerAnim.equippedWeapon = this.equippedWeapon;
    this.playerRig.root.position.copy(this.playerPos);
    this.playerRig.root.rotation.y = this.playerHeading;
    this.scene.add(this.playerRig.root);

    this.scene.fog = new THREE.FogExp2(0xd98374, 0.00175);
    this.updateSkyAndLighting(0, 0, false);

    this.composerEnabled = qCfg.composer && !this.isSoftwareGl;
    if (this.composerEnabled) {
      this.ensureComposer();
    }

    window.addEventListener('resize', this.handleResize);
    this.clock.start();
    this.tick();

    void this.initWorldAsync();
  }

  private detectDefaultTier(): GraphicsTier {
    if (this.isSoftwareGl) return 'low';
    return 'medium';
  }

  private bakeSingleEnv(key: SkyEnvKey): void {
    if (this.envRTs[key] || this.disposed) return;
    const specs: Record<SkyEnvKey, [number, number, number, number, number]> = {
      dawn: [0x273c75, 0xf29f85, 0xffbe7b, 0.25, 0x3b2f35],
      noon: [0x2255a4, 0xa2d6f9, 0xfff8e7, 0.85, 0x454f46],
      sunset: [0x2d3266, 0xe8836b, 0xff9b5e, 0.2, 0x45302d],
      night: [0x090f24, 0x162244, 0x7a96d9, 0.35, 0x12151e],
    };
    const [top, hor, sun, elev, gnd] = specs[key];
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    pmremGenerator.compileEquirectangularShader();
    const tex = createEquirectSkyReflectionTexture(
      new THREE.Color(top),
      new THREE.Color(hor),
      new THREE.Color(sun),
      elev,
      new THREE.Color(gnd),
    );
    this.envRTs[key] = pmremGenerator.fromEquirectangular(tex);
    tex.dispose();
    pmremGenerator.dispose();
  }

  private ensureComposer(): void {
    if (this.composer || this.isSoftwareGl) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const cfg = QUALITY_PRESETS[this.effectiveQuality];
    const pr = Math.min(window.devicePixelRatio, cfg.maxDpr);

    const composer = new EffectComposer(this.renderer);
    composer.setPixelRatio(pr);
    composer.setSize(width, height);
    composer.addPass(new RenderPass(this.scene, this.camera));

    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.round(width * 0.5), Math.round(height * 0.5)),
      0.34,
      0.46,
      0.88,
    );
    composer.addPass(bloomPass);

    const gradePass = new ShaderPass(CINEMATIC_GRADE_SHADER);
    composer.addPass(gradePass);
    this.gradePass = gradePass;

    composer.addPass(new OutputPass());
    this.composer = composer;
  }

  public setGraphicsQuality(mode: GraphicsQualityMode): void {
    this.graphicsMode = mode;
    this.autoEvalTime = 0;
    this.autoEvalFrames = 0;
    this.autoLowStreak = 0;
    this.autoHighStreak = 0;
    this.autoCooldown = 6.0;
    const nextTier = mode === 'auto' ? this.detectDefaultTier() : mode;
    this.applyQualityTier(nextTier);
    this.setActionLabel(
      mode === 'auto'
        ? `Quality: Auto (${nextTier.toUpperCase()})`
        : `Quality: ${nextTier.toUpperCase()}`,
    );
  }

  private applyQualityTier(tier: GraphicsTier): void {
    this.effectiveQuality = tier;
    const cfg = QUALITY_PRESETS[tier];
    this.streamRadius = cfg.streamRadius;

    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const pr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, cfg.maxDpr);

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(width, height);

    const shadowsOn = cfg.shadows && !this.isSoftwareGl;
    this.renderer.shadowMap.enabled = shadowsOn;
    this.sunLight.castShadow = shadowsOn;
    if (shadowsOn) {
      if (this.sunLight.shadow.mapSize.width !== cfg.shadowSize) {
        this.sunLight.shadow.map?.dispose();
        this.sunLight.shadow.map = null;
        this.sunLight.shadow.mapSize.width = cfg.shadowSize;
        this.sunLight.shadow.mapSize.height = cfg.shadowSize;
      }
      this.sunLight.shadow.camera.left = -cfg.shadowDist;
      this.sunLight.shadow.camera.right = cfg.shadowDist;
      this.sunLight.shadow.camera.top = cfg.shadowDist;
      this.sunLight.shadow.camera.bottom = -cfg.shadowDist;
      this.sunLight.shadow.camera.updateProjectionMatrix();
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.city?.setOuterShadowsEnabled(cfg.outerShadows && shadowsOn);

    this.composerEnabled = cfg.composer && !this.isSoftwareGl;
    if (this.composerEnabled) {
      this.ensureComposer();
      this.composer?.setPixelRatio(pr);
      this.composer?.setSize(width, height);
    }

    this.rimLight.visible = tier === 'high' || tier === 'ultra';
    this.weatherSys.setSkyQuality(tier === 'high' || tier === 'ultra');
    this.weatherSys.setRainQuality(cfg.rainRatio);
    if (this.camera.far !== cfg.farClip) {
      this.camera.far = cfg.farClip;
      this.camera.updateProjectionMatrix();
    }
    this.lastStreamPos.set(9999, 0, 9999);
  }

  private async initWorldAsync(): Promise<void> {
    const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
    const library = await createGltfAssetLibrary();
    if (this.disposed) {
      library.dispose();
      return;
    }
    this.gltfAssets = library;
    await yieldFrame();
    if (this.disposed) return;

    this.city = createCityWorld(this.textures, library, this.isSoftwareGl);
    this.city.setOuterShadowsEnabled(QUALITY_PRESETS[this.effectiveQuality].outerShadows);
    this.scene.add(this.city.root);
    await yieldFrame();
    if (this.disposed) return;

    this.loadGame();
    this.playerPos.y = Math.max(this.playerPos.y, this.city.groundHeightAt(this.playerPos.x, this.playerPos.z));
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
    await yieldFrame();
    if (this.disposed) return;

    const npcSystem = spawnNpcs(
      this.scene,
      this.textures,
      this.isSoftwareGl,
      this.city.groundHeightAt,
    );
    this.npcs = npcSystem.npcs;
    this.triggerNpcPanicFn = npcSystem.triggerPanicNear;
    this.updateNpcsFn = npcSystem.updateNpcs;
    this.city.updateStreaming(this.camera, this.playerPos, this.streamRadius);

    // Bake remaining time-of-day reflection maps progressively without blocking UI
    for (const key of ['dawn', 'noon', 'night'] as SkyEnvKey[]) {
      await yieldFrame();
      if (this.disposed) return;
      this.bakeSingleEnv(key);
    }

    if (!this.isSoftwareGl) {
      await yieldFrame();
      if (this.disposed) return;
      this.renderer.compile(this.scene, this.camera);
    }
    this.worldReady = true;
    this.onWorldReadyCb?.(this.city.buildings);
  }

  public getBuildings(): BuildingFootprint[] {
    return this.city?.buildings ?? [];
  }

  public selectWeaponSlot(slotOneBased: number): void {
    const idx = slotOneBased - 1;
    if (idx < 0 || idx >= WEAPON_ORDER.length) return;
    const nextId = WEAPON_ORDER[idx];
    if (nextId === this.equippedWeapon) return;
    this.equippedWeapon = nextId;
    this.reloadTimer = 0;
    this.fireCooldown = 0.14;
    this.playerAnim.equippedWeapon = nextId;
    this.playerAnim.reloadTimer = 0;
    this.playerAnim.swingTimer = 0;
    setEquippedWeaponMesh(this.playerWeapons, nextId);
    this.setActionLabel(WEAPON_SPECS[nextId].name);
  }

  public cycleWeapon(): void {
    const curIdx = WEAPON_ORDER.indexOf(this.equippedWeapon);
    const nextIdx = (curIdx + 1) % WEAPON_ORDER.length;
    this.selectWeaponSlot(nextIdx + 1);
  }

  public triggerReload(): void {
    if (this.activeVehicle || this.reloadTimer > 0) return;
    const slot = this.getActiveWeaponSlot();
    const spec = WEAPON_SPECS[this.equippedWeapon];
    if (!spec.isFirearm || slot.ammoInMag >= spec.magSize || slot.reserveAmmo <= 0) return;
    this.reloadTimer = spec.reloadTime;
    this.playerAnim.reloadTimer = spec.reloadTime;
    this.playerAnim.reloadDuration = spec.reloadTime;
    soundEngine.playReload(this.equippedWeapon);
  }

  private getActiveWeaponSlot(): WeaponSlotState {
    return (
      this.weaponSlots.find((s) => s.id === this.equippedWeapon) ?? this.weaponSlots[0]
    );
  }

  public setMode(mode: GameMode): void {
    const prevMode = this.mode;
    this.mode = mode;
    if (mode === 'playing' && prevMode === 'menu') {
      this.resetCameraBehindPlayer(true);
    }
    if (mode !== 'playing') {
      soundEngine.updateVehicleEngine(false, null, 0, 0);
      soundEngine.updateSiren(false, false, 999, 0);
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
    const desiredPitch = isAir ? 0.3 : 0.24;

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
            : kind === 'boat'
              ? 8.2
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
            : kind === 'boat'
              ? 1.75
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
    }
    const gy = this.city ? this.city.groundHeightAt(0, 22) : 0.16;
    this.playerPos.set(0, gy, 22);
    this.playerVel.set(0, 0, 0);
    this.playerHeading = Math.PI;
    this.playerRig.root.rotation.set(0, this.playerHeading, 0);
    this.playerRig.contactShadow.visible = true;
    this.playerRig.root.visible = true;
    this.health = this.maxHealth;
    this.armor = 50;
    this.stamina = 100;
    this.wantedLevel = 0;
    this.milTrespassWarned = false;
    this.reloadTimer = 0;
    this.isAiming = false;
    this.isCrouching = false;
    this.combatStanceTimer = 0;
    this.targetStatus = 'none';
    this.resetCameraBehindPlayer(true);
    this.saveGame();
  }

  public saveGame(): void {
    try {
      const payload = {
        cash: Math.round(this.cash),
        health: Math.round(this.health),
        armor: Math.round(this.armor),
        outfitIndex: this.outfitIndex,
        ownedProperties: this.ownedProperties,
        equippedWeapon: this.equippedWeapon,
        weaponSlots: this.weaponSlots,
        x: Number(this.playerPos.x.toFixed(2)),
        y: Number(this.playerPos.y.toFixed(2)),
        z: Number(this.playerPos.z.toFixed(2)),
      };
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }

  public loadGame(): void {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (typeof saved.cash === 'number' && Number.isFinite(saved.cash)) this.cash = saved.cash;
      if (typeof saved.armor === 'number' && Number.isFinite(saved.armor)) this.armor = saved.armor;
      if (typeof saved.health === 'number' && saved.health > 10) this.health = Math.min(this.maxHealth, saved.health);
      if (Array.isArray(saved.ownedProperties)) {
        this.ownedProperties = saved.ownedProperties.filter((p: unknown) => typeof p === 'string');
      }
      if (typeof saved.outfitIndex === 'number') {
        this.outfitIndex = Math.abs(Math.floor(saved.outfitIndex)) % VICE_OUTFITS.length;
        const o = VICE_OUTFITS[this.outfitIndex];
        applyOutfitToRig(this.playerRig, o.shirt, o.pants, o.shades);
      }
      if (Array.isArray(saved.weaponSlots)) {
        for (const ws of saved.weaponSlots) {
          const slot = this.weaponSlots.find((s) => s.id === ws.id);
          if (slot && typeof ws.ammoInMag === 'number' && typeof ws.reserveAmmo === 'number') {
            slot.ammoInMag = ws.ammoInMag;
            slot.reserveAmmo = ws.reserveAmmo;
          }
        }
      }
      if (typeof saved.equippedWeapon === 'string' && WEAPON_ORDER.includes(saved.equippedWeapon as WeaponId)) {
        this.equippedWeapon = saved.equippedWeapon as WeaponId;
        this.playerAnim.equippedWeapon = this.equippedWeapon;
        setEquippedWeaponMesh(this.playerWeapons, this.equippedWeapon);
      }
      if (typeof saved.x === 'number' && typeof saved.z === 'number' && Number.isFinite(saved.x) && Number.isFinite(saved.z)) {
        const sy = typeof saved.y === 'number' && Number.isFinite(saved.y) ? saved.y : 0.2;
        this.playerPos.set(saved.x, sy, saved.z);
      }
    } catch {
      // Ignore malformed save
    }
  }

  private updateSkyAndLighting(dt: number, lightningFlash: number, inInterior = false): void {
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
      if (!this.envRTs[desiredEnv]) {
        this.bakeSingleEnv(desiredEnv);
      }
      const rt = this.envRTs[desiredEnv];
      if (rt) this.scene.environment = rt.texture;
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
    fog.density = this.weather === 'storm' ? 0.0036 : this.weather === 'rain' ? 0.0026 : 0.00145;

    this.sunLight.color.copy(_cSun);
    this.sunLight.intensity =
      (0.85 + dayFactor * 2.1) * (isRain ? 0.55 : 1.0) + lightningFlash * 2.8;

    this.hemiLight.color.copy(_cTop).lerp(new THREE.Color(0xffffff), 0.25);
    this.hemiLight.groundColor.setHex(nightFactor > 0.5 ? 0x18181b : 0x5c463d);
    this.hemiLight.intensity = 0.72 + dayFactor * 0.48 + lightningFlash * 1.2;

    // Adaptive auto-exposure for interiors, night, golden hour, and midday
    const targetExposure = inInterior
      ? 1.28
      : nightFactor > 0.5
        ? 1.15
        : goldenFactor > 0.35
          ? 1.08
          : 1.02;
    this.renderer.toneMappingExposure = dt > 0
      ? THREE.MathUtils.lerp(this.renderer.toneMappingExposure, targetExposure, 1 - Math.exp(-2.4 * dt))
      : targetExposure;

    if (this.city) {
      this.city.oceanUniforms.uSkyHorizon.value.copy(_cHor);
      this.city.oceanUniforms.uSunDir.value.copy(this.weatherSys.skyUniforms.uSunDir.value);
      this.city.oceanUniforms.uSunColor.value.copy(_cSun);

      const nightGlow = THREE.MathUtils.clamp(nightFactor + goldenFactor * 0.45, 0.15, 1.0);
      if (Math.abs(nightGlow - this.lastNightGlow) > 0.004) {
        this.lastNightGlow = nightGlow;
        for (const m of this.city.windowEmissiveMaterials) {
          m.emissiveIntensity = 0.12 + nightGlow * 1.35;
        }
        for (const m of this.city.neonMaterials) {
          m.emissiveIntensity = 0.7 + nightGlow * 2.0;
        }
        for (const m of this.city.streetLampMaterials) {
          m.emissiveIntensity = 0.3 + nightGlow * 2.2;
        }
      }

      const targetWet = this.weather === 'storm' ? 0.96 : this.weather === 'rain' ? 0.78 : 0.04;
      const targetRough = isRain ? 0.16 : 0.84;
      const targetMetal = isRain ? 0.32 : 0.08;
      const wetBlend = dt > 0 ? 1 - Math.exp(-2 * dt) : 1;
      this.city.asphaltUniforms.uWetness.value = THREE.MathUtils.lerp(
        this.city.asphaltUniforms.uWetness.value,
        targetWet,
        wetBlend,
      );
      this.city.asphaltMat.roughness = THREE.MathUtils.lerp(
        this.city.asphaltMat.roughness,
        targetRough,
        wetBlend,
      );
      this.city.asphaltMat.metalness = THREE.MathUtils.lerp(
        this.city.asphaltMat.metalness,
        targetMetal,
        wetBlend,
      );
    }

    if (this.activeVehicle && !this.activeVehicle.destroyed && (nightFactor > 0.25 || goldenFactor > 0.4 || isRain)) {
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
      this.headlightSpot.visible = true;
    } else {
      this.headlightSpot.intensity = 0;
      this.headlightSpot.visible = false;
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
    const cfg = QUALITY_PRESETS[this.effectiveQuality];
    const pr = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, cfg.maxDpr);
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

    this.frameIdx++;
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    // Automatic dynamic graphics quality tuning in 'auto' mode
    if (this.graphicsMode === 'auto' && this.mode === 'playing' && this.worldReady && !this.isSoftwareGl) {
      if (this.autoCooldown > 0) {
        this.autoCooldown = Math.max(0, this.autoCooldown - rawDt);
      } else {
        this.autoEvalTime += rawDt;
        this.autoEvalFrames++;
        if (this.autoEvalTime >= 1.2) {
          const avgFps = this.autoEvalFrames / this.autoEvalTime;
          this.autoEvalTime = 0;
          this.autoEvalFrames = 0;
          const idx = TIER_ORDER.indexOf(this.effectiveQuality);
          if (avgFps < 38 && idx > 0) {
            this.autoLowStreak = 0;
            this.autoHighStreak = 0;
            this.autoCooldown = 3.5;
            this.applyQualityTier(TIER_ORDER[idx - 1]);
          } else if (avgFps < 52) {
            this.autoLowStreak++;
            this.autoHighStreak = 0;
            if (this.autoLowStreak >= 2 && idx > 0) {
              this.autoLowStreak = 0;
              this.autoCooldown = 5.0;
              this.applyQualityTier(TIER_ORDER[idx - 1]);
            }
          } else if (avgFps >= 57) {
            this.autoHighStreak++;
            this.autoLowStreak = 0;
            if (this.autoHighStreak >= 3 && idx < TIER_ORDER.indexOf('high')) {
              this.autoHighStreak = 0;
              this.autoCooldown = 7.0;
              this.applyQualityTier(TIER_ORDER[idx + 1]);
            }
          } else {
            this.autoLowStreak = 0;
            this.autoHighStreak = 0;
          }
        }
      }
    }

    if (this.city) {
      this.city.oceanUniforms.uTime.value = elapsed;
      this.city.radarDish.rotation.y = elapsed * 1.4;
      this.city.fountainJet.scale.y = 0.85 + Math.sin(elapsed * 8) * 0.22;
      const movedStream = this.lastStreamPos.distanceToSquared(this.playerPos) > 25;
      if (movedStream || this.frameIdx % 6 === 0) {
        this.lastStreamPos.copy(this.playerPos);
        this.city.updateStreaming(this.camera, this.playerPos, this.streamRadius);
      }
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

    this.updateSkyAndLighting(dt, flash, Boolean(interior));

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

    if (this.composer && this.composerEnabled && !this.isSoftwareGl) {
      if (this.gradePass) {
        const targetBlur =
          this.mode === 'playing' && this.activeVehicle
            ? Math.max(0, (this.lastSpeedNorm - 0.38) * 1.4)
            : 0;
        const targetDof = this.mode === 'menu' ? 0.52 : this.isAiming ? 0.42 : 0;
        const sunElev = this.weatherSys.skyUniforms.uSunDir.value.y;
        const targetWarmth = THREE.MathUtils.clamp(0.55 - Math.abs(sunElev - 0.12) * 0.7, 0.12, 0.88);
        const lerpAmt = 1 - Math.exp(-8 * dt);

        this.gradePass.uniforms.uSpeedBlur.value = THREE.MathUtils.lerp(
          this.gradePass.uniforms.uSpeedBlur.value,
          targetBlur,
          lerpAmt,
        );
        this.gradePass.uniforms.uDofAmount.value = THREE.MathUtils.lerp(
          this.gradePass.uniforms.uDofAmount.value,
          targetDof,
          lerpAmt,
        );
        this.gradePass.uniforms.uWarmth.value = THREE.MathUtils.lerp(
          this.gradePass.uniforms.uWarmth.value,
          targetWarmth,
          1 - Math.exp(-2 * dt),
        );
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudEmitTimer += rawDt;
    if (this.hudEmitTimer >= 0.085) {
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

    // Weapon hotkeys & cycling
    if (this.input.weaponSlotPressed > 0) {
      this.selectWeaponSlot(this.input.weaponSlotPressed);
      this.input.weaponSlotPressed = 0;
    }
    if (this.input.nextWeaponPressed) {
      this.cycleWeapon();
      this.input.nextWeaponPressed = false;
    }
    if (this.input.reloadPressed) {
      this.triggerReload();
      this.input.reloadPressed = false;
    }

    if (this.input.lookDeltaX !== 0 || this.input.lookDeltaY !== 0) {
      const sensScale = this.isAiming && this.equippedWeapon === 'sniper' ? 0.32 : this.isAiming ? 0.65 : 1.0;
      this.camYaw -= this.input.lookDeltaX * 0.0052 * sensScale;
      this.camPitch = THREE.MathUtils.clamp(
        this.camPitch + this.input.lookDeltaY * 0.0044 * sensScale,
        -0.38,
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

    // Smooth recoil recovery
    this.camRecoilPitch = THREE.MathUtils.lerp(this.camRecoilPitch, 0, 1 - Math.exp(-14 * dt));
    this.camRecoilYaw = THREE.MathUtils.lerp(this.camRecoilYaw, 0, 1 - Math.exp(-14 * dt));
    if (this.hitMarkerTimer > 0) this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
    if (this.fireCooldown > 0) this.fireCooldown = Math.max(0, this.fireCooldown - dt);

    if (this.muzzleFlashTimer > 0) {
      this.muzzleFlashTimer = Math.max(0, this.muzzleFlashTimer - dt);
      if (this.muzzleFlashTimer <= 0) {
        this.playerWeapons.muzzleFlash.visible = false;
      }
    }

    // Active reload progress completion
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const slot = this.getActiveWeaponSlot();
        const spec = WEAPON_SPECS[this.equippedWeapon];
        const needed = spec.magSize - slot.ammoInMag;
        const load = Math.min(needed, slot.reserveAmmo);
        slot.ammoInMag += load;
        slot.reserveAmmo -= load;
      }
    }

    soundEngine.updateAmbience(this.weather, this.playerPos.x, this.camSmoothYaw, inInterior);
    city.updateDoors(dt, this.playerPos);

    // Passive real estate income + periodic auto-save
    if (this.ownedProperties.length > 0) {
      this.passiveIncomeTimer -= dt;
      if (this.passiveIncomeTimer <= 0) {
        this.passiveIncomeTimer = 45;
        let rent = 0;
        for (const inter of city.interactables) {
          if (inter.kind === 'realestate' && inter.propertyName && this.ownedProperties.includes(inter.propertyName)) {
            rent += inter.propertyIncome ?? 450;
          }
        }
        if (rent > 0) {
          this.cash += rent;
          this.setActionLabel(`Property Rent Collected +$${rent}`);
          soundEngine.playPickup(false);
        }
      }
    }
    this.autoSaveTimer -= dt;
    if (this.autoSaveTimer <= 0) {
      this.autoSaveTimer = 12;
      this.saveGame();
    }

    let nearestVehicle: VehicleData | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.destroyed) continue;
      const maxRange = v.kind === 'airplane' || v.kind === 'truck' || v.kind === 'bus' || v.kind === 'boat' ? 6.2 : 3.9;
      const dist = v.position.distanceTo(this.playerPos);
      if (dist < maxRange && dist < bestScore) {
        bestScore = dist;
        nearestVehicle = v;
      }
    }

    let nearestInteract: CityInteractable | null = null;
    let bestInteractDist = Infinity;
    for (let i = 0; i < city.interactables.length; i++) {
      const inter = city.interactables[i];
      if (this.activeVehicle && inter.kind !== 'customs') continue;
      const dx = inter.x - this.playerPos.x;
      const dz = inter.z - this.playerPos.z;
      const dy = Math.abs(inter.y - this.playerPos.y);
      const d = Math.hypot(dx, dz);
      if (d < inter.radius && dy < 2.3 && d < bestInteractDist) {
        bestInteractDist = d;
        nearestInteract = inter;
      }
    }
    this.nearbyInteractable = nearestInteract;

    if (this.input.interactPressed) {
      this.input.interactPressed = false;
      if (nearestInteract && (this.activeVehicle || !nearestVehicle || bestInteractDist <= bestScore)) {
        this.triggerInteractable(nearestInteract);
      } else if (this.activeVehicle) {
        const prevVeh = this.activeVehicle;
        prevVeh.doorOpenTimer = 0.85;
        const exitOffset = prevVeh.kind === 'airplane' ? 4.2 : prevVeh.kind === 'boat' ? 2.8 : 2.2;
        const exitX = prevVeh.position.x - Math.cos(prevVeh.heading) * exitOffset;
        const exitZ = prevVeh.position.z + Math.sin(prevVeh.heading) * exitOffset;
        const groundY = city.groundHeightAt(exitX, exitZ);
        this.playerPos.set(exitX, Math.max(groundY, prevVeh.position.y + (prevVeh.kind === 'boat' ? 0.35 : 0)), exitZ);
        resolveCylinderStaticCollisions(
          this.playerPos,
          0.38,
          1.75,
          city.spatialGrid,
          this.vehicles,
        );
        this.playerVel.set(0, 0, 0);
        this.playerHeading = prevVeh.heading;
        prevVeh.occupiedByPlayer = false;
        prevVeh.sirenActive = false;
        this.activeVehicle = null;
        this.playerRig.root.rotation.set(0, this.playerHeading, 0);
        this.playerRig.bodyGroup.rotation.set(0, 0, 0);
        this.playerRig.contactShadow.visible = true;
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
        this.activeVehicle.doorOpenTimer = 0.85;
        this.isAiming = false;
        this.isCrouching = false;
        this.combatStanceTimer = 0;
        this.targetStatus = 'none';
        this.reloadTimer = 0;
        this.playerRig.root.visible = true;
        this.camUserOrbitTimer = 0;
        this.reverseHoldTimer = 0;
        this.camVehicleAlignBoost = 0.9;
        const verb =
          nearestVehicle.kind === 'helicopter' || nearestVehicle.kind === 'airplane'
            ? 'Flying'
            : nearestVehicle.kind === 'motorcycle'
              ? 'Riding'
              : nearestVehicle.kind === 'boat'
                ? 'Boating'
                : 'Driving';
        this.setActionLabel(`${verb} ${nearestVehicle.name}`);
      }
    }

    if (this.input.hornPressed) {
      this.input.hornPressed = false;
      if (this.activeVehicle) {
        if (
          this.activeVehicle.role === 'police' ||
          this.activeVehicle.role === 'ambulance' ||
          this.activeVehicle.role === 'firetruck'
        ) {
          this.activeVehicle.sirenActive = !this.activeVehicle.sirenActive;
          this.setActionLabel(this.activeVehicle.sirenActive ? 'Siren Activated' : 'Siren Off');
        } else if (
          this.activeVehicle.kind !== 'helicopter' &&
          this.activeVehicle.kind !== 'airplane'
        ) {
          soundEngine.playHorn(this.activeVehicle.kind === 'motorcycle');
        }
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

    const vehCallbacks = {
      onEmitSmoke: (pos: THREE.Vector3, burning: boolean) => {
        this.vfx.spawnSmokePuff(pos, true, burning ? 1.35 : 0.85);
        if (burning && Math.random() < 0.35) {
          this.vfx.spawnFireZone(pos, 2.2, 1.3);
        }
      },
      onVehicleExplode: (v: VehicleData) => {
        this.triggerExplosion(v.position, 11.5, 1.25);
        if (v.occupiedByPlayer && this.activeVehicle === v) {
          // Eject survivor with blast damage
          this.activeVehicle.occupiedByPlayer = false;
          this.activeVehicle = null;
          this.playerRig.root.visible = true;
          this.playerPos.y += 1.2;
          this.handleIncomingDamage(55);
        }
      },
      onPoliceEngage: () => {
        // Nearest idle police officer gets alerted automatically via wantedLevel >= 1
      },
      onFiretruckExtinguish: (pos: THREE.Vector3) => {
        const count = this.vfx.extinguishFireNear(pos, 22);
        if (count > 0) {
          this.setActionLabel('VCFD Extinguished Fire');
        }
      },
    };

    if (this.activeVehicle) {
      const veh = this.activeVehicle;
      const isAircraft = veh.kind === 'helicopter' || veh.kind === 'airplane';

      updateVehicles(
        this.vehicles,
        dt,
        elapsed,
        city.spatialGrid,
        {
          throttle: moveInputY,
          steer: moveInputX,
          brake: this.input.jumpPressed || (veh.kind !== 'airplane' && this.input.ascend),
          ascend: this.input.ascend,
          descend: this.input.descend || this.input.sprint,
        },
        this.playerPos,
        this.wantedLevel,
        isNight,
        city.groundHeightAt,
        vehCallbacks,
        this.streamRadius,
      );
      this.input.jumpPressed = false;
      this.input.punchPressed = false;
      this.input.kickPressed = false;
      this.input.dodgePressed = false;

      if (this.activeVehicle) {
        this.playerPos.copy(veh.position);
        this.playerHeading = veh.heading;

        // Position visible player rig cleanly in the driver's seat with animated steering pose
        const seatAnchor = veh.bodyTiltGroup ?? veh.mesh;
        seatAnchor.updateMatrixWorld(true);
        if (veh.driverSeat) {
          _seatWorldPos.copy(veh.driverSeat);
        } else {
          _seatWorldPos.set(veh.kind === 'motorcycle' ? 0 : -0.36, veh.kind === 'motorcycle' ? 0.42 : 0.24, -0.18);
        }
        _seatWorldPos.y += veh.kind === 'motorcycle' ? -0.34 : -0.26;
        seatAnchor.localToWorld(_seatWorldPos);
        seatAnchor.getWorldQuaternion(_seatWorldQuat);
        this.playerRig.root.position.copy(_seatWorldPos);
        this.playerRig.root.quaternion.copy(_seatWorldQuat);
        this.playerRig.weaponMount.visible = false;
        updateSeatedCharacterPose(this.playerRig, veh.kind, veh.steerAngle, dt);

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
      }
    } else {
      updateVehicles(
        this.vehicles,
        dt,
        elapsed,
        city.spatialGrid,
        { throttle: 0, steer: 0, brake: false, ascend: false, descend: false },
        this.playerPos,
        this.wantedLevel,
        isNight,
        city.groundHeightAt,
        vehCallbacks,
        this.streamRadius,
      );

      const activeSpec = WEAPON_SPECS[this.equippedWeapon];
      this.isAiming = Boolean(this.input.aimHeld && activeSpec.isFirearm && this.reloadTimer <= 0);
      if (this.combatStanceTimer > 0) {
        this.combatStanceTimer = Math.max(0, this.combatStanceTimer - dt);
      }
      if (this.input.crouchTogglePressed) {
        this.input.crouchTogglePressed = false;
        this.isCrouching = !this.isCrouching;
      }

      const wantsSprint = this.input.sprint || (this.input.joyActive && inputMag > 0.85);
      if (wantsSprint && inputMag > 0.35 && !this.isAiming) {
        this.isCrouching = false;
      }
      const effectiveCrouch = this.isCrouching || this.input.crouchHeld;

      const canSprint =
        wantsSprint &&
        inputMag > 0.15 &&
        this.stamina > 2 &&
        !this.input.blockHeld &&
        !this.isAiming &&
        !effectiveCrouch;
      const targetSpeed =
        inputMag > 0.08
          ? (this.isAiming ? 2.75 : effectiveCrouch ? 2.85 : this.input.blockHeld ? 2.6 : canSprint ? 10.2 : 5.4) *
            inputMag
          : 0;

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

      // Compute exact 3D target under movable mouse reticle (or screen center when pointerLocked/scoped)
      const useCenterReticle =
        this.input.pointerLocked || (this.isAiming && this.equippedWeapon === 'sniper');
      const reticleNdcX = useCenterReticle ? 0 : THREE.MathUtils.clamp(this.input.aimNdcX, -0.94, 0.94);
      const reticleNdcY = useCenterReticle ? 0 : THREE.MathUtils.clamp(this.input.aimNdcY, -0.88, 0.88);

      // Smooth 360 horizontal camera turn when moving cursor toward left/right edges while armed
      if (activeSpec.isFirearm && !this.input.pointerLocked && Math.abs(reticleNdcX) > 0.56) {
        const edgeFrac = (Math.abs(reticleNdcX) - 0.56) / 0.38;
        this.camYaw -= Math.sign(reticleNdcX) * edgeFrac * (this.isAiming ? 2.4 : 1.75) * dt;
      }

      if (activeSpec.isFirearm) {
        _aimNdcVec.set(reticleNdcX, reticleNdcY);
        this.raycaster.setFromCamera(_aimNdcVec, this.camera);
        _rayOrigin.copy(this.raycaster.ray.origin);
        _rayDir.copy(this.raycaster.ray.direction);
        const probe = castBallisticRay(
          _rayOrigin,
          _rayDir,
          activeSpec.range,
          city.spatialGrid,
          city.dynamicProps,
          this.vehicles,
          this.npcs,
          city.groundHeightAt,
          this.activeVehicle,
        );
        _aimTargetPoint.copy(probe.point);
        this.lastTargetDist = probe.hit ? probe.distance : 55;
        if (probe.kind === 'npc' && probe.npc) {
          this.targetStatus =
            probe.npc.isHostile || probe.npc.isPolice || probe.npc.isMilitary ? 'hostile' : 'npc';
        } else if (probe.kind === 'prop' && probe.prop?.explosive) {
          this.targetStatus = 'explosive';
        } else if (probe.kind === 'vehicle') {
          this.targetStatus = 'vehicle';
        } else {
          this.targetStatus = 'none';
        }

        const chestY = this.playerPos.y + 1.38 - (effectiveCrouch ? 0.35 : 0);
        const toTx = _aimTargetPoint.x - this.playerPos.x;
        const toTy = _aimTargetPoint.y - chestY;
        const toTz = _aimTargetPoint.z - this.playerPos.z;
        const horizT = Math.max(0.4, Math.hypot(toTx, toTz));
        this.lastAimWorldYaw = Math.atan2(toTx, toTz);
        this.lastAimPitch = THREE.MathUtils.clamp(
          Math.asin(THREE.MathUtils.clamp(toTy / Math.hypot(horizT, toTy), -0.78, 0.78)),
          -0.78,
          0.78,
        );
      } else {
        this.targetStatus = 'none';
        this.lastAimWorldYaw = this.camYaw + Math.PI;
        this.lastAimPitch = -this.camSmoothPitch;
      }

      const inFirearmStance =
        (this.isAiming || this.combatStanceTimer > 0) && activeSpec.isFirearm && this.reloadTimer <= 0;
      if (inFirearmStance) {
        // Lock player facing directly toward the 3D point under the independent reticle
        const turnDiff = Math.atan2(
          Math.sin(this.lastAimWorldYaw - this.playerHeading),
          Math.cos(this.lastAimWorldYaw - this.playerHeading),
        );
        this.playerHeading += turnDiff * (1 - Math.exp(-24 * dt));
      } else if (_moveVec.lengthSq() > 0.001) {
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
          this.isCrouching = false;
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
        this.isCrouching = false;
        this.playerVel.y = 8.8;
        this.isGrounded = false;
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.stamina = Math.max(0, this.stamina - 6);
        soundEngine.playJump();
      }

      // Handle Primary Attack / Fire Input
      const wantsAttack = this.input.fireHeld || this.input.punchPressed;
      if (this.input.punchPressed) this.input.punchPressed = false;

      if (activeSpec.isFirearm) {
        if (wantsAttack) {
          if (activeSpec.auto || !this.fireTriggerLatch) {
            this.fireTriggerLatch = true;
            this.fireEquippedWeapon();
          }
        } else {
          this.fireTriggerLatch = false;
        }
      } else if (this.equippedWeapon === 'bat') {
        if (wantsAttack && !this.fireTriggerLatch) {
          this.fireTriggerLatch = true;
          if (this.playerAnim.swingTimer <= 0.05) {
            this.playerAnim.swingTimer = this.playerAnim.swingDuration;
            this.playerAnim.strikeHitTriggered = false;
            this.stamina = Math.max(0, this.stamina - 6);
            this.playerVel.x += Math.sin(this.playerHeading) * 4.2;
            this.playerVel.z += Math.cos(this.playerHeading) * 4.2;
            soundEngine.playPunchSwing(true);
          }
        } else if (!wantsAttack) {
          this.fireTriggerLatch = false;
        }
      } else {
        // Unarmed martial arts punches
        if (wantsAttack && !this.fireTriggerLatch) {
          this.fireTriggerLatch = true;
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
        } else if (!wantsAttack) {
          this.fireTriggerLatch = false;
        }
      }

      if (this.input.kickPressed) {
        this.input.kickPressed = false;
        if (this.playerAnim.kickTimer <= 0.05 && this.playerAnim.punchTimer <= 0.08 && !activeSpec.isFirearm) {
          this.playerAnim.kickTimer = this.playerAnim.kickDuration;
          this.playerAnim.strikeHitTriggered = false;
          this.stamina = Math.max(0, this.stamina - 9);
          this.playerVel.x += Math.sin(this.playerHeading) * 5.2;
          this.playerVel.z += Math.cos(this.playerHeading) * 5.2;
          soundEngine.playPunchSwing(true);
        }
      }

      const isKicking = this.playerAnim.kickTimer > 0;
      const isSwinging = this.playerAnim.swingTimer > 0;
      const strikeTimer = isKicking
        ? this.playerAnim.kickTimer
        : isSwinging
          ? this.playerAnim.swingTimer
          : this.playerAnim.punchTimer;
      const strikeDur = isKicking
        ? this.playerAnim.kickDuration
        : isSwinging
          ? this.playerAnim.swingDuration
          : this.playerAnim.punchDuration;
      if (strikeTimer > 0 && !this.playerAnim.strikeHitTriggered && strikeTimer < strikeDur * 0.68) {
        this.playerAnim.strikeHitTriggered = true;
        this.evaluateCombatHit(isKicking || isSwinging || this.playerAnim.punchComboIndex === 2, isSwinging);
      }

      this.playerVel.y -= 22.0 * dt;
      this.playerPos.x += this.playerVel.x * dt;
      this.playerPos.z += this.playerVel.z * dt;
      this.playerPos.y += this.playerVel.y * dt;

      resolveCylinderStaticCollisions(
        this.playerPos,
        0.38,
        1.75,
        city.spatialGrid,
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
      this.playerRig.root.rotation.set(0, this.playerHeading, 0);
      this.playerRig.contactShadow.visible = true;
      this.playerRig.weaponMount.visible = this.equippedWeapon !== 'unarmed';

      const heightAbove = Math.max(0, this.playerPos.y - supportY);
      (this.playerRig.contactShadow.material as THREE.MeshBasicMaterial).opacity =
        THREE.MathUtils.clamp(0.56 - heightAbove * 0.15, 0.1, 0.56);

      this.playerAnim.aiming = this.isAiming;
      this.playerAnim.crouching = effectiveCrouch;
      this.playerAnim.combatStanceTimer = this.combatStanceTimer;
      this.playerAnim.aimPitch = this.lastAimPitch;
      this.playerAnim.aimYawOffset = inFirearmStance
        ? THREE.MathUtils.clamp(Math.atan2(0.24, Math.max(3.5, this.lastTargetDist)), 0.01, 0.14)
        : 0;
      this.playerAnim.equippedWeapon = this.equippedWeapon;

      // Animate firearm mechanical components (slide blowback, cycling bolt, pump, mag reload)
      const parts = this.playerWeapons.animParts;
      const kick = this.playerAnim.recoilKick;
      const reloadP =
        this.reloadTimer > 0 && activeSpec.reloadTime > 0
          ? 1 - this.reloadTimer / activeSpec.reloadTime
          : 0;
      const magDrop = reloadP > 0 ? Math.sin(reloadP * Math.PI) * 0.15 : 0;
      if (parts.pistolSlide) parts.pistolSlide.position.y = -0.082 + kick * 0.048;
      if (parts.pistolMag) parts.pistolMag.position.z = -0.034 - magDrop;
      if (parts.rifleBolt) parts.rifleBolt.position.y = -0.085 + kick * 0.055;
      if (parts.rifleMag) parts.rifleMag.position.z = -0.052 - magDrop;
      if (parts.shotgunPump) {
        const pumpSlide = reloadP > 0 ? Math.sin(reloadP * Math.PI * 2) * 0.06 : kick * 0.065;
        parts.shotgunPump.position.y = -0.36 + pumpSlide;
      }
      if (parts.sniperBolt) {
        parts.sniperBolt.position.y = -0.08 + kick * 0.05;
      }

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
        this.input.blockHeld && !activeSpec.isFirearm,
        (sp) => soundEngine.playFootstep(sp, surf),
        this.playerWeapons.leftHandAnchors[this.equippedWeapon],
      );

      // Gentle on-foot automatic camera alignment (paused while aiming or in active firing stance!)
      if (!inFirearmStance && this.camUserOrbitTimer <= 0 && inputMag > 0.18 && horizSpeed > 1.2) {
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

    // Restricted Military Base trespass check
    if (isInsideMilitaryBase(this.playerPos.x, this.playerPos.z)) {
      if (!this.milTrespassWarned) {
        this.milTrespassWarned = true;
        this.setActionLabel('RESTRICTED: Fort Horizon Military Base');
      }
      if (this.wantedLevel < 3) {
        this.wantedLevel = 3;
      }
      this.wantedTimer = Math.max(this.wantedTimer, 12);
    } else {
      this.milTrespassWarned = false;
    }

    // NPC simulation + Gunfire handling
    this.updateNpcsFn?.(
      dt,
      elapsed,
      this.playerPos,
      this.wantedLevel,
      Boolean(this.activeVehicle),
      this.weather,
      city.spatialGrid,
      this.vehicles,
      (dmg) => this.handleIncomingDamage(dmg),
      (origin, dir, weaponId, shooter) => this.handleNpcFireShot(origin, dir, weaponId, shooter),
      this.streamRadius,
      this.frameIdx,
    );

    updateDynamicProps(
      city.dynamicProps,
      dt,
      this.playerPos,
      this.playerVel,
      city.spatialGrid,
      this.vehicles,
      city.groundHeightAt,
    );
    this.updatePickups(dt, elapsed);
    this.missions.update(elapsed, this.playerPos, (label, reward, done) => {
      this.cash += reward;
      this.setActionLabel(label);
      soundEngine.playPickup(done);
    });
    this.vfx.update(dt, city.groundHeightAt);

    // Fire Zone ambient burn damage & smoke
    const fireZones = this.vfx.getActiveFireZones();
    if (fireZones.length > 0) {
      this.fireBurnAccum += dt;
      if (this.fireBurnAccum >= 0.45) {
        this.fireBurnAccum = 0;
        for (let f = 0; f < fireZones.length; f++) {
          const fz = fireZones[f];
          if (!this.activeVehicle && this.playerPos.distanceTo(fz.position) < fz.radius + 0.6) {
            this.handleIncomingDamage(7);
          }
          for (let i = 0; i < this.npcs.length; i++) {
            const n = this.npcs[i];
            if (n.downedTimer <= 0 && n.position.distanceTo(fz.position) < fz.radius + 0.5) {
              n.health = Math.max(0, n.health - 12);
              n.fleeTimer = 8;
            }
          }
        }
      }
    }

    // Spatial emergency siren audio tracking
    let closestPoliceSiren = 999;
    let closestEmsSiren = 999;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.destroyed) continue;
      const isPoliceSiren =
        v.role === 'police' && (v.sirenActive || (this.wantedLevel >= 1 && !v.occupiedByPlayer));
      const isEmsSiren =
        (v.role === 'ambulance' || v.role === 'firetruck') &&
        (v.sirenActive || (Boolean(v.emergencyTarget) && !v.occupiedByPlayer));
      if (isPoliceSiren) {
        closestPoliceSiren = Math.min(closestPoliceSiren, v.position.distanceTo(this.playerPos));
      } else if (isEmsSiren) {
        closestEmsSiren = Math.min(closestEmsSiren, v.position.distanceTo(this.playerPos));
      }
    }
    soundEngine.updateSiren(
      closestPoliceSiren < 155,
      closestEmsSiren < 155 && closestPoliceSiren >= 155,
      Math.min(closestPoliceSiren, closestEmsSiren),
      dt,
    );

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

  private fireEquippedWeapon(): void {
    if (!this.city) return;
    if (this.reloadTimer > 0 || this.fireCooldown > 0) return;

    const spec = WEAPON_SPECS[this.equippedWeapon];
    const slot = this.getActiveWeaponSlot();
    if (slot.ammoInMag <= 0) {
      soundEngine.playDryFire();
      this.fireCooldown = 0.22;
      if (slot.reserveAmmo > 0) {
        this.triggerReload();
      } else {
        this.setActionLabel('Out of Ammo — Find Ammo Crates');
      }
      return;
    }

    slot.ammoInMag -= 1;
    this.fireCooldown = spec.fireRate;
    this.playerAnim.recoilTimer = 0.14;
    this.combatStanceTimer = 1.35;
    this.playerAnim.combatStanceTimer = 1.35;
    this.muzzleFlashTimer = 0.055;
    this.playerWeapons.muzzleFlash.visible = true;
    this.playerWeapons.muzzleFlash.rotation.z = Math.random() * Math.PI * 2;

    // Immediately snap character azimuth and upper-body aim pose toward exact 3D target under movable crosshair
    const useCenterReticle =
      this.input.pointerLocked || (this.isAiming && this.equippedWeapon === 'sniper');
    const reticleNdcX = useCenterReticle ? 0 : THREE.MathUtils.clamp(this.input.aimNdcX, -0.94, 0.94);
    const reticleNdcY = useCenterReticle ? 0 : THREE.MathUtils.clamp(this.input.aimNdcY, -0.88, 0.88);
    _aimNdcVec.set(reticleNdcX, reticleNdcY);
    this.raycaster.setFromCamera(_aimNdcVec, this.camera);
    _rayOrigin.copy(this.raycaster.ray.origin);
    _rayDir.copy(this.raycaster.ray.direction);

    const camAimHit = castBallisticRay(
      _rayOrigin,
      _rayDir,
      spec.range,
      this.city.spatialGrid,
      this.city.dynamicProps,
      this.vehicles,
      this.npcs,
      this.city.groundHeightAt,
      this.activeVehicle,
    );
    _aimTargetPoint.copy(camAimHit.point);

    const chestY = this.playerPos.y + 1.38 - (this.isCrouching || this.input.crouchHeld ? 0.35 : 0);
    const toTx = _aimTargetPoint.x - this.playerPos.x;
    const toTy = _aimTargetPoint.y - chestY;
    const toTz = _aimTargetPoint.z - this.playerPos.z;
    const horizT = Math.max(0.4, Math.hypot(toTx, toTz));
    const aimHeading = Math.atan2(toTx, toTz);
    const pitchBias = THREE.MathUtils.clamp(
      Math.asin(THREE.MathUtils.clamp(toTy / Math.hypot(horizT, toTy), -0.78, 0.78)),
      -0.78,
      0.78,
    );

    this.playerHeading = aimHeading;
    this.playerRig.root.rotation.set(0, this.playerHeading, 0);
    const yawOffset = THREE.MathUtils.clamp(Math.atan2(0.24, Math.max(3.5, camAimHit.distance)), 0.01, 0.14);
    this.playerAnim.aimPitch = pitchBias;
    this.playerAnim.aimYawOffset = yawOffset;
    if (this.playerAnim.aimBlend < 0.85) {
      this.playerAnim.aimBlend = 1.0;
      this.playerRig.torso.rotation.y = -0.18;
      this.playerRig.rightShoulder.rotation.set(-1.46 - pitchBias * 0.78, 0, 0.18 + yawOffset);
      this.playerRig.rightElbow.rotation.x = -0.14;
    }
    this.playerRig.root.updateMatrixWorld(true);

    // Camera recoil impulse (smoothly damped, no shaking)
    const crouchRecoilMul = this.isCrouching || this.input.crouchHeld ? 0.72 : 1.0;
    const adsRecoilMul = (this.isAiming ? 0.62 : 1.0) * crouchRecoilMul;
    this.camRecoilPitch = Math.min(0.14, this.camRecoilPitch + spec.recoilPitch * adsRecoilMul);
    this.camRecoilYaw += (Math.random() - 0.5) * spec.recoilPitch * 0.45 * crouchRecoilMul;

    this.playerWeapons.muzzleFlash.getWorldPosition(_muzzleWorld);
    this.vfx.flashLightAt(_muzzleWorld, 0xffc864, 8.5, 18, 0.055);
    soundEngine.playGunshot(this.equippedWeapon);

    // Eject rotating brass shell casing from receiver ejection port
    _ejPortWorld.copy(this.playerWeapons.ejectionPorts[this.equippedWeapon]).applyMatrix4(this.playerWeapons.root.matrixWorld);
    _ejRight.set(Math.cos(this.camSmoothYaw), 0, -Math.sin(this.camSmoothYaw));
    _ejUp.set(0, 1, 0);
    this.vfx.spawnShellCasing(_ejPortWorld, _ejRight, _ejUp, this.equippedWeapon === 'shotgun');

    // Alert nearby civilians & escalate if shooting in metro
    this.triggerNpcPanicFn?.(this.playerPos, 54);
    if (this.wantedLevel === 0) {
      for (let i = 0; i < this.npcs.length; i++) {
        if (
          this.npcs[i].isPolice &&
          this.npcs[i].downedTimer <= 0 &&
          this.npcs[i].position.distanceTo(this.playerPos) < 42
        ) {
          this.wantedLevel = 1;
          this.wantedTimer = 14;
          break;
        }
      }
    }

    // Fire ballistic pellets from muzzle toward aim target
    const crouchSpreadMul = this.isCrouching || this.input.crouchHeld ? 0.68 : 1.0;
    const spreadRad = spec.spread * (this.isAiming ? 0.28 : 1.0) * crouchSpreadMul;
    for (let p = 0; p < spec.pellets; p++) {
      _shotDir.subVectors(_aimTargetPoint, _muzzleWorld).normalize();
      if (p === 0) {
        this.vfx.spawnMuzzleSmoke(_muzzleWorld, _shotDir, this.equippedWeapon === 'shotgun' ? 0.36 : 0.22);
      }
      if (spreadRad > 0.0001) {
        _shotDir.x += (Math.random() - 0.5) * spreadRad * 2;
        _shotDir.y += (Math.random() - 0.5) * spreadRad * 2;
        _shotDir.z += (Math.random() - 0.5) * spreadRad * 2;
        _shotDir.normalize();
      }

      const hit = castBallisticRay(
        _muzzleWorld,
        _shotDir,
        spec.range,
        this.city.spatialGrid,
        this.city.dynamicProps,
        this.vehicles,
        this.npcs,
        this.city.groundHeightAt,
        this.activeVehicle,
      );

      this.vfx.spawnTracer(_muzzleWorld, hit.point, this.equippedWeapon === 'sniper' ? 0xfef08a : 0xffd166);
      this.applyBallisticImpact(hit, spec.damage, _shotDir);
    }

    if (slot.ammoInMag === 0 && slot.reserveAmmo > 0) {
      this.triggerReload();
    }
  }

  private applyBallisticImpact(
    hit: ReturnType<typeof castBallisticRay>,
    damage: number,
    shotDir: THREE.Vector3,
  ): void {
    let impactSurf: BulletImpactSurface = 'concrete';

    if (hit.kind === 'npc' && hit.npc) {
      impactSurf = 'flesh';
      const npc = hit.npc;
      const totalDmg = damage * (hit.headshot ? 2.0 : 1.0);
      const wasAlive = npc.health > 0;
      npc.health = Math.max(0, npc.health - totalDmg);
      npc.hitFlash = 1;
      npc.stunTimer = Math.max(npc.stunTimer, 0.35);
      npc.fleeTimer = 9.0;
      npc.velocity.set(shotDir.x * 6.5, 0, shotDir.z * 6.5);

      this.hitMarkerTimer = 0.16;
      this.hitMarkerKill = wasAlive && npc.health === 0;
      if (this.hitMarkerKill) {
        this.comboCount++;
        this.comboResetTimer = 3.0;
        this.cash += npc.isMilitary ? 250 : npc.isHostile ? 150 : 100;
        this.setActionLabel(
          hit.headshot
            ? `Headshot Takedown +$${npc.isHostile || npc.isMilitary ? 150 : 100}`
            : `Eliminated +$${npc.isHostile || npc.isMilitary ? 150 : 100}`,
        );
      }

      const wantedBump = npc.isPolice || npc.isMilitary ? 2 : 1;
      this.wantedLevel = Math.min(5, Math.max(this.wantedLevel, wantedBump));
      this.wantedTimer = 16;
    } else if (hit.kind === 'prop' && hit.prop) {
      const prop = hit.prop;
      impactSurf = prop.explosive ? 'metal' : 'dirt';
      prop.velocity.x += shotDir.x * 7.5;
      prop.velocity.z += shotDir.z * 7.5;
      prop.velocity.y += 2.2;
      prop.sleeping = false;
      prop.hitFlash = 1;

      if (prop.explosive && !prop.exploded) {
        prop.health = (prop.health ?? 35) - damage;
        if (prop.health <= 0) {
          this.detonateProp(prop);
        }
      }
    } else if (hit.kind === 'vehicle' && hit.vehicle) {
      impactSurf = 'metal';
      const v = hit.vehicle;
      if (!v.destroyed) {
        v.health = Math.max(0, v.health - damage * 0.85);
        this.hitMarkerTimer = 0.12;
        this.hitMarkerKill = v.health <= 0;
        if (v.role === 'police' || v.role === 'military') {
          this.wantedLevel = Math.min(5, Math.max(2, this.wantedLevel + 1));
          this.wantedTimer = 16;
        }
      }
    } else if (hit.kind === 'water') {
      impactSurf = 'water';
    } else if (hit.kind === 'terrain') {
      impactSurf = 'dirt';
    }

    if (hit.kind !== 'miss') {
      this.vfx.spawnBulletImpact(hit.point, hit.normal, impactSurf);
      soundEngine.playBulletImpact(impactSurf, hit.distance);
    }
  }

  private detonateProp(prop: CityWorld['dynamicProps'][number]): void {
    if (prop.exploded) return;
    prop.exploded = true;
    prop.mesh.visible = false;
    this.triggerExplosion(prop.position, 10.5, 1.15);
  }

  private triggerExplosion(center: THREE.Vector3, radius: number, intensity: number): void {
    this.vfx.spawnExplosion(center, radius, intensity);
    this.vfx.spawnFireZone(center, 11.5, Math.min(3.4, radius * 0.28));

    const distToPlayer = center.distanceTo(this.playerPos);
    _camRight.set(Math.cos(this.camSmoothYaw), 0, -Math.sin(this.camSmoothYaw));
    _shotDir.subVectors(center, this.playerPos).normalize();
    const pan = _shotDir.dot(_camRight);
    soundEngine.playExplosion(distToPlayer, pan);

    // Camera blast shockwave jolt
    if (distToPlayer < 48) {
      const shakeAmt = (1 - distToPlayer / 48) * 0.065;
      this.camRecoilPitch = Math.min(0.15, this.camRecoilPitch + shakeAmt);
      this.camRecoilYaw += (Math.random() - 0.5) * shakeAmt;
    }

    // Panic nearby pedestrians & notify emergency services
    this.triggerNpcPanicFn?.(center, 85);
    this.dispatchEmergencyServices(center);
    if (distToPlayer < 45) {
      this.wantedLevel = Math.min(5, Math.max(this.wantedLevel, 2));
      this.wantedTimer = 16;
    }

    // Blast damage to player
    if (distToPlayer < radius) {
      const falloff = 1 - distToPlayer / radius;
      this.handleIncomingDamage(Math.round(78 * falloff));
    }

    // Blast damage & launch on NPCs
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.downedTimer > 0) continue;
      const d = n.position.distanceTo(center);
      if (d < radius) {
        const falloff = 1 - d / radius;
        const dirX = d > 0.1 ? (n.position.x - center.x) / d : 1;
        const dirZ = d > 0.1 ? (n.position.z - center.z) / d : 0;
        n.velocity.set(dirX * 18 * falloff, 0, dirZ * 18 * falloff);
        n.stunTimer = 1.2;
        n.health = Math.max(0, n.health - 150 * falloff);
      }
    }

    // Blast force + chained barrel detonations on props
    if (this.city) {
      for (let i = 0; i < this.city.dynamicProps.length; i++) {
        const p = this.city.dynamicProps[i];
        if (p.exploded) continue;
        const d = p.position.distanceTo(center);
        if (d < radius) {
          const falloff = 1 - d / radius;
          const dirX = d > 0.1 ? (p.position.x - center.x) / d : 1;
          const dirZ = d > 0.1 ? (p.position.z - center.z) / d : 0;
          p.velocity.x += dirX * 22 * falloff;
          p.velocity.z += dirZ * 22 * falloff;
          p.velocity.y += 12 * falloff;
          p.sleeping = false;
          if (p.explosive && falloff > 0.25) {
            p.health = 0;
            this.detonateProp(p);
          }
        }
      }
    }

    // Blast damage on nearby vehicles
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.destroyed) continue;
      const d = v.position.distanceTo(center);
      if (d < radius && d > 0.6) {
        const falloff = 1 - d / radius;
        v.health = Math.max(0, v.health - 220 * falloff);
      }
    }
  }

  private dispatchEmergencyServices(incidentPos: THREE.Vector3): void {
    let closestAmb: VehicleData | null = null;
    let ambDist = Infinity;
    let closestFire: VehicleData | null = null;
    let fireDist = Infinity;

    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (v.destroyed || v.occupiedByPlayer) continue;
      const d = v.position.distanceTo(incidentPos);
      if (v.role === 'ambulance' && d < ambDist) {
        ambDist = d;
        closestAmb = v;
      } else if (v.role === 'firetruck' && d < fireDist) {
        fireDist = d;
        closestFire = v;
      }
    }

    if (closestAmb && ambDist < 280) {
      closestAmb.emergencyTarget = incidentPos.clone();
      closestAmb.sirenActive = true;
    }
    if (closestFire && fireDist < 340) {
      closestFire.emergencyTarget = incidentPos.clone();
      closestFire.sirenActive = true;
    }
  }

  private handleNpcFireShot(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    weaponId: WeaponId,
    shooter: NpcData,
  ): void {
    if (!this.city) return;
    const dist = origin.distanceTo(this.playerPos);
    _camRight.set(Math.cos(this.camSmoothYaw), 0, -Math.sin(this.camSmoothYaw));
    _shotDir.subVectors(origin, this.playerPos).normalize();
    const pan = _shotDir.dot(_camRight);
    soundEngine.playGunshot(weaponId, dist, pan);

    // Slight realistic inaccuracy for NPC shots
    const spread = shooter.isMilitary ? 0.045 : shooter.isPolice ? 0.065 : 0.095;
    _shotDir.copy(dir);
    _shotDir.x += (Math.random() - 0.5) * spread * 2;
    _shotDir.y += (Math.random() - 0.5) * spread * 1.4;
    _shotDir.z += (Math.random() - 0.5) * spread * 2;
    _shotDir.normalize();

    const maxDist = Math.min(72, dist + 10);
    const coverHit = castBallisticRay(
      origin,
      _shotDir,
      maxDist,
      this.city.spatialGrid,
      [],
      [],
      [],
      this.city.groundHeightAt,
      null,
    );

    const endPoint =
      coverHit.kind !== 'miss'
        ? coverHit.point
        : _npcMissEnd.copy(origin).addScaledVector(_shotDir, maxDist);
    this.vfx.spawnTracer(origin, endPoint, 0xf87171);

    // Check if shot clears walls and reaches player hit cylinder (zero GC)
    _npcToPlayer.set(
      this.playerPos.x - origin.x,
      this.playerPos.y + 1.0 - origin.y,
      this.playerPos.z - origin.z,
    );
    const proj = _npcToPlayer.dot(_shotDir);
    if (proj > 0 && proj <= coverHit.distance + 0.5) {
      _npcClosest.copy(origin).addScaledVector(_shotDir, proj);
      _npcTargetCenter.set(this.playerPos.x, this.playerPos.y + 1.0, this.playerPos.z);
      const errSq = _npcClosest.distanceToSquared(_npcTargetCenter);
      const hitRad = this.activeVehicle ? 1.35 : 0.56;
      if (errSq <= hitRad * hitRad) {
        const dmg = weaponId === 'shotgun' ? 14 : weaponId === 'rifle' ? 9 : 11;
        if (this.activeVehicle && !this.activeVehicle.destroyed) {
          this.activeVehicle.health = Math.max(0, this.activeVehicle.health - dmg);
          this.handleIncomingDamage(dmg * 0.45);
        } else {
          this.handleIncomingDamage(dmg);
        }
      }
    }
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

  private evaluateCombatHit(isHeavy: boolean, isBatSwing = false): void {
    if (!this.city) return;
    const reach = isBatSwing ? 1.85 : isHeavy ? 1.35 : 1.15;
    _punchCenter.set(
      this.playerPos.x + Math.sin(this.playerHeading) * reach,
      this.playerPos.y + 1.15,
      this.playerPos.z + Math.cos(this.playerHeading) * reach,
    );
    let connected = false;

    for (let i = 0; i < this.city.dynamicProps.length; i++) {
      const p = this.city.dynamicProps[i];
      if (p.exploded) continue;
      const dx = p.position.x - _punchCenter.x;
      const dz = p.position.z - _punchCenter.z;
      const dy = p.position.y - _punchCenter.y;
      if (dx * dx + dz * dz < (p.radius + 0.95) ** 2 && Math.abs(dy) < 1.25) {
        const force = isBatSwing ? 22 : isHeavy ? 16 : 10;
        p.velocity.x += Math.sin(this.playerHeading) * force;
        p.velocity.z += Math.cos(this.playerHeading) * force;
        p.velocity.y += isHeavy || isBatSwing ? 7.0 : 4.2;
        p.angularVelocity.set(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 12,
          (Math.random() - 0.5) * 16,
        );
        p.sleeping = false;
        p.hitFlash = 1;
        connected = true;
        this.vfx.spawnPunchImpact(p.position, 0xfbbf24);
        if (p.explosive) {
          p.health = (p.health ?? 35) - (isBatSwing ? 36 : 20);
          if (p.health <= 0) this.detonateProp(p);
        }
      }
    }

    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.downedTimer > 0) continue;
      const dx = n.position.x - _punchCenter.x;
      const dz = n.position.z - _punchCenter.z;
      if (dx * dx + dz * dz < (isBatSwing ? 1.75 : 1.35) ** 2) {
        const kb = isBatSwing ? 16 : isHeavy ? 13 : 8;
        const dmg = isBatSwing ? 64 : isHeavy ? 52 : 30;
        n.velocity.set(Math.sin(this.playerHeading) * kb, 0, Math.cos(this.playerHeading) * kb);
        n.stunTimer = isHeavy || isBatSwing ? 0.95 : 0.55;
        n.fleeTimer = 8.0;
        n.health = Math.max(0, n.health - dmg);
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
      if (v.occupiedByPlayer || v.destroyed) continue;
      const dx = v.position.x - _punchCenter.x;
      const dz = v.position.z - _punchCenter.z;
      if (dx * dx + dz * dz < (v.halfWidth + 1.1) ** 2) {
        connected = true;
        v.health = Math.max(0, v.health - (isBatSwing ? 38 : 18));
        this.vfx.spawnPunchImpact(_punchCenter, 0x38bdf8);
        this.wantedLevel = Math.min(5, Math.max(1, this.wantedLevel));
        this.wantedTimer = 12;
      }
    }

    if (connected) {
      this.comboCount++;
      this.comboResetTimer = 2.6;
      soundEngine.playPunchImpact(isHeavy || isBatSwing);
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
          soundEngine.playPickup(false);

          if (p.kind === 'ammo') {
            for (const slot of this.weaponSlots) {
              const spec = WEAPON_SPECS[slot.id];
              if (spec.isFirearm) {
                slot.reserveAmmo = Math.min(spec.maxReserve, slot.reserveAmmo + spec.magSize * 3);
              }
            }
            this.setActionLabel('Ammo Crate Restocked');
          } else if (p.kind === 'health') {
            this.health = Math.min(this.maxHealth, this.health + 50);
            this.armor = Math.min(100, this.armor + 25);
            this.setActionLabel('First Aid +50 HP');
          } else {
            this.cash += p.amount;
            this.armor = Math.min(100, this.armor + 15);
            this.setActionLabel(`+$${p.amount}`);
          }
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
        this.playerAnim.swingTimer > 0 ||
        this.playerAnim.dodgeTimer > 0 ||
        this.input.blockHeld);
    const isSprinting =
      !this.activeVehicle &&
      this.mode === 'playing' &&
      !this.isAiming &&
      (this.input.sprint ||
        (this.input.joyActive && Math.hypot(this.input.joyX, this.input.joyY) > 0.85)) &&
      speedNorm > 0.62;

    this.camAimBlend = immediate
      ? this.isAiming
        ? 1
        : 0
      : THREE.MathUtils.lerp(this.camAimBlend, this.isAiming ? 1 : 0, 1 - Math.exp(-14 * dt));

    const targetArmBase =
      kind === 'airplane'
        ? 14.5 + speedNorm * 4.2
        : kind === 'helicopter'
          ? 11.2 + speedNorm * 2.5
          : kind === 'boat'
            ? 8.2 + speedNorm * 1.4
            : isHeavy
              ? 10.6 + speedNorm * 1.6 + (isReversing ? 0.9 : 0)
              : kind === 'car'
                ? 6.4 + speedNorm * 1.3 + (isReversing ? 0.85 : 0)
                : kind === 'motorcycle'
                  ? 4.9 + speedNorm * 0.9 + (isReversing ? 0.65 : 0)
                  : THREE.MathUtils.lerp(
                      4.25 +
                        (isSprinting ? 0.58 : 0) +
                        (isCombat ? 0.38 : 0) +
                        (!this.isGrounded ? 0.24 : 0) +
                        speedNorm * 0.22,
                      2.15,
                      this.camAimBlend,
                    );

    const crouchCamDrop = !this.activeVehicle ? this.playerAnim.crouchBlend * 0.42 : 0;
    const targetLookHeight =
      kind === 'airplane'
        ? 2.5
        : kind === 'helicopter'
          ? 2.2
          : kind === 'boat'
            ? 1.75
            : isHeavy
              ? 2.35
              : this.activeVehicle
                ? 1.55
                : THREE.MathUtils.lerp(isSprinting ? 1.58 : 1.52, 1.58, this.camAimBlend) - crouchCamDrop;

    if (immediate) {
      this.camSmoothArmBase = targetArmBase;
      this.camSmoothLookHeight = targetLookHeight;
      this.camSmoothYaw = this.camYaw;
      this.camSmoothPitch = this.camPitch;
    } else {
      const stateBlend = 1 - Math.exp(-8.5 * dt);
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

    const effYaw = this.camSmoothYaw + this.camRecoilYaw;
    const effPitch = THREE.MathUtils.clamp(this.camSmoothPitch - this.camRecoilPitch, -0.45, 1.15);

    // Persistent over-the-shoulder framing when armed so character head never blocks reticle
    _camRight.set(Math.cos(effYaw), 0, -Math.sin(effYaw));
    const hasFirearm = WEAPON_SPECS[this.equippedWeapon].isFirearm;
    const shoulderShift =
      this.activeVehicle || (this.isAiming && this.equippedWeapon === 'sniper')
        ? 0
        : hasFirearm
          ? Math.max(0.56, 0.72 * this.camAimBlend)
          : 0.36 * this.camAimBlend;

    _camTarget.set(
      this.playerPos.x + _camRight.x * shoulderShift,
      this.playerPos.y + this.camSmoothLookHeight,
      this.playerPos.z + _camRight.z * shoulderShift,
    );

    if (immediate) {
      this.camSmoothTarget.copy(_camTarget);
    } else {
      const xzDamp = 1 - Math.exp(-(this.activeVehicle ? 32 : 28) * dt);
      const yDamp = 1 - Math.exp(-(this.activeVehicle ? 18 : this.isGrounded ? 14 : 8.5) * dt);
      this.camSmoothTarget.x = THREE.MathUtils.lerp(this.camSmoothTarget.x, _camTarget.x, xzDamp);
      this.camSmoothTarget.z = THREE.MathUtils.lerp(this.camSmoothTarget.z, _camTarget.z, xzDamp);
      this.camSmoothTarget.y = THREE.MathUtils.lerp(this.camSmoothTarget.y, _camTarget.y, yDamp);
    }

    const idealArmDist = this.camSmoothArmBase * (this.camAimBlend > 0.35 ? 1.0 : this.camZoom);
    const horizDist = Math.cos(effPitch) * idealArmDist;
    const vertDist = Math.sin(effPitch) * idealArmDist;

    _camDesired.set(
      this.camSmoothTarget.x + Math.sin(effYaw) * horizDist,
      this.camSmoothTarget.y + vertDist,
      this.camSmoothTarget.z + Math.cos(effYaw) * horizDist,
    );

    if (this.city) {
      clampCameraOutsideBuildings(
        this.camSmoothTarget,
        _camDesired,
        this.city.spatialGrid,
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

    const adsFov = this.equippedWeapon === 'sniper' ? 19 : 44;
    const baseFov = this.activeVehicle ? 64 + speedNorm * 14 : isSprinting ? 63 : 60 + speedNorm * 4;
    const targetFov = THREE.MathUtils.lerp(baseFov, adsFov, this.camAimBlend);

    if (immediate) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    } else if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-10 * dt));
      this.camera.updateProjectionMatrix();
    }

    // Hide character body only while zoomed into full Sniper Scope optic
    if (!this.activeVehicle && this.mode === 'playing') {
      const sniperScoped = this.isAiming && this.equippedWeapon === 'sniper' && this.camera.fov < 26;
      this.playerRig.root.visible = !sniperScoped;
    }
  }

  private triggerInteractable(inter: CityInteractable): void {
    if (inter.kind === 'elevator' && inter.targetPos) {
      this.playerPos.set(inter.targetPos[0], inter.targetPos[1], inter.targetPos[2]);
      this.playerVel.set(0, 0, 0);
      this.playerRig.root.position.copy(this.playerPos);
      this.setActionLabel(inter.label);
      soundEngine.playPickup(false);
    } else if (inter.kind === 'customs') {
      const cost = 300;
      if (!this.activeVehicle) {
        this.setActionLabel('Drive a vehicle inside Vice Auto Customs');
        return;
      }
      if (this.cash < cost) {
        this.setActionLabel(`Need $${cost} for Respray & Repair`);
        return;
      }
      this.cash -= cost;
      this.activeVehicle.health = this.activeVehicle.maxHealth;
      this.wantedLevel = 0;
      const customPalette = [0xf43f5e, 0x06b6d4, 0xfbbf24, 0x8b5cf6, 0x10b981, 0xf8fafc, 0x18181b];
      const nextColor = customPalette[Math.floor(Math.random() * customPalette.length)];
      for (const pm of this.activeVehicle.paintMaterials) {
        pm.color.setHex(nextColor);
      }
      this.setActionLabel('Auto Customs: Repaired, Resprayed & Heat Cleared (-$300)');
      soundEngine.playPickup(true);
      this.saveGame();
    } else if (inter.kind === 'gunshop') {
      const cost = inter.id === 'vcpd_armory' ? 500 : 600;
      if (this.cash < cost) {
        this.setActionLabel(`Need $${cost} for Ammo & Armor`);
        return;
      }
      this.cash -= cost;
      this.armor = 100;
      for (const slot of this.weaponSlots) {
        const spec = WEAPON_SPECS[slot.id];
        if (spec.isFirearm) {
          slot.ammoInMag = spec.magSize;
          slot.reserveAmmo = spec.maxReserve;
        }
      }
      this.setActionLabel(`Full Armor & Ammunition Restocked (-$${cost})`);
      soundEngine.playPickup(true);
      this.saveGame();
    } else if (inter.kind === 'hospital') {
      const cost = 150;
      if (this.cash < cost) {
        this.setActionLabel(`Need $${cost} for Trauma Care`);
        return;
      }
      this.cash -= cost;
      this.health = this.maxHealth;
      this.stamina = 100;
      this.setActionLabel('Vice General: Full Health Restored (-$150)');
      soundEngine.playPickup(false);
      this.saveGame();
    } else if (inter.kind === 'wardrobe') {
      this.outfitIndex = (this.outfitIndex + 1) % VICE_OUTFITS.length;
      const outfit = VICE_OUTFITS[this.outfitIndex];
      applyOutfitToRig(this.playerRig, outfit.shirt, outfit.pants, outfit.shades);
      this.setActionLabel(`Equipped Outfit: ${outfit.name}`);
      soundEngine.playPickup(false);
      this.saveGame();
    } else if (inter.kind === 'realestate' && inter.propertyName && inter.propertyPrice) {
      if (this.ownedProperties.includes(inter.propertyName)) {
        this.setActionLabel(`Owned: ${inter.propertyName} (+$${inter.propertyIncome ?? 450}/min)`);
        return;
      }
      if (this.cash < inter.propertyPrice) {
        this.setActionLabel(`Need $${inter.propertyPrice.toLocaleString()} to buy ${inter.propertyName}`);
        return;
      }
      this.cash -= inter.propertyPrice;
      this.ownedProperties = [...this.ownedProperties, inter.propertyName];
      this.setActionLabel(`Purchased ${inter.propertyName}!`);
      soundEngine.playPickup(true);
      this.saveGame();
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
        if (v.destroyed) continue;
        const maxRange = v.kind === 'airplane' || v.kind === 'truck' || v.kind === 'bus' || v.kind === 'boat' ? 6.2 : 3.9;
        const dist = v.position.distanceTo(this.playerPos);
        if (dist < maxRange && dist < bestScore) {
          bestScore = dist;
          nearbyVehicleName = v.name;
          nearbyVehicleKind = v.kind;
        }
      }
    }

    const entities: MinimapEntity[] = [];
    let emergencyActive = false;
    for (let i = 0; i < this.vehicles.length; i++) {
      const v = this.vehicles[i];
      if (!v.occupiedByPlayer && !v.destroyed) {
        let type: MinimapEntity['type'] =
          v.kind === 'airplane'
            ? 'airplane'
            : v.kind === 'helicopter'
              ? 'helicopter'
              : v.kind === 'boat'
                ? 'boat'
                : v.kind === 'motorcycle'
                  ? 'motorcycle'
                  : v.kind === 'truck'
                    ? 'truck'
                    : v.kind === 'bus'
                      ? 'bus'
                      : 'vehicle';
        if (v.role === 'police') type = 'police_car';
        else if (v.role === 'ambulance' || v.role === 'firetruck') {
          type = 'emergency';
          if (v.sirenActive || v.emergencyTarget) emergencyActive = true;
        }
        entities.push({ x: v.position.x, z: v.position.z, type });
      }
    }
    if (this.city) {
      for (let i = 0; i < this.city.pickups.length; i++) {
        const p = this.city.pickups[i];
        if (!p.collected) {
          entities.push({
            x: p.position.x,
            z: p.position.z,
            type: p.kind === 'ammo' ? 'ammo' : 'pickup',
          });
        }
      }
    }
    for (let i = 0; i < this.npcs.length; i++) {
      const n = this.npcs[i];
      if (n.downedTimer > 0) continue;
      entities.push({
        x: n.position.x,
        z: n.position.z,
        type: n.isMilitary ? 'military' : n.isPolice ? 'police' : n.isHostile ? 'hostile' : 'npc',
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

    const activeSpec = WEAPON_SPECS[this.equippedWeapon];
    const activeSlot = this.getActiveWeaponSlot();
    const reloadProg =
      this.reloadTimer > 0 && activeSpec.reloadTime > 0
        ? 1 - this.reloadTimer / activeSpec.reloadTime
        : 0;

    const useCenterReticle =
      this.input.pointerLocked || (this.isAiming && this.equippedWeapon === 'sniper');
    const ndcX = useCenterReticle ? 0 : THREE.MathUtils.clamp(this.input.aimNdcX, -0.94, 0.94);
    const ndcY = useCenterReticle ? 0 : THREE.MathUtils.clamp(this.input.aimNdcY, -0.88, 0.88);

    let interactPrompt: string | null = null;
    if (this.nearbyInteractable) {
      if (
        this.nearbyInteractable.kind === 'realestate' &&
        this.nearbyInteractable.propertyName &&
        this.ownedProperties.includes(this.nearbyInteractable.propertyName)
      ) {
        interactPrompt = `Owned: ${this.nearbyInteractable.propertyName}`;
      } else {
        interactPrompt = this.nearbyInteractable.label;
      }
    }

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
      interactPrompt,
      ownedProperties: this.ownedProperties,
      outfitIndex: this.outfitIndex,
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
      graphicsMode: this.graphicsMode,
      effectiveQuality: this.effectiveQuality,
      weapon: {
        equipped: this.equippedWeapon,
        name: activeSpec.name,
        shortLabel: activeSpec.shortLabel,
        isFirearm: activeSpec.isFirearm,
        ammoInMag: activeSlot.ammoInMag,
        magSize: activeSpec.magSize,
        reserveAmmo: activeSlot.reserveAmmo,
        isReloading: this.reloadTimer > 0,
        reloadProgress: reloadProg,
        isAiming: this.isAiming,
        isCrouching: !this.activeVehicle && (this.isCrouching || this.input.crouchHeld),
        isSniperScoped: this.isAiming && this.equippedWeapon === 'sniper' && this.camera.fov < 26,
        crosshairSpread:
          activeSpec.spread *
            (this.isAiming ? 0.28 : 1.0) *
            (!this.activeVehicle && (this.isCrouching || this.input.crouchHeld) ? 0.68 : 1.0) +
          Math.min(0.03, this.camRecoilPitch * 0.25),
        reticleX: ndcX * 0.5 + 0.5,
        reticleY: -ndcY * 0.5 + 0.5,
        pointerLocked: this.input.pointerLocked,
        targetStatus: this.activeVehicle ? 'none' : this.targetStatus,
        slots: this.weaponSlots.map((s) => ({ ...s })),
      },
      hitMarkerTimer: this.hitMarkerTimer,
      hitMarkerKill: this.hitMarkerKill,
      emergencyActive,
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
    Object.values(this.envRTs).forEach((rt) => rt?.dispose());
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
