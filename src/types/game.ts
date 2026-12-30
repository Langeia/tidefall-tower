export interface GridCoord {
  x: number;
  y: number;
  z: number;
}

export type BuildingType =
  | 'ruin'
  | 'platform'
  | 'ladder'
  | 'strut'
  | 'shack'
  | 'container'
  | 'collector';

export type BuildableType = Exclude<BuildingType, 'ruin'>;

export type ToolType = BuildableType | 'demolish';

export type StressLevel = 'safe' | 'warning' | 'overload';

export type CardinalDir = 'px' | 'nx' | 'pz' | 'nz';

export type ConstructionStatus = 'constructing' | 'completed';

export type SurvivorRole = 'builder' | 'sailor' | 'engineer';

export type SurvivorState =
  | 'idle'
  | 'moving_to_build'
  | 'building'
  | 'moving_to_work'
  | 'working'
  | 'fleeing'
  | 'falling';

export interface ResourcePool {
  wood: number;
  scrap: number;
  food: number;
  water: number;
}

export type ResourceKey = keyof ResourcePool;

export interface BuildingSpec {
  type: BuildingType;
  label: string;
  shortLabel: string;
  tip: string;
  cost: Partial<ResourcePool>;
  weight: number;
  maxLoad: number;
  canSupportAbove: boolean;
  isStrut?: boolean;
  isLadder?: boolean;
  buildTime: number;
  popCapBonus?: number;
  workerSlots?: number;
  production?: Partial<ResourcePool>;
  accentColor: string;
  heightRatio: number;
}

export interface GridCell {
  key: string;
  coord: GridCoord;
  type: BuildingType;
  variant: number;
  strutAnchorDir?: CardinalDir;
  overloadTimer: number;
  flooded: boolean;
  placedAt: number;
  status: ConstructionStatus;
  progress: number;
  hasLadder?: boolean;
  reachable: boolean;
  completedAt?: number;
}

export interface StructuralNodeResult {
  key: string;
  connected: boolean;
  cantileverDist: number;
  loadAbove: number;
  stressRatio: number;
  level: StressLevel;
  immediateCollapse: boolean;
  strutBraced: boolean;
}

export type PreviewTone = 'cyan' | 'emerald' | 'red';

export interface PlacementEvaluation {
  valid: boolean;
  canPlace: boolean;
  reason: string;
  previewTone: PreviewTone;
  willOverload: boolean;
  relievesOverload: boolean;
  projectedStressRatio: number;
  strutAnchorDir?: CardinalDir;
  affordable?: boolean;
  ladderUpgradeKey?: string;
}

export type WeatherKind = 'storm' | 'rain' | 'mist';

export interface TideState {
  waterY: number;
  normalized: number;
  trend: 'rising' | 'falling';
  isFloodingF1: boolean;
  floodedCount: number;
  day: number;
  weather: WeatherKind;
}

export interface PendingPreview {
  coord: GridCoord;
  tool: ToolType;
  evaluation?: PlacementEvaluation;
  demolishKey?: string;
  cancelSiteKey?: string;
  ladderUpgradeKey?: string;
}

export interface ScreenProjection {
  x: number;
  y: number;
  visible: boolean;
}

export interface PopulationSnapshot {
  total: number;
  cap: number;
  idle: number;
  building: number;
  working: number;
  fleeing: number;
}

export interface YieldPopupEvent {
  id: number;
  coord: GridCoord;
  text: string;
  color: string;
}
