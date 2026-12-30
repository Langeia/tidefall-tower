import type { GridCoord } from '../types/game';

export const CELL_SIZE = 2.4;
export const FLOOR_HEIGHT = 2.0;
export const BASE_Y = 0.85;

export const GRID_MIN = -3;
export const GRID_MAX = 4;
export const MIN_FLOOR = 1;
export const MAX_FLOOR = 6;

export const DRAG_THRESHOLD_PX = 8;
export const OVERLOAD_COLLAPSE_SECONDS = 5.0;
export const F1_FLOOD_WATER_Y = 0.88;
export const TIDE_PERIOD_SECONDS = 48;
export const PRODUCTION_INTERVAL_SECONDS = 3.0;
export const TIDE_BASE_Y = 0.42;
export const TIDE_AMPLITUDE = 0.78;
export const INITIAL_TIDE_PHASE = 0.45;

export const PALETTE = {
  skyZenith: 0x09141d,
  skyHorizon: 0x18313e,
  fog: 0x0d1b24,
  oceanDeep: 0x0c212c,
  oceanMid: 0x143845,
  oceanCrest: 0x2b6270,
  foam: 0xd4eef2,
  concrete: 0x5c666a,
  concreteDark: 0x3b4448,
  concreteWet: 0x283338,
  rebar: 0x72402d,
  driftwood: 0x7c593c,
  driftwoodDark: 0x563d28,
  driftwoodLight: 0x99704c,
  iron: 0x4a5862,
  ironDark: 0x323d45,
  rustRed: 0x8f3b2e,
  rustRedDark: 0x67281e,
  seaGreen: 0x355c52,
  seaGreenDark: 0x244039,
  canvas: 0xb7a98a,
  canvasDark: 0x8b7e62,
  amber: 0xffae42,
  amberSoft: 0xffcb6b,
  cyanHolo: 0x38e8ff,
  emeraldSafe: 0x2ecc71,
  yellowWarn: 0xf1c40f,
  redOverload: 0xff4757,
  waterGauge: 0x5cd3e8,
} as const;

export function floorBaseY(floor: number): number {
  return BASE_Y + (floor - 1) * FLOOR_HEIGHT;
}

export function gridToWorld(coord: GridCoord): { x: number; y: number; z: number } {
  return {
    x: (coord.x - 0.5) * CELL_SIZE,
    y: floorBaseY(coord.y),
    z: (coord.z - 0.5) * CELL_SIZE,
  };
}

export function worldToGrid(wx: number, floor: number, wz: number): GridCoord {
  return {
    x: Math.round(wx / CELL_SIZE + 0.5),
    y: floor,
    z: Math.round(wz / CELL_SIZE + 0.5),
  };
}
