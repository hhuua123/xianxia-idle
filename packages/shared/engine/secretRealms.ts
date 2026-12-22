import {SHA_FIRST_CLEAR_BONUS, ADVANCED_DROPS, ADVANCED_ENHANCE_MATERIALS, type AdvancedEnhanceMaterial} from '../config/enhancement';
import raw from '../config/secretRealms.json';
import type { PlayerState, RealmId } from '../types/player';
import type { BattleSeed, BattleResult } from '../types/combat';
import type { MapReward } from '../types/map';
import { deepFreeze } from './configValidate';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction, type GameActionResult } from './action';
import { grantMapReward } from './mapRewards';
import { getRealmBaseAttributes } from './attributeConfig';
import { createPlayerTeam } from './stats';
import { createEnemyUnit } from './battleFormations';
import { runTeamBattle } from './combatEngine';
import { realmMeets } from './sect';
import { unitsToMicros } from './precision';
import { eyeValue } from './spiritEyeRules';
import { keyedUniform, keyedHash32, isValidRngKeyPart } from './prng';
import { mineNeighbors, startTowerBoard, uncover } from './towerBoard';
export { mineNeighbors } from './towerBoard';

export const SECRET_REALM_DAILY = deepFreeze(raw);
export const DAILY_REALM_IDS = ['ice','fire','dragon','shadow','sha','fu','tower'] as const;
export type DailyRealmId = typeof DAILY_REALM_IDS[number];
export const ARTIFACT_REALM_IDS = ['ice','fire','dragon','shadow'] as const;
type ArtifactRealmId = typeof ARTIFACT_REALM_IDS[number];
export function isArtifactRealm(id: DailyRealmId | null):id is ArtifactRealmId {
  return ARTIFACT_REALM_IDS.some(key => key === id);
}
export interface MineBoard {
  floor:number; status:'ready'|'playing'|'lost'|'won';
  /** Private server field, removed from every public snapshot. */
  mines?:number[];
  cells:number[]; flags:number[]; sighted?:number[];
}
export interface DailyRealmReceipt {realmId:DailyRealmId;floor:number;won:boolean;reward:MapReward;report?:BattleResult;learnedSkill?:number;sweepFrom?:number}
export interface DailyRealmState {version:1;day:number;serial:number;
  resets?: Partial<Record<ArtifactRealmId, number>>;
  best?: Partial<Record<ArtifactRealmId, number>>;
  cleared:Partial<Record<DailyRealmId,number>>;board:MineBoard|null;receipt:DailyRealmReceipt|null}
export type DailyRealmCommand = {type:'challenge';realmId:Exclude<DailyRealmId,'tower'>;floor:number;day:number;serial:number;choice?:AdvancedEnhanceMaterial}
  | {type:'sweep';realmId:ArtifactRealmId;day:number;serial:number;from:number;floor:number}
  | {type:'reset';realmId:ArtifactRealmId;day:number;serial:number;resetNo:number}
  | {type:'towerStart';floor:number;day:number;serial:number}
  | {type:'reveal'|'flag'|'chord';cell:number;day:number;serial:number};
export function dailyRealmState(p:PlayerState):DailyRealmState {
  const old=p.dailyRealms;
  return old?.day===p.stamina.lastResetDayKey ? old : {version:1,day:p.stamina.lastResetDayKey,serial:old?.serial??0,cleared:{},board:null,receipt:null};
}
export const dailyRealmsUnlocked=(p:PlayerState)=>realmMeets(p,'jindan') || p.realm.realmId==='foundation'&&p.realm.periodIndex>=2;
const integer=(n:unknown,min=0,max=Number.MAX_SAFE_INTEGER):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=min&&n<=max;
export function validDailyRealmState(s:DailyRealmState|undefined):boolean {
  if(s===undefined)return true;
  if(!s||s.version!==1||!integer(s.day)||!integer(s.serial)||!s.cleared||Object.entries(s.cleared).some(([id,n])=>!DAILY_REALM_IDS.includes(id as DailyRealmId)||!integer(n,0,id==='tower'?4:6)))return false;
  for (const [map,max] of [[s.resets,raw.resetCosts.length],[s.best,6]] as const) {
    if (map!==undefined && (!map || typeof map!=='object' || Array.isArray(map) ||
      Object.entries(map).some(([id,n])=>!isArtifactRealm(id as DailyRealmId)||!integer(n,1,max)))) return false;
  }
  const r=s.receipt;
  if(r!==null&&(!r||!DAILY_REALM_IDS.includes(r.realmId)||!integer(r.floor,1,r.realmId==='tower'?4:6)||typeof r.won!=='boolean'||!r.reward||!integer(r.reward.spiritStones)||!Array.isArray(r.reward.items)||!r.reward.items.every(i=>typeof i.itemId==='string'&&integer(i.quantity,1))||r.won&&s.cleared[r.realmId]!==r.floor))return false;
  if(r?.sweepFrom!==undefined && (!isArtifactRealm(r.realmId)||!r.won||r.report||
    !integer(r.sweepFrom,1,r.floor)||!s.resets?.[r.realmId]||r.floor!==s.best?.[r.realmId]))return false;
  const b=s.board;
  if(!b)return b===null;
  if(!integer(b.floor,1,4)||!['ready','playing','lost','won'].includes(b.status)||!Array.isArray(b.cells)||b.cells.length!==49||!b.cells.every(n=>integer(n,-2,8))||!Array.isArray(b.flags)||new Set(b.flags).size!==b.flags.length||!b.flags.every(n=>integer(n,0,48)&&b.cells[n]===-2))return false;
  if(b.mines!==undefined&&(!Array.isArray(b.mines)||b.mines.length!==raw.towerMines[b.floor-1]||new Set(b.mines).size!==b.mines.length||!b.mines.every(n=>integer(n,0,48))))return false;
  const count=raw.towerMines[b.floor-1],opened=b.cells.filter(n=>n>=0).length;
  if(b.sighted!==undefined && (!Array.isArray(b.sighted)||b.sighted.length>count||
    new Set(b.sighted).size!==b.sighted.length||b.sighted.some(n=>!integer(n,0,48)||
      (b.status==='lost'?b.cells[n]!==-1:!b.flags.includes(n))||(b.mines&&!b.mines.includes(n)))))return false;
  if(b.flags.length>count||(s.cleared.tower??0)!==(b.status==='won'?b.floor:b.floor-1))return false;
  if(b.status==='won'&&opened!==49-count||b.status==='playing'&&(opened===0||opened>=49-count||b.cells.includes(-1))||b.status==='lost'&&b.cells.filter(n=>n===-1).length!==count)return false;
  if(b.mines&&b.cells.some((value,i)=>value>=0&&(b.mines!.includes(i)||value!==mineNeighbors(i).filter(n=>b.mines!.includes(n)).length)))return false;
  return b.status==='ready' ? b.mines===undefined&&b.cells.every(n=>n===-2) : true;
}
/** Never expose unrevealed mines, including conflict/recovery and login responses. */
export function publicDailyRealmPlayer(p:PlayerState):PlayerState {
  if(!p.dailyRealms?.board?.mines && !p.alchemy?.job?.reserve)return p;
  const next=clonePlayerState(p);
  if(next.dailyRealms?.board)delete next.dailyRealms.board.mines;
  // Do not let a client choose a build by inspecting rolls for later furnaces.
  next.alchemy?.job?.reserve?.rolls.fill(0);
  return next;
}
// 只扫当天前几轮实际通关的楼层，本轮已手打的部分不再结算。
export function dailySweepOffer(p:PlayerState, id:DailyRealmId|null) {
  if(!isArtifactRealm(id))return null;
  const state=dailyRealmState(p);
  const from=(state.cleared[id]??0)+1;
  const floor=state.best?.[id]??0;
  if(!state.resets?.[id]||from>floor)return null;
  return {type:'sweep',realmId:id,from,floor} as const;
}
export function dailyResetOffer(p:PlayerState, id:DailyRealmId|null) {
  if(!isArtifactRealm(id)) return null;
  const s=dailyRealmState(p), used=s.resets?.[id]??0;
  const cost=raw.resetCosts[used];
  if(!cost) return null;
  const stones=cost.currency==='spiritStone';
  const balance=stones?p.resources.spiritStone:p.immortalFate;
  const debit=stones?unitsToMicros(cost.amount):cost.amount;
  return {realmId:id, resetNo:used+1, stones, debit, label:cost.amount+(stones?' 灵石':' 仙缘'),
    affordable:Number.isSafeInteger(balance)&&balance>=debit};
}
/** 挑战费用按当前层计算，自动连战在每一层重新核对。 */
export function dailyRealmEntry(p:PlayerState,id:DailyRealmId|null,floor:number) {
  const resource=id==='sha'?'wood':id==='fu'?'iron':null;
  if(!resource)return null;
  const amount=(resource==='wood'?raw.woodCosts:raw.ironCosts)[floor-1];
  const cost=unitsToMicros(amount);
  const available=p.resources[resource];
  const name=resource==='wood'?'灵木':'玄铁';
  return {resource,name,amount,cost,available,shortage:!Number.isSafeInteger(available)||available<cost} as const;
}
export function hasAdvancedDrops(p:PlayerState,id:DailyRealmId|null) {
  return (id==='sha'||id==='fu') && realmMeets(p,'yuanying');
}
export function dailyRealmReward(id:DailyRealmId,floor:number,p?:PlayerState,choice:AdvancedEnhanceMaterial=ADVANCED_ENHANCE_MATERIALS[0]):MapReward {
  if(id==='tower')return {spiritStones:0,items:[{itemId:'pet_marrow',quantity:raw.towerRewards[floor-1]}]};
  const cfg=raw.realms.find(r=>r.id===id)!;
  if(id==='sha'||id==='fu') {
    const first = id==='sha' && floor===1 && p && !p.shaFirstClearClaimed;
    const items=[{itemId:floor===6?cfg.material6:cfg.material3,quantity:first?1+SHA_FIRST_CLEAR_BONUS:1}];
    if(p && hasAdvancedDrops(p,id) && ADVANCED_DROPS[floor]) items.push({itemId:choice,quantity:ADVANCED_DROPS[floor]});
    return {spiritStones:0,items};
  }
  return floor===3||floor===6 ? {spiritStones:0,items:[{itemId:floor===6?cfg.material6:cfg.material3,quantity:1}]} : {spiritStones:raw.stoneRewards[floor-1],items:[]};
}
export function dailyRealmEnemy(id:Exclude<DailyRealmId,'tower'>,floor:number) {
  const f=raw.floors[floor-1],base=getRealmBaseAttributes({...f,realmId:f.realmId as RealmId});
  return {name:`${raw.realms.find(r=>r.id===id)!.name}·第${floor}层守卫`,stats:{...base,health:Math.round(base.health*f.scaleBp/10000),attack:base.attack*f.scaleBp/10000},activeSkillIds:['cloud_strike']};
}
function learnRealmSkill(p:PlayerState,receipt:DailyRealmReceipt) {
  const id=receipt.realmId;
  if(!receipt.won || receipt.floor!==6 || !isArtifactRealm(id) || !realmMeets(p,'jindan'))return;
  const skill={ice:3,fire:2,dragon:16,shadow:8}[id];
  if(!p.artifacts.learned.includes(skill)){
    p.artifacts.learned.push(skill);
    receipt.learnedSkill=skill;
  }
}
export function executeDailyRealm(p:PlayerState,c:DailyRealmCommand,seed:BattleSeed):GameActionResult<DailyRealmReceipt|null> {
  if(!validDailyRealmState(p.dailyRealms))return rejectAction(p,'秘境存档异常');
  if(!dailyRealmsUnlocked(p))return rejectAction(p,'筑基后期开启秘境');
  const old=dailyRealmState(p);
  if(c.day!==old.day||c.serial!==old.serial+1||!integer(c.serial,1,100000000))return rejectAction(p,'秘境进度已更新，请重试');
  if(!seed||!isValidRngKeyPart(seed.keyLow)||!isValidRngKeyPart(seed.keyHigh))return rejectAction(p,'invalid_seed');
  let next=clonePlayerState(p);next.dailyRealms=structuredClone(old);const s=next.dailyRealms;s.serial=c.serial;s.receipt=null;
  if(c.type==='reset'){
    const offer=dailyResetOffer(p,c.realmId);
    if(!offer||offer.resetNo!==c.resetNo)return rejectAction(p,'本次重置已失效');
    const floor=s.cleared[c.realmId]??0;
    if(!floor)return rejectAction(p,'尚未通过第一层');
    if(!offer.affordable)return rejectAction(p,offer.stones?'灵石不足':'仙缘不足');
    if(offer.stones)next.resources.spiritStone-=offer.debit;
    else next.immortalFate-=offer.debit;
    s.resets={...s.resets,[c.realmId]:offer.resetNo};
    // 保留今日最高进度，避免重置撤销拍卖会资格和系统任务计数。
    s.best={...s.best,[c.realmId]:Math.max(s.best?.[c.realmId]??0,floor)};
    s.cleared[c.realmId]=0;
    return succeedAction(next,null);
  }
  if(c.type==='sweep'){
    const range=dailySweepOffer(p,c.realmId);
    if(!range||range.from!==c.from||range.floor!==c.floor)return rejectAction(p,'本轮可扫荡层数已变化');
    const reward:MapReward={spiritStones:0,items:[]};
    for(let n=range.from;n<=range.floor;n++){
      const row=dailyRealmReward(range.realmId,n,p);
      reward.spiritStones+=row.spiritStones;
      reward.items.push(...row.items);
    }
    // 整段只结算一次，任意一件奖励放不下时，层数、灵石和材料均不变。
    const grant=grantMapReward(next,reward);
    if(!grant.ok)return rejectAction(p,grant.reason);
    next=grant.nextState;
    const receipt:DailyRealmReceipt={realmId:range.realmId,floor:range.floor,sweepFrom:range.from,won:true,reward};
    next.dailyRealms!.cleared[range.realmId]=range.floor;
    next.dailyRealms!.receipt=receipt;
    learnRealmSkill(next,receipt);
    return succeedAction(next,receipt);
  }
  if(c.type==='challenge'){
    if(!raw.realms.some(r=>r.id===c.realmId)||!integer(c.floor,1,6)||c.floor!==(s.cleared[c.realmId]??0)+1)return rejectAction(p,'本层已通关或尚未开启');
    if(c.choice!==undefined && (!ADVANCED_ENHANCE_MATERIALS.includes(c.choice)||!hasAdvancedDrops(p,c.realmId)||!ADVANCED_DROPS[c.floor]))
      return rejectAction(p,'本层无法选择该强化材料');
    const entry=dailyRealmEntry(next,c.realmId,c.floor);
    if(entry?.shortage)return rejectAction(p,'洞府'+entry.name+'不足');
    const report=runTeamBattle({allies:createPlayerTeam(next),enemies:[createEnemyUnit(dailyRealmEnemy(c.realmId,c.floor),0,{kind:'puppet',portrait:raw.realms.find(r=>r.id===c.realmId)!.image})]}, {keyLow:keyedHash32(seed.keyLow,c.serial,c.floor),keyHigh:seed.keyHigh});
    const won=report.winner==='player',reward=won?dailyRealmReward(c.realmId,c.floor,p,c.choice):{spiritStones:0,items:[]};
    if(won && entry)next.resources[entry.resource]-=entry.cost;
    const grant=grantMapReward(next,reward);if(!grant.ok)return rejectAction(p,grant.reason);next=grant.nextState;
    if(won && c.realmId==='sha' && c.floor===1) next.shaFirstClearClaimed=true;
    if(won)next.dailyRealms!.cleared[c.realmId]=c.floor;
    next.dailyRealms!.receipt={realmId:c.realmId,floor:c.floor,won,reward,report};
    learnRealmSkill(next,next.dailyRealms!.receipt);
    return succeedAction(next,next.dailyRealms!.receipt);
  }
  if(c.type==='towerStart'){
    if(!integer(c.floor,1,4)||c.floor!==(s.cleared.tower??0)+1)return rejectAction(p,'妖塔本层已通关或尚未开启');
    if(s.board&&['ready','playing'].includes(s.board.status))return rejectAction(p,'请先完成当前阵局');
    const count=Math.min(raw.towerMines[c.floor-1],eyeValue(p,'tower'));
    const cells=Array.from({length:49},(_,i)=>i);
    const sighted=Array.from({length:count},(_,i)=>cells.splice(Math.floor(keyedUniform(seed.keyLow,seed.keyHigh,i)*cells.length),1)[0]);
    s.board={floor:c.floor,status:'ready',cells:Array(49).fill(-2),flags:sighted.slice(),...(count?{sighted}:{})};
    return succeedAction(next,null);
  }
  const b=s.board;
  if(!b||!['ready','playing'].includes(b.status)||!integer(c.cell,0,48))return rejectAction(p,'当前阵局不可操作');
  if(c.type==='flag'){
    if(b.sighted?.includes(c.cell))return rejectAction(p,'灵目已辨明此处煞气');
    if(b.cells[c.cell]!==-2)return rejectAction(p,'已探明的阵位不可标记');
    if(b.flags.includes(c.cell))b.flags=b.flags.filter(n=>n!==c.cell);
    else {if(b.flags.length>=raw.towerMines[b.floor-1])return rejectAction(p,'封印标记已用尽');b.flags.push(c.cell);}
    return succeedAction(next,null);
  }
  if(b.status==='ready'){
    if(c.type!=='reveal'||b.flags.includes(c.cell))return rejectAction(p,'请先探查未标记的阵位');
    startTowerBoard(b,c.cell,seed,c.serial);
  }else if(!b.mines)return rejectAction(p,'请等待服务端阵局结果');
  else if(c.type==='chord'){
    const n=b.cells[c.cell],near=mineNeighbors(c.cell);
    if(n<=0||near.filter(i=>b.flags.includes(i)).length!==n)return rejectAction(p,'相邻封印数须与数字相同');
    uncover(b,near);
  }else {if(b.cells[c.cell]!==-2||b.flags.includes(c.cell))return rejectAction(p,'该阵位无需探查');uncover(b,[c.cell]);}
  if(b.status==='won'){
    const reward=dailyRealmReward('tower',b.floor),grant=grantMapReward(next,reward);
    if(!grant.ok)return rejectAction(p,grant.reason);next=grant.nextState;next.dailyRealms!.cleared.tower=b.floor;
    next.dailyRealms!.receipt={realmId:'tower',floor:b.floor,won:true,reward};
  }else if(b.status==='lost')s.receipt={realmId:'tower',floor:b.floor,won:false,reward:{spiritStones:0,items:[]}};
  return succeedAction(next,next.dailyRealms!.receipt);
}
