import { deepFreeze } from '../engine/configValidate';

export type Workshop = 'alchemy' | 'forging';
export const vessels = deepFreeze({
  alchemy: ['red_copper_furnace', 'qingyang_furnace', 'ziyan_furnace', 'jiuzhuan_furnace'],
  forging: ['black_iron_ding', 'xuanhuo_cauldron', 'lihuo_ding', 'bahuang_ding'],
});
export const foundry = deepFreeze({
  heart: 'forge_earth_heart',
  dropFloor: 7,
  chanceBp: 3500,
  stages: [
    {
      floor: 9,
      realm: 'jindan',
      minutes: 30,
      hearts: 3,
      gift: 3,
      steps: 16,
      alchemy: {
        spiritStone: 8000,
        iron: 2000,
        herb: 5000,
        wood: 0,
        wood100: 50,
        wood1000: 0,
        main100: 100,
        main1000: 0,
      },
      forging: {
        spiritStone: 10000,
        iron: 6000,
        herb: 0,
        wood: 3000,
        wood100: 50,
        wood1000: 0,
        main100: 100,
        main1000: 0,
      },
    },
    {
      floor: 12,
      realm: 'yuanying',
      minutes: 60,
      hearts: 8,
      gift: 5,
      steps: 15,
      alchemy: {
        spiritStone: 25000,
        iron: 6000,
        herb: 15000,
        wood: 0,
        wood100: 150,
        wood1000: 15,
        main100: 300,
        main1000: 30,
      },
      forging: {
        spiritStone: 30000,
        iron: 18000,
        herb: 0,
        wood: 9000,
        wood100: 150,
        wood1000: 15,
        main100: 300,
        main1000: 30,
      },
    },
  ],
  // 金木水火土。相生为金水木火土金，相克为金木土水火金。
  elixir: [
    { order: [0, 2, 1, 3, 4], board: ['01020', '23242', '10131', '34303', '40414'] },
    { order: [1, 4, 2, 3, 0], board: ['01020', '23242', '10131', '34303', '40414'] },
  ],
  heat: { start: 30, swap: 5, match: 5, nourish: 15, clash: 10, max: 100 },
  forge: {
    initial: [30, 10, 75, 90],
    // 炉温、硬度、杂质、稳定
    actions: [
      { name: '鼓风', delta: [25, 0, 0, -5], hint: '升温 25，稳定 −5' },
      { name: '锤炼', delta: [-10, 10, -25, -10], hint: '温度 ≥50，降温 10、去杂 25、硬度 +10、稳定 −10' },
      {
        name: '淬火',
        delta: [-35, 25, 0, -15],
        hint: '温度 ≥45，降温 35、硬度 +25、稳定 −15；超过 80 时开裂',
      },
      { name: '回炉', delta: [15, -5, 0, 20], hint: '升温 15，硬度 −5，稳定 +20' },
      { name: '凝器', delta: [-15, 0, 0, 10], hint: '降温 15，稳定 +10' },
    ],
    hammer: 50,
    quench: 45,
    crack: 80,
    goals: [
      { heat: 45, hard: 55, dirt: 25, stable: 45 },
      { heat: 35, hard: 75, dirt: 0, stable: 55 },
    ],
  },
} as const);
export const vesselKind = (id: string): Workshop | undefined =>
  vessels.alchemy.includes(id) ? 'alchemy' : vessels.forging.includes(id) ? 'forging' : undefined;
export const vesselPlan = (kind: Workshop, stage: number) => 'plan_' + vessels[kind][stage + 2];
export const plans = (['alchemy', 'forging'] as const).flatMap((kind) =>
  foundry.stages.map((_, i) => vesselPlan(kind, i)),
);
