import * as THREE from 'three';

type BurstKind = 'ring' | 'spark' | 'smoke' | 'fireball' | 'debris' | 'scorch' | 'shell';
type GeoBucket = 'ring' | 'spark' | 'puff' | 'debris' | 'scorch' | 'shell';

interface PooledBurst {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  bucket: GeoBucket;
  active: boolean;
  life: number;
  maxLife: number;
  kind: BurstKind;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  startScale: number;
  endScale: number;
  gravity: number;
  baseOpacity: number;
  age: number;
}

interface PooledTracer {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  active: boolean;
  start: THREE.Vector3;
  end: THREE.Vector3;
  life: number;
  maxLife: number;
}

export interface FireZone {
  id: number;
  position: THREE.Vector3;
  radius: number;
  life: number;
  maxLife: number;
  emitTimer: number;
}

export type BulletImpactSurface = 'metal' | 'concrete' | 'flesh' | 'water' | 'dirt';

export class VfxPool {
  private bursts: PooledBurst[] = [];
  private tracers: PooledTracer[] = [];
  private fireZones: FireZone[] = [];
  private nextFireId = 1;
  private scene: THREE.Scene;

  private ringGeo: THREE.RingGeometry;
  private sparkGeo: THREE.OctahedronGeometry;
  private puffGeo: THREE.BufferGeometry;
  private debrisGeo: THREE.BoxGeometry;
  private scorchGeo: THREE.PlaneGeometry;
  private tracerGeo: THREE.BoxGeometry;
  private shellGeo: THREE.CylinderGeometry;

  private smokePuffTex: THREE.CanvasTexture;
  private fireGlowTex: THREE.CanvasTexture;
  private scorchTex: THREE.CanvasTexture;

  private flashLight: THREE.PointLight;
  private flashLife = 0;
  private flashMaxLife = 0.08;
  private flashBaseIntensity = 0;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  private createSoftRadialTex(innerHex: string, midHex: string, edgeHex: string, ragged = false): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, size, size);

    const cx = size * 0.5;
    const grad = ctx.createRadialGradient(cx, cx, 2, cx, cx, cx);
    grad.addColorStop(0, innerHex);
    grad.addColorStop(0.42, midHex);
    grad.addColorStop(1, edgeHex);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    if (ragged) {
      // Soft wispy organic cloud lobes
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const dist = 16 + (i % 3) * 8;
        const lx = cx + Math.cos(a) * dist;
        const ly = cx + Math.sin(a) * dist;
        const lg = ctx.createRadialGradient(lx, ly, 2, lx, ly, 36);
        lg.addColorStop(0, innerHex);
        lg.addColorStop(0.5, midHex);
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lg;
        ctx.fillRect(0, 0, size, size);
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  private createCrossedPuffGeo(): THREE.BufferGeometry {
    // 3 intersecting alpha-feathered planes at 60-degree offsets -> volumetric puff from all angles
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const half = 0.56;
    const angles = [0, Math.PI / 3, (Math.PI * 2) / 3];
    for (let p = 0; p < 3; p++) {
      const cos = Math.cos(angles[p]);
      const sin = Math.sin(angles[p]);
      const base = p * 4;
      const corners = [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half],
      ];
      for (let c = 0; c < 4; c++) {
        const [x, y] = corners[c];
        positions.push(x * cos, y, x * sin);
        normals.push(-sin, 0, cos);
      }
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.smokePuffTex = this.createSoftRadialTex('rgba(255,255,255,0.92)', 'rgba(220,220,225,0.45)', 'rgba(200,200,205,0)', true);
    this.fireGlowTex = this.createSoftRadialTex('rgba(255,255,255,1.0)', 'rgba(255,180,90,0.68)', 'rgba(255,70,0,0)', true);
    this.scorchTex = this.createSoftRadialTex('rgba(10,10,12,0.92)', 'rgba(18,18,22,0.52)', 'rgba(18,18,22,0)', true);

    this.ringGeo = new THREE.RingGeometry(0.14, 0.28, 22);
    this.sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
    this.puffGeo = this.createCrossedPuffGeo();
    this.debrisGeo = new THREE.BoxGeometry(0.24, 0.16, 0.32);
    this.scorchGeo = new THREE.PlaneGeometry(2.1, 2.1);
    this.scorchGeo.rotateX(-Math.PI / 2);
    this.tracerGeo = new THREE.BoxGeometry(0.036, 0.036, 1.0);
    this.shellGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.032, 6);
    this.shellGeo.rotateZ(Math.PI / 2);

    this.flashLight = new THREE.PointLight(0xffb84d, 0, 32, 1.6);
    this.scene.add(this.flashLight);

    // Pre-allocate zero-GC tracer pool
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe49e,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.tracers.push({
        mesh,
        mat,
        active: false,
        start: new THREE.Vector3(),
        end: new THREE.Vector3(),
        life: 0,
        maxLife: 0.1,
      });
    }

    const addBurstSlots = (bucket: GeoBucket, geo: THREE.BufferGeometry, count: number, doubleSide = false) => {
      for (let i = 0; i < count; i++) {
        const mat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: bucket === 'puff' ? this.smokePuffTex : bucket === 'scorch' ? this.scorchTex : null,
          transparent: true,
          opacity: 1,
          alphaTest: bucket === 'puff' || bucket === 'scorch' ? 0.01 : 0,
          depthWrite: bucket === 'debris',
          side: doubleSide || bucket === 'puff' ? THREE.DoubleSide : THREE.FrontSide,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.visible = false;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        this.bursts.push({
          mesh,
          mat,
          bucket,
          active: false,
          life: 0,
          maxLife: 1,
          kind: 'spark',
          vel: new THREE.Vector3(),
          rotVel: new THREE.Vector3(),
          startScale: 1,
          endScale: 1,
          gravity: 0,
          baseOpacity: 1,
          age: 0,
        });
      }
    };

    // Fixed capacity object pools per geometry (zero alloc/dispose during combat!)
    addBurstSlots('spark', this.sparkGeo, 96);
    addBurstSlots('puff', this.puffGeo, 96, true);
    addBurstSlots('debris', this.debrisGeo, 42);
    addBurstSlots('ring', this.ringGeo, 18, true);
    addBurstSlots('scorch', this.scorchGeo, 18);
    addBurstSlots('shell', this.shellGeo, 36);
  }

  private acquireBurst(bucket: GeoBucket): PooledBurst {
    let oldest: PooledBurst | null = null;
    let oldestLife = Infinity;
    for (let i = 0; i < this.bursts.length; i++) {
      const b = this.bursts[i];
      if (b.bucket !== bucket) continue;
      if (!b.active) return b;
      if (b.life < oldestLife) {
        oldestLife = b.life;
        oldest = b;
      }
    }
    return oldest!;
  }

  private setPuffMap(b: PooledBurst, tex: THREE.CanvasTexture): void {
    if (b.mat.map !== tex) {
      b.mat.map = tex;
      b.mat.needsUpdate = true;
    }
  }

  public flashLightAt(pos: THREE.Vector3, colorHex = 0xffc15e, intensity = 7.5, distance = 16, duration = 0.065): void {
    this.flashLight.position.copy(pos);
    this.flashLight.color.setHex(colorHex);
    this.flashLight.distance = distance;
    this.flashBaseIntensity = intensity;
    this.flashLight.intensity = intensity;
    this.flashMaxLife = Math.max(0.03, duration);
    this.flashLife = this.flashMaxLife;
  }

  public spawnTracer(start: THREE.Vector3, end: THREE.Vector3, colorHex = 0xffe49e): void {
    const dist = start.distanceTo(end);
    if (dist < 0.2) return;

    let slot: PooledTracer | null = null;
    let minLife = Infinity;
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (!tr.active) {
        slot = tr;
        break;
      }
      if (tr.life < minLife) {
        minLife = tr.life;
        slot = tr;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.92;
    const segLen = Math.min(dist, Math.max(2.6, Math.min(9.5, dist * 0.18)));
    slot.mesh.scale.set(1, 1, segLen);
    slot.mesh.position.copy(start);
    slot.mesh.lookAt(end);
    slot.mesh.visible = true;
    slot.start.copy(start);
    slot.end.copy(end);
    slot.maxLife = THREE.MathUtils.clamp(dist / 240, 0.035, 0.16);
    slot.life = slot.maxLife;
  }

  public spawnShellCasing(pos: THREE.Vector3, rightDir: THREE.Vector3, upDir: THREE.Vector3, isShotgun = false): void {
    const shell = this.acquireBurst('shell');
    shell.active = true;
    shell.kind = 'shell';
    shell.mat.color.setHex(isShotgun ? 0xdc2626 : 0xeab308);
    shell.mat.blending = THREE.NormalBlending;
    shell.baseOpacity = 1;
    shell.mat.opacity = 1;
    shell.mesh.position.copy(pos);
    shell.mesh.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    shell.startScale = isShotgun ? 1.45 : 1.0;
    shell.endScale = isShotgun ? 1.3 : 0.85;
    shell.mesh.scale.setScalar(shell.startScale);
    shell.mesh.visible = true;

    const sideSpd = 2.0 + Math.random() * 1.4;
    const upSpd = 1.9 + Math.random() * 1.1;
    shell.vel.set(
      rightDir.x * sideSpd + upDir.x * upSpd + (Math.random() - 0.5) * 0.4,
      rightDir.y * sideSpd + upDir.y * upSpd,
      rightDir.z * sideSpd + upDir.z * upSpd + (Math.random() - 0.5) * 0.4,
    );
    shell.rotVel.set((Math.random() - 0.5) * 28, (Math.random() - 0.5) * 28, (Math.random() - 0.5) * 28);
    shell.life = 1.65;
    shell.maxLife = 1.65;
    shell.gravity = 11.5;
  }

  public spawnMuzzleSmoke(pos: THREE.Vector3, dir: THREE.Vector3, scale = 0.24): void {
    const slot = this.acquireBurst('puff');
    slot.active = true;
    slot.kind = 'smoke';
    this.setPuffMap(slot, this.smokePuffTex);
    slot.mat.color.setHex(0xd4d4d8);
    slot.mat.blending = THREE.NormalBlending;
    slot.baseOpacity = 0.38;
    slot.mat.opacity = 0.38;
    slot.mesh.position.copy(pos);
    slot.mesh.rotation.set(0, Math.random() * Math.PI, 0);
    slot.startScale = scale * 0.65;
    slot.endScale = scale * 2.5;
    slot.mesh.scale.setScalar(slot.startScale);
    slot.mesh.visible = true;
    slot.life = 0.42;
    slot.maxLife = 0.42;
    slot.vel.set(dir.x * 2.2 + (Math.random() - 0.5) * 0.4, 0.9 + Math.random() * 0.5, dir.z * 2.2 + (Math.random() - 0.5) * 0.4);
    slot.rotVel.set(0.8, 1.8, 0);
    slot.gravity = -0.7;
  }

  public spawnPunchImpact(pos: THREE.Vector3, colorHex = 0xfef08a): void {
    const ring = this.acquireBurst('ring');
    ring.active = true;
    ring.kind = 'ring';
    ring.mat.color.setHex(colorHex);
    ring.mat.blending = THREE.NormalBlending;
    ring.mat.opacity = 0.9;
    ring.mesh.position.copy(pos);
    ring.mesh.lookAt(pos.x, pos.y + 1, pos.z);
    ring.mesh.scale.setScalar(1);
    ring.mesh.visible = true;
    ring.vel.set(0, 0, 0);
    ring.rotVel.set(0, 0, 0);
    ring.life = 0.28;
    ring.maxLife = 0.28;
    ring.startScale = 1;
    ring.endScale = 4.4;
    ring.gravity = 0;
    ring.baseOpacity = 0.9;

    for (let i = 0; i < 6; i++) {
      const spark = this.acquireBurst('spark');
      spark.active = true;
      spark.kind = 'spark';
      spark.mat.color.setHex(i % 2 === 0 ? colorHex : 0xff4d6d);
      spark.mat.blending = THREE.NormalBlending;
      spark.mat.opacity = 1;
      spark.mesh.position.copy(pos);
      spark.mesh.rotation.set(0, 0, 0);
      spark.mesh.scale.setScalar(1);
      spark.mesh.visible = true;
      const angle = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 3.2 + Math.random() * 2.8;
      spark.vel.set(Math.cos(angle) * speed, 1.8 + Math.random() * 2.2, Math.sin(angle) * speed);
      spark.rotVel.set(0, 0, 0);
      spark.life = 0.34;
      spark.maxLife = 0.34;
      spark.startScale = 1;
      spark.endScale = 0.25;
      spark.gravity = 9.8;
      spark.baseOpacity = 1;
    }
  }

  public spawnBulletImpact(
    pos: THREE.Vector3,
    normal: THREE.Vector3,
    surface: BulletImpactSurface,
  ): void {
    const primaryColor =
      surface === 'metal'
        ? 0xffd166
        : surface === 'flesh'
          ? 0xdc2626
          : surface === 'water'
            ? 0xbae6fd
            : surface === 'dirt'
              ? 0xa16207
              : 0xd4d4d8;
    const secondaryColor =
      surface === 'metal'
        ? 0xfb923c
        : surface === 'flesh'
          ? 0x991b1b
          : surface === 'water'
            ? 0xe0f2fe
            : 0x9ca3af;

    const sparkCount = surface === 'metal' ? 6 : surface === 'water' ? 5 : 4;
    for (let i = 0; i < sparkCount; i++) {
      const usePuff = (surface === 'concrete' || surface === 'dirt' || surface === 'water') && i < 2;
      const slot = this.acquireBurst(usePuff ? 'puff' : 'spark');
      slot.active = true;
      slot.kind = usePuff ? 'smoke' : 'spark';
      if (usePuff) this.setPuffMap(slot, this.smokePuffTex);
      slot.mat.color.setHex(i % 2 === 0 ? primaryColor : secondaryColor);
      slot.mat.blending = THREE.NormalBlending;
      slot.baseOpacity = surface === 'concrete' ? 0.68 : 0.95;
      slot.mat.opacity = slot.baseOpacity;
      slot.mesh.position.copy(pos).addScaledVector(normal, 0.05);
      slot.mesh.rotation.set(0, 0, 0);
      slot.startScale = usePuff ? 0.28 : 0.85;
      slot.endScale = usePuff ? 1.1 : 0.15;
      slot.mesh.scale.setScalar(slot.startScale);
      slot.mesh.visible = true;

      const speed = surface === 'metal' ? 4.5 + Math.random() * 4.5 : 2.2 + Math.random() * 3.0;
      slot.vel.set(
        normal.x * speed + (Math.random() - 0.5) * 4.4,
        normal.y * speed + Math.random() * (surface === 'water' ? 4.6 : 2.8),
        normal.z * speed + (Math.random() - 0.5) * 4.4,
      );
      slot.rotVel.set(0, 0, 0);
      slot.life = usePuff ? 0.4 : 0.25;
      slot.maxLife = slot.life;
      slot.gravity = usePuff ? -1.4 : 11.5;
    }

    if (surface === 'water') {
      const ring = this.acquireBurst('ring');
      ring.active = true;
      ring.kind = 'ring';
      ring.mat.color.setHex(0xe0f2fe);
      ring.mat.blending = THREE.NormalBlending;
      ring.baseOpacity = 0.8;
      ring.mat.opacity = 0.8;
      ring.mesh.position.set(pos.x, pos.y + 0.04, pos.z);
      ring.mesh.rotation.set(-Math.PI / 2, 0, 0);
      ring.mesh.scale.setScalar(1);
      ring.mesh.visible = true;
      ring.vel.set(0, 0, 0);
      ring.rotVel.set(0, 0, 0);
      ring.life = 0.45;
      ring.maxLife = 0.45;
      ring.startScale = 1;
      ring.endScale = 5.5;
      ring.gravity = 0;
    }
  }

  public spawnSmokePuff(pos: THREE.Vector3, dark = true, scale = 1.0): void {
    const slot = this.acquireBurst('puff');
    slot.active = true;
    slot.kind = 'smoke';
    this.setPuffMap(slot, this.smokePuffTex);
    slot.mat.color.setHex(dark ? 0x20252d : 0xc0cad4);
    slot.mat.blending = THREE.NormalBlending;
    slot.baseOpacity = dark ? 0.64 : 0.46;
    slot.mat.opacity = slot.baseOpacity;
    slot.mesh.position.set(
      pos.x + (Math.random() - 0.5) * 0.45,
      pos.y + 0.12,
      pos.z + (Math.random() - 0.5) * 0.45,
    );
    slot.mesh.rotation.set(0, Math.random() * Math.PI, 0);
    slot.startScale = 0.65 * scale;
    slot.endScale = 2.8 * scale;
    slot.mesh.scale.setScalar(slot.startScale);
    slot.mesh.visible = true;
    slot.life = 1.4 + Math.random() * 0.6;
    slot.maxLife = 2.0;
    slot.vel.set((Math.random() - 0.5) * 1.1, 2.5 + Math.random() * 1.4, (Math.random() - 0.5) * 1.1);
    slot.rotVel.set(0.4, 0.9, 0);
    slot.gravity = -0.6;
  }

  public spawnExplosion(pos: THREE.Vector3, radius = 9.5, intensity = 1.0): void {
    this.tmpVec.set(pos.x, pos.y + 1.4, pos.z);
    this.flashLightAt(this.tmpVec, 0xff7b1c, 20 * intensity, 44, 0.34);

    // 1. Core bright plasma fireball
    const core = this.acquireBurst('puff');
    core.active = true;
    core.kind = 'fireball';
    this.setPuffMap(core, this.fireGlowTex);
    core.mat.color.setHex(0xffd275);
    core.mat.blending = THREE.AdditiveBlending;
    core.baseOpacity = 0.98;
    core.mat.opacity = 0.98;
    core.mesh.position.copy(pos);
    core.mesh.rotation.set(0, Math.random() * Math.PI, 0);
    core.startScale = 1.4 * intensity;
    core.endScale = radius * 1.45;
    core.mesh.scale.setScalar(core.startScale);
    core.mesh.visible = true;
    core.life = 0.48;
    core.maxLife = 0.48;
    core.vel.set(0, 2.2, 0);
    core.rotVel.set(0.5, 1.4, 0.4);
    core.gravity = -1.5;

    // 2. Secondary orange-red billows
    for (let i = 0; i < 6; i++) {
      const f = this.acquireBurst('puff');
      f.active = true;
      f.kind = 'fireball';
      this.setPuffMap(f, this.fireGlowTex);
      f.mat.color.setHex(i % 2 === 0 ? 0xff6b1a : 0xff3d00);
      f.mat.blending = THREE.NormalBlending;
      f.baseOpacity = 0.9;
      f.mat.opacity = 0.9;
      f.mesh.position.set(
        pos.x + (Math.random() - 0.5) * 1.8,
        pos.y + 0.4 + Math.random() * 0.8,
        pos.z + (Math.random() - 0.5) * 1.8,
      );
      f.mesh.rotation.set(0, 0, 0);
      f.startScale = 0.9 * intensity;
      f.endScale = 4.6 * intensity;
      f.mesh.scale.setScalar(f.startScale);
      f.mesh.visible = true;
      f.life = 0.72 + Math.random() * 0.25;
      f.maxLife = 0.92;
      f.vel.set((Math.random() - 0.5) * 4.5, 3.4 + Math.random() * 3.8, (Math.random() - 0.5) * 4.5);
      f.rotVel.set(2, 2, 1);
      f.gravity = -1.8;
    }

    // 3. Expanding blast shockwave ring
    const shock = this.acquireBurst('ring');
    shock.active = true;
    shock.kind = 'ring';
    shock.mat.color.setHex(0xffa73b);
    shock.mat.blending = THREE.AdditiveBlending;
    shock.baseOpacity = 0.85;
    shock.mat.opacity = 0.85;
    shock.mesh.position.set(pos.x, pos.y + 0.16, pos.z);
    shock.mesh.rotation.set(-Math.PI / 2, 0, 0);
    shock.startScale = 1.5;
    shock.endScale = radius * 3.2;
    shock.mesh.scale.setScalar(1.5);
    shock.mesh.visible = true;
    shock.vel.set(0, 0, 0);
    shock.rotVel.set(0, 0, 0);
    shock.life = 0.44;
    shock.maxLife = 0.44;
    shock.gravity = 0;

    // 4. Dense rising black smoke cloud
    for (let i = 0; i < 5; i++) {
      this.tmpDir.set(
        pos.x + (Math.random() - 0.5) * 2.4,
        pos.y + 0.7 + i * 0.28,
        pos.z + (Math.random() - 0.5) * 2.4,
      );
      this.spawnSmokePuff(this.tmpDir, true, 1.55 * intensity);
    }

    // 5. Flying burning debris cubes
    for (let i = 0; i < 12; i++) {
      const d = this.acquireBurst('debris');
      d.active = true;
      d.kind = 'debris';
      d.mat.color.setHex(i % 3 === 0 ? 0xff5a1f : 0x27272a);
      d.mat.blending = THREE.NormalBlending;
      d.baseOpacity = 1;
      d.mat.opacity = 1;
      d.mesh.position.set(pos.x, pos.y + 0.6, pos.z);
      d.mesh.rotation.set(0, 0, 0);
      d.startScale = 0.8 + Math.random() * 0.6;
      d.endScale = 0.65;
      d.mesh.scale.setScalar(d.startScale);
      d.mesh.visible = true;
      const angle = Math.random() * Math.PI * 2;
      const spd = (5 + Math.random() * 11) * intensity;
      d.vel.set(Math.cos(angle) * spd, 6 + Math.random() * 10, Math.sin(angle) * spd);
      d.rotVel.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
      d.life = 1.45 + Math.random() * 0.7;
      d.maxLife = 2.1;
      d.gravity = 20;
    }

    // 6. Ground scorch blast decal
    const scorch = this.acquireBurst('scorch');
    scorch.active = true;
    scorch.kind = 'scorch';
    scorch.mat.color.setHex(0x0b0b0e);
    scorch.mat.blending = THREE.NormalBlending;
    scorch.baseOpacity = 0.78;
    scorch.mat.opacity = 0.78;
    scorch.mesh.position.set(pos.x, pos.y + 0.04, pos.z);
    scorch.mesh.rotation.set(0, 0, 0);
    const scorchRadius = Math.max(2.4, radius * 0.42);
    scorch.startScale = scorchRadius;
    scorch.endScale = scorchRadius;
    scorch.mesh.scale.setScalar(scorchRadius);
    scorch.mesh.visible = true;
    scorch.vel.set(0, 0, 0);
    scorch.rotVel.set(0, 0, 0);
    scorch.life = 16;
    scorch.maxLife = 16;
    scorch.gravity = 0;
  }

  public spawnFireZone(pos: THREE.Vector3, duration = 12, radius = 2.6): FireZone {
    for (let i = 0; i < this.fireZones.length; i++) {
      const f = this.fireZones[i];
      if (f.position.distanceToSquared(pos) < 9) {
        f.life = Math.max(f.life, duration);
        f.maxLife = Math.max(f.maxLife, duration);
        f.radius = Math.max(f.radius, radius);
        return f;
      }
    }
    const zone: FireZone = {
      id: this.nextFireId++,
      position: pos.clone(),
      radius,
      life: duration,
      maxLife: duration,
      emitTimer: 0,
    };
    this.fireZones.push(zone);
    return zone;
  }

  public extinguishFireNear(pos: THREE.Vector3, radius: number): number {
    let extinguished = 0;
    const rSq = radius * radius;
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      if (this.fireZones[i].position.distanceToSquared(pos) <= rSq) {
        this.spawnSmokePuff(this.fireZones[i].position, false, 2.0);
        this.fireZones.splice(i, 1);
        extinguished++;
      }
    }
    return extinguished;
  }

  public getActiveFireZones(): readonly FireZone[] {
    return this.fireZones;
  }

  public update(dt: number, groundFn?: (x: number, z: number) => number): void {
    // 1. Transient point light decay
    if (this.flashLife > 0) {
      this.flashLife = Math.max(0, this.flashLife - dt);
      const frac = this.flashLife / this.flashMaxLife;
      this.flashLight.intensity = this.flashBaseIntensity * frac * frac;
    } else if (this.flashLight.intensity > 0) {
      this.flashLight.intensity = 0;
    }

    // 2. Pooled bullet tracers
    for (let i = 0; i < this.tracers.length; i++) {
      const tr = this.tracers[i];
      if (!tr.active) continue;
      tr.life -= dt;
      if (tr.life <= 0) {
        tr.active = false;
        tr.mesh.visible = false;
        continue;
      }
      const prog = 1 - tr.life / tr.maxLife;
      this.tmpVec.lerpVectors(tr.start, tr.end, prog);
      tr.mesh.position.copy(this.tmpVec);
      tr.mat.opacity = 0.92 * (1 - prog * 0.45);
    }

    // 3. Dynamic ground fire zones
    for (let i = this.fireZones.length - 1; i >= 0; i--) {
      const f = this.fireZones[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.fireZones.splice(i, 1);
        continue;
      }
      f.emitTimer -= dt;
      if (f.emitTimer <= 0) {
        f.emitTimer = 0.095;
        const angle = Math.random() * Math.PI * 2;
        const rad = Math.random() * f.radius * 0.65;
        const fx = f.position.x + Math.cos(angle) * rad;
        const fz = f.position.z + Math.sin(angle) * rad;
        const fy = groundFn ? groundFn(fx, fz) : f.position.y;

        const flame = this.acquireBurst('puff');
        flame.active = true;
        flame.kind = 'fireball';
        this.setPuffMap(flame, this.fireGlowTex);
        flame.mat.color.setHex(Math.random() > 0.35 ? 0xff7b1c : 0xffd166);
        flame.mat.blending = THREE.AdditiveBlending;
        flame.baseOpacity = 0.88;
        flame.mat.opacity = 0.88;
        flame.mesh.position.set(fx, fy + 0.24, fz);
        flame.mesh.rotation.set(0, 0, 0);
        flame.startScale = 0.55;
        flame.endScale = 0.95;
        flame.mesh.scale.setScalar(0.55);
        flame.mesh.visible = true;
        flame.life = 0.36 + Math.random() * 0.16;
        flame.maxLife = 0.5;
        flame.vel.set((Math.random() - 0.5) * 0.6, 2.2 + Math.random() * 1.8, (Math.random() - 0.5) * 0.6);
        flame.rotVel.set(1, 2, 1);
        flame.gravity = -1.1;

        if (Math.random() < 0.42) {
          this.tmpDir.set(fx, fy + 0.9, fz);
          this.spawnSmokePuff(this.tmpDir, true, 1.05);
        }
      }
    }

    // 4. Pooled burst particles (zero scene mutation or GC!)
    for (let i = 0; i < this.bursts.length; i++) {
      const b = this.bursts[i];
      if (!b.active) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }

      const t = 1 - b.life / b.maxLife;
      if (b.kind === 'scorch') {
        b.mat.opacity = b.baseOpacity * (t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1);
        continue;
      }

      b.mat.opacity = b.baseOpacity * (1 - t);
      b.vel.y -= b.gravity * dt;
      b.mesh.position.addScaledVector(b.vel, dt);

      if (b.kind === 'debris' || b.kind === 'shell') {
        b.mesh.rotation.x += b.rotVel.x * dt;
        b.mesh.rotation.y += b.rotVel.y * dt;
        b.mesh.rotation.z += b.rotVel.z * dt;
        const gy = (groundFn ? groundFn(b.mesh.position.x, b.mesh.position.z) : 0) + (b.kind === 'shell' ? 0.02 : 0.1);
        if (b.mesh.position.y < gy) {
          b.mesh.position.y = gy;
          b.vel.y = Math.abs(b.vel.y) * (b.kind === 'shell' ? 0.42 : 0.35);
          b.vel.x *= 0.62;
          b.vel.z *= 0.62;
          b.rotVel.multiplyScalar(0.55);
        }
      } else if (b.kind === 'smoke' || b.kind === 'fireball') {
        b.mesh.rotation.x += b.rotVel.x * dt;
        b.mesh.rotation.y += b.rotVel.y * dt;
      }

      const s = THREE.MathUtils.lerp(b.startScale, b.endScale, t);
      b.mesh.scale.setScalar(s);
    }
  }

  public dispose(): void {
    for (const b of this.bursts) {
      this.scene.remove(b.mesh);
      b.mat.dispose();
    }
    for (const t of this.tracers) {
      this.scene.remove(t.mesh);
      t.mat.dispose();
    }
    this.bursts = [];
    this.tracers = [];
    this.fireZones = [];
    this.scene.remove(this.flashLight);
    this.ringGeo.dispose();
    this.sparkGeo.dispose();
    this.puffGeo.dispose();
    this.debrisGeo.dispose();
    this.scorchGeo.dispose();
    this.tracerGeo.dispose();
    this.shellGeo.dispose();
    this.smokePuffTex.dispose();
    this.fireGlowTex.dispose();
    this.scorchTex.dispose();
  }
}
