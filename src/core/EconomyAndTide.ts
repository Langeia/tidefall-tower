import { BUILDING_SPECS, INITIAL_RESOURCES } from '../config/buildings';
import {
  F1_FLOOD_WATER_Y,
  INITIAL_TIDE_PHASE,
  PRODUCTION_INTERVAL_SECONDS,
  TIDE_AMPLITUDE,
  TIDE_BASE_Y,
  TIDE_PERIOD_SECONDS,
} from '../config/constants';
import type { ResourcePool, TideState, WeatherKind } from '../types/game';
import type { GridWorld } from './GridWorld';

const WEATHER_CYCLE: WeatherKind[] = ['storm', 'rain', 'mist'];

export class EconomyAndTide {
  public resources: ResourcePool = { ...INITIAL_RESOURCES };
  public tidePhase = INITIAL_TIDE_PHASE;
  public day = 1;
  private productionTimer = 0;
  private prevWaterY = TIDE_BASE_Y + TIDE_AMPLITUDE * Math.sin(INITIAL_TIDE_PHASE - Math.PI / 2);

  public update(dt: number, world: GridWorld): { tide: TideState; produced: boolean } {
    const prevCycle = Math.floor(this.tidePhase / (Math.PI * 2));
    this.tidePhase += (dt / TIDE_PERIOD_SECONDS) * Math.PI * 2;
    const newCycle = Math.floor(this.tidePhase / (Math.PI * 2));
    if (newCycle > prevCycle) {
      this.day += newCycle - prevCycle;
    }

    const tide = this.syncFloodState(world);

    this.productionTimer += dt;
    let produced = false;
    if (this.productionTimer >= PRODUCTION_INTERVAL_SECONDS) {
      this.productionTimer -= PRODUCTION_INTERVAL_SECONDS;
      this.collectProduction(world, tide.weather);
      produced = true;
    }

    return { tide, produced };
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
    // sin(phase - PI/2) = 2*clamped - 1  =>  phase = asin(2*clamped - 1) + PI/2
    const phase = Math.asin(clamped * 2 - 1) + Math.PI / 2;
    this.tidePhase = phase;
    return this.syncFloodState(world);
  }

  public getWaterY(): number {
    return this.prevWaterY;
  }

  private collectProduction(world: GridWorld, weather: WeatherKind): void {
    // Base salvage from the core concrete ruin
    this.resources.wood += 1;
    this.resources.scrap += 1;

    for (const cell of world.getPlayerCells()) {
      if (cell.flooded) continue;
      const spec = BUILDING_SPECS[cell.type];
      if (!spec.production) continue;
      this.resources.wood += spec.production.wood ?? 0;
      this.resources.scrap += spec.production.scrap ?? 0;
      this.resources.food += spec.production.food ?? 0;
      this.resources.water += spec.production.water ?? 0;
      if (cell.type === 'collector' && weather === 'storm') {
        this.resources.water += 1;
      }
    }
  }
}
