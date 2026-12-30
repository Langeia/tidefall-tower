import * as THREE from 'three';
import { CELL_SIZE, FLOOR_HEIGHT, PALETTE } from '../config/constants';
import type {
  BuildableType,
  CardinalDir,
  GridCell,
  PreviewTone,
  StressLevel,
} from '../types/game';

function stdMat(
  color: number,
  roughness = 0.86,
  metalness = 0.08,
  emissive = 0x000000,
  emissiveIntensity = 0
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    emissive,
    emissiveIntensity,
    flatShading: true,
  });
}

export function getStrutRotationY(anchorDir: CardinalDir): number {
  switch (anchorDir) {
    case 'nx':
      return 0;
    case 'px':
      return Math.PI;
    case 'pz':
      return Math.PI / 2;
    case 'nz':
      return -Math.PI / 2;
  }
}

export interface BuiltCellVisual {
  root: THREE.Group;
  modelGroup: THREE.Group;
  scaffoldGroup?: THREE.Group;
  ladderGroup?: THREE.Group;
  constructionScaffold: THREE.Group;
  windowMaterials: Array<{ mat: THREE.MeshStandardMaterial; targetIntensity: number }>;
  stressBox: THREE.LineSegments;
  stressFill: THREE.Mesh;
  floodRing: THREE.Mesh;
  anchorDir?: CardinalDir;
}

interface BuiltGeomResult {
  group: THREE.Group;
  scaffoldGroup?: THREE.Group;
  ladderGroup?: THREE.Group;
  windowMaterials?: Array<{ mat: THREE.MeshStandardMaterial; targetIntensity: number }>;
}

export function createBuildingGeometryGroup(
  type: BuildableType,
  variant = 0,
  anchorDir: CardinalDir = 'nx'
): BuiltGeomResult {
  switch (type) {
    case 'platform':
      return createPlatformMesh();
    case 'ladder':
      return { group: createLadderMesh() };
    case 'strut':
      return { group: createStrutMesh(anchorDir) };
    case 'shack':
      return createScrapShackMesh();
    case 'container':
      return createContainerMesh(variant);
    case 'collector':
      return createWaterCollectorMesh();
  }
}

function createPlatformMesh(): BuiltGeomResult {
  const group = new THREE.Group();
  const wood = stdMat(PALETTE.driftwood, 0.9);
  const woodDark = stdMat(PALETTE.driftwoodDark, 0.94);
  const woodLight = stdMat(PALETTE.driftwoodLight, 0.88);
  const iron = stdMat(PALETTE.ironDark, 0.62, 0.55);

  const half = CELL_SIZE * 0.5;

  // Heavy undercarriage timber girders
  for (const sz of [-half + 0.24, 0, half - 0.24]) {
    const girder = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE, 0.16, 0.16), woodDark);
    girder.position.set(0, 0.08, sz);
    girder.castShadow = true;
    girder.receiveShadow = true;
    group.add(girder);
  }

  // Individual varied driftwood deck planks
  const plankCount = 7;
  const spacing = (CELL_SIZE - 0.14) / plankCount;
  for (let i = 0; i < plankCount; i++) {
    const mat = i % 3 === 0 ? woodDark : i % 2 === 0 ? wood : woodLight;
    const plank = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.08, 0.08, spacing - 0.04), mat);
    plank.position.set(
      (i % 2 === 0 ? 1 : -1) * 0.015,
      0.2,
      -half + 0.07 + spacing * (i + 0.5)
    );
    plank.castShadow = true;
    plank.receiveShadow = true;
    group.add(plank);
  }

  // Perimeter rim beams + corner steel gussets
  for (const sx of [-1, 1]) {
    const railX = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, CELL_SIZE), woodDark);
    railX.position.set(sx * (half - 0.055), 0.24, 0);
    group.add(railX);
  }
  for (const sz of [-1, 1]) {
    const railZ = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE, 0.13, 0.11), woodDark);
    railZ.position.set(0, 0.24, sz * (half - 0.055));
    group.add(railZ);
  }

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.24), iron);
      bracket.position.set(sx * (half - 0.1), 0.14, sz * (half - 0.1));
      group.add(bracket);

      // Low guardrail corner post
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.55, 0.09), woodDark);
      post.position.set(sx * (half - 0.12), 0.5, sz * (half - 0.12));
      post.castShadow = true;
      group.add(post);
    }
  }

  // Guardrail top rope/plank bars on outer perimeter
  for (const sx of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, CELL_SIZE - 0.22), woodLight);
    bar.position.set(sx * (half - 0.12), 0.72, 0);
    group.add(bar);
  }
  for (const sz of [-1, 1]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.22, 0.06, 0.05), woodLight);
    bar.position.set(0, 0.72, sz * (half - 0.12));
    group.add(bar);
  }

  // Toggleable timber scaffold frame shown automatically when another cell rests above
  const scaffoldGroup = new THREE.Group();
  scaffoldGroup.visible = false;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const col = new THREE.Mesh(
        new THREE.BoxGeometry(0.18, FLOOR_HEIGHT - 0.18, 0.18),
        woodDark
      );
      col.position.set(sx * (half - 0.15), FLOOR_HEIGHT * 0.5 + 0.06, sz * (half - 0.15));
      col.castShadow = true;
      col.receiveShadow = true;
      scaffoldGroup.add(col);
    }
  }
  // Top collar beams flush with next floor base
  for (const sx of [-1, 1]) {
    const topX = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, CELL_SIZE), woodDark);
    topX.position.set(sx * (half - 0.15), FLOOR_HEIGHT - 0.08, 0);
    scaffoldGroup.add(topX);
  }
  for (const sz of [-1, 1]) {
    const topZ = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE, 0.16, 0.18), woodDark);
    topZ.position.set(0, FLOOR_HEIGHT - 0.08, sz * (half - 0.15));
    scaffoldGroup.add(topZ);
  }
  // Diagonal cross-braces on back/side to read as engineered scaffolding
  const diagLen = Math.hypot(CELL_SIZE - 0.4, FLOOR_HEIGHT - 0.35);
  const diagAngle = Math.atan2(FLOOR_HEIGHT - 0.35, CELL_SIZE - 0.4);
  for (const sz of [-1, 1]) {
    const brace = new THREE.Mesh(new THREE.BoxGeometry(diagLen, 0.07, 0.07), wood);
    brace.position.set(0, FLOOR_HEIGHT * 0.5, sz * (half - 0.15));
    brace.rotation.z = sz > 0 ? diagAngle : -diagAngle;
    scaffoldGroup.add(brace);
  }
  group.add(scaffoldGroup);

  // Toggleable vertical access ladder rising along the front-left edge up to next floor
  const ladderGroup = new THREE.Group();
  ladderGroup.visible = false;
  const ladRailMat = stdMat(PALETTE.ironDark, 0.58, 0.58);
  const ladRungMat = stdMat(0xf2c14e, 0.65, 0.2);
  ladderGroup.position.set(-0.55, 0.22, half - 0.14);
  for (const sx of [-0.24, 0.24]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, FLOOR_HEIGHT + 0.08, 0.08), ladRailMat);
    rail.position.set(sx, (FLOOR_HEIGHT - 0.1) * 0.5, 0);
    rail.castShadow = true;
    ladderGroup.add(rail);
  }
  for (let i = 0; i < 7; i++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.05, 0.06), ladRungMat);
    rung.position.set(0, 0.14 + i * 0.29, 0.02);
    ladderGroup.add(rung);
  }
  group.add(ladderGroup);

  return { group, scaffoldGroup, ladderGroup };
}

function createLadderMesh(): THREE.Group {
  const group = new THREE.Group();
  const wood = stdMat(PALETTE.driftwood, 0.9);
  const woodDark = stdMat(PALETTE.driftwoodDark, 0.94);
  const iron = stdMat(PALETTE.ironDark, 0.6, 0.6);
  const rungMat = stdMat(0xf2c14e, 0.64, 0.18);
  const half = CELL_SIZE * 0.5;

  // Compact bottom landing deck
  const base = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.3, 0.14, CELL_SIZE - 0.3), woodDark);
  base.position.y = 0.07;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Corner timber tower posts supporting the vertical ladder
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.13, FLOOR_HEIGHT - 0.08, 0.13), wood);
      post.position.set(sx * (half - 0.26), FLOOR_HEIGHT * 0.5, sz * (half - 0.26));
      post.castShadow = true;
      group.add(post);
    }
  }

  // Top landing rim frame & wooden step-off plank
  for (const sx of [-1, 1]) {
    const topX = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, CELL_SIZE - 0.42), woodDark);
    topX.position.set(sx * (half - 0.26), FLOOR_HEIGHT - 0.06, 0);
    group.add(topX);
  }
  for (const sz of [-1, 1]) {
    const topZ = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.42, 0.12, 0.12), woodDark);
    topZ.position.set(0, FLOOR_HEIGHT - 0.06, sz * (half - 0.26));
    group.add(topZ);
  }
  const stepDeck = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.55, 0.08, 0.72), wood);
  stepDeck.position.set(0, FLOOR_HEIGHT - 0.04, -0.45);
  stepDeck.receiveShadow = true;
  group.add(stepDeck);

  // Central high-visibility yellow-rung ladder rising from floor to next deck
  for (const sx of [-0.32, 0.32]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.08, FLOOR_HEIGHT + 0.14, 0.09), iron);
    rail.position.set(sx, FLOOR_HEIGHT * 0.5 + 0.02, 0.18);
    rail.castShadow = true;
    group.add(rail);
  }
  for (let i = 0; i < 7; i++) {
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.06, 0.07), rungMat);
    rung.position.set(0, 0.2 + i * 0.285, 0.2);
    rung.castShadow = true;
    group.add(rung);
  }

  return group;
}

function createStrutMesh(anchorDir: CardinalDir): THREE.Group {
  const group = new THREE.Group();
  const wood = stdMat(PALETTE.driftwood, 0.88);
  const woodDark = stdMat(PALETTE.driftwoodDark, 0.92);
  const iron = stdMat(PALETTE.iron, 0.58, 0.62);
  const accent = stdMat(0x56c2a8, 0.72, 0.25);

  const inner = new THREE.Group();
  const half = CELL_SIZE * 0.5;

  // Vertical anchor plate & heavy steel-strapped post flush against -X neighbor wall
  const wallPost = new THREE.Mesh(new THREE.BoxGeometry(0.18, FLOOR_HEIGHT, 0.34), iron);
  wallPost.position.set(-half + 0.09, FLOOR_HEIGHT * 0.5, 0);
  wallPost.castShadow = true;
  wallPost.receiveShadow = true;
  inner.add(wallPost);

  // Two twin vertical anchor cheeks framing the diagonals
  for (const sz of [-0.68, 0.68]) {
    const anchorLeg = new THREE.Mesh(new THREE.BoxGeometry(0.16, FLOOR_HEIGHT - 0.12, 0.16), woodDark);
    anchorLeg.position.set(-half + 0.14, FLOOR_HEIGHT * 0.5, sz);
    anchorLeg.castShadow = true;
    inner.add(anchorLeg);

    // Top horizontal load-bearing beam flush under the cantilevered deck above
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.06, 0.18, 0.18), woodDark);
    topBeam.position.set(0, FLOOR_HEIGHT - 0.1, sz);
    topBeam.castShadow = true;
    inner.add(topBeam);

    // Main 45° diagonal timber compression strut
    const dx = CELL_SIZE - 0.28;
    const dy = FLOOR_HEIGHT - 0.28;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const diag = new THREE.Mesh(new THREE.BoxGeometry(len, 0.2, 0.16), wood);
    diag.position.set(0.02, FLOOR_HEIGHT * 0.5 - 0.02, sz);
    diag.rotation.z = angle;
    diag.castShadow = true;
    diag.receiveShadow = true;
    inner.add(diag);

    // Steel gusset collars at both joints
    const botGusset = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.22), iron);
    botGusset.position.set(-half + 0.24, 0.24, sz);
    inner.add(botGusset);

    const topGusset = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.32, 0.22), iron);
    topGusset.position.set(half - 0.22, FLOOR_HEIGHT - 0.22, sz);
    inner.add(topGusset);

    // Secondary tension knee brace
    const knee = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.09, 0.09), iron);
    knee.position.set(-0.36, FLOOR_HEIGHT * 0.68, sz);
    knee.rotation.z = Math.PI * 0.24;
    inner.add(knee);
  }

  // Horizontal cross-ties connecting the twin trusses so it reads boldly from any orbit angle
  for (const [cx, cy] of [
    [-half + 0.22, 0.45],
    [0.05, FLOOR_HEIGHT * 0.52],
    [half - 0.28, FLOOR_HEIGHT - 0.14],
  ]) {
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.56), accent);
    tie.position.set(cx, cy, 0);
    tie.castShadow = true;
    inner.add(tie);
  }

  // Small steel flange brackets on the top outer lip
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 1.7), iron);
  topCap.position.set(half - 0.18, FLOOR_HEIGHT - 0.06, 0);
  inner.add(topCap);

  inner.rotation.y = getStrutRotationY(anchorDir);
  group.add(inner);
  return group;
}

function createScrapShackMesh(): BuiltGeomResult {
  const group = new THREE.Group();
  const wood = stdMat(PALETTE.driftwood, 0.9);
  const woodDark = stdMat(PALETTE.driftwoodDark, 0.94);
  const tin = stdMat(PALETTE.iron, 0.68, 0.48);
  const tinDark = stdMat(PALETTE.ironDark, 0.72, 0.52);
  const rust = stdMat(PALETTE.rustRed, 0.84, 0.22);
  const windowGlow = stdMat(0xffe19e, 0.35, 0.05, PALETTE.amber, 1.85);

  // Base wooden sill platform
  const base = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.12, 0.18, CELL_SIZE - 0.12), woodDark);
  base.position.y = 0.09;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Main cabin body
  const bodyW = CELL_SIZE - 0.42;
  const bodyD = CELL_SIZE - 0.48;
  const bodyH = 1.48;
  const body = new THREE.Mesh(new THREE.BoxGeometry(bodyW, bodyH, bodyD), wood);
  body.position.set(0, 0.18 + bodyH * 0.5, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Corrugated scrap metal patch panels along side walls
  for (let i = -2; i <= 2; i++) {
    const ribF = new THREE.Mesh(new THREE.BoxGeometry(0.08, bodyH - 0.12, 0.05), tinDark);
    ribF.position.set(i * 0.38, 0.18 + bodyH * 0.5, bodyD * 0.5 + 0.01);
    group.add(ribF);

    const ribL = new THREE.Mesh(new THREE.BoxGeometry(0.05, bodyH - 0.16, 0.09), i % 2 === 0 ? rust : tin);
    ribL.position.set(-bodyW * 0.5 - 0.01, 0.18 + bodyH * 0.5, i * 0.35);
    group.add(ribL);
  }

  // Slanted corrugated tin roof
  const roofPivot = new THREE.Group();
  roofPivot.position.set(0, 1.72, 0);
  roofPivot.rotation.x = 0.16;

  const roofSlab = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.06, 0.1, CELL_SIZE - 0.12), tin);
  roofSlab.castShadow = true;
  roofSlab.receiveShadow = true;
  roofPivot.add(roofSlab);

  // Roof corrugation ridges
  for (let i = -4; i <= 4; i++) {
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, CELL_SIZE - 0.1), tinDark);
    ridge.position.set(i * 0.24, 0.07, 0);
    roofPivot.add(ridge);
  }
  group.add(roofPivot);

  // Metal stove chimney with rain cap
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.85, 6), tinDark);
  pipe.position.set(0.62, 2.04, -0.45);
  pipe.castShadow = true;
  group.add(pipe);

  const cap = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.12, 6), rust);
  cap.position.set(0.62, 2.52, -0.45);
  group.add(cap);

  // Plank door on front-left
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.58, 1.05, 0.09), rust);
  door.position.set(-0.42, 0.71, bodyD * 0.5 + 0.02);
  group.add(door);

  const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.12, 0.05), woodDark);
  doorFrame.position.set(-0.42, 0.72, bodyD * 0.5);
  group.add(doorFrame);

  // Warm glowing amber windows on front & right sides
  const winSpecs = [
    { pos: [0.42, 1.02, bodyD * 0.5 + 0.03], rotY: 0 },
    { pos: [bodyW * 0.5 + 0.03, 1.02, 0.12], rotY: Math.PI / 2 },
    { pos: [-0.25, 1.02, -bodyD * 0.5 - 0.03], rotY: 0 },
  ];
  for (const w of winSpecs) {
    const winGroup = new THREE.Group();
    winGroup.position.set(w.pos[0], w.pos[1], w.pos[2]);
    winGroup.rotation.y = w.rotY;

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.44, 0.06), windowGlow);
    winGroup.add(glass);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.54, 0.04), woodDark);
    frame.position.z = -0.02;
    winGroup.add(frame);

    const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.46, 0.08), woodDark);
    winGroup.add(mullion);

    const awning = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.05, 0.22), rust);
    awning.position.set(0, 0.28, 0.09);
    awning.rotation.x = 0.28;
    winGroup.add(awning);

    group.add(winGroup);
  }

  return {
    group,
    windowMaterials: [{ mat: windowGlow, targetIntensity: 1.85 }],
  };
}

function createContainerMesh(variant: number): BuiltGeomResult {
  const group = new THREE.Group();
  const isRed = variant % 2 === 0;
  const primary = stdMat(isRed ? PALETTE.rustRed : PALETTE.seaGreen, 0.78, 0.36);
  const dark = stdMat(isRed ? PALETTE.rustRedDark : PALETTE.seaGreenDark, 0.82, 0.42);
  const steel = stdMat(PALETTE.ironDark, 0.62, 0.58);
  const windowGlow = stdMat(0xffe19e, 0.35, 0.05, PALETTE.amber, 1.7);

  const w = CELL_SIZE - 0.14;
  const h = FLOOR_HEIGHT - 0.12;
  const d = CELL_SIZE - 0.34;

  // Main corrugated steel container shell
  const hull = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), primary);
  hull.position.y = h * 0.5 + 0.06;
  hull.castShadow = true;
  hull.receiveShadow = true;
  group.add(hull);

  // Heavy corner castings & framing posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, h + 0.06, 0.18), steel);
      post.position.set(sx * (w * 0.5 - 0.05), h * 0.5 + 0.06, sz * (d * 0.5 - 0.05));
      post.castShadow = true;
      group.add(post);
    }
  }
  for (const sy of [0.1, h + 0.02]) {
    const rimF = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.14, d + 0.04), dark);
    rimF.position.y = sy;
    group.add(rimF);
  }

  // Crisp vertical corrugation ribs along long sides
  const ribCount = 6;
  for (let i = 0; i < ribCount; i++) {
    const rx = -w * 0.38 + (i * (w * 0.76)) / (ribCount - 1);
    for (const sz of [-1, 1]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.1, h - 0.28, 0.08), dark);
      rib.position.set(rx, h * 0.5 + 0.06, sz * (d * 0.5 + 0.02));
      group.add(rib);
    }
  }

  // Double cargo doors with locking bars on +X end face
  for (const sz of [-0.25, 0.25]) {
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, h - 0.25, 5), steel);
    bar.position.set(w * 0.5 + 0.04, h * 0.5 + 0.06, sz);
    group.add(bar);
  }

  // Warm glowing retrofit windows punched into container front/back
  for (const sz of [1, -1]) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.52, 0.08), steel);
    frame.position.set(0.28, h * 0.58 + 0.06, sz * (d * 0.5 + 0.03));
    group.add(frame);

    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.4, 0.1), windowGlow);
    glass.position.set(0.28, h * 0.58 + 0.06, sz * (d * 0.5 + 0.04));
    group.add(glass);
  }

  // Roof exhaust unit + weathered hatch
  const vent = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.2, 0.5), steel);
  vent.position.set(-0.52, h + 0.16, -0.2);
  vent.castShadow = true;
  group.add(vent);

  const patch = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.08, 0.65), stdMat(0x28475e, 0.55, 0.45));
  patch.position.set(0.52, h + 0.11, 0.18);
  group.add(patch);

  return {
    group,
    windowMaterials: [{ mat: windowGlow, targetIntensity: 1.7 }],
  };
}

function createWaterCollectorMesh(): BuiltGeomResult {
  const group = new THREE.Group();
  const wood = stdMat(PALETTE.driftwood, 0.9);
  const woodDark = stdMat(PALETTE.driftwoodDark, 0.94);
  const canvas = stdMat(PALETTE.canvas, 0.92, 0.02);
  canvas.side = THREE.DoubleSide;
  const iron = stdMat(PALETTE.ironDark, 0.6, 0.6);
  const waterGlow = stdMat(PALETTE.waterGauge, 0.25, 0.1, 0x2ca9c9, 0.75);

  // Compact timber base deck
  const base = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.3, 0.14, CELL_SIZE - 0.3), woodDark);
  base.position.y = 0.07;
  base.receiveShadow = true;
  base.castShadow = true;
  group.add(base);

  // 4 wooden support legs rising to funnel rim
  const legOffsets = [
    [-0.78, -0.78],
    [0.78, -0.78],
    [-0.78, 0.78],
    [0.78, 0.78],
  ];
  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.56, 0.12), wood);
    leg.position.set(lx, 0.85, lz);
    leg.rotation.z = lx > 0 ? 0.06 : -0.06;
    leg.rotation.x = lz > 0 ? -0.06 : 0.06;
    leg.castShadow = true;
    group.add(leg);
  }

  // Upper square rim framing the tarp funnel
  for (const sz of [-0.82, 0.82]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.1, 0.1), woodDark);
    rail.position.set(0, 1.62, sz);
    group.add(rail);
  }
  for (const sx of [-0.82, 0.82]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.78), woodDark);
    rail.position.set(sx, 1.62, 0);
    group.add(rail);
  }

  // Inverted canvas rainwater funnel tarp
  const funnel = new THREE.Mesh(new THREE.ConeGeometry(1.06, 0.68, 8, 1, true), canvas);
  funnel.rotation.x = Math.PI;
  funnel.position.y = 1.32;
  funnel.castShadow = true;
  funnel.receiveShadow = true;
  group.add(funnel);

  // Inner dark funnel shadow ring
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.36, 7), iron);
  spout.position.y = 0.92;
  group.add(spout);

  // Hooped wooden water storage barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.44, 0.82, 10), wood);
  barrel.position.y = 0.52;
  barrel.castShadow = true;
  barrel.receiveShadow = true;
  group.add(barrel);

  for (const hy of [0.28, 0.74]) {
    const hoop = new THREE.Mesh(new THREE.CylinderGeometry(0.475, 0.475, 0.07, 10), iron);
    hoop.position.y = hy;
    group.add(hoop);
  }

  // Bright cyan water-level surface & sight gauge
  const waterTop = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.05, 10), waterGlow);
  waterTop.position.y = 0.92;
  group.add(waterTop);

  const gauge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.56, 0.08), waterGlow);
  gauge.position.set(0, 0.52, 0.45);
  group.add(gauge);

  return {
    group,
    windowMaterials: [{ mat: waterGlow, targetIntensity: 0.75 }],
  };
}

function createConstructionScaffold(): THREE.Group {
  const scaffold = new THREE.Group();
  const poleMat = stdMat(PALETTE.driftwoodLight, 0.9);
  const crossMat = stdMat(0xf2c14e, 0.72, 0.15);
  const ghostMat = new THREE.MeshBasicMaterial({
    color: PALETTE.cyanHolo,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    wireframe: true,
  });

  const half = CELL_SIZE * 0.5 - 0.1;
  // 4 corner timber scaffold poles
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const pole = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, FLOOR_HEIGHT + 0.16, 0.11),
        poleMat
      );
      pole.position.set(sx * half, FLOOR_HEIGHT * 0.5 + 0.04, sz * half);
      scaffold.add(pole);
    }
  }

  // Yellow construction tape / crossbars on top & mid band
  for (const sy of [0.65, FLOOR_HEIGHT - 0.14]) {
    for (const sz of [-half, half]) {
      const barX = new THREE.Mesh(new THREE.BoxGeometry(CELL_SIZE - 0.2, 0.07, 0.07), crossMat);
      barX.position.set(0, sy, sz);
      scaffold.add(barX);
    }
    for (const sx of [-half, half]) {
      const barZ = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, CELL_SIZE - 0.2), crossMat);
      barZ.position.set(sx, sy, 0);
      scaffold.add(barZ);
    }
  }

  // Translucent cyan wireframe blueprint core
  const blueprint = new THREE.Mesh(
    new THREE.BoxGeometry(CELL_SIZE - 0.24, FLOOR_HEIGHT - 0.18, CELL_SIZE - 0.24),
    ghostMat
  );
  blueprint.position.y = FLOOR_HEIGHT * 0.5;
  scaffold.add(blueprint);

  scaffold.visible = false;
  return scaffold;
}

export function createBuiltCellVisual(
  cell: GridCell,
  worldPos: { x: number; y: number; z: number }
): BuiltCellVisual {
  const root = new THREE.Group();
  root.position.set(worldPos.x, worldPos.y, worldPos.z);
  root.userData.cellKey = cell.key;

  const built = createBuildingGeometryGroup(
    cell.type as BuildableType,
    cell.variant,
    cell.strutAnchorDir ?? 'nx'
  );
  built.group.traverse((obj) => {
    obj.userData.cellKey = cell.key;
  });
  root.add(built.group);

  const constructionScaffold = createConstructionScaffold();
  constructionScaffold.traverse((obj) => {
    obj.userData.cellKey = cell.key;
  });
  root.add(constructionScaffold);

  if (built.ladderGroup) {
    built.ladderGroup.visible = Boolean(cell.hasLadder);
  }

  // Stress wireframe border
  const boxGeo = new THREE.BoxGeometry(CELL_SIZE - 0.02, FLOOR_HEIGHT - 0.04, CELL_SIZE - 0.02);
  const edgesGeo = new THREE.EdgesGeometry(boxGeo);
  const stressBox = new THREE.LineSegments(
    edgesGeo,
    new THREE.LineBasicMaterial({
      color: PALETTE.redOverload,
      transparent: true,
      opacity: 0.95,
    })
  );
  stressBox.position.y = FLOOR_HEIGHT * 0.5;
  stressBox.visible = false;
  root.add(stressBox);

  // Translucent heatmap tint volume
  const stressFill = new THREE.Mesh(
    boxGeo,
    new THREE.MeshBasicMaterial({
      color: PALETTE.emeraldSafe,
      transparent: true,
      opacity: 0.2,
      depthWrite: false,
    })
  );
  stressFill.position.y = FLOOR_HEIGHT * 0.5;
  stressFill.visible = false;
  root.add(stressFill);

  // Water flooding indicator collar for F1 cells during high tide
  const floodRing = new THREE.Mesh(
    new THREE.RingGeometry(CELL_SIZE * 0.46, CELL_SIZE * 0.58, 4),
    new THREE.MeshBasicMaterial({
      color: PALETTE.waterGauge,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  floodRing.rotation.x = -Math.PI / 2;
  floodRing.rotation.z = Math.PI / 4;
  floodRing.position.y = 0.25;
  floodRing.visible = false;
  root.add(floodRing);

  return {
    root,
    modelGroup: built.group,
    scaffoldGroup: built.scaffoldGroup,
    ladderGroup: built.ladderGroup,
    constructionScaffold,
    windowMaterials: built.windowMaterials ?? [],
    stressBox,
    stressFill,
    floodRing,
    anchorDir: cell.strutAnchorDir,
  };
}

export function updateConstructionVisual(
  visual: BuiltCellVisual,
  cell: GridCell,
  elapsed: number
): void {
  if (visual.ladderGroup) {
    visual.ladderGroup.visible = Boolean(cell.hasLadder) && cell.status === 'completed';
  }

  if (cell.status === 'constructing') {
    visual.constructionScaffold.visible = true;
    const scaleY = Math.max(0.08, Math.min(1, cell.progress));
    visual.modelGroup.scale.set(1, scaleY, 1);
    for (const w of visual.windowMaterials) {
      w.mat.emissiveIntensity = 0;
    }
    return;
  }

  visual.constructionScaffold.visible = false;

  // Completion bounce + warm window light-up animation
  if (cell.completedAt !== undefined) {
    const age = elapsed - cell.completedAt;
    if (age >= 0 && age < 0.36) {
      const t = age / 0.36;
      const s = t < 0.55 ? 0.88 + (t / 0.55) * 0.22 : 1.1 - ((t - 0.55) / 0.45) * 0.1;
      visual.modelGroup.scale.set(s, s, s);
      const glowFactor = Math.min(1, age / 0.28);
      for (const w of visual.windowMaterials) {
        w.mat.emissiveIntensity = w.targetIntensity * glowFactor;
      }
      return;
    }
  }

  visual.modelGroup.scale.set(1, 1, 1);
  for (const w of visual.windowMaterials) {
    w.mat.emissiveIntensity = w.targetIntensity;
  }
}

export function applyStressVisual(
  visual: BuiltCellVisual,
  level: StressLevel,
  stressViewOn: boolean,
  isDemolishTarget: boolean,
  flooded: boolean,
  elapsed: number
): void {
  const pulse = 0.65 + 0.35 * Math.sin(elapsed * 8.5);
  const edgeMat = visual.stressBox.material as THREE.LineBasicMaterial;
  const fillMat = visual.stressFill.material as THREE.MeshBasicMaterial;

  if (isDemolishTarget) {
    visual.stressBox.visible = true;
    visual.stressFill.visible = true;
    edgeMat.color.setHex(PALETTE.redOverload);
    edgeMat.opacity = 1;
    fillMat.color.setHex(PALETTE.redOverload);
    fillMat.opacity = 0.24 + pulse * 0.14;
  } else if (level === 'overload') {
    visual.stressBox.visible = true;
    visual.stressFill.visible = true;
    edgeMat.color.setHex(PALETTE.redOverload);
    edgeMat.opacity = 0.72 + pulse * 0.28;
    fillMat.color.setHex(PALETTE.redOverload);
    fillMat.opacity = 0.16 + pulse * 0.16;
  } else if (stressViewOn) {
    const colorHex = level === 'warning' ? PALETTE.yellowWarn : PALETTE.emeraldSafe;
    visual.stressBox.visible = true;
    visual.stressFill.visible = true;
    edgeMat.color.setHex(colorHex);
    edgeMat.opacity = 0.9;
    fillMat.color.setHex(colorHex);
    fillMat.opacity = level === 'warning' ? 0.24 : 0.14;
  } else if (level === 'warning') {
    visual.stressBox.visible = true;
    visual.stressFill.visible = false;
    edgeMat.color.setHex(PALETTE.yellowWarn);
    edgeMat.opacity = 0.42;
  } else {
    visual.stressBox.visible = false;
    visual.stressFill.visible = false;
  }

  visual.floodRing.visible = flooded;
  if (flooded) {
    const fMat = visual.floodRing.material as THREE.MeshBasicMaterial;
    fMat.opacity = 0.45 + 0.3 * Math.sin(elapsed * 4.5);
  }
}

export function createHoloPreviewGroup(
  type: BuildableType,
  tone: PreviewTone,
  anchorDir: CardinalDir = 'nx'
): THREE.Group {
  const { group } = createBuildingGeometryGroup(type, 0, anchorDir);
  const colorHex =
    tone === 'emerald'
      ? PALETTE.emeraldSafe
      : tone === 'red'
        ? PALETTE.redOverload
        : PALETTE.cyanHolo;

  const holoMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.95,
    transparent: true,
    opacity: 0.56,
    roughness: 0.25,
    depthWrite: false,
    flatShading: true,
  });

  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.material = holoMat;
      m.castShadow = false;
      m.receiveShadow = false;
    }
  });

  // Crisp glowing footprint outline
  const frameGeo = new THREE.EdgesGeometry(
    new THREE.BoxGeometry(CELL_SIZE, FLOOR_HEIGHT - 0.04, CELL_SIZE)
  );
  const frame = new THREE.LineSegments(
    frameGeo,
    new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 0.95 })
  );
  frame.position.y = FLOOR_HEIGHT * 0.5;
  group.add(frame);

  return group;
}
