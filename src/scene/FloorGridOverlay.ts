import * as THREE from 'three';
import { CELL_SIZE, floorBaseY, GRID_MAX, GRID_MIN, PALETTE } from '../config/constants';
import type { GridCoord } from '../types/game';
import { gridToWorld } from '../config/constants';

export class FloorGridOverlay {
  public readonly group = new THREE.Group();
  private readonly gridLines: THREE.LineSegments;
  private readonly tintPlane: THREE.Mesh;
  private readonly hintGroup = new THREE.Group();
  private readonly hintGeo: THREE.RingGeometry;
  private readonly hintMat: THREE.MeshBasicMaterial;
  private readonly strutHintMat: THREE.MeshBasicMaterial;

  constructor() {
    const count = GRID_MAX - GRID_MIN + 1; // 8 cells (-3..4)
    const totalSize = count * CELL_SIZE;
    const minX = (GRID_MIN - 1.0) * CELL_SIZE;
    const minZ = (GRID_MIN - 1.0) * CELL_SIZE;

    const verts: number[] = [];
    for (let i = 0; i <= count; i++) {
      const offset = i * CELL_SIZE;
      // Line along Z
      verts.push(minX + offset, 0, minZ, minX + offset, 0, minZ + totalSize);
      // Line along X
      verts.push(minX, 0, minZ + offset, minX + totalSize, 0, minZ + offset);
    }

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    const lineMat = new THREE.LineBasicMaterial({
      color: 0x62cde0,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    });
    this.gridLines = new THREE.LineSegments(lineGeo, lineMat);
    this.group.add(this.gridLines);

    // Very soft translucent active-floor tint plane
    const planeGeo = new THREE.PlaneGeometry(totalSize, totalSize);
    planeGeo.rotateX(-Math.PI / 2);
    const planeMat = new THREE.MeshBasicMaterial({
      color: 0x20687d,
      transparent: true,
      opacity: 0.06,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.tintPlane = new THREE.Mesh(planeGeo, planeMat);
    this.tintPlane.position.set(0, -0.01, 0);
    this.group.add(this.tintPlane);

    // Attachable cell corner marker pool
    this.hintGeo = new THREE.RingGeometry(CELL_SIZE * 0.26, CELL_SIZE * 0.36, 4);
    this.hintGeo.rotateX(-Math.PI / 2);
    this.hintGeo.rotateY(Math.PI / 4);
    this.hintMat = new THREE.MeshBasicMaterial({
      color: PALETTE.cyanHolo,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.strutHintMat = new THREE.MeshBasicMaterial({
      color: PALETTE.emeraldSafe,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.group.add(this.hintGroup);

    this.setFloor(2);
  }

  public setFloor(floor: number): void {
    this.group.position.y = floorBaseY(floor) + 0.03;
  }

  public updateHints(coords: GridCoord[], isStrutTool: boolean): void {
    while (this.hintGroup.children.length > 0) {
      this.hintGroup.remove(this.hintGroup.children[0]);
    }
    const mat = isStrutTool ? this.strutHintMat : this.hintMat;
    for (const c of coords) {
      const wp = gridToWorld(c);
      const marker = new THREE.Mesh(this.hintGeo, mat);
      marker.position.set(wp.x, 0.02, wp.z);
      this.hintGroup.add(marker);
    }
  }

  public update(elapsed: number): void {
    const pulse = 0.26 + 0.14 * Math.sin(elapsed * 3.0);
    this.hintMat.opacity = pulse;
    this.strutHintMat.opacity = 0.42 + 0.2 * Math.sin(elapsed * 4.5);
  }

  public dispose(): void {
    this.gridLines.geometry.dispose();
    (this.gridLines.material as THREE.Material).dispose();
    this.tintPlane.geometry.dispose();
    (this.tintPlane.material as THREE.Material).dispose();
    this.hintGeo.dispose();
    this.hintMat.dispose();
    this.strutHintMat.dispose();
  }
}
