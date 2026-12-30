import type { BuildableType, BuildingSpec, BuildingType, ResourcePool } from '../types/game';

export const BASE_POP_CAP = 4;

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
    buildTime: 0,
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
    buildTime: 2.8,
    accentColor: '#c48f5a',
    heightRatio: 0.16,
  },
  ladder: {
    type: 'ladder',
    label: '梯子',
    shortLabel: '梯子',
    tip: '连通上下楼层（可建在空位或平台上）',
    cost: { wood: 3 },
    weight: 4,
    maxLoad: 35,
    canSupportAbove: true,
    isLadder: true,
    buildTime: 2.2,
    accentColor: '#f2c14e',
    heightRatio: 1.0,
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
    buildTime: 2.0,
    accentColor: '#56c2a8',
    heightRatio: 1.0,
  },
  shack: {
    type: 'shack',
    label: '铁皮棚屋',
    shortLabel: '棚屋',
    tip: '人口+2，入驻产食物+2/木材+1',
    cost: { wood: 10, scrap: 6 },
    weight: 18,
    maxLoad: 36,
    canSupportAbove: true,
    buildTime: 4.5,
    popCapBonus: 2,
    workerSlots: 1,
    production: { food: 2, wood: 1 },
    accentColor: '#ffae42',
    heightRatio: 0.98,
  },
  container: {
    type: 'container',
    label: '集装箱屋',
    shortLabel: '集装箱',
    tip: '人口+3，入驻产废铁+2/食物+1',
    cost: { scrap: 14, wood: 4 },
    weight: 28,
    maxLoad: 80,
    canSupportAbove: true,
    buildTime: 5.0,
    popCapBonus: 3,
    workerSlots: 1,
    production: { scrap: 2, food: 1 },
    accentColor: '#c85a48',
    heightRatio: 1.0,
  },
  collector: {
    type: 'collector',
    label: '集雨器',
    shortLabel: '集雨器',
    tip: '入驻产淡水+3(暴雨+1)，顶部不可叠建',
    cost: { wood: 8, scrap: 4 },
    weight: 12,
    maxLoad: 0,
    canSupportAbove: false,
    buildTime: 4.0,
    workerSlots: 1,
    production: { water: 3 },
    accentColor: '#5cd3e8',
    heightRatio: 0.92,
  },
};

export const BUILD_ORDER: BuildableType[] = [
  'platform',
  'ladder',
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

export function getCancelRefundCost(type: BuildingType): Partial<ResourcePool> {
  const cost = BUILDING_SPECS[type].cost;
  return {
    wood: cost.wood ? Math.ceil(cost.wood * 0.8) : 0,
    scrap: cost.scrap ? Math.ceil(cost.scrap * 0.8) : 0,
    food: cost.food ? Math.ceil(cost.food * 0.8) : 0,
    water: cost.water ? Math.ceil(cost.water * 0.8) : 0,
  };
}
