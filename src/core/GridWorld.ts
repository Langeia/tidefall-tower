import { GRID_MAX, GRID_MIN, MAX_FLOOR, MIN_FLOOR } from '../config/constants';
import type {
  BuildingType,
  CardinalDir,
  ConstructionStatus,
  GridCell,
  GridCoord,
  StructuralNodeResult,
} from '../types/game';

export const CARDINAL_OFFSETS: ReadonlyArray<{ dir: CardinalDir; dx: number; dz: number }> = [
  { dir: 'nx', dx: -1, dz: 0 },
  { dir: 'px', dx: 1, dz: 0 },
  { dir: 'nz', dx: 0, dz: -1 },
  { dir: 'pz', dx: 0, dz: 1 },
];

export interface SetCellOptions {
  status?: ConstructionStatus;
  progress?: number;
  hasLadder?: boolean;
  completedAt?: number;
}

export function coordKey(coord: GridCoord): string {
  return `${coord.x},${coord.y},${coord.z}`;
}

export function parseKey(key: string): GridCoord {
  const [x, y, z] = key.split(',').map(Number);
  return { x, y, z };
}

export function inBounds(coord: GridCoord): boolean {
  return (
    coord.x >= GRID_MIN &&
    coord.x <= GRID_MAX &&
    coord.z >= GRID_MIN &&
    coord.z <= GRID_MAX &&
    coord.y >= MIN_FLOOR &&
    coord.y <= MAX_FLOOR
  );
}

export class GridWorld {
  private cells = new Map<string, GridCell>();
  private nextVariant = 0;

  constructor(seedDefault = true) {
    if (seedDefault) {
      this.seedInitialTower();
    }
  }

  public seedInitialTower(): void {
    this.cells.clear();
    // F1 permanent concrete ruin core (2x2 footprint centered at world 0,0)
    this.setCell({ x: 0, y: 1, z: 0 }, 'ruin', undefined, 0);
    this.setCell({ x: 1, y: 1, z: 0 }, 'ruin', undefined, 0);
    this.setCell({ x: 0, y: 1, z: 1 }, 'ruin', undefined, 0);
    this.setCell({ x: 1, y: 1, z: 1 }, 'ruin', undefined, 0);

    // F2 L-shaped fractured concrete ruin core leaving (1,2,1) as an open terrace
    this.setCell({ x: 0, y: 2, z: 0 }, 'ruin', undefined, 0);
    this.setCell({ x: 1, y: 2, z: 0 }, 'ruin', undefined, 0);
    this.setCell({ x: 0, y: 2, z: 1 }, 'ruin', undefined, 0);

    // Atmospheric starter outpost atop the core (all completed & connected on frame 1)
    // Built-in ladder on F2 terrace (1,2,1) connects F2 up to F3 landing (1,3,1)
    this.setCell({ x: 1, y: 2, z: 1 }, 'platform', undefined, 0, { hasLadder: true });
    this.setCell({ x: 0, y: 3, z: 0 }, 'shack', undefined, 0);
    this.setCell({ x: 1, y: 3, z: 0 }, 'collector', undefined, 0);
    this.setCell({ x: 0, y: 3, z: 1 }, 'container', undefined, 0);
  }

  public getCell(coord: GridCoord): GridCell | undefined {
    return this.cells.get(coordKey(coord));
  }

  public getCellByKey(key: string): GridCell | undefined {
    return this.cells.get(key);
  }

  public hasCell(coord: GridCoord): boolean {
    return this.cells.has(coordKey(coord));
  }

  public getAllCells(): GridCell[] {
    return Array.from(this.cells.values());
  }

  public getPlayerCells(): GridCell[] {
    const out: GridCell[] = [];
    for (const cell of this.cells.values()) {
      if (cell.type !== 'ruin') {
        out.push(cell);
      }
    }
    return out;
  }

  public getCellCount(): number {
    return this.cells.size;
  }

  public setCell(
    coord: GridCoord,
    type: BuildingType,
    strutAnchorDir?: CardinalDir,
    placedAt = performance.now(),
    options?: SetCellOptions
  ): GridCell {
    const key = coordKey(coord);
    const status = options?.status ?? 'completed';
    const progress = options?.progress ?? (status === 'completed' ? 1 : 0);
    const cell: GridCell = {
      key,
      coord: { ...coord },
      type,
      variant: this.nextVariant++,
      strutAnchorDir,
      overloadTimer: 0,
      flooded: false,
      placedAt,
      status,
      progress,
      hasLadder: options?.hasLadder ?? (type === 'ladder' ? true : false),
      reachable: true,
      completedAt: options?.completedAt,
    };
    this.cells.set(key, cell);
    return cell;
  }

  public removeCell(key: string): GridCell | undefined {
    const existing = this.cells.get(key);
    if (!existing) return undefined;
    this.cells.delete(key);
    return existing;
  }

  public hasCellAbove(coord: GridCoord): boolean {
    return this.cells.has(coordKey({ x: coord.x, y: coord.y + 1, z: coord.z }));
  }

  public findBestStrutAnchorDir(
    coord: GridCoord,
    evalMap?: Map<string, StructuralNodeResult>
  ): CardinalDir | undefined {
    let bestDir: CardinalDir | undefined;
    let bestScore = Infinity;

    for (const { dir, dx, dz } of CARDINAL_OFFSETS) {
      const neighbor = this.getCell({ x: coord.x + dx, y: coord.y, z: coord.z + dz });
      if (!neighbor) continue;
      if (neighbor.type === 'strut' || neighbor.type === 'collector') continue;

      let score = 100;
      if (neighbor.type === 'ruin') {
        score = 0;
      } else if (evalMap) {
        const res = evalMap.get(neighbor.key);
        if (res && res.connected) {
          score = 10 + res.cantileverDist * 10;
        } else {
          continue;
        }
      } else {
        score = 20;
      }

      if (score < bestScore) {
        bestScore = score;
        bestDir = dir;
      }
    }

    return bestDir;
  }

  public clone(): GridWorld {
    const copy = new GridWorld(false);
    for (const [k, v] of this.cells.entries()) {
      copy.cells.set(k, { ...v, coord: { ...v.coord } });
    }
    copy.nextVariant = this.nextVariant;
    return copy;
  }
}
