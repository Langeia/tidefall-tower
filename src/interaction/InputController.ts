import * as THREE from 'three';
import { DRAG_THRESHOLD_PX, floorBaseY, worldToGrid } from '../config/constants';
import type { GridCoord } from '../types/game';

export interface InputCallbacks {
  getActiveFloor: () => number;
  isDemolishMode: () => boolean;
  getPlayerMeshRoots: () => THREE.Object3D[];
  onTapEmptyCell: (coord: GridCoord) => void;
  onTapDemolishCell: (cellKey: string) => void;
  onTapMiss: () => void;
}

interface PointerTrack {
  startX: number;
  startY: number;
  moved: boolean;
}

export class InputController {
  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly planeNormal = new THREE.Vector3(0, 1, 0);
  private readonly floorPlane = new THREE.Plane();
  private readonly hitPoint = new THREE.Vector3();

  private readonly activePointers = new Map<number, PointerTrack>();
  private multiTouchOccurred = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly callbacks: InputCallbacks
  ) {
    this.canvas.addEventListener('pointerdown', this.handlePointerDown, { passive: true });
    this.canvas.addEventListener('pointermove', this.handlePointerMove, { passive: true });
    this.canvas.addEventListener('pointerup', this.handlePointerUp, { passive: true });
    this.canvas.addEventListener('pointercancel', this.handlePointerCancel, { passive: true });
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  private handleContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private handlePointerDown = (e: PointerEvent): void => {
    // Only treat primary mouse button (left-click) or touch/pen as tap/build input
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    this.activePointers.set(e.pointerId, {
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    });
    if (this.activePointers.size > 1) {
      this.multiTouchOccurred = true;
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const track = this.activePointers.get(e.pointerId);
    if (!track) return;
    const dist = Math.hypot(e.clientX - track.startX, e.clientY - track.startY);
    if (dist > DRAG_THRESHOLD_PX) {
      track.moved = true;
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.pointerType === 'mouse' && e.button !== 0) {
      return;
    }
    const track = this.activePointers.get(e.pointerId);
    this.activePointers.delete(e.pointerId);

    if (!track) return;
    const finalDist = Math.hypot(e.clientX - track.startX, e.clientY - track.startY);
    const wasMulti = this.multiTouchOccurred;

    if (this.activePointers.size === 0) {
      this.multiTouchOccurred = false;
    }

    if (wasMulti || track.moved || finalDist > DRAG_THRESHOLD_PX) {
      // Strictly ignored as camera orbit or pinch gesture
      return;
    }

    this.processTap(e.clientX, e.clientY);
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
    if (this.activePointers.size === 0) {
      this.multiTouchOccurred = false;
    }
  };

  private processTap(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    this.ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.ndc, this.camera);

    if (this.callbacks.isDemolishMode()) {
      const roots = this.callbacks.getPlayerMeshRoots();
      const hits = this.raycaster.intersectObjects(roots, true);
      for (const hit of hits) {
        const key = this.resolveCellKey(hit.object);
        if (key) {
          this.callbacks.onTapDemolishCell(key);
          return;
        }
      }
      this.callbacks.onTapMiss();
      return;
    }

    const activeFloor = this.callbacks.getActiveFloor();
    this.floorPlane.set(this.planeNormal, -floorBaseY(activeFloor));
    const hit = this.raycaster.ray.intersectPlane(this.floorPlane, this.hitPoint);
    if (!hit) {
      this.callbacks.onTapMiss();
      return;
    }

    const coord = worldToGrid(hit.x, activeFloor, hit.z);
    this.callbacks.onTapEmptyCell(coord);
  }

  private resolveCellKey(obj: THREE.Object3D | null): string | undefined {
    let cur = obj;
    while (cur) {
      if (typeof cur.userData.cellKey === 'string') {
        return cur.userData.cellKey;
      }
      cur = cur.parent;
    }
    return undefined;
  }

  public dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerCancel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
  }
}
