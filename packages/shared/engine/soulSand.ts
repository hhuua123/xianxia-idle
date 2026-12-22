import { SAND_MAPS, SAND_REQUIRED, SAND_TYPES, SAND_VALUES, SAND_YIELD } from '../config/soulSand';
import type { PlayerState } from '../types/player';
import type { CombatStatId, StatBonuses } from '../types/combat';
import { getRealmGradeById } from './realmGrade';
import { deepFreeze } from './configValidate';

export const SAND_ITEMS = deepFreeze(SAND_TYPES.flatMap(({id}, type) =>
  SAND_VALUES.map((value, i) => ({ itemId: `soul_sand_${id}_${i+1}`, type, value, grade:i+1 }))));

export function mapSandItems(mapId:string, realmId:string) {
  const grade = getRealmGradeById(realmId)?.grade;
  return SAND_ITEMS.filter(item => item.grade === grade && SAND_MAPS[mapId]?.includes(SAND_TYPES[item.type].id));
}

export function rollSand(mapId:string, realmId:string, kind:string, random:(lane:number)=>number) {
  const pool = mapSandItems(mapId, realmId);
  if (!pool.length) return [];
  const { min, max, elite, boss } = SAND_YIELD;
  const quantity = (min + Math.floor(random(5101) * (max - min + 1))) * (kind==='boss' ? boss : kind==='elite' ? elite : 1);
  return [{ itemId:pool[Math.floor(random(5100)*pool.length)].itemId, quantity }];
}

export function validSoulMix(mix:unknown): mix is number[] {
  return Array.isArray(mix) && mix.length === SAND_TYPES.length &&
    Array.from(mix).every(n=>Number.isSafeInteger(n) && n>=0) &&
    mix.reduce((a,b)=>a+b,0) === SAND_REQUIRED;
}

export function soulBonuses(mix:readonly number[]) {
  const bonuses:StatBonuses = {};
  SAND_TYPES.forEach(({stats},i) => {
    if (!mix[i]) return;
    for (const [key, amount] of Object.entries(stats)) {
      const id = key as CombatStatId;
      bonuses[id] = (bonuses[id]??0) + amount * mix[i] / SAND_REQUIRED;
    }
  });
  return bonuses;
}

// 四个面额互为倍数，按高阶优先可恰好凑足。指定单系时不擅自混入其它砂。
export function autoSand(held:readonly number[], onlyType?:number) {
  const counts = SAND_ITEMS.map(()=>0);
  let left:number = SAND_REQUIRED;
  for (let grade=SAND_VALUES.length; grade>0; grade--) {
    SAND_ITEMS.forEach(({type,value,grade:g},i)=>{
      if (grade!==g || (onlyType!==undefined && type!==onlyType)) return;
      counts[i] = Math.min(held[i],Math.floor(left/value));
      left -= counts[i]*value;
    });
  }
  return counts;
}

export function sandPlan(p:PlayerState, selection?:number[]) {
  const held = SAND_ITEMS.map(({itemId})=>p.inventory.reduce((n,i)=>
    i.itemId===itemId && !i.locked ? n+i.quantity : n,0));
  const counts = selection ?? autoSand(held);
  const mix = SAND_TYPES.map(()=>0);
  const consumed = SAND_ITEMS.flatMap(({itemId,type,value},i)=>{
    const quantity = counts[i];
    mix[type] += quantity * value;
    return quantity ? [{itemId,quantity}] : [];
  });
  const total = mix.reduce((a,b)=>a+b,0);
  const valid = validSoulMix(mix) && counts.length===held.length &&
    counts.every((n,i)=>Number.isSafeInteger(n) && n>=0 && n<=held[i]);
  return { counts, held, consumed, mix, total, valid };
}
