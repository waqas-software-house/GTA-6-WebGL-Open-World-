import * as THREE from 'three';

type BurstKind = 'ring' | 'spark' | 'smoke' | 'fireball' | 'debris' | 'scorch';
type GeoBucket = 'ring' | 'spark' | 'puff' | 'debris' | 'scorch';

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
  private puffGeo: THREE.IcosahedronGeometry;
  private debrisGeo: THREE.BoxGeometry;
  private scorchGeo: THREE.CircleGeometry;
  private tracerGeo: THREE.BoxGeometry;

  private flashLight: THREE.PointLight;
  private flashLife = 0;
  private flashMaxLife = 0.08;
  private flashBaseIntensity = 0;

  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.ringGeo = new THREE.RingGeometry(0.14, 0.28, 18);
    this.sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
    this.puffGeo = new THREE.IcosahedronGeometry(0.42, 1);
    this.debrisGeo = new THREE.BoxGeometry(0.24, 0.16, 0.32);
    this.scorchGeo = new THREE.CircleGeometry(1, 18);
    this.scorchGeo.rotateX(-Math.PI / 2);
    this.tracerGeo = new THREE.BoxGeometry(0.036, 0.036, 1.0);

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
          transparent: true,
          opacity: 1,
          depthWrite: bucket === 'debris',
          side: doubleSide ? THREE.DoubleSide : THREE.FrontSide,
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
    addBurstSlots('puff', this.puffGeo, 96);
    addBurstSlots('debris', this.debrisGeo, 42);
    addBurstSlots('ring', this.ringGeo, 18, true);
    addBurstSlots('scorch', this.scorchGeo, 18);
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
    slot.mat.color.setHex(dark ? 0x1f242b : 0xb8c2cc);
    slot.mat.blending = THREE.NormalBlending;
    slot.baseOpacity = dark ? 0.6 : 0.44;
    slot.mat.opacity = slot.baseOpacity;
    slot.mesh.position.set(
      pos.x + (Math.random() - 0.5) * 0.45,
      pos.y + 0.12,
      pos.z + (Math.random() - 0.5) * 0.45,
    );
    slot.mesh.rotation.set(0, 0, 0);
    slot.startScale = 0.55 * scale;
    slot.endScale = 2.6 * scale;
    slot.mesh.scale.setScalar(slot.startScale);
    slot.mesh.visible = true;
    slot.life = 1.4 + Math.random() * 0.6;
    slot.maxLife = 2.0;
    slot.vel.set((Math.random() - 0.5) * 1.1, 2.5 + Math.random() * 1.4, (Math.random() - 0.5) * 1.1);
    slot.rotVel.set(Math.random(), Math.random(), 0);
    slot.gravity = -0.6;
  }

  public spawnExplosion(pos: THREE.Vector3, radius = 9.5, intensity = 1.0): void {
    this.tmpVec.set(pos.x, pos.y + 1.4, pos.z);
    this.flashLightAt(this.tmpVec, 0xff7b1c, 20 * intensity, 44, 0.34);

    // 1. Core bright plasma fireball
    const core = this.acquireBurst('puff');
    core.active = true;
    core.kind = 'fireball';
    core.mat.color.setHex(0xffd275);
    core.mat.blending = THREE.AdditiveBlending;
    core.baseOpacity = 0.96;
    core.mat.opacity = 0.96;
    core.mesh.position.copy(pos);
    core.mesh.rotation.set(0, 0, 0);
    core.startScale = 1.2 * intensity;
    core.endScale = radius * 1.35;
    core.mesh.scale.setScalar(core.startScale);
    core.mesh.visible = true;
    core.life = 0.48;
    core.maxLife = 0.48;
    core.vel.set(0, 2.2, 0);
    core.rotVel.set(1.5, 2.0, 0.8);
    core.gravity = -1.5;

    // 2. Secondary orange-red billows
    for (let i = 0; i < 6; i++) {
      const f = this.acquireBurst('puff');
      f.active = true;
      f.kind = 'fireball';
      f.mat.color.setHex(i % 2 === 0 ? 0xff6b1a : 0xff3d00);
      f.mat.blending = THREE.NormalBlending;
      f.baseOpacity = 0.88;
      f.mat.opacity = 0.88;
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
        flame.mat.color.setHex(Math.random() > 0.35 ? 0xff7b1c : 0xffd166);
        flame.mat.blending = THREE.AdditiveBlending;
        flame.baseOpacity = 0.85;
        flame.mat.opacity = 0.85;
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

      if (b.kind === 'debris') {
        b.mesh.rotation.x += b.rotVel.x * dt;
        b.mesh.rotation.y += b.rotVel.y * dt;
        b.mesh.rotation.z += b.rotVel.z * dt;
        const gy = (groundFn ? groundFn(b.mesh.position.x, b.mesh.position.z) : 0) + 0.1;
        if (b.mesh.position.y < gy) {
          b.mesh.position.y = gy;
          b.vel.y = Math.abs(b.vel.y) * 0.35;
          b.vel.x *= 0.65;
          b.vel.z *= 0.65;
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
  }
}
