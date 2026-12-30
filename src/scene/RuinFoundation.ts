import * as THREE from 'three';
import { CELL_SIZE, FLOOR_HEIGHT, gridToWorld, PALETTE } from '../config/constants';
import type { GridCoord } from '../types/game';
import type { OceanSystem } from './OceanSystem';

interface BoatActor {
  group: THREE.Group;
  anchorX: number;
  anchorZ: number;
  baseYaw: number;
  phase: number;
}

export class RuinFoundation {
  public readonly group = new THREE.Group();
  private readonly boats: BoatActor[] = [];
  private readonly stringBulbs: THREE.Mesh[] = [];

  constructor() {
    this.buildSubmergedPiers();
    this.buildRuinBlocks();
    this.buildDockAndLantern();
    this.buildCoreStairLadder();
    this.buildBoats();
    this.buildStringLights();
  }

  private createMat(color: number, roughness = 0.9, metalness = 0.05): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness,
      flatShading: true,
    });
  }

  private buildSubmergedPiers(): void {
    const wetMat = this.createMat(PALETTE.concreteWet, 0.95);
    const darkMat = this.createMat(PALETTE.concreteDark, 0.92);

    // Massive weathered base slab descending deep below the sea surface
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(CELL_SIZE * 2.18, 4.1, CELL_SIZE * 2.18),
      wetMat
    );
    plinth.position.set(0, -1.2, 0);
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    this.group.add(plinth);

    // Corner concrete buttresses / pilasters
    const offset = CELL_SIZE * 1.05;
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pier = new THREE.Mesh(new THREE.BoxGeometry(0.68, 4.4, 0.68), darkMat);
        pier.position.set(sx * offset, -1.15, sz * offset);
        pier.receiveShadow = true;
        this.group.add(pier);
      }
    }

    // Broken concrete rubble resting near waterline edges
    const rubbleCoords = [
      { x: -2.95, y: 0.25, z: -1.6, s: 0.72 },
      { x: -2.8, y: 0.15, z: 1.8, s: 0.64 },
      { x: 2.95, y: 0.2, z: -1.9, s: 0.58 },
      { x: -0.7, y: 0.22, z: -2.95, s: 0.66 },
    ];
    for (const r of rubbleCoords) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r.s, 0), darkMat);
      rock.scale.set(1.2, 0.7, 1.0);
      rock.position.set(r.x, r.y, r.z);
      rock.rotation.set(r.x, r.z, 0.4);
      rock.castShadow = true;
      rock.receiveShadow = true;
      this.group.add(rock);
    }
  }

  private buildRuinBlocks(): void {
    const f1Cells: GridCoord[] = [
      { x: 0, y: 1, z: 0 },
      { x: 1, y: 1, z: 0 },
      { x: 0, y: 1, z: 1 },
      { x: 1, y: 1, z: 1 },
    ];
    const f2Cells: GridCoord[] = [
      { x: 0, y: 2, z: 0 },
      { x: 1, y: 2, z: 0 },
      { x: 0, y: 2, z: 1 },
    ];

    const concreteMat = this.createMat(PALETTE.concrete, 0.9);
    const darkMat = this.createMat(PALETTE.concreteDark, 0.95);
    const rebarMat = this.createMat(PALETTE.rebar, 0.72, 0.45);
    const holeMat = new THREE.MeshStandardMaterial({
      color: 0x0b1216,
      roughness: 1,
      flatShading: true,
    });
    const warmWindowMat = new THREE.MeshStandardMaterial({
      color: PALETTE.amberSoft,
      emissive: PALETTE.amber,
      emissiveIntensity: 1.5,
      roughness: 0.35,
    });

    const addCellBlock = (coord: GridCoord, isLitWindow: boolean, hasExposedRebar: boolean) => {
      const wpos = gridToWorld(coord);
      const cellGroup = new THREE.Group();
      cellGroup.position.set(wpos.x, wpos.y, wpos.z);

      // Core weathered block
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(CELL_SIZE - 0.04, FLOOR_HEIGHT - 0.06, CELL_SIZE - 0.04),
        coord.y === 1 ? darkMat : concreteMat
      );
      body.position.y = FLOOR_HEIGHT * 0.5;
      body.castShadow = true;
      body.receiveShadow = true;
      cellGroup.add(body);

      // Thick top concrete floor slab lip
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(CELL_SIZE + 0.08, 0.24, CELL_SIZE + 0.08),
        concreteMat
      );
      slab.position.y = FLOOR_HEIGHT - 0.1;
      slab.castShadow = true;
      slab.receiveShadow = true;
      cellGroup.add(slab);

      // Broken horizontal trim strip
      const band = new THREE.Mesh(
        new THREE.BoxGeometry(CELL_SIZE + 0.04, 0.12, CELL_SIZE + 0.04),
        darkMat
      );
      band.position.y = 0.28;
      cellGroup.add(band);

      // Blown-out window recesses on exterior faces
      const winFaces = [
        { pos: [0, FLOOR_HEIGHT * 0.56, CELL_SIZE * 0.5 - 0.01], rot: [0, 0, 0] },
        { pos: [CELL_SIZE * 0.5 - 0.01, FLOOR_HEIGHT * 0.56, 0], rot: [0, Math.PI / 2, 0] },
        { pos: [-CELL_SIZE * 0.5 + 0.01, FLOOR_HEIGHT * 0.56, 0], rot: [0, Math.PI / 2, 0] },
        { pos: [0, FLOOR_HEIGHT * 0.56, -CELL_SIZE * 0.5 + 0.01], rot: [0, 0, 0] },
      ];
      for (let i = 0; i < winFaces.length; i++) {
        const wf = winFaces[i];
        const useGlow = isLitWindow && i === 0;
        const pane = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.82, 0.1),
          useGlow ? warmWindowMat : holeMat
        );
        pane.position.set(wf.pos[0], wf.pos[1], wf.pos[2]);
        pane.rotation.set(wf.rot[0], wf.rot[1], wf.rot[2]);
        cellGroup.add(pane);

        // Concrete windowsill
        const sill = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.1, 0.18), concreteMat);
        sill.position.set(wf.pos[0], wf.pos[1] - 0.44, wf.pos[2]);
        sill.rotation.set(wf.rot[0], wf.rot[1], wf.rot[2]);
        cellGroup.add(sill);
      }

      // Exposed rusted rebar rods jutting out of broken corners
      if (hasExposedRebar) {
        const rebarPositions = [
          { x: 0.95, z: 0.95, rx: 0.16, rz: -0.22, h: 0.85 },
          { x: 0.78, z: 1.05, rx: -0.1, rz: -0.15, h: 0.65 },
          { x: 1.08, z: 0.62, rx: 0.24, rz: 0.08, h: 0.72 },
        ];
        for (const rb of rebarPositions) {
          const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, rb.h, 5), rebarMat);
          rod.position.set(rb.x, FLOOR_HEIGHT + rb.h * 0.35, rb.z);
          rod.rotation.set(rb.rx, 0, rb.rz);
          cellGroup.add(rod);
        }

        // Fractured jagged concrete chunk on corner edge
        const chunk = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.45, 0.55), darkMat);
        chunk.position.set(0.86, FLOOR_HEIGHT + 0.12, 0.82);
        chunk.rotation.set(0.18, 0.3, -0.12);
        cellGroup.add(chunk);
      }

      this.group.add(cellGroup);
    };

    for (const c of f1Cells) {
      addCellBlock(c, c.x === 1 && c.z === 1, false);
    }
    for (const c of f2Cells) {
      // Only jut rebar on unoccupied open-edge corners (not underneath the starter container/collector)
      addCellBlock(c, c.x === 0 && c.z === 1, false);
    }

    // Add dramatic exposed rusted rebar & fractured concrete along F1 exposed outer terrace rim (1,1,1)
    const terraceRebar = [
      { x: 2.38, y: 2.86, z: 2.38, rx: 0.25, rz: -0.28, h: 0.95 },
      { x: 2.15, y: 2.82, z: 2.48, rx: 0.35, rz: -0.1, h: 0.72 },
      { x: 2.48, y: 2.75, z: 2.02, rx: 0.08, rz: -0.35, h: 0.78 },
      { x: -2.42, y: 4.86, z: 2.32, rx: 0.12, rz: 0.48, h: 0.7 },
      { x: -2.46, y: 4.78, z: 2.04, rx: -0.1, rz: 0.56, h: 0.6 },
      { x: 2.44, y: 4.84, z: -2.28, rx: -0.22, rz: -0.42, h: 0.68 },
    ];
    for (const rb of terraceRebar) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, rb.h, 5), rebarMat);
      rod.position.set(rb.x, rb.y, rb.z);
      rod.rotation.set(rb.rx, 0, rb.rz);
      this.group.add(rod);
    }
  }

  private buildDockAndLantern(): void {
    const woodMat = this.createMat(PALETTE.driftwood, 0.92);
    const woodDark = this.createMat(PALETTE.driftwoodDark, 0.95);
    const ironMat = this.createMat(PALETTE.ironDark, 0.65, 0.6);

    const dock = new THREE.Group();
    dock.position.set(1.3, 0.52, 3.65);

    // Side runner beams
    for (const sx of [-1.0, 1.0]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 2.5), woodDark);
      beam.position.set(sx, 0, 0);
      dock.add(beam);
    }

    // Individual weathered wooden deck planks
    for (let i = 0; i < 9; i++) {
      const plank = new THREE.Mesh(
        new THREE.BoxGeometry(2.45 + (i % 2) * 0.08, 0.09, 0.22),
        i % 3 === 0 ? woodDark : woodMat
      );
      plank.position.set((Math.sin(i * 2.1) * 0.03), 0.14, -1.05 + i * 0.26);
      plank.rotation.y = Math.sin(i * 3.7) * 0.025;
      plank.receiveShadow = true;
      plank.castShadow = true;
      dock.add(plank);
    }

    // Vertical mooring pilings dipping deep below water
    const pilings = [
      [-1.12, -1.05, 3.6],
      [1.12, -1.05, 3.4],
      [-1.12, 1.08, 4.1],
      [1.12, 1.08, 4.25],
    ];
    for (const [px, pz, h] of pilings) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, h, 7), woodDark);
      post.position.set(px, -0.75 + (h - 3.4) * 0.5, pz);
      post.castShadow = true;
      post.receiveShadow = true;
      dock.add(post);
    }

    // Dock lantern post + glowing warm amber lamp
    const hook = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.55), ironMat);
    hook.position.set(1.12, 1.5, 1.26);
    dock.add(hook);

    const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.1, 6), ironMat);
    lampHousing.position.set(1.12, 1.38, 1.46);
    dock.add(lampHousing);

    const lampBulb = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.12, 0),
      new THREE.MeshStandardMaterial({
        color: 0xffe09c,
        emissive: PALETTE.amber,
        emissiveIntensity: 2.2,
      })
    );
    lampBulb.position.set(1.12, 1.24, 1.46);
    dock.add(lampBulb);
    this.stringBulbs.push(lampBulb);

    this.group.add(dock);
  }

  private buildCoreStairLadder(): void {
    const railMat = this.createMat(PALETTE.ironDark, 0.58, 0.62);
    const rungMat = this.createMat(0xf2c14e, 0.68, 0.2);

    const ladder = new THREE.Group();
    // Bolted flush on front edge of F1 concrete ruin (1,1,1) connecting dock -> F2 terrace (1,2,1)
    const wp = gridToWorld({ x: 1, y: 1, z: 1 });
    ladder.position.set(wp.x + 0.55, 0.72, wp.z + CELL_SIZE * 0.5 + 0.08);

    for (const sx of [-0.26, 0.26]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.38, 0.08), railMat);
      rail.position.set(sx, 1.18, 0);
      rail.castShadow = true;
      ladder.add(rail);
    }

    for (let i = 0; i < 8; i++) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.06), rungMat);
      rung.position.set(0, 0.16 + i * 0.29, 0.02);
      ladder.add(rung);
    }

    this.group.add(ladder);
  }

  private buildBoats(): void {
    const createBoat = (hullColor: number, hasMast: boolean): THREE.Group => {
      const boat = new THREE.Group();
      const hullMat = this.createMat(hullColor, 0.88);
      const seatMat = this.createMat(PALETTE.driftwoodLight, 0.88);
      const darkMat = this.createMat(PALETTE.driftwoodDark, 0.9);

      // Tapered Low-Poly wooden hull
      const hull = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.36, 2.25), hullMat);
      hull.position.y = 0.08;
      hull.castShadow = true;
      hull.receiveShadow = true;
      boat.add(hull);

      const bow = new THREE.Mesh(new THREE.ConeGeometry(0.72, 0.85, 4), hullMat);
      bow.rotation.x = Math.PI / 2;
      bow.rotation.z = Math.PI / 4;
      bow.scale.set(1.1, 1.0, 0.35);
      bow.position.set(0, 0.12, 1.32);
      bow.castShadow = true;
      boat.add(bow);

      // Inner dark cavity floor
      const bilge = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 1.85), darkMat);
      bilge.position.y = 0.18;
      boat.add(bilge);

      // Bench seats
      for (const sz of [-0.52, 0.32]) {
        const seat = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.07, 0.26), seatMat);
        seat.position.set(0, 0.29, sz);
        boat.add(seat);
      }

      if (hasMast) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.8, 5), darkMat);
        mast.position.set(0, 1.05, 0.15);
        mast.castShadow = true;
        boat.add(mast);

        const lantern = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.09, 0),
          new THREE.MeshStandardMaterial({
            color: 0xffe4a8,
            emissive: PALETTE.amber,
            emissiveIntensity: 2.0,
          })
        );
        lantern.position.set(0, 1.9, 0.15);
        boat.add(lantern);
        this.stringBulbs.push(lantern);
      } else {
        // Resting wooden oar
        const oar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 1.7), seatMat);
        oar.position.set(0.28, 0.35, -0.05);
        oar.rotation.y = 0.16;
        boat.add(oar);
      }

      return boat;
    };

    const boat1 = createBoat(0x6e472d, true);
    this.group.add(boat1);
    this.boats.push({ group: boat1, anchorX: 3.45, anchorZ: 4.95, baseYaw: -0.45, phase: 0.4 });

    const boat2 = createBoat(0x4b5c58, false);
    this.group.add(boat2);
    this.boats.push({ group: boat2, anchorX: -0.55, anchorZ: 5.25, baseYaw: 0.58, phase: 2.7 });
  }

  private buildStringLights(): void {
    const wireMat = new THREE.LineBasicMaterial({ color: 0x202629 });
    const bulbMat = new THREE.MeshStandardMaterial({
      color: 0xffe3a1,
      emissive: PALETTE.amber,
      emissiveIntensity: 2.1,
      roughness: 0.3,
    });
    const bulbGeo = new THREE.OctahedronGeometry(0.075, 0);

    const strands: [THREE.Vector3, THREE.Vector3, number][] = [
      [new THREE.Vector3(-2.45, 4.95, 2.52), new THREE.Vector3(2.45, 3.35, 2.52), 0.36],
      [new THREE.Vector3(2.45, 3.35, 2.52), new THREE.Vector3(2.42, 2.15, 4.65), 0.42],
      [new THREE.Vector3(-2.48, 4.95, -2.42), new THREE.Vector3(-2.48, 4.95, 2.48), 0.36],
    ];

    for (const [start, end, sag] of strands) {
      const mid = start.clone().lerp(end, 0.5);
      mid.y -= sag;
      const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
      const pts = curve.getPoints(12);
      const wireGeo = new THREE.BufferGeometry().setFromPoints(pts);
      this.group.add(new THREE.Line(wireGeo, wireMat));

      const bulbCount = 6;
      for (let i = 1; i < bulbCount; i++) {
        const bp = curve.getPoint(i / bulbCount);
        const bulb = new THREE.Mesh(bulbGeo, bulbMat);
        bulb.position.copy(bp);
        bulb.position.y -= 0.06;
        this.group.add(bulb);
        this.stringBulbs.push(bulb);
      }
    }
  }

  public update(elapsed: number, ocean: OceanSystem): void {
    for (const b of this.boats) {
      const x = b.anchorX + Math.sin(elapsed * 0.45 + b.phase) * 0.14;
      const z = b.anchorZ + Math.cos(elapsed * 0.38 + b.phase) * 0.1;
      const y = ocean.getWaveHeightAt(x, z, elapsed);
      const yF = ocean.getWaveHeightAt(x, z + 0.8, elapsed);
      const yR = ocean.getWaveHeightAt(x + 0.6, z, elapsed);

      b.group.position.set(x, y + 0.02, z);
      b.group.rotation.y = b.baseYaw + Math.sin(elapsed * 0.5 + b.phase) * 0.06;
      b.group.rotation.x = Math.atan2(y - yF, 0.8) * 0.75;
      b.group.rotation.z = Math.atan2(yR - y, 0.6) * 0.75;
    }
  }
}
