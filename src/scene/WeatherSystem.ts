import * as THREE from 'three';
import type { WeatherKind } from '../types/game';

export class WeatherSystem {
  public readonly group = new THREE.Group();
  private readonly lineSegments: THREE.LineSegments;
  private readonly positions: Float32Array;
  private readonly speeds: Float32Array;
  private readonly count: number;
  private readonly radius = 24;
  private readonly topY = 26;
  private readonly bottomY = -1;
  private readonly mat: THREE.LineBasicMaterial;

  constructor(lite = false) {
    this.count = lite ? 90 : 180;
    this.positions = new Float32Array(this.count * 6);
    this.speeds = new Float32Array(this.count);

    for (let i = 0; i < this.count; i++) {
      const x = (Math.random() - 0.5) * this.radius * 2;
      const y = Math.random() * (this.topY - this.bottomY) + this.bottomY;
      const z = (Math.random() - 0.5) * this.radius * 2;
      this.speeds[i] = 17 + Math.random() * 9;
      this.writeStreak(i, x, y, z, 0.95);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));

    this.mat = new THREE.LineBasicMaterial({
      color: 0xaed4e6,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });

    this.lineSegments = new THREE.LineSegments(geo, this.mat);
    this.lineSegments.frustumCulled = false;
    this.group.add(this.lineSegments);
  }

  private writeStreak(i: number, x: number, y: number, z: number, len: number): void {
    const idx = i * 6;
    const slantX = 0.24 * len;
    const slantZ = 0.1 * len;
    this.positions[idx] = x;
    this.positions[idx + 1] = y;
    this.positions[idx + 2] = z;
    this.positions[idx + 3] = x + slantX;
    this.positions[idx + 4] = y + len;
    this.positions[idx + 5] = z + slantZ;
  }

  public update(dt: number, weather: WeatherKind): void {
    const windMul = weather === 'storm' ? 1.25 : weather === 'rain' ? 0.92 : 0.4;
    const targetOpacity = weather === 'storm' ? 0.38 : weather === 'rain' ? 0.25 : 0.08;
    this.mat.opacity += (targetOpacity - this.mat.opacity) * Math.min(1, dt * 1.5);

    const streakLen = weather === 'storm' ? 1.05 : weather === 'rain' ? 0.85 : 0.55;
    for (let i = 0; i < this.count; i++) {
      const idx = i * 6;
      let x = this.positions[idx];
      let y = this.positions[idx + 1];
      let z = this.positions[idx + 2];

      const spd = this.speeds[i] * windMul;
      y -= spd * dt;
      x -= spd * 0.22 * dt;
      z -= spd * 0.08 * dt;

      if (y < this.bottomY) {
        y = this.topY + Math.random() * 4;
        x = (Math.random() - 0.5) * this.radius * 2 + 4;
        z = (Math.random() - 0.5) * this.radius * 2;
      }
      this.writeStreak(i, x, y, z, streakLen);
    }

    (this.lineSegments.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  public dispose(): void {
    this.lineSegments.geometry.dispose();
    this.mat.dispose();
  }
}
