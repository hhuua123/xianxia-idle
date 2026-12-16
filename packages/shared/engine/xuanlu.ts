import {foundry} from '../config/foundry';
import {foundryState} from './foundry';
import type {PlayerState} from '../types/player';
import type {BattleSeed, BattleResult} from '../types/combat';
import type {MapReward} from '../types/map';
import type {XuanluReceipt} from '../types/events';
import {XUANLU,getXuanluEnemy} from './xuanluConfig';
import {getXuanluState,validXuanluState,XUANLU_MAX_ACTION_ID} from './xuanluState';
import {validLoadoutState} from './skill';
import {realmMeets} from './sect';
import {validStaminaState,consumeStamina} from './stamina';
import {isValidRngKeyPart,keyedHash32,keyedUniform} from './prng';
import {createPlayerTeam} from './stats';
import {createEnemyUnit} from './battleFormations';
import {runTeamBattle} from './combatEngine';
import {consumeProgressionItem} from './progressionSupplies';
import {grantMapReward} from './mapRewards';
import {clonePlayerState} from './state';
import {rejectAction,succeedAction,type GameActionResult} from './action';

export interface XuanluDetail extends XuanluReceipt {report?:BattleResult;reputation:0}
const empty = (): MapReward => ({spiritStones:0,items:[]});
function ready(p:PlayerState,actionId:number,seed:BattleSeed) {
  if (!validStaminaState(p.stamina) || !validXuanluState(p) || !validLoadoutState(p)) return 'invalid_xuanlu_state';
  if (!realmMeets(p,'foundation')) return 'xuanlu_realm_required';
  if (p.stamina.lastResetDayKey < 0) return 'xuanlu_day_mismatch';
  if (!Number.isSafeInteger(actionId) || actionId < 1 || actionId > XUANLU_MAX_ACTION_ID || actionId !== getXuanluState(p).actionId+1) return 'xuanlu_stale_action';
  if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh)) return 'invalid_seed';
  return null;
}
/** Separate drop lanes per floor/action; never consumes the combat random stream. */
function drops(seed:BattleSeed,actionId:number,floor:number):MapReward {
  const f=XUANLU.floors[floor-1], reward=empty();
  const lo=keyedHash32(seed.keyLow,seed.keyHigh,actionId),hi=keyedHash32(seed.keyHigh,floor,0x58554c55);
  const roll=(lane:number)=>keyedUniform(lo,hi,lane);
  XUANLU.basicDrops.forEach((d,i)=>{if(roll(i*2)*10000<d.chanceBp)reward.items.push({itemId:d.itemId,quantity:1+Math.floor(roll(i*2+1)*f.basicMax)});});
  if(roll(8)*10000<f.coreChanceBp)reward.items.push({itemId:XUANLU.coreItemIds[Math.floor(roll(9)*XUANLU.coreItemIds.length)],quantity:1});
  if(floor>=foundry.dropFloor&&roll(10)*10000<foundry.chanceBp)reward.items.push({itemId:foundry.heart,quantity:1});
  return reward;
}
export function challengeXuanlu(p:PlayerState,floor:number,actionId:number,seed:BattleSeed):GameActionResult<XuanluDetail> {
  const problem=ready(p,actionId,seed);if(problem)return rejectAction(p,problem);
  const old=getXuanluState(p);
  if(!Number.isSafeInteger(floor)||floor<1||floor>12||floor!==old.maxFloor+1)return rejectAction(p,'xuanlu_floor_order');
  const spent=consumeStamina(p,XUANLU.challengeStamina);if(!spent.ok)return rejectAction(p,spent.reason);
  const report=runTeamBattle({allies:createPlayerTeam(spent.nextState),enemies:[createEnemyUnit(getXuanluEnemy(floor),0,{kind:'puppet',portrait:'/assets/xuanlu/guardian.webp'})]},
    {keyLow:keyedHash32(seed.keyLow,seed.keyHigh,actionId),keyHigh:keyedHash32(seed.keyHigh,seed.keyLow,actionId)});
  const won=report.winner==='player', reward=won?drops(seed,actionId,floor):empty();
  const milestone=foundry.stages.findIndex(r=>r.floor===floor);
  if(won&&(milestone===0||milestone===1)){
    const f=spent.nextState.foundry=foundryState(spent.nextState);
    f.gifts.push(milestone);
    const row=reward.items.find(i=>i.itemId===foundry.heart);
    const n=foundry.stages[milestone].gift;
    if(row)row.quantity+=n;else reward.items.push({itemId:foundry.heart,quantity:n});
  }
  const grant=grantMapReward(spent.nextState,reward);if(!grant.ok)return rejectAction(p,grant.reason);
  const receipt:XuanluReceipt={source:'xuanlu',actionId,kind:'challenge',floor,won,reward,dayKey:p.stamina.lastResetDayKey,staminaSpent:1,tokensSpent:0};
  grant.nextState.trials.xuanlu={...old,maxFloor:won?floor:old.maxFloor,actionId,lastReceipt:receipt};
  return succeedAction(grant.nextState,{...receipt,report,reputation:0});
}
export function sweepXuanlu(p:PlayerState,floors:number,dayKey:number,actionId:number,seed:BattleSeed):GameActionResult<XuanluDetail> {
  const problem=ready(p,actionId,seed);if(problem)return rejectAction(p,problem);
  const old=getXuanluState(p),day=p.stamina.lastResetDayKey;
  if(dayKey!==day)return rejectAction(p,'xuanlu_day_mismatch');
  if(old.sweepDay===day)return rejectAction(p,'xuanlu_swept');
  if(!Number.isSafeInteger(floors)||floors<1||floors>old.maxFloor)return rejectAction(p,'xuanlu_sweep_floor');
  const spent=consumeProgressionItem(p,XUANLU.sweepToken,floors);if(!spent.ok)return rejectAction(p,spent.reason);
  const reward=empty();
  for(let floor=1;floor<=floors;floor++)for(const row of drops(seed,actionId,floor).items){const found=reward.items.find(i=>i.itemId===row.itemId);if(found)found.quantity+=row.quantity;else reward.items.push({...row});}
  const grant=grantMapReward(spent.nextState,reward);if(!grant.ok)return rejectAction(p,grant.reason);
  const receipt:XuanluReceipt={source:'xuanlu',actionId,kind:'sweep',floor:floors,won:true,reward,dayKey:day,staminaSpent:0,tokensSpent:floors};
  const next=clonePlayerState(grant.nextState);next.trials.xuanlu={...old,actionId,sweepDay:day,lastReceipt:receipt};
  return succeedAction(next,{...receipt,reputation:0});
}
