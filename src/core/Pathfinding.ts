import type { BuildingType, GridCoord, StructuralNodeResult } from '../types/game';
import { CARDINAL_OFFSETS, coordKey, GridWorld, inBounds } from './GridWorld';

export const RUIN_HUB_COORD: GridCoord = { x: 1, y: 1, z: 1 };

export function hasVerticalLadder(world: GridWorld, coord: GridCoord): boolean {
  // Built-in core concrete ruin stairwell connects F1 dock (1,1,1) <-> F2 terrace (1,2,1)
  if (coord.x === 1 && coord.y === 1 && coord.z === 1) {
    return true;
  }
  const cell = world.getCell(coord);
  if (!cell || cell.status !== 'completed') return false;
  return cell.type === 'ladder' || Boolean(cell.hasLadder);
}

export function isWalkableNode(world: GridWorld, coord: GridCoord): boolean {
  if (!inBounds(coord)) return false;

  // F1 dock/core stair entry and F2 landing right above ruin stairwell
  if (coord.x === 1 && coord.y === 1 && coord.z === 1) {
    return true;
  }

  const cell = world.getCell(coord);
  if (cell && cell.status === 'completed' && cell.type !== 'strut' && cell.type !== 'ruin') {
    return true;
  }

  // Top landing right above a completed vertical ladder (or built-in ruin stair)
  if (coord.y > 1) {
    const below: GridCoord = { x: coord.x, y: coord.y - 1, z: coord.z };
    if (hasVerticalLadder(world, below)) {
      return true;
    }
  }

  return false;
}

export function getWalkableNeighbors(world: GridWorld, coord: GridCoord): GridCoord[] {
  const neighbors: GridCoord[] = [];

  // Horizontal moves on the same floor
  for (const { dx, dz } of CARDINAL_OFFSETS) {
    const next: GridCoord = { x: coord.x + dx, y: coord.y, z: coord.z + dz };
    if (isWalkableNode(world, next)) {
      neighbors.push(next);
    }
  }

  // Vertical climb UP via a completed ladder at current node
  if (hasVerticalLadder(world, coord)) {
    const up: GridCoord = { x: coord.x, y: coord.y + 1, z: coord.z };
    if (isWalkableNode(world, up)) {
      neighbors.push(up);
    }
  }

  // Vertical climb DOWN via a completed ladder directly below current node
  if (coord.y > 1) {
    const down: GridCoord = { x: coord.x, y: coord.y - 1, z: coord.z };
    if (hasVerticalLadder(world, down) && isWalkableNode(world, down)) {
      neighbors.push(down);
    }
  }

  return neighbors;
}

export function getApproachNodesForSite(
  world: GridWorld,
  coord: GridCoord,
  type: BuildingType,
  reachableWalkable: Set<string>
): GridCoord[] {
  const out: GridCoord[] = [];
  const seen = new Set<string>();

  const pushIfReachable = (c: GridCoord) => {
    const key = coordKey(c);
    if (!seen.has(key) && reachableWalkable.has(key)) {
      seen.add(key);
      out.push({ ...c });
    }
  };

  // Same tile if it's already a reachable ladder top landing (e.g. building ladder/platform at (1,3,1))
  pushIfReachable(coord);

  // Horizontal adjacent walkable nodes
  for (const { dx, dz } of CARDINAL_OFFSETS) {
    pushIfReachable({ x: coord.x + dx, y: coord.y, z: coord.z + dz });
  }

  // Struts can be braced by workers leaning from the deck above, or from F1 core hub if adjacent to ruin
  if (type === 'strut') {
    pushIfReachable({ x: coord.x, y: coord.y + 1, z: coord.z });
    if (coord.y === 1) {
      const nearRuin = CARDINAL_OFFSETS.some(({ dx, dz }) => {
        const nb = world.getCell({ x: coord.x + dx, y: 1, z: coord.z + dz });
        return nb?.type === 'ruin';
      });
      if (nearRuin) {
        pushIfReachable(RUIN_HUB_COORD);
      }
    }
  }

  return out;
}

export function evaluateReachability(world: GridWorld): Set<string> {
  const reachable = new Set<string>();
  const queue: GridCoord[] = [];

  if (isWalkableNode(world, RUIN_HUB_COORD)) {
    const key = coordKey(RUIN_HUB_COORD);
    reachable.add(key);
    queue.push({ ...RUIN_HUB_COORD });
  }

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of getWalkableNeighbors(world, cur)) {
      const k = coordKey(next);
      if (!reachable.has(k)) {
        reachable.add(k);
        queue.push(next);
      }
    }
  }

  // Update reachability flag on every player cell
  for (const cell of world.getPlayerCells()) {
    if (cell.status === 'constructing') {
      cell.reachable =
        getApproachNodesForSite(world, cell.coord, cell.type, reachable).length > 0;
    } else if (cell.type === 'strut') {
      cell.reachable =
        getApproachNodesForSite(world, cell.coord, cell.type, reachable).length > 0;
    } else {
      cell.reachable = reachable.has(cell.key);
    }
  }

  return reachable;
}

export function findPath(
  world: GridWorld,
  from: GridCoord,
  to: GridCoord
): GridCoord[] | null {
  const startKey = coordKey(from);
  const goalKey = coordKey(to);
  if (startKey === goalKey) return [{ ...from }];

  const visited = new Set<string>([startKey]);
  const parent = new Map<string, GridCoord>();
  const queue: GridCoord[] = [{ ...from }];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curKey = coordKey(cur);
    if (curKey === goalKey) {
      const path: GridCoord[] = [{ ...cur }];
      let backKey = curKey;
      while (parent.has(backKey)) {
        const p = parent.get(backKey)!;
        path.push({ ...p });
        backKey = coordKey(p);
      }
      path.reverse();
      return path;
    }

    for (const next of getWalkableNeighbors(world, cur)) {
      const nk = coordKey(next);
      if (!visited.has(nk)) {
        visited.add(nk);
        parent.set(nk, cur);
        queue.push(next);
      }
    }
  }

  return null;
}

export function findNearestSafeNode(
  world: GridWorld,
  from: GridCoord,
  evalMap: Map<string, StructuralNodeResult>
): GridCoord[] | null {
  const isNodeSafe = (c: GridCoord): boolean => {
    const cell = world.getCell(c);
    if (!cell || cell.type === 'ruin') return true;
    const ev = evalMap.get(cell.key);
    if (!ev || ev.level === 'overload') return false;
    // Also prefer stepping away from immediate horizontal overload neighbors
    for (const { dx, dz } of CARDINAL_OFFSETS) {
      const adj = world.getCell({ x: c.x + dx, y: c.y, z: c.z + dz });
      if (adj && evalMap.get(adj.key)?.level === 'overload') {
        return false;
      }
    }
    return true;
  };

  if (isNodeSafe(from)) return [{ ...from }];

  const startKey = coordKey(from);
  const visited = new Set<string>([startKey]);
  const parent = new Map<string, GridCoord>();
  const queue: GridCoord[] = [{ ...from }];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const next of getWalkableNeighbors(world, cur)) {
      const nk = coordKey(next);
      if (visited.has(nk)) continue;
      visited.add(nk);
      parent.set(nk, cur);
      if (isNodeSafe(next)) {
        const path: GridCoord[] = [{ ...next }];
        let bk = nk;
        while (parent.has(bk)) {
          const p = parent.get(bk)!;
          path.push({ ...p });
          bk = coordKey(p);
        }
        path.reverse();
        return path;
      }
      queue.push(next);
    }
  }

  return null;
}
