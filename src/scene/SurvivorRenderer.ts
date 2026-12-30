import * as THREE from 'three';
import type { SurvivorAgent } from '../core/SurvivorSystem';
import type { SurvivorRole } from '../types/game';

interface SurvivorMeshRig {
  root: THREE.Group;
  body: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  hammer: THREE.Group;
}

const ROLE_COLORS: Record<SurvivorRole, { hat: number; coat: number }> = {
  builder: { hat: 0xf4c430, coat: 0xd97724 }, // Yellow hard hat + amber jacket
  sailor: { hat: 0x2d5f7f, coat: 0x3a7ca5 },  // Blue sailor beanie + navy jacket
  engineer: { hat: 0x56c2a8, coat: 0x355c52 }, // Teal cap + engineer coat
};

export class SurvivorRenderer {
  public readonly group = new THREE.Group();
  private readonly rigs = new Map<number, SurvivorMeshRig>();

  // Shared geometries for minimal draw overhead on iOS Safari
  private readonly headGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
  private readonly hatGeo = new THREE.BoxGeometry(0.28, 0.11, 0.28);
  private readonly brimGeo = new THREE.BoxGeometry(0.32, 0.04, 0.34);
  private readonly torsoGeo = new THREE.BoxGeometry(0.28, 0.36, 0.18);
  private readonly limbGeo = new THREE.BoxGeometry(0.09, 0.28, 0.09);
  private readonly handleGeo = new THREE.BoxGeometry(0.04, 0.28, 0.04);
  private readonly hammerHeadGeo = new THREE.BoxGeometry(0.14, 0.08, 0.08);

  private readonly skinMat = new THREE.MeshStandardMaterial({ color: 0xe6bfa0, flatShading: true, roughness: 0.85 });
  private readonly pantsMat = new THREE.MeshStandardMaterial({ color: 0x2c363f, flatShading: true, roughness: 0.9 });
  private readonly woodMat = new THREE.MeshStandardMaterial({ color: 0x8b6239, flatShading: true, roughness: 0.9 });
  private readonly ironMat = new THREE.MeshStandardMaterial({ color: 0x8e9ea8, flatShading: true, roughness: 0.5, metalness: 0.5 });

  private readonly roleMats = new Map<SurvivorRole, { hat: THREE.MeshStandardMaterial; coat: THREE.MeshStandardMaterial }>();

  constructor() {
    for (const role of ['builder', 'sailor', 'engineer'] as SurvivorRole[]) {
      const c = ROLE_COLORS[role];
      this.roleMats.set(role, {
        hat: new THREE.MeshStandardMaterial({ color: c.hat, flatShading: true, roughness: 0.6 }),
        coat: new THREE.MeshStandardMaterial({ color: c.coat, flatShading: true, roughness: 0.82 }),
      });
    }
  }

  private createRig(role: SurvivorRole): SurvivorMeshRig {
    const mats = this.roleMats.get(role)!;
    const root = new THREE.Group();
    const body = new THREE.Group();
    root.add(body);

    const torso = new THREE.Mesh(this.torsoGeo, mats.coat);
    torso.position.y = 0.44;
    torso.castShadow = true;
    body.add(torso);

    const head = new THREE.Mesh(this.headGeo, this.skinMat);
    head.position.y = 0.74;
    head.castShadow = true;
    body.add(head);

    const hat = new THREE.Mesh(this.hatGeo, mats.hat);
    hat.position.y = 0.88;
    body.add(hat);

    const brim = new THREE.Mesh(this.brimGeo, mats.hat);
    brim.position.set(0, 0.84, 0.02);
    body.add(brim);

    const leftArm = new THREE.Group();
    leftArm.position.set(-0.19, 0.58, 0);
    const lArmMesh = new THREE.Mesh(this.limbGeo, mats.coat);
    lArmMesh.position.y = -0.12;
    leftArm.add(lArmMesh);
    body.add(leftArm);

    const rightArm = new THREE.Group();
    rightArm.position.set(0.19, 0.58, 0);
    const rArmMesh = new THREE.Mesh(this.limbGeo, mats.coat);
    rArmMesh.position.y = -0.12;
    rightArm.add(rArmMesh);

    const hammer = new THREE.Group();
    hammer.position.set(0, -0.22, 0.1);
    const hHandle = new THREE.Mesh(this.handleGeo, this.woodMat);
    hHandle.rotation.x = Math.PI / 2.2;
    hHandle.position.z = 0.08;
    hammer.add(hHandle);
    const hHead = new THREE.Mesh(this.hammerHeadGeo, this.ironMat);
    hHead.position.set(0, 0.04, 0.22);
    hammer.add(hHead);
    hammer.visible = false;
    rightArm.add(hammer);
    body.add(rightArm);

    const leftLeg = new THREE.Group();
    leftLeg.position.set(-0.08, 0.28, 0);
    const lLegMesh = new THREE.Mesh(this.limbGeo, this.pantsMat);
    lLegMesh.position.y = -0.14;
    leftLeg.add(lLegMesh);
    body.add(leftLeg);

    const rightLeg = new THREE.Group();
    rightLeg.position.set(0.08, 0.28, 0);
    const rLegMesh = new THREE.Mesh(this.limbGeo, this.pantsMat);
    rLegMesh.position.y = -0.14;
    rightLeg.add(rLegMesh);
    body.add(rightLeg);

    // Slightly upscale silhouettes so little survivors read clearly on 390x844 mobile portrait!
    root.scale.setScalar(1.22);
    return { root, body, leftArm, rightArm, leftLeg, rightLeg, hammer };
  }

  public sync(agents: SurvivorAgent[]): void {
    const aliveIds = new Set<number>();

    for (const a of agents) {
      aliveIds.add(a.id);
      let rig = this.rigs.get(a.id);
      if (!rig) {
        rig = this.createRig(a.role);
        this.group.add(rig.root);
        this.rigs.set(a.id, rig);
      }

      rig.root.position.set(a.worldPos.x, a.worldPos.y, a.worldPos.z);
      rig.root.rotation.y = a.facingYaw;

      const phase = a.animPhase;
      rig.hammer.visible = a.state === 'building';

      if (a.state === 'falling') {
        rig.body.rotation.x += 0.2;
        rig.body.rotation.z += 0.14;
        rig.leftArm.rotation.x = -2.4;
        rig.rightArm.rotation.x = -2.2;
        continue;
      }

      rig.body.rotation.set(0, 0, 0);
      rig.body.position.y = 0;

      if (a.isClimbing) {
        // Climbing ladder: arms reaching alternating upward, knees lifting
        rig.leftArm.rotation.x = -2.1 + Math.sin(phase) * 0.55;
        rig.rightArm.rotation.x = -2.1 - Math.sin(phase) * 0.55;
        rig.leftLeg.rotation.x = -0.45 - Math.sin(phase) * 0.45;
        rig.rightLeg.rotation.x = -0.45 + Math.sin(phase) * 0.45;
        rig.body.position.y = Math.abs(Math.sin(phase)) * 0.05;
      } else if (a.state === 'building') {
        // Energetic hammering cycle
        const swing = Math.sin(phase * 1.45);
        rig.rightArm.rotation.x = -1.75 + swing * 0.95;
        rig.leftArm.rotation.x = -0.45 + swing * 0.15;
        rig.leftLeg.rotation.x = 0.08;
        rig.rightLeg.rotation.x = -0.08;
        rig.body.rotation.x = 0.12 + swing * 0.06;
      } else if (a.state === 'fleeing') {
        // Rapid panic sprint with raised arms
        rig.leftArm.rotation.x = -2.3 + Math.sin(phase) * 0.4;
        rig.rightArm.rotation.x = -2.3 - Math.sin(phase) * 0.4;
        rig.leftLeg.rotation.x = Math.sin(phase) * 0.78;
        rig.rightLeg.rotation.x = -Math.sin(phase) * 0.78;
        rig.body.position.y = Math.abs(Math.sin(phase)) * 0.08;
      } else if (a.state === 'working') {
        // Subtle workshop tending motion
        rig.leftArm.rotation.x = -0.55 + Math.sin(phase * 0.7) * 0.2;
        rig.rightArm.rotation.x = -0.65 - Math.sin(phase * 0.7) * 0.22;
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.body.position.y = Math.sin(phase * 0.6) * 0.02;
      } else if (a.path.length > 0 && a.pathIndex < a.path.length) {
        // Walking stride
        rig.leftArm.rotation.x = -Math.sin(phase) * 0.48;
        rig.rightArm.rotation.x = Math.sin(phase) * 0.48;
        rig.leftLeg.rotation.x = Math.sin(phase) * 0.55;
        rig.rightLeg.rotation.x = -Math.sin(phase) * 0.55;
        rig.body.position.y = Math.abs(Math.sin(phase)) * 0.04;
      } else {
        // Idle breathing & gently gazing at sea
        rig.leftArm.rotation.x = Math.sin(phase * 0.3) * 0.06;
        rig.rightArm.rotation.x = -Math.sin(phase * 0.3) * 0.06;
        rig.leftLeg.rotation.x = 0;
        rig.rightLeg.rotation.x = 0;
        rig.body.position.y = Math.sin(phase * 0.4) * 0.015;
      }
    }

    for (const [id, rig] of this.rigs.entries()) {
      if (!aliveIds.has(id)) {
        this.group.remove(rig.root);
        this.rigs.delete(id);
      }
    }
  }

  public dispose(): void {
    this.headGeo.dispose();
    this.hatGeo.dispose();
    this.brimGeo.dispose();
    this.torsoGeo.dispose();
    this.limbGeo.dispose();
    this.handleGeo.dispose();
    this.hammerHeadGeo.dispose();
    this.skinMat.dispose();
    this.pantsMat.dispose();
    this.woodMat.dispose();
    this.ironMat.dispose();
    for (const m of this.roleMats.values()) {
      m.hat.dispose();
      m.coat.dispose();
    }
  }
}
