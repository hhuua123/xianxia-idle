import file from '../config/bestiaryHistory.json';
import { isMonsterId } from './bestiary';
import { recordBestiarySightings } from './bestiaryProgress';
import { deepFreeze, isRecord } from './configValidate';
import { SECRET_REALM_IDS } from '../types/map';
import { MAP_CONFIG } from './mapConfig';
import type { PlayerState } from '../types/player';

if(file.version!==1||!Number.isSafeInteger(file.milestone)||file.milestone<=0||
  file.realms.map(r=>r.realmId).join('/')!==SECRET_REALM_IDS.join('/')||
  file.realms.some(r=>r.enemies.length!==2||new Set(r.enemies).size!==2||!r.enemies.every(isMonsterId)||!isMonsterId(r.boss)))
  throw new Error('[bestiaryHistory.json] invalid legacy mapping');
export const BESTIARY_HISTORY=deepFreeze(file);

/** 只消费服务端保存的结算回执；不接受客户端自由上报的解锁清单。 */
export function getHistoricalBestiaryIds(result:unknown):string[] {
  if(!isRecord(result))return [];
  const reports:unknown[]=[result.report];
  if(Array.isArray(result.battles))for(const battle of result.battles)if(isRecord(battle))reports.push(battle.report);
  const ids:string[]=[];
  if(isRecord(result.bestiarySightings)&&Array.isArray(result.bestiarySightings.seenIds))ids.push(...result.bestiarySightings.seenIds.filter(isMonsterId));
  for(const report of reports){
    if(!isRecord(report)||!Array.isArray(report.roster))continue;
    for(const unit of report.roster)if(isRecord(unit)&&unit.side==='enemy'&&isMonsterId(unit.monsterId))ids.push(unit.monsterId);
  }
  return [...new Set(ids)].sort();
}

/** 一次性历史补偿。进度只映射冻结的旧物种，不据新扩展池推测实际交战史。 */
export function backfillBestiaryHistory(state:PlayerState):PlayerState {
  if(state.bestiary?.historyVersion===1)return state;
  const ids:string[]=[];
  const milestone=state.mapProgress.expeditionRulesVersion===2?MAP_CONFIG.milestones[0]:BESTIARY_HISTORY.milestone;
  for(const row of BESTIARY_HISTORY.realms){
    const p=state.mapProgress.realms[row.realmId as typeof SECRET_REALM_IDS[number]];
    if(p.bossDefeated||p.exploration>=milestone||p.claimedMilestones.some(n=>n>=milestone))ids.push(...row.enemies);
    if(p.bossDefeated)ids.push(row.boss);
  }
  const next=recordBestiarySightings(state,ids);
  return {...next,bestiary:{version:1,seenIds:[...(next.bestiary?.seenIds??[])],historyVersion:1}};
}
