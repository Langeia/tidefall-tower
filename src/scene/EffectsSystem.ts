import * as THREE from 'three';

interface SparkParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  active: boolean;
}

export class EffectsSystem {
  public readonly group = new THREE.Group();
  private readonly pool: SparkParticle[] = [];
  private readonly sharedGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
  private readonly woodMat = new THREE.MeshBasicMaterial({ color: 0xc9935b });
  private readonly sparkMat = new THREE.MeshBasicMaterial({ color: 0xffe066 });
  private readonly maxParticles = 64;

  constructor() {
    for (let i = 0; i < this.maxParticles; i++) {
      const mesh = new THREE.Mesh(this.sharedGeo, i % 2 === 0 ? this.woodMat : this.sparkMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.pool.push({
        mesh,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 0.45,
        active: false,
      });
    }
  }

  private getInactive(): SparkParticle | undefined {
    return this.pool.find((p) => !p.active);
  }

  public spawnBuildSparks(worldPos: THREE.Vector3, count = 6): void {
    for (let i = 0; i < count; i++) {
      const p = this.getInactive();
      if (!p) break;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.32 + Math.random() * 0.24;
      p.mesh.material = i % 2 === 0 ? this.woodMat : this.sparkMat;
      p.mesh.position.set(
        worldPos.x + (Math.random() - 0.5) * 0.6,
        worldPos.y + 0.5 + Math.random() * 0.55,
        worldPos.z + (Math.random() - 0.5) * 0.6
      );
      p.mesh.scale.setScalar(0.65 + Math.random() * 0.65);
      p.mesh.visible = true;
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.0 + Math.random() * 1.9;
      p.vel.set(Math.cos(angle) * spd, 2.0 + Math.random() * 2.1, Math.sin(angle) * spd);
    }
  }

  public spawnCompleteBurst(worldPos: THREE.Vector3): void {
    for (let i = 0; i < 14; i++) {
      const p = this.getInactive();
      if (!p) break;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.55 + Math.random() * 0.3;
      p.mesh.material = this.sparkMat;
      p.mesh.position.set(
        worldPos.x + (Math.random() - 0.5) * 1.1,
        worldPos.y + 0.7 + Math.random() * 0.8,
        worldPos.z + (Math.random() - 0.5) * 1.1
      );
      p.mesh.scale.setScalar(0.9 + Math.random() * 0.75);
      p.mesh.visible = true;
      const angle = (Math.PI * 2 * i) / 14 + (Math.random() - 0.5) * 0.2;
      const spd = 1.6 + Math.random() * 1.6;
      p.vel.set(Math.cos(angle) * spd, 2.6 + Math.random() * 2.2, Math.sin(angle) * spd);
    }
  }

  public update(dt: number): void {
    for (const p of this.pool) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      p.vel.y -= 9.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += dt * 7;
      p.mesh.rotation.y += dt * 5;
      const remain = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.05, remain));
    }
  }

  public dispose(): void {
    this.sharedGeo.dispose();
    this.woodMat.dispose();
    this.sparkMat.dispose();
  }
}
