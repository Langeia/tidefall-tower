import { BASE_POP_CAP, BUILDING_SPECS } from '../config/buildings';
import { FLOOR_HEIGHT, gridToWorld } from '../config/constants';
import type {
  GridCoord,
  PopulationSnapshot,
  StructuralNodeResult,
  SurvivorRole,
  SurvivorState,
} from '../types/game';
import { coordKey, GridWorld } from './GridWorld';
import {
  findNearestSafeNode,
  findPath,
  getApproachNodesForSite,
  RUIN_HUB_COORD,
} from './Pathfinding';

export interface SurvivorAgent {
  id: number;
  role: SurvivorRole;
  state: SurvivorState;
  coord: GridCoord;
  worldPos: { x: number; y: number; z: number };
  facingYaw: number;
  path: GridCoord[];
  pathIndex: number;
  isClimbing: boolean;
  targetCellKey: string | null;
  stateTimer: number;
  animPhase: number;
  hammerCooldown: number;
  vx: number;
  vy: number;
  vz: number;
  fallTimer: number;
  slotOffsetX: number;
  slotOffsetZ: number;
}

export interface SurvivorCallbacks {
  onHammerHit: (targetCoord: GridCoord) => void;
  onConstructionComplete: (cellKey: string) => void;
  onSurvivorArrived: (role: SurvivorRole) => void;
  onSurvivorFell: (role: SurvivorRole) => void;
  onPanicStart: () => void;
}

const WALK_SPEED = 2.65;
const CLIMB_SPEED = 1.95;
const FLEE_SPEED_MULT = 1.55;
const ARRIVAL_INTERVAL = 16.0;
const SCHEDULE_INTERVAL = 0.25;

export function getStandingWorldPos(
  world: GridWorld,
  coord: GridCoord,
  offsetX = 0,
  offsetZ = 0
): { x: number; y: number; z: number } {
  const base = gridToWorld(coord);
  const cell = world.getCell(coord);

  // Place workers on the open wooden terrace / front dock edge when at core hub (1,1,1)
  if (coord.x === 1 && coord.y === 1 && coord.z === 1 && (!cell || cell.type === 'ruin')) {
    return { x: base.x + 0.1 + offsetX * 0.5, y: 0.72, z: base.z + 2.35 + offsetZ * 0.35 };
  }

  let y = base.y + 0.24;
  if (cell && cell.status === 'completed') {
    if (cell.type === 'shack' || cell.type === 'container' || cell.type === 'collector') {
      if (!world.hasCellAbove(coord)) {
        y = base.y + FLOOR_HEIGHT - 0.04;
      }
    } else if (cell.type === 'ruin') {
      y = base.y + FLOOR_HEIGHT - 0.04;
    }
  } else if (!cell) {
    // Empty ladder top landing directly on deck plane
    y = base.y + 0.08;
  }

  return { x: base.x + offsetX, y, z: base.z + offsetZ };
}

export class SurvivorSystem {
  public readonly agents: SurvivorAgent[] = [];
  private nextId = 1;
  private scheduleTimer = 0;
  private arrivalTimer = 0;
  private panicNotifiedKeys = new Set<string>();

  constructor(world?: GridWorld) {
    if (world) {
      this.seedInitialSurvivors(world);
    }
  }

  public seedInitialSurvivors(world: GridWorld): void {
    this.agents.length = 0;
    const starterPlan: Array<{ role: SurvivorRole; coord: GridCoord; ox: number; oz: number }> = [
      { role: 'builder', coord: { x: 1, y: 2, z: 1 }, ox: -0.45, oz: 0.2 },
      { role: 'builder', coord: { x: 1, y: 2, z: 1 }, ox: 0.38, oz: -0.3 },
      { role: 'builder', coord: { x: 0, y: 3, z: 0 }, ox: 0.35, oz: 0.35 },
      { role: 'builder', coord: { x: 0, y: 3, z: 1 }, ox: -0.35, oz: 0.35 },
      { role: 'sailor', coord: { x: 1, y: 3, z: 0 }, ox: 0.42, oz: 0.42 },
      { role: 'sailor', coord: { x: 1, y: 1, z: 1 }, ox: 0.0, oz: 0.0 },
    ];

    for (const s of starterPlan) {
      this.spawnAgent(world, s.role, s.coord, s.ox, s.oz);
    }
  }

  private spawnAgent(
    world: GridWorld,
    role: SurvivorRole,
    coord: GridCoord,
    ox?: number,
    oz?: number
  ): SurvivorAgent {
    const id = this.nextId++;
    const slotOffsetX = ox ?? (((id * 37) % 10) / 10 - 0.5) * 0.85;
    const slotOffsetZ = oz ?? (((id * 53) % 10) / 10 - 0.5) * 0.85;
    const agent: SurvivorAgent = {
      id,
      role,
      state: 'idle',
      coord: { ...coord },
      worldPos: getStandingWorldPos(world, coord, slotOffsetX, slotOffsetZ),
      facingYaw: (id * 1.4) % (Math.PI * 2),
      path: [],
      pathIndex: 0,
      isClimbing: false,
      targetCellKey: null,
      stateTimer: 1.5 + ((id * 0.7) % 2.5),
      animPhase: id * 1.3,
      hammerCooldown: 0.25,
      vx: 0,
      vy: 0,
      vz: 0,
      fallTimer: 0,
      slotOffsetX,
      slotOffsetZ,
    };
    this.agents.push(agent);
    return agent;
  }

  public getPopCap(world: GridWorld): number {
    let cap = BASE_POP_CAP;
    for (const cell of world.getPlayerCells()) {
      if (cell.status !== 'completed') continue;
      const bonus = BUILDING_SPECS[cell.type].popCapBonus;
      if (bonus) cap += bonus;
    }
    return cap;
  }

  public getPopulationSnapshot(world: GridWorld): PopulationSnapshot {
    let idle = 0;
    let building = 0;
    let working = 0;
    let fleeing = 0;
    let total = 0;
    for (const a of this.agents) {
      if (a.state === 'falling') continue;
      total++;
      if (a.state === 'idle') idle++;
      else if (a.state === 'moving_to_build' || a.state === 'building') building++;
      else if (a.state === 'moving_to_work' || a.state === 'working') working++;
      else if (a.state === 'fleeing') fleeing++;
    }
    return { total, cap: this.getPopCap(world), idle, building, working, fleeing };
  }

  public getStaffedCellKeys(): Set<string> {
    const staffed = new Set<string>();
    for (const a of this.agents) {
      if (a.state === 'working' && a.targetCellKey) {
        staffed.add(a.targetCellKey);
      }
    }
    return staffed;
  }

  public releaseTarget(cellKey: string): void {
    for (const a of this.agents) {
      if (a.targetCellKey === cellKey && a.state !== 'falling') {
        a.targetCellKey = null;
        a.state = 'idle';
        a.path = [];
        a.pathIndex = 0;
        a.isClimbing = false;
        a.stateTimer = 0.4;
      }
    }
  }

  public handleCollapse(collapsedKeys: string[], callbacks?: Partial<SurvivorCallbacks>): number {
    const keySet = new Set(collapsedKeys);
    let fellCount = 0;
    for (const a of this.agents) {
      if (a.state === 'falling') continue;
      const curKey = coordKey(a.coord);
      if (keySet.has(curKey)) {
        a.state = 'falling';
        a.targetCellKey = null;
        a.path = [];
        a.isClimbing = false;
        a.vx = (Math.random() - 0.5) * 2.2;
        a.vy = 1.6 + Math.random() * 1.4;
        a.vz = (Math.random() - 0.5) * 2.2;
        a.fallTimer = 0;
        fellCount++;
        callbacks?.onSurvivorFell?.(a.role);
      } else if (a.targetCellKey && keySet.has(a.targetCellKey)) {
        a.targetCellKey = null;
        a.state = 'idle';
        a.path = [];
        a.stateTimer = 0.3;
      }
    }
    return fellCount;
  }

  public update(
    dt: number,
    world: GridWorld,
    evalMap: Map<string, StructuralNodeResult>,
    reachableWalkable: Set<string>,
    callbacks: Partial<SurvivorCallbacks> = {}
  ): void {
    // 1. Population growth when completed housing expands cap
    const cap = this.getPopCap(world);
    const alive = this.agents.filter((a) => a.state !== 'falling').length;
    if (alive < cap) {
      this.arrivalTimer += dt;
      if (this.arrivalTimer >= ARRIVAL_INTERVAL) {
        this.arrivalTimer = 0;
        const role: SurvivorRole = alive % 3 === 2 ? 'engineer' : alive % 2 === 0 ? 'builder' : 'sailor';
        this.spawnAgent(world, role, RUIN_HUB_COORD);
        callbacks.onSurvivorArrived?.(role);
      }
    } else {
      this.arrivalTimer = 0;
    }

    // 2. Check overload panic evacuation
    this.checkOverloadPanic(world, evalMap, callbacks);

    // 3. Periodically assign builders to reachable construction sites & workers to production buildings
    this.scheduleTimer += dt;
    if (this.scheduleTimer >= SCHEDULE_INTERVAL) {
      this.scheduleTimer = 0;
      this.assignConstructionTasks(world, reachableWalkable);
      this.assignWorkTasks(world, reachableWalkable);
    }

    // 4. Tick individual survivor state machines & track build progress
    const buildProgressMap = new Map<string, number>(); // key -> worker count hammering
    for (const a of this.agents) {
      if (a.state === 'building' && a.targetCellKey) {
        buildProgressMap.set(a.targetCellKey, (buildProgressMap.get(a.targetCellKey) ?? 0) + 1);
      }
    }

    const completedKeys: string[] = [];

    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      a.animPhase += dt * (a.state === 'fleeing' ? 12 : a.state === 'building' ? 10 : a.isClimbing ? 8 : 6.5);

      if (a.state === 'falling') {
        a.fallTimer += dt;
        a.vy -= 13.5 * dt;
        a.worldPos.x += a.vx * dt;
        a.worldPos.y += a.vy * dt;
        a.worldPos.z += a.vz * dt;
        if (a.fallTimer > 2.2) {
          this.agents.splice(i, 1);
        }
        continue;
      }

      if (a.state === 'moving_to_build' || a.state === 'moving_to_work' || a.state === 'fleeing') {
        const speedMult = a.state === 'fleeing' ? FLEE_SPEED_MULT : 1.0;
        const done = this.stepAlongPath(a, world, dt, speedMult);
        if (done) {
          a.isClimbing = false;
          if (a.state === 'moving_to_build') {
            const site = a.targetCellKey ? world.getCellByKey(a.targetCellKey) : undefined;
            if (!site || site.status !== 'constructing') {
              a.state = 'idle';
              a.targetCellKey = null;
            } else {
              a.state = 'building';
              a.hammerCooldown = 0.1;
              this.faceToward(a, world, site.coord);
            }
          } else if (a.state === 'moving_to_work') {
            const ws = a.targetCellKey ? world.getCellByKey(a.targetCellKey) : undefined;
            if (!ws || ws.status !== 'completed' || ws.flooded) {
              a.state = 'idle';
              a.targetCellKey = null;
            } else {
              a.state = 'working';
              a.stateTimer = 0;
            }
          } else {
            a.state = 'idle';
            a.stateTimer = 1.6;
          }
        }
        continue;
      }

      if (a.state === 'building') {
        const site = a.targetCellKey ? world.getCellByKey(a.targetCellKey) : undefined;
        if (!site || site.status !== 'constructing' || !site.reachable) {
          a.state = 'idle';
          a.targetCellKey = null;
          a.stateTimer = 0.6;
          continue;
        }
        this.faceToward(a, world, site.coord);

        a.hammerCooldown -= dt;
        if (a.hammerCooldown <= 0) {
          a.hammerCooldown = 0.48;
          callbacks.onHammerHit?.(site.coord);
        }

        const spec = BUILDING_SPECS[site.type];
        const count = buildProgressMap.get(site.key) ?? 1;
        const perWorkerSpeed = count >= 2 ? 0.85 : 1.0;
        site.progress += (dt / Math.max(0.5, spec.buildTime)) * perWorkerSpeed;
        if (site.progress >= 1.0) {
          site.progress = 1.0;
          site.status = 'completed';
          if (!completedKeys.includes(site.key)) {
            completedKeys.push(site.key);
          }
        }
        continue;
      }

      if (a.state === 'working') {
        const ws = a.targetCellKey ? world.getCellByKey(a.targetCellKey) : undefined;
        if (!ws || ws.status !== 'completed' || ws.flooded || !ws.reachable) {
          a.state = 'idle';
          a.targetCellKey = null;
          a.stateTimer = 0.5;
        }
        continue;
      }

      // Idle: wander between reachable walkable cells or pause overlooking the sea
      if (a.path.length > 0 && a.pathIndex < a.path.length) {
        if (this.stepAlongPath(a, world, dt, 0.72)) {
          a.path = [];
          a.pathIndex = 0;
          a.isClimbing = false;
          a.stateTimer = 2.6 + Math.random() * 2.4;
        }
      } else {
        a.stateTimer -= dt;
        if (a.stateTimer <= 0) {
          const candidates = Array.from(reachableWalkable);
          if (candidates.length > 1) {
            const pickKey = candidates[Math.floor(Math.random() * candidates.length)];
            const [x, y, z] = pickKey.split(',').map(Number);
            const path = findPath(world, a.coord, { x, y, z });
            if (path && path.length > 1) {
              a.path = path;
              a.pathIndex = 1;
            } else {
              a.stateTimer = 2.0;
            }
          } else {
            a.stateTimer = 2.5;
          }
        }
      }
    }

    for (const key of completedKeys) {
      this.releaseTarget(key);
      callbacks.onConstructionComplete?.(key);
    }
  }

  private checkOverloadPanic(
    world: GridWorld,
    evalMap: Map<string, StructuralNodeResult>,
    callbacks: Partial<SurvivorCallbacks>
  ): void {
    const activeOverloads = new Set<string>();
    for (const [k, ev] of evalMap.entries()) {
      if (ev.level === 'overload') activeOverloads.add(k);
    }
    if (activeOverloads.size === 0) {
      this.panicNotifiedKeys.clear();
      return;
    }

    for (const a of this.agents) {
      if (a.state === 'falling' || a.state === 'fleeing') continue;
      const cell = world.getCell(a.coord);
      const standingOverloaded = cell && evalMap.get(cell.key)?.level === 'overload';
      const targetOverloaded = a.targetCellKey && activeOverloads.has(a.targetCellKey);

      if (standingOverloaded || (targetOverloaded && a.state !== 'building')) {
        const safePath = findNearestSafeNode(world, a.coord, evalMap);
        if (safePath && safePath.length > 1) {
          a.state = 'fleeing';
          a.targetCellKey = null;
          a.path = safePath;
          a.pathIndex = 1;
          if (!this.panicNotifiedKeys.has(coordKey(a.coord))) {
            this.panicNotifiedKeys.add(coordKey(a.coord));
            callbacks.onPanicStart?.();
          }
        }
      }
    }
  }

  private assignConstructionTasks(
    world: GridWorld,
    reachableWalkable: Set<string>
  ): void {
    const sites = world
      .getPlayerCells()
      .filter((c) => c.status === 'constructing' && c.reachable);
    if (sites.length === 0) return;

    // Count currently assigned builders per site
    const assigned = new Map<string, number>();
    for (const a of this.agents) {
      if ((a.state === 'moving_to_build' || a.state === 'building') && a.targetCellKey) {
        assigned.set(a.targetCellKey, (assigned.get(a.targetCellKey) ?? 0) + 1);
      }
    }

    for (const site of sites) {
      let current = assigned.get(site.key) ?? 0;
      if (current >= 2) continue;

      const approaches = getApproachNodesForSite(world, site.coord, site.type, reachableWalkable);
      if (approaches.length === 0) continue;

      while (current < 2) {
        const candidate = this.pickWorkerForConstruction(world, approaches);
        if (!candidate) break;

        // Pick shortest reachable approach path
        let bestPath: GridCoord[] | null = null;
        for (const ap of approaches) {
          const p = findPath(world, candidate.coord, ap);
          if (p && (!bestPath || p.length < bestPath.length)) {
            bestPath = p;
          }
        }
        if (!bestPath) break;

        candidate.targetCellKey = site.key;
        candidate.path = bestPath;
        candidate.pathIndex = bestPath.length > 1 ? 1 : 0;
        if (bestPath.length <= 1) {
          candidate.state = 'building';
          candidate.hammerCooldown = 0.12;
          this.faceToward(candidate, world, site.coord);
        } else {
          candidate.state = 'moving_to_build';
        }
        current++;
        assigned.set(site.key, current);
      }
    }
  }

  private pickWorkerForConstruction(
    world: GridWorld,
    approaches: GridCoord[]
  ): SurvivorAgent | undefined {
    const scoreRole = (r: SurvivorRole) => (r === 'builder' ? 0 : r === 'engineer' ? 1 : 2);
    const pool = this.agents.filter(
      (a) => a.state === 'idle' || a.state === 'working' || a.state === 'moving_to_work'
    );
    pool.sort((a, b) => {
      const aIdle = a.state === 'idle' ? 0 : 1;
      const bIdle = b.state === 'idle' ? 0 : 1;
      if (aIdle !== bIdle) return aIdle - bIdle;
      const rd = scoreRole(a.role) - scoreRole(b.role);
      if (rd !== 0) return rd;
      // Prefer closer survivor
      const da = Math.abs(a.coord.x - approaches[0].x) + Math.abs(a.coord.y - approaches[0].y);
      const db = Math.abs(b.coord.x - approaches[0].x) + Math.abs(b.coord.y - approaches[0].y);
      return da - db;
    });

    for (const cand of pool) {
      if (approaches.some((ap) => findPath(world, cand.coord, ap) !== null)) {
        return cand;
      }
    }
    return undefined;
  }

  private assignWorkTasks(world: GridWorld, reachableWalkable: Set<string>): void {
    const workshops = world.getPlayerCells().filter((c) => {
      const spec = BUILDING_SPECS[c.type];
      return (
        c.status === 'completed' &&
        c.reachable &&
        !c.flooded &&
        (spec.workerSlots ?? 0) > 0 &&
        reachableWalkable.has(c.key)
      );
    });

    const staffed = new Map<string, number>();
    for (const a of this.agents) {
      if ((a.state === 'moving_to_work' || a.state === 'working') && a.targetCellKey) {
        staffed.set(a.targetCellKey, (staffed.get(a.targetCellKey) ?? 0) + 1);
      }
    }

    for (const ws of workshops) {
      const slots = BUILDING_SPECS[ws.type].workerSlots ?? 1;
      if ((staffed.get(ws.key) ?? 0) >= slots) continue;

      const idle = this.agents.find(
        (a) => a.state === 'idle' && findPath(world, a.coord, ws.coord) !== null
      );
      if (!idle) break;

      const path = findPath(world, idle.coord, ws.coord)!;
      idle.targetCellKey = ws.key;
      idle.path = path;
      idle.pathIndex = path.length > 1 ? 1 : 0;
      idle.state = path.length <= 1 ? 'working' : 'moving_to_work';
      staffed.set(ws.key, (staffed.get(ws.key) ?? 0) + 1);
    }
  }

  private stepAlongPath(
    a: SurvivorAgent,
    world: GridWorld,
    dt: number,
    speedMult: number
  ): boolean {
    if (a.pathIndex >= a.path.length) return true;
    const nextCoord = a.path[a.pathIndex];
    const targetPos = getStandingWorldPos(world, nextCoord, a.slotOffsetX, a.slotOffsetZ);

    const dx = targetPos.x - a.worldPos.x;
    const dy = targetPos.y - a.worldPos.y;
    const dz = targetPos.z - a.worldPos.z;
    const dist = Math.hypot(dx, dy, dz);

    a.isClimbing = Math.abs(dy) > 0.35;
    const speed = (a.isClimbing ? CLIMB_SPEED : WALK_SPEED) * speedMult;
    const step = speed * dt;

    if (Math.hypot(dx, dz) > 0.04) {
      a.facingYaw = Math.atan2(dx, dz);
    }

    if (dist <= step + 0.02) {
      a.worldPos.x = targetPos.x;
      a.worldPos.y = targetPos.y;
      a.worldPos.z = targetPos.z;
      a.coord = { ...nextCoord };
      a.pathIndex++;
      return a.pathIndex >= a.path.length;
    }

    a.worldPos.x += (dx / dist) * step;
    a.worldPos.y += (dy / dist) * step;
    a.worldPos.z += (dz / dist) * step;
    return false;
  }

  private faceToward(a: SurvivorAgent, world: GridWorld, targetCoord: GridCoord): void {
    const tp = getStandingWorldPos(world, targetCoord);
    const dx = tp.x - a.worldPos.x;
    const dz = tp.z - a.worldPos.z;
    if (Math.hypot(dx, dz) > 0.02) {
      a.facingYaw = Math.atan2(dx, dz);
    }
  }
}
