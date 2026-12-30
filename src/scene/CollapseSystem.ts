import * as THREE from 'three';
import type { OceanSystem } from './OceanSystem';
import type { SceneManager } from './SceneManager';

interface FallingDebris {
  group: THREE.Group;
  vel: THREE.Vector3;
  angVel: THREE.Vector3;
  splashed: boolean;
  submergedTimer: number;
}

export class CollapseSystem {
  public readonly group = new THREE.Group();
  private readonly active: FallingDebris[] = [];

  public launch(object: THREE.Group, delayOffset = 0): void {
    // Reparent while preserving world position/orientation
    const worldPos = new THREE.Vector3();
    const worldQuat = new THREE.Quaternion();
    object.getWorldPosition(worldPos);
    object.getWorldQuaternion(worldQuat);

    if (object.parent) {
      object.parent.remove(object);
    }
    object.position.copy(worldPos);
    object.quaternion.copy(worldQuat);
    this.group.add(object);

    // Outward tipping impulse away from center ruin (0, 0)
    const outward = new THREE.Vector3(worldPos.x, 0, worldPos.z);
    if (outward.lengthSq() < 0.01) {
      outward.set(Math.random() - 0.5, 0, Math.random() - 0.5);
    }
    outward.normalize();

    const vel = outward.multiplyScalar(1.3 + Math.random() * 1.1);
    vel.y = 0.6 + Math.random() * 0.6 - delayOffset * 0.2;

    const angVel = new THREE.Vector3(
      outward.z * (1.2 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.6,
      (Math.random() - 0.5) * 1.1,
      -outward.x * (1.2 + Math.random() * 0.9) + (Math.random() - 0.5) * 0.6
    );

    this.active.push({
      group: object,
      vel,
      angVel,
      splashed: false,
      submergedTimer: 0,
    });
  }

  public getActiveCount(): number {
    return this.active.length;
  }

  public update(dt: number, elapsed: number, ocean: OceanSystem, sceneMgr: SceneManager): void {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const d = this.active[i];
      const waterY = ocean.getWaveHeightAt(d.group.position.x, d.group.position.z, elapsed);

      if (!d.splashed) {
        d.vel.y -= 14.5 * dt;
        d.group.position.addScaledVector(d.vel, dt);
        d.group.rotation.x += d.angVel.x * dt;
        d.group.rotation.y += d.angVel.y * dt;
        d.group.rotation.z += d.angVel.z * dt;

        if (d.group.position.y <= waterY + 0.15) {
          d.splashed = true;
          d.vel.y *= 0.22;
          d.vel.x *= 0.3;
          d.vel.z *= 0.3;
          d.angVel.multiplyScalar(0.28);
          ocean.spawnSplash(d.group.position.clone(), 1.15);
          sceneMgr.triggerShake(0.24);
        }
      } else {
        d.submergedTimer += dt;
        // Buoyant drag & slow sink into deep sea
        d.vel.y -= 1.25 * dt;
        d.vel.multiplyScalar(Math.pow(0.4, dt));
        d.group.position.addScaledVector(d.vel, dt);
        d.group.rotation.x += d.angVel.x * dt;
        d.group.rotation.y += d.angVel.y * dt;
        d.group.rotation.z += d.angVel.z * dt;

        if (d.submergedTimer > 3.6) {
          this.group.remove(d.group);
          d.group.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh || (obj as THREE.LineSegments).isLineSegments) {
              const mesh = obj as THREE.Mesh;
              mesh.geometry.dispose();
              if (Array.isArray(mesh.material)) {
                mesh.material.forEach((m) => m.dispose());
              } else {
                mesh.material.dispose();
              }
            }
          });
          this.active.splice(i, 1);
        }
      }
    }
  }
}
