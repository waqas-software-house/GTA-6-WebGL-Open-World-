import * as THREE from 'three';

interface ImpactBurst {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  isRing: boolean;
  vel: THREE.Vector3;
}

export class VfxPool {
  private bursts: ImpactBurst[] = [];
  private scene: THREE.Scene;
  private ringGeo: THREE.RingGeometry;
  private sparkGeo: THREE.OctahedronGeometry;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.ringGeo = new THREE.RingGeometry(0.14, 0.28, 18);
    this.sparkGeo = new THREE.OctahedronGeometry(0.08, 0);
  }

  public spawnPunchImpact(pos: THREE.Vector3, colorHex = 0xfef08a): void {
    // Expanding shockwave ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.copy(pos);
    ring.lookAt(pos.x, pos.y + 1, pos.z);
    this.scene.add(ring);
    this.bursts.push({
      mesh: ring,
      life: 0.28,
      maxLife: 0.28,
      isRing: true,
      vel: new THREE.Vector3(),
    });

    // 6 radial sparks
    for (let i = 0; i < 6; i++) {
      const sparkMat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? colorHex : 0xff4d6d,
        transparent: true,
        opacity: 1,
      });
      const spark = new THREE.Mesh(this.sparkGeo, sparkMat);
      spark.position.copy(pos);
      const angle = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 3.2 + Math.random() * 2.8;
      this.scene.add(spark);
      this.bursts.push({
        mesh: spark,
        life: 0.34,
        maxLife: 0.34,
        isRing: false,
        vel: new THREE.Vector3(Math.cos(angle) * speed, 1.8 + Math.random() * 2.2, Math.sin(angle) * speed),
      });
    }
  }

  public update(dt: number): void {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        (b.mesh.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
        continue;
      }

      const t = 1 - b.life / b.maxLife;
      const mat = b.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 1 - t;

      if (b.isRing) {
        const s = 1 + t * 3.6;
        b.mesh.scale.set(s, s, s);
      } else {
        b.vel.y -= 9.8 * dt;
        b.mesh.position.addScaledVector(b.vel, dt);
        const s = 1 - t * 0.7;
        b.mesh.scale.setScalar(s);
      }
    }
  }

  public dispose(): void {
    for (const b of this.bursts) {
      this.scene.remove(b.mesh);
      (b.mesh.material as THREE.Material).dispose();
    }
    this.bursts = [];
    this.ringGeo.dispose();
    this.sparkGeo.dispose();
  }
}
