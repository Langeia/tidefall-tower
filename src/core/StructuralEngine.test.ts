import { describe, expect, it } from 'vitest';
import { coordKey, GridWorld } from './GridWorld';
import { StructuralEngine } from './StructuralEngine';

describe('StructuralEngine', () => {
  const engine = new StructuralEngine();

  it('treats central ruin core as 0% stress permanent anchors', () => {
    const world = new GridWorld(true);
    const result = engine.evaluate(world);

    const core = result.get(coordKey({ x: 0, y: 1, z: 0 }))!;
    expect(core.connected).toBe(true);
    expect(core.stressRatio).toBe(0);
    expect(core.level).toBe('safe');
  });

  it('keeps starter buildings directly atop the ruin core safe', () => {
    const world = new GridWorld(true);
    const result = engine.evaluate(world);

    for (const coord of [
      { x: 1, y: 2, z: 1 },
      { x: 0, y: 3, z: 0 },
      { x: 1, y: 3, z: 0 },
      { x: 0, y: 3, z: 1 },
    ]) {
      const node = result.get(coordKey(coord))!;
      expect(node.connected).toBe(true);
      expect(node.cantileverDist).toBe(0);
      expect(node.level).toBe('safe');
    }
  });

  it('marks a 1-cell horizontal cantilever platform as warning (75%+)', () => {
    const world = new GridWorld(true);
    const sim = engine.simulatePlacement(world, { x: 2, y: 2, z: 0 }, 'platform');
    expect(sim.canPlace).toBe(true);
    expect(sim.previewTone).toBe('cyan');

    world.setCell({ x: 2, y: 2, z: 0 }, 'platform');
    const node = engine.evaluate(world).get(coordKey({ x: 2, y: 2, z: 0 }))!;
    expect(node.cantileverDist).toBe(1);
    expect(node.stressRatio).toBeGreaterThanOrEqual(0.75);
    expect(node.stressRatio).toBeLessThanOrEqual(1.0);
    expect(node.level).toBe('warning');
  });

  it('marks a 2-cell horizontal cantilever platform as overload (> 100%)', () => {
    const world = new GridWorld(true);
    world.setCell({ x: 2, y: 2, z: 0 }, 'platform');

    const sim = engine.simulatePlacement(world, { x: 3, y: 2, z: 0 }, 'platform');
    expect(sim.canPlace).toBe(true);
    expect(sim.previewTone).toBe('red');
    expect(sim.willOverload).toBe(true);

    world.setCell({ x: 3, y: 2, z: 0 }, 'platform');
    const node = engine.evaluate(world).get(coordKey({ x: 3, y: 2, z: 0 }))!;
    expect(node.cantileverDist).toBe(2);
    expect(node.stressRatio).toBeGreaterThan(1.0);
    expect(node.level).toBe('overload');
  });

  it('overloads an unbraced 1-cell platform when a heavy container is stacked above it', () => {
    const world = new GridWorld(true);
    world.setCell({ x: 2, y: 2, z: 0 }, 'platform');
    world.setCell({ x: 2, y: 3, z: 0 }, 'container');

    const plat = engine.evaluate(world).get(coordKey({ x: 2, y: 2, z: 0 }))!;
    expect(plat.stressRatio).toBeGreaterThan(1.0);
    expect(plat.level).toBe('overload');
  });

  it('relieves cantilever overload when a support strut is placed underneath', () => {
    const world = new GridWorld(true);
    world.setCell({ x: 2, y: 2, z: 0 }, 'platform');
    world.setCell({ x: 3, y: 2, z: 0 }, 'platform');

    const strutSim = engine.simulatePlacement(world, { x: 2, y: 1, z: 0 }, 'strut');
    expect(strutSim.canPlace).toBe(true);
    expect(strutSim.previewTone).toBe('emerald');
    expect(strutSim.relievesOverload).toBe(true);
    expect(strutSim.strutAnchorDir).toBe('nx');

    world.setCell({ x: 2, y: 1, z: 0 }, 'strut', strutSim.strutAnchorDir);
    const evalMap = engine.evaluate(world);

    const p2 = evalMap.get(coordKey({ x: 2, y: 2, z: 0 }))!;
    const p3 = evalMap.get(coordKey({ x: 3, y: 2, z: 0 }))!;
    expect(p2.cantileverDist).toBe(0);
    expect(p2.level).toBe('safe');
    expect(p2.strutBraced).toBe(true);
    expect(p3.cantileverDist).toBe(1);
    expect(p3.level).toBe('warning');
    expect(p3.stressRatio).toBeLessThanOrEqual(1.0);
  });

  it('cascades collapse to unsupported upper buildings when a support column is demolished', () => {
    const world = new GridWorld(true);
    world.setCell({ x: 2, y: 2, z: 0 }, 'platform');
    world.setCell({ x: 2, y: 3, z: 0 }, 'shack');
    world.setCell({ x: 3, y: 2, z: 0 }, 'platform');

    const cascade = engine.collectCollapseCascade(world, [coordKey({ x: 2, y: 2, z: 0 })]);
    expect(cascade).toContain(coordKey({ x: 2, y: 2, z: 0 }));
    expect(cascade).toContain(coordKey({ x: 2, y: 3, z: 0 }));
    expect(cascade).toContain(coordKey({ x: 3, y: 2, z: 0 }));
  });
});
