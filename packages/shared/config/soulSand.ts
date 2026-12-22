import type { StatBonuses } from '../types/combat';

// 顺序也是存档里器灵值的顺序。每系按一至四阶排列。
export const SAND_TYPES = [
  { id: 'mo', name: '魔', focus: '攻击、暴击', stats: { attack: 400, crit: 0.6 } },
  { id: 'yao', name: '妖', focus: '速度、闪避', stats: { speed: 1, evade: 0.65 } },
  { id: 'gui', name: '鬼', focus: '神识、回神', stats: { spirit: 12, qiRecovery: 0.8 } },
  { id: 'shou', name: '兽', focus: '气血、物抗、仙抗', stats: { health: 3000, physicalResist: 1.4, magicResist: 1.4 } },
] as const satisfies readonly {id:string;name:string;focus:string;stats:StatBonuses}[];
export const SAND_VALUES = [1, 2, 4, 8] as const;
export const SAND_REQUIRED = 240;
export const SAND_YIELD = { min: 4, max: 8, elite: 2, boss: 3 } as const;
type SandId = typeof SAND_TYPES[number]['id'];
export const SAND_MAPS: Readonly<Record<string, readonly [SandId, SandId]>> = {
  qingshilin: ['shou','yao'], baiyushan: ['yao','gui'], cuiweihantan: ['gui','mo'],
  zixiaodi: ['shou','mo'], youhuangjianzhong: ['gui','yao'], chiyandangu: ['mo','yao'],
  moyingu: ['mo','gui'], chenxingguze: ['shou','yao'], xuanmingshuangya: ['gui','shou'],
  tianqueyixu: ['yao','shou'], jieyuan: ['mo','gui'],
};
