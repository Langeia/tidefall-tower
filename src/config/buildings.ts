import type { BuildableType, BuildingSpec, BuildingType, ResourcePool } from '../types/game';

export const BUILDING_SPECS: Record<BuildingType, BuildingSpec> = {
  ruin: {
    type: 'ruin',
    label: '废墟核心',
    shortLabel: '废墟',
    tip: '永久混凝土锚点，承重无限',
    cost: {},
    weight: 0,
    maxLoad: Infinity,
    canSupportAbove: true,
    accentColor: '#7a878c',
    heightRatio: 1.0,
  },
  platform: {
    type: 'platform',
    label: '木质平台',
    shortLabel: '平台',
    tip: '扩展落脚面，悬挑1格警戒/2格过载',
    cost: { wood: 6 },
    weight: 10,
    maxLoad: 55,
    canSupportAbove: true,
    accentColor: '#c48f5a',
    heightRatio: 0.16,
  },
  strut: {
    type: 'strut',
    label: '斜撑',
    shortLabel: '斜撑',
    tip: '贴合侧墙，支撑上方悬挑解除过载',
    cost: { wood: 4, scrap: 2 },
    weight: 6,
    maxLoad: 65,
    canSupportAbove: true,
    isStrut: true,
    accentColor: '#56c2a8',
    heightRatio: 1.0,
  },
  shack: {
    type: 'shack',
    label: '铁皮棚屋',
    shortLabel: '棚屋',
    tip: '产出食物+2/木材+1，可继续往上叠建',
    cost: { wood: 10, scrap: 6 },
    weight: 18,
    maxLoad: 36,
    canSupportAbove: true,
    production: { food: 2, wood: 1 },
    accentColor: '#ffae42',
    heightRatio: 0.98,
  },
  container: {
    type: 'container',
    label: '集装箱屋',
    shortLabel: '集装箱',
    tip: '重型舱体(废铁+2/食物+1)，承重极高',
    cost: { scrap: 14, wood: 4 },
    weight: 28,
    maxLoad: 80,
    canSupportAbove: true,
    production: { scrap: 2, food: 1 },
    accentColor: '#c85a48',
    heightRatio: 1.0,
  },
  collector: {
    type: 'collector',
    label: '集雨器',
    shortLabel: '集雨器',
    tip: '产出淡水+3(暴雨+1)，顶部不可叠建',
    cost: { wood: 8, scrap: 4 },
    weight: 12,
    maxLoad: 0,
    canSupportAbove: false,
    production: { water: 3 },
    accentColor: '#5cd3e8',
    heightRatio: 0.92,
  },
};

export const BUILD_ORDER: BuildableType[] = [
  'platform',
  'strut',
  'shack',
  'container',
  'collector',
];

export const INITIAL_RESOURCES: ResourcePool = {
  wood: 60,
  scrap: 45,
  food: 30,
  water: 25,
};

export function canAfford(resources: ResourcePool, cost: Partial<ResourcePool>): boolean {
  return (
    resources.wood >= (cost.wood ?? 0) &&
    resources.scrap >= (cost.scrap ?? 0) &&
    resources.food >= (cost.food ?? 0) &&
    resources.water >= (cost.water ?? 0)
  );
}

export function spendResources(resources: ResourcePool, cost: Partial<ResourcePool>): void {
  resources.wood -= cost.wood ?? 0;
  resources.scrap -= cost.scrap ?? 0;
  resources.food -= cost.food ?? 0;
  resources.water -= cost.water ?? 0;
}

export function getRefundCost(type: BuildingType): Partial<ResourcePool> {
  const cost = BUILDING_SPECS[type].cost;
  return {
    wood: cost.wood ? Math.ceil(cost.wood * 0.5) : 0,
    scrap: cost.scrap ? Math.ceil(cost.scrap * 0.5) : 0,
    food: cost.food ? Math.ceil(cost.food * 0.5) : 0,
    water: cost.water ? Math.ceil(cost.water * 0.5) : 0,
  };
}
