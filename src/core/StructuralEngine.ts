import { BUILDING_SPECS } from '../config/buildings';
import type {
  BuildableType,
  GridCoord,
  PlacementEvaluation,
  StressLevel,
  StructuralNodeResult,
} from '../types/game';
import { CARDINAL_OFFSETS, coordKey, GridWorld, inBounds } from './GridWorld';

interface QueueItem {
  key: string;
  dist: number;
  depth: number;
}

export class StructuralEngine {
  public evaluate(world: GridWorld): Map<string, StructuralNodeResult> {
    const cells = world.getAllCells();
    const dist = new Map<string, number>();
    const depth = new Map<string, number>();
    const parents = new Map<string, string[]>();
    const strutBraced = new Map<string, boolean>();
    const queue: QueueItem[] = [];

    for (const cell of cells) {
      parents.set(cell.key, []);
      if (cell.type === 'ruin') {
        dist.set(cell.key, 0);
        depth.set(cell.key, 0);
        strutBraced.set(cell.key, false);
        queue.push({ key: cell.key, dist: 0, depth: 0 });
      }
    }

    // Multi-source Dijkstra over structural load-transfer graph
    while (queue.length > 0) {
      queue.sort((a, b) => a.dist - b.dist || a.depth - b.depth);
      const current = queue.shift()!;
      const curDist = dist.get(current.key);
      const curDepth = depth.get(current.key);
      if (curDist === undefined || curDepth === undefined) continue;
      if (current.dist > curDist || (current.dist === curDist && current.depth > curDepth)) {
        continue;
      }

      const u = world.getCellByKey(current.key);
      if (!u) continue;
      const uSpec = BUILDING_SPECS[u.type];

      const tryRelax = (
        vKey: string,
        nextDist: number,
        nextDepth: number,
        viaStrut: boolean
      ) => {
        const prevDist = dist.get(vKey);
        const prevDepth = depth.get(vKey) ?? Infinity;
        if (prevDist === undefined || nextDist < prevDist || (nextDist === prevDist && nextDepth < prevDepth)) {
          dist.set(vKey, nextDist);
          depth.set(vKey, nextDepth);
          parents.set(vKey, [u.key]);
          strutBraced.set(vKey, viaStrut);
          queue.push({ key: vKey, dist: nextDist, depth: nextDepth });
        } else if (nextDist === prevDist && nextDepth === prevDepth) {
          const list = parents.get(vKey)!;
          if (!list.includes(u.key)) {
            list.push(u.key);
          }
          if (viaStrut) {
            strutBraced.set(vKey, true);
          }
        }
      };

      // 1. Vertical upward support (cost = 0)
      if (uSpec.canSupportAbove) {
        const aboveCoord: GridCoord = { x: u.coord.x, y: u.coord.y + 1, z: u.coord.z };
        const v = world.getCell(aboveCoord);
        if (v && v.type !== 'ruin') {
          tryRelax(v.key, curDist, curDepth + 1, u.type === 'strut' || Boolean(strutBraced.get(u.key)));
        }
      }

      // 2. Horizontal edges (a strut does NOT propagate horizontally outward)
      if (u.type !== 'strut' && u.type !== 'collector') {
        for (const { dx, dz } of CARDINAL_OFFSETS) {
          const sideCoord: GridCoord = { x: u.coord.x + dx, y: u.coord.y, z: u.coord.z + dz };
          const v = world.getCell(sideCoord);
          if (!v || v.type === 'ruin') continue;

          if (v.type === 'strut') {
            // Diagonal strut triangulates into the side wall u -> cost = 0
            tryRelax(v.key, curDist, curDepth + 1, true);
          } else {
            // Unbraced horizontal cantilever -> cost = +1
            tryRelax(v.key, curDist + 1, curDepth + 1, false);
          }
        }
      }
    }

    // Top-down load accumulation (reverse topological order)
    const connectedCells = cells
      .filter((c) => dist.has(c.key))
      .sort((a, b) => {
        const dd = (dist.get(b.key) ?? 0) - (dist.get(a.key) ?? 0);
        if (dd !== 0) return dd;
        const dp = (depth.get(b.key) ?? 0) - (depth.get(a.key) ?? 0);
        if (dp !== 0) return dp;
        return b.coord.y - a.coord.y;
      });

    const loadAbove = new Map<string, number>();
    for (const c of cells) {
      loadAbove.set(c.key, 0);
    }

    for (const cell of connectedCells) {
      if (cell.type === 'ruin') continue;
      const spec = BUILDING_SPECS[cell.type];
      const totalLoad = spec.weight + (loadAbove.get(cell.key) ?? 0);
      const cellParents = parents.get(cell.key) ?? [];
      if (cellParents.length > 0) {
        const share = totalLoad / cellParents.length;
        for (const pKey of cellParents) {
          loadAbove.set(pKey, (loadAbove.get(pKey) ?? 0) + share);
        }
      }
    }

    // Compute final stress ratios and levels
    const results = new Map<string, StructuralNodeResult>();
    for (const cell of cells) {
      if (cell.type === 'ruin') {
        results.set(cell.key, {
          key: cell.key,
          connected: true,
          cantileverDist: 0,
          loadAbove: loadAbove.get(cell.key) ?? 0,
          stressRatio: 0,
          level: 'safe',
          immediateCollapse: false,
          strutBraced: false,
        });
        continue;
      }

      const d = dist.get(cell.key);
      if (d === undefined) {
        results.set(cell.key, {
          key: cell.key,
          connected: false,
          cantileverDist: 99,
          loadAbove: 0,
          stressRatio: 9.99,
          level: 'overload',
          immediateCollapse: true,
          strutBraced: false,
        });
        continue;
      }

      const spec = BUILDING_SPECS[cell.type];
      const above = loadAbove.get(cell.key) ?? 0;
      let stressRatio = 0;

      if (d === 0) {
        if (spec.maxLoad === 0 && above > 0) {
          stressRatio = 1.5;
        } else if (spec.maxLoad === 0) {
          stressRatio = 0.14;
        } else {
          stressRatio = 0.14 + (above / spec.maxLoad) * 0.86;
        }
      } else if (d === 1) {
        stressRatio =
          0.76 + spec.weight * 0.004 + (above / Math.max(12, spec.maxLoad * 0.45)) * 0.45;
      } else {
        stressRatio =
          1.25 + (d - 2) * 0.35 + (above / Math.max(10, Math.max(1, spec.maxLoad))) * 0.5;
      }

      let level: StressLevel = 'safe';
      if (stressRatio > 1.0) {
        level = 'overload';
      } else if (stressRatio >= 0.75) {
        level = 'warning';
      }

      results.set(cell.key, {
        key: cell.key,
        connected: true,
        cantileverDist: d,
        loadAbove: above,
        stressRatio,
        level,
        immediateCollapse: false,
        strutBraced: Boolean(strutBraced.get(cell.key)),
      });
    }

    return results;
  }

  public simulatePlacement(
    world: GridWorld,
    coord: GridCoord,
    type: BuildableType
  ): PlacementEvaluation {
    if (!inBounds(coord)) {
      return {
        valid: false,
        canPlace: false,
        reason: '超出建造网格范围',
        previewTone: 'red',
        willOverload: false,
        relievesOverload: false,
        projectedStressRatio: 0,
      };
    }

    const existing = world.getCell(coord);
    if (existing) {
      if (type === 'ladder' && existing.type === 'platform' && existing.status === 'completed' && !existing.hasLadder) {
        return {
          valid: true,
          canPlace: true,
          reason: '在平台上架设梯子（连通上层）',
          previewTone: 'emerald',
          willOverload: false,
          relievesOverload: false,
          projectedStressRatio: currentStressOrZero(world, existing.key),
          ladderUpgradeKey: existing.key,
        };
      }
      return {
        valid: false,
        canPlace: false,
        reason: '该网格已被占用',
        previewTone: 'red',
        willOverload: false,
        relievesOverload: false,
        projectedStressRatio: 0,
      };
    }

    const below = world.getCell({ x: coord.x, y: coord.y - 1, z: coord.z });
    if (below && below.type === 'collector') {
      return {
        valid: false,
        canPlace: false,
        reason: '集雨器顶部不可叠建',
        previewTone: 'red',
        willOverload: false,
        relievesOverload: false,
        projectedStressRatio: 0,
      };
    }

    const currentEval = this.evaluate(world);
    let anchorDir = undefined;
    if (type === 'strut') {
      anchorDir = world.findBestStrutAnchorDir(coord, currentEval);
      if (!anchorDir) {
        return {
          valid: false,
          canPlace: false,
          reason: '斜撑需紧贴侧墙或废墟边缘',
          previewTone: 'red',
          willOverload: false,
          relievesOverload: false,
          projectedStressRatio: 0,
        };
      }
    }

    let beforeOverloadCount = 0;
    for (const res of currentEval.values()) {
      if (res.level === 'overload') beforeOverloadCount++;
    }

    const simulated = world.clone();
    const placed = simulated.setCell(coord, type, anchorDir, 0);
    const nextEval = this.evaluate(simulated);
    const node = nextEval.get(placed.key)!;

    if (!node.connected) {
      return {
        valid: false,
        canPlace: false,
        reason: '缺少支撑，无法悬空建造',
        previewTone: 'red',
        willOverload: false,
        relievesOverload: false,
        projectedStressRatio: node.stressRatio,
        strutAnchorDir: anchorDir,
      };
    }

    let afterOverloadCount = 0;
    let introducedOverload = false;
    for (const [k, res] of nextEval.entries()) {
      if (res.level === 'overload') {
        afterOverloadCount++;
        const prev = currentEval.get(k);
        if (!prev || prev.level !== 'overload') {
          introducedOverload = true;
        }
      }
    }

    if (node.level === 'overload' || introducedOverload) {
      return {
        valid: true,
        canPlace: true,
        reason: '悬挑过载：5秒内需加斜撑',
        previewTone: 'red',
        willOverload: true,
        relievesOverload: false,
        projectedStressRatio: node.stressRatio,
        strutAnchorDir: anchorDir,
      };
    }

    if (type === 'strut' && afterOverloadCount < beforeOverloadCount) {
      return {
        valid: true,
        canPlace: true,
        reason: '斜撑减压：解除结构过载',
        previewTone: 'emerald',
        willOverload: false,
        relievesOverload: true,
        projectedStressRatio: node.stressRatio,
        strutAnchorDir: anchorDir,
      };
    }

    return {
      valid: true,
      canPlace: true,
      reason:
        node.level === 'warning'
          ? '轻度悬挑（警戒受力）'
          : type === 'strut'
            ? '斜撑就绪，增强悬挑承重'
            : '结构稳定，点击确认',
      previewTone: 'cyan',
      willOverload: false,
      relievesOverload: false,
      projectedStressRatio: node.stressRatio,
      strutAnchorDir: anchorDir,
    };
  }

  public collectCollapseCascade(world: GridWorld, triggerKeys: string[]): string[] {
    const collapsed = new Set<string>();
    const working = world.clone();

    for (const key of triggerKeys) {
      const cell = working.getCellByKey(key);
      if (cell && cell.type !== 'ruin') {
        collapsed.add(key);
        working.removeCell(key);
      }
    }

    // Iteratively remove any nodes that lost connectivity to the ruin core
    let changed = true;
    while (changed) {
      changed = false;
      const evalMap = this.evaluate(working);
      for (const [key, res] of evalMap.entries()) {
        if (!res.connected && !collapsed.has(key)) {
          const cell = working.getCellByKey(key);
          if (cell && cell.type !== 'ruin') {
            collapsed.add(key);
            working.removeCell(key);
            changed = true;
          }
        }
      }
    }

    return Array.from(collapsed);
  }

  public getAttachableEmptyCoords(
    world: GridWorld,
    floor: number,
    tool: BuildableType
  ): GridCoord[] {
    const evalMap = this.evaluate(world);
    const results: GridCoord[] = [];
    for (let x = -3; x <= 4; x++) {
      for (let z = -3; z <= 4; z++) {
        const coord: GridCoord = { x, y: floor, z };
        const existing = world.getCell(coord);
        if (existing) {
          if (
            tool === 'ladder' &&
            existing.type === 'platform' &&
            existing.status === 'completed' &&
            !existing.hasLadder
          ) {
            results.push(coord);
          }
          continue;
        }
        if (tool === 'strut') {
          if (world.findBestStrutAnchorDir(coord, evalMap)) {
            results.push(coord);
          }
          continue;
        }
        const below = world.getCell({ x, y: floor - 1, z });
        if (below && BUILDING_SPECS[below.type].canSupportAbove) {
          results.push(coord);
          continue;
        }
        if (below && below.type === 'collector') continue;
        const hasSide = CARDINAL_OFFSETS.some(({ dx, dz }) => {
          const s = world.getCell({ x: x + dx, y: floor, z: z + dz });
          return s && s.type !== 'strut' && s.type !== 'collector';
        });
        if (hasSide) {
          results.push(coord);
        }
      }
    }
    return results;
  }
}

export function getStressSummary(evalMap: Map<string, StructuralNodeResult>) {
  let safe = 0;
  let warning = 0;
  let overload = 0;
  for (const res of evalMap.values()) {
    if (res.level === 'overload') overload++;
    else if (res.level === 'warning') warning++;
    else safe++;
  }
  return { safe, warning, overload };
}

export function formatCoord(c: GridCoord): string {
  return `(${c.x},${c.y},${c.z})`;
}

export function sameCoord(a: GridCoord, b: GridCoord): boolean {
  return a.x === b.x && a.y === b.y && a.z === b.z;
}

export function clampKey(key: string): string {
  const [x, y, z] = key.split(',').map(Number);
  return coordKey({ x, y, z });
}

function currentStressOrZero(world: GridWorld, key: string): number {
  const engine = new StructuralEngine();
  return engine.evaluate(world).get(key)?.stressRatio ?? 0;
}
