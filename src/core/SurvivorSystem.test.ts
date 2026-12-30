import { describe, expect, it } from 'vitest';
import { GridWorld } from './GridWorld';
import { evaluateReachability } from './Pathfinding';
import { StructuralEngine } from './StructuralEngine';
import { SurvivorSystem } from './SurvivorSystem';

describe('SurvivorSystem', () => {
  const engine = new StructuralEngine();

  it('spawns 6 starter survivors and computes housing pop cap from shack + container', () => {
    const world = new GridWorld(true);
    const sys = new SurvivorSystem(world);
    const pop = sys.getPopulationSnapshot(world);
    expect(pop.total).toBe(6);
    // Base 4 + starter shack (2) + starter container (3) = 9
    expect(pop.cap).toBe(9);
  });

  it('does not dispatch builders to an unreachable F4 shack, then dispatches and finishes after ladder completes', () => {
    const world = new GridWorld(true);
    const sys = new SurvivorSystem(world);
    const shack = world.setCell({ x: 0, y: 4, z: 1 }, 'shack', undefined, 0, {
      status: 'constructing',
      progress: 0,
    });

    let reachable = evaluateReachability(world);
    let evalMap = engine.evaluate(world);
    sys.update(0.3, world, evalMap, reachable);
    expect(sys.agents.some((a) => a.targetCellKey === shack.key)).toBe(false);

    // Complete ladder at (1,3,1)
    world.setCell({ x: 1, y: 3, z: 1 }, 'ladder', undefined, 0, {
      status: 'completed',
      progress: 1,
    });
    reachable = evaluateReachability(world);
    evalMap = engine.evaluate(world);
    expect(shack.reachable).toBe(true);

    let completed = false;
    for (let i = 0; i < 120; i++) {
      sys.update(0.1, world, evalMap, reachable, {
        onConstructionComplete: (k) => {
          if (k === shack.key) completed = true;
        },
      });
      if (completed) break;
    }

    expect(completed).toBe(true);
    expect(shack.status).toBe('completed');
    expect(shack.progress).toBe(1);
  });

  it('triggers falling state when a survivor stands on a collapsed cell', () => {
    const world = new GridWorld(true);
    const sys = new SurvivorSystem(world);
    const victim = sys.agents[0];
    victim.coord = { x: 2, y: 2, z: 0 };

    let fell = 0;
    const count = sys.handleCollapse(['2,2,0'], {
      onSurvivorFell: () => fell++,
    });
    expect(count).toBe(1);
    expect(fell).toBe(1);
    expect(victim.state).toBe('falling');
  });
});
