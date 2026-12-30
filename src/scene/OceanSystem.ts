import * as THREE from 'three';
import { PALETTE } from '../config/constants';

interface SplashParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class OceanSystem {
  public readonly group = new THREE.Group();
  private readonly oceanMesh: THREE.Mesh;
  private readonly oceanGeo: THREE.PlaneGeometry;
  private readonly basePositions: Float32Array;
  private readonly foamRings: { mesh: THREE.Mesh; baseScale: number; phase: number; mat: THREE.MeshBasicMaterial }[] = [];
  private readonly splashParticles: SplashParticle[] = [];
  private readonly splashGeo = new THREE.DodecahedronGeometry(0.18, 0);
  private readonly splashMat = new THREE.MeshBasicMaterial({
    color: PALETTE.foam,
    transparent: true,
    opacity: 0.9,
  });

  private currentWaterY = 0;

  constructor(lite = false) {
    const segs = lite ? 32 : 56;
    this.oceanGeo = new THREE.PlaneGeometry(116, 116, segs, segs);
    this.oceanGeo.rotateX(-Math.PI / 2);

    const pos = this.oceanGeo.attributes.position as THREE.BufferAttribute;
    this.basePositions = new Float32Array(pos.array.length);
    this.basePositions.set(pos.array);

    const colors = new Float32Array(pos.count * 3);
    this.oceanGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const oceanMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.34,
      metalness: 0.18,
      transparent: true,
      opacity: 0.94,
    });

    this.oceanMesh = new THREE.Mesh(this.oceanGeo, oceanMat);
    this.oceanMesh.receiveShadow = true;
    this.group.add(this.oceanMesh);

    this.buildFoamRings();
    this.updateWaves(0, 0);
  }

  private buildFoamRings(): void {
    // Organic pulsing white foam ribbons encircling the central concrete ruin foundation
    const configs = [
      { inner: 2.95, outer: 3.45, scale: 1.0, phase: 0.0, opacity: 0.56 },
      { inner: 3.55, outer: 4.15, scale: 1.0, phase: 2.1, opacity: 0.34 },
      { inner: 4.35, outer: 4.78, scale: 1.0, phase: 4.2, opacity: 0.22 },
    ];

    for (const cfg of configs) {
      const geo = new THREE.RingGeometry(cfg.inner, cfg.outer, 28, 1);
      geo.rotateX(-Math.PI / 2);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i);
        const vz = pos.getZ(i);
        const angle = Math.atan2(vz, vx);
        const wobble = 1.0 + Math.sin(angle * 4.0 + cfg.phase) * 0.06 + Math.cos(angle * 7.0) * 0.04;
        pos.setX(i, vx * wobble);
        pos.setZ(i, vz * wobble);
      }
      geo.computeVertexNormals();
      const mat = new THREE.MeshBasicMaterial({
        color: PALETTE.foam,
        transparent: true,
        opacity: cfg.opacity,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      this.group.add(mesh);
      this.foamRings.push({ mesh, baseScale: cfg.scale, phase: cfg.phase, mat });
    }
  }

  public getWaveHeightAt(x: number, z: number, elapsed: number): number {
    const w1 = Math.sin(x * 0.23 + elapsed * 1.35) * 0.14;
    const w2 = Math.cos(z * 0.27 - elapsed * 1.08) * 0.12;
    const w3 = Math.sin((x * 0.17 + z * 0.21) + elapsed * 1.85) * 0.07;
    return this.currentWaterY + w1 + w2 + w3;
  }

  public spawnSplash(worldPos: THREE.Vector3, scale = 1.0): void {
    const count = Math.round(22 * Math.max(0.7, Math.min(1.8, scale)));
    for (let i = 0; i < count; i++) {
      const mat = this.splashMat.clone();
      const mesh = new THREE.Mesh(this.splashGeo, mat);
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const speed = (1.6 + Math.random() * 3.2) * scale;
      mesh.position.set(
        worldPos.x + Math.cos(angle) * 0.35,
        this.currentWaterY + 0.18,
        worldPos.z + Math.sin(angle) * 0.35
      );
      const s = 0.65 + Math.random() * 1.25 * scale;
      mesh.scale.setScalar(s);
      this.group.add(mesh);

      this.splashParticles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(angle) * speed,
          (3.6 + Math.random() * 4.4) * scale,
          Math.sin(angle) * speed
        ),
        life: 0,
        maxLife: 0.75 + Math.random() * 0.55,
      });
    }

    // Expanding surface impact foam ring
    const ringGeo = new THREE.RingGeometry(0.45, 0.95, 18);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xe6f8fc,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.set(worldPos.x, this.currentWaterY + 0.14, worldPos.z);
    this.group.add(ring);
    this.splashParticles.push({
      mesh: ring,
      vel: new THREE.Vector3(0, 0.0, 0),
      life: 0,
      maxLife: 0.95,
    });
  }

  public update(dt: number, elapsed: number, waterY: number): void {
    this.currentWaterY = waterY;
    this.updateWaves(elapsed, waterY);
    this.updateFoamRings(elapsed, waterY);
    this.updateSplashParticles(dt);
  }

  private updateWaves(elapsed: number, waterY: number): void {
    const pos = this.oceanGeo.attributes.position as THREE.BufferAttribute;
    const col = this.oceanGeo.attributes.color as THREE.BufferAttribute;
    const deep = new THREE.Color(PALETTE.oceanDeep);
    const mid = new THREE.Color(PALETTE.oceanMid);
    const crest = new THREE.Color(PALETTE.oceanCrest);
    const foam = new THREE.Color(PALETTE.foam);
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const ix = i * 3;
      const bx = this.basePositions[ix];
      const bz = this.basePositions[ix + 2];

      const h =
        Math.sin(bx * 0.23 + elapsed * 1.35) * 0.14 +
        Math.cos(bz * 0.27 - elapsed * 1.08) * 0.12 +
        Math.sin(bx * 0.17 + bz * 0.21 + elapsed * 1.85) * 0.07;
      pos.setY(i, waterY + h);

      const waveNorm = Math.max(0, Math.min(1, (h + 0.32) / 0.64));
      if (waveNorm < 0.55) {
        tmp.copy(deep).lerp(mid, waveNorm / 0.55);
      } else {
        tmp.copy(mid).lerp(crest, (waveNorm - 0.55) / 0.45);
      }

      // Bright frothy water collar around the central concrete piers
      const dist = Math.hypot(bx, bz);
      if (dist < 6.2) {
        const nearFactor = Math.max(0, 1 - Math.abs(dist - 3.6) / 2.2);
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * 2.2 - dist * 1.6);
        tmp.lerp(foam, nearFactor * (0.28 + pulse * 0.22));
      } else if (waveNorm > 0.86) {
        tmp.lerp(foam, (waveNorm - 0.86) * 2.4);
      }

      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }

    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.oceanGeo.computeVertexNormals();
  }

  private updateFoamRings(elapsed: number, waterY: number): void {
    for (const r of this.foamRings) {
      const cycle = ((elapsed * 0.38 + r.phase / (Math.PI * 2)) % 1 + 1) % 1;
      const scale = r.baseScale * (0.94 + cycle * 0.26);
      r.mesh.scale.set(scale, 1, scale);
      r.mesh.position.y = waterY + 0.08 + Math.sin(elapsed * 1.8 + r.phase) * 0.03;
      r.mesh.rotation.y = elapsed * 0.06 * (r.phase > 2 ? -1 : 1);
      r.mat.opacity = Math.sin(cycle * Math.PI) * 0.55;
    }
  }

  private updateSplashParticles(dt: number): void {
    for (let i = this.splashParticles.length - 1; i >= 0; i--) {
      const p = this.splashParticles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.group.remove(p.mesh);
        if (p.mesh.geometry !== this.splashGeo) {
          p.mesh.geometry.dispose();
        }
        (p.mesh.material as THREE.Material).dispose();
        this.splashParticles.splice(i, 1);
        continue;
      }

      const progress = p.life / p.maxLife;
      const mat = p.mesh.material as THREE.MeshBasicMaterial;
      if (p.mesh.geometry === this.splashGeo) {
        p.vel.y -= 13.5 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 4;
        p.mesh.rotation.y += dt * 3;
        mat.opacity = (1 - progress) * 0.92;
      } else {
        // Expanding water impact ring
        const s = 1 + progress * 3.8;
        p.mesh.scale.set(s, 1, s);
        p.mesh.position.y = this.currentWaterY + 0.14;
        mat.opacity = (1 - progress) * 0.78;
      }
    }
  }

  public dispose(): void {
    this.oceanGeo.dispose();
    (this.oceanMesh.material as THREE.Material).dispose();
    this.splashGeo.dispose();
    this.splashMat.dispose();
  }
}
