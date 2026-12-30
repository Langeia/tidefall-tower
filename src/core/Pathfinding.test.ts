import { describe, expect, it } from 'vitest';
import { coordKey, GridWorld } from './GridWorld';
import { evaluateReachability, findPath, RUIN_HUB_COORD } from './Pathfinding';

describe('Pathfinding', () => {
  it('marks starter F1-F3 cells reachable via core stair and starter ladder, but F4 shack without ladder unreachable', () => {
    const world = new GridWorld(true);
    world.setCell({ x: 0, y: 4, z: 1 }, 'shack', undefined, 0, {
      status: 'constructing',
      progress: 0,
    });

    const reachable = evaluateReachability(world);
    expect(reachable.has(coordKey(RUIN_HUB_COORD))).toBe(true);
    expect(world.getCell({ x: 1, y: 2, z: 1 })!.reachable).toBe(true);
    expect(world.getCell({ x: 0, y: 3, z: 0 })!.reachable).toBe(true);
    expect(world.getCell({ x: 1, y: 3, z: 0 })!.reachable).toBe(true);
    expect(world.getCell({ x: 0, y: 3, z: 1 })!.reachable).toBe(true);
    expect(world.getCell({ x: 0, y: 4, z: 1 })!.reachable).toBe(false);
  });

  it('requires a ladder to be completed before unlocking upper floor reachability', () => {
    const world = new GridWorld(true);
    world.setCell({ x: 0, y: 4, z: 1 }, 'shack', undefined, 0, {
      status: 'constructing',
      progress: 0,
    });
    const ladder = world.setCell({ x: 1, y: 3, z: 1 }, 'ladder', undefined, 0, {
      status: 'constructing',
      progress: 0.2,
    });

    evaluateReachability(world);
    expect(ladder.reachable).toBe(true);
    expect(world.getCell({ x: 0, y: 4, z: 1 })!.reachable).toBe(false);

    ladder.status = 'completed';
    ladder.progress = 1;
    evaluateReachability(world);
    expect(world.getCell({ x: 0, y: 4, z: 1 })!.reachable).toBe(true);

    const path = findPath(world, { x: 1, y: 2, z: 1 }, { x: 1, y: 4, z: 1 });
    expect(path).not.toBeNull();
    expect(path!.map(coordKey)).toEqual(['1,2,1', '1,3,1', '1,4,1']);
  });

  it('allows approaching a constructing platform without letting workers cross it before completion', () => {
    const world = new GridWorld(true);
    const p2 = world.setCell({ x: 2, y: 2, z: 1 }, 'platform', undefined, 0, {
      status: 'constructing',
      progress: 0.3,
    });
    const p3 = world.setCell({ x: 3, y: 2, z: 1 }, 'platform', undefined, 0, {
      status: 'constructing',
      progress: 0,
    });

    const reachable = evaluateReachability(world);
    expect(p2.reachable).toBe(true);
    expect(reachable.has(p2.key)).toBe(false);
    expect(p3.reachable).toBe(false);
  });
});
