import { BUILDING_SPECS, INITIAL_RESOURCES } from '../config/buildings';
import {
  F1_FLOOD_WATER_Y,
  INITIAL_TIDE_PHASE,
  PRODUCTION_INTERVAL_SECONDS,
  TIDE_AMPLITUDE,
  TIDE_BASE_Y,
  TIDE_PERIOD_SECONDS,
} from '../config/constants';
import type { ResourcePool, TideState, WeatherKind, YieldPopupEvent } from '../types/game';
import type { GridWorld } from './GridWorld';

const WEATHER_CYCLE: WeatherKind[] = ['storm', 'rain', 'mist'];

export class EconomyAndTide {
  public resources: ResourcePool = { ...INITIAL_RESOURCES };
  public tidePhase = INITIAL_TIDE_PHASE;
  public day = 1;
  private productionTimer = 0;
  private prevWaterY = TIDE_BASE_Y + TIDE_AMPLITUDE * Math.sin(INITIAL_TIDE_PHASE - Math.PI / 2);
  private nextPopupId = 1;

  public update(
    dt: number,
    world: GridWorld,
    staffedKeys?: Set<string>
  ): { tide: TideState; produced: boolean; yields: YieldPopupEvent[] } {
    const prevCycle = Math.floor(this.tidePhase / (Math.PI * 2));
    this.tidePhase += (dt / TIDE_PERIOD_SECONDS) * Math.PI * 2;
    const newCycle = Math.floor(this.tidePhase / (Math.PI * 2));
    if (newCycle > prevCycle) {
      this.day += newCycle - prevCycle;
    }

    const tide = this.syncFloodState(world);

    this.productionTimer += dt;
    let produced = false;
    let yields: YieldPopupEvent[] = [];
    if (this.productionTimer >= PRODUCTION_INTERVAL_SECONDS) {
      this.productionTimer -= PRODUCTION_INTERVAL_SECONDS;
      yields = this.collectProduction(world, tide.weather, staffedKeys);
      produced = true;
    }

    return { tide, produced, yields };
  }

  public syncFloodState(world: GridWorld): TideState {
    const waterY = TIDE_BASE_Y + TIDE_AMPLITUDE * Math.sin(this.tidePhase - Math.PI / 2);
    const minY = TIDE_BASE_Y - TIDE_AMPLITUDE;
    const maxY = TIDE_BASE_Y + TIDE_AMPLITUDE;
    const normalized = Math.max(0, Math.min(1, (waterY - minY) / (maxY - minY)));
    const trend: 'rising' | 'falling' =
      Math.cos(this.tidePhase - Math.PI / 2) >= 0 ? 'rising' : 'falling';
    this.prevWaterY = waterY;

    const isFloodingF1 = waterY >= F1_FLOOD_WATER_Y;
    let floodedCount = 0;

    for (const cell of world.getPlayerCells()) {
      if (cell.coord.y === 1 && isFloodingF1) {
        cell.flooded = true;
        floodedCount++;
      } else {
        cell.flooded = false;
      }
    }

    const weather = WEATHER_CYCLE[(this.day - 1) % WEATHER_CYCLE.length];

    return {
      waterY,
      normalized,
      trend,
      isFloodingF1,
      floodedCount,
      day: this.day,
      weather,
    };
  }

  public setTideNormalized(t: number, world: GridWorld): TideState {
    const clamped = Math.max(0, Math.min(1, t));
    const phase = Math.asin(clamped * 2 - 1) + Math.PI / 2;
    this.tidePhase = phase;
    return this.syncFloodState(world);
  }

  public getWaterY(): number {
    return this.prevWaterY;
  }

  private collectProduction(
    world: GridWorld,
    weather: WeatherKind,
    staffedKeys?: Set<string>
  ): YieldPopupEvent[] {
    // Base salvage from the core concrete ruin
    this.resources.wood += 1;
    this.resources.scrap += 1;

    const yields: YieldPopupEvent[] = [];

    for (const cell of world.getPlayerCells()) {
      if (cell.status !== 'completed' || cell.flooded || !cell.reachable) continue;
      if (staffedKeys && !staffedKeys.has(cell.key)) continue;

      const spec = BUILDING_SPECS[cell.type];
      if (!spec.production) continue;

      const parts: string[] = [];
      if (spec.production.wood) {
        this.resources.wood += spec.production.wood;
        parts.push(`+${spec.production.wood}木`);
      }
      if (spec.production.scrap) {
        this.resources.scrap += spec.production.scrap;
        parts.push(`+${spec.production.scrap}铁`);
      }
      if (spec.production.food) {
        this.resources.food += spec.production.food;
        parts.push(`+${spec.production.food}食`);
      }
      if (spec.production.water) {
        const extra = cell.type === 'collector' && weather === 'storm' ? 1 : 0;
        const amt = spec.production.water + extra;
        this.resources.water += amt;
        parts.push(`+${amt}水`);
      }

      if (parts.length > 0) {
        yields.push({
          id: this.nextPopupId++,
          coord: { ...cell.coord },
          text: parts.join(' '),
          color: spec.accentColor,
        });
      }
    }

    return yields;
  }
}
