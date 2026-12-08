import rules from '../config/bestiaryProgress.json';
import { BESTIARY, isMonsterId } from './bestiary';
import { deepFreeze, isRecord } from './configValidate';
import type { BattleResult } from '../types/combat';
import type { PlayerState } from '../types/player';

if(rules.version!==1||!Number.isSafeInteger(rules.pageSize)||rules.pageSize<1||rules.pageSize>48||
  !Number.isSafeInteger(rules.sweepBossChanceBp)||rules.sweepBossChanceBp<0||rules.sweepBossChanceBp>10000)
  throw new Error('[bestiaryProgress.json] invalid rules');
export const BESTIARY_PROGRESS_RULES=deepFreeze(rules);
export interface BestiarySightings { seenIds:string[]; newIds:string[] }
export function validBestiaryProgress(raw:unknown):boolean {
  return raw===undefined||(isRecord(raw)&&raw.version===1&&['seenIds/version','historyVersion/seenIds/version'].includes(Object.keys(raw).sort().join('/'))&&
    (raw.historyVersion===undefined?!Object.hasOwn(raw,'historyVersion'):raw.historyVersion===1)&&
    Array.isArray(raw.seenIds)&&raw.seenIds.length<=BESTIARY.monsters.length&&new Set(raw.seenIds).size===raw.seenIds.length&&raw.seenIds.every(isMonsterId));
}
export const getSeenBestiaryIds=(state:PlayerState):readonly string[]=>state.bestiary?.seenIds??[];
export function getBattleMonsterIds(report:BattleResult):string[] {
  return [...new Set((report.roster??[]).filter(u=>u.side==='enemy'&&isMonsterId(u.monsterId)).map(u=>u.monsterId!))].sort();
}
export function bestiarySightings(state:PlayerState,ids:readonly string[]):BestiarySightings {
  const seenIds=[...new Set(ids.filter(isMonsterId))].sort(),known=new Set(getSeenBestiaryIds(state));
  return {seenIds,newIds:seenIds.filter(id=>!known.has(id))};
}
/** 只由权威遭遇调用；不接受“查看图鉴”作为解锁条件，不发资源奖励。 */
export function recordBestiarySightings(state:PlayerState,ids:readonly string[]):PlayerState {
  const {newIds}=bestiarySightings(state,ids);
  return newIds.length?{...state,bestiary:{...state.bestiary,version:1,seenIds:[...getSeenBestiaryIds(state),...newIds].sort()}}:state;
}
export function recordBestiaryBattle(state:PlayerState,report:BattleResult):PlayerState {
  return recordBestiarySightings(state,getBattleMonsterIds(report));
}
