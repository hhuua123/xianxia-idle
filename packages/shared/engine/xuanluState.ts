import type {PlayerState} from '../types/player';
import type {XuanluState} from '../types/events';
import {getItemConfig} from './itemConfig';

export const XUANLU_MAX_ACTION_ID = 0xffffffff;
export const getXuanluState = (p: PlayerState): Readonly<XuanluState> => p.trials.xuanlu ?? {version:1,maxFloor:0,actionId:0,sweepDay:-1,lastReceipt:null};
export function validXuanluState(p: PlayerState) {
  try {
  if (!p.trials || typeof p.trials !== 'object' || Array.isArray(p.trials)) return false;
  const x = p.trials?.xuanlu;
  if (x === undefined) return true;
  const int = (v: unknown,min:number,max:number): v is number => Number.isSafeInteger(v) && (v as number)>=min && (v as number)<=max;
  if (!x || typeof x !== 'object' || Array.isArray(x) || x.version !== 1 || !int(x.maxFloor,0,12) ||
    !int(x.actionId,0,XUANLU_MAX_ACTION_ID) || !int(x.sweepDay,-1,p.stamina.lastResetDayKey)) return false;
  if (x.lastReceipt === null) return x.actionId === 0 && x.maxFloor === 0 && x.sweepDay === -1;
  const r = x.lastReceipt;
  return !!r && typeof r === 'object' && r.source === 'xuanlu' && int(r.actionId,1,x.actionId) && r.actionId === x.actionId &&
    ['challenge','sweep'].includes(r.kind) && int(r.floor,1,12) && typeof r.won === 'boolean' &&
    int(r.dayKey,0,p.stamina.lastResetDayKey) && int(r.staminaSpent,0,1) && int(r.tokensSpent,0,12) &&
    (r.kind === 'challenge' ? r.staminaSpent === 1 && r.tokensSpent === 0 && (r.won ? r.floor === x.maxFloor : r.floor === x.maxFloor+1)
      : r.won && r.staminaSpent === 0 && r.tokensSpent === r.floor && r.floor <= x.maxFloor && r.dayKey === x.sweepDay) &&
    r.reward?.spiritStones === 0 && Array.isArray(r.reward.items) && r.reward.items.length <= 8 &&
    new Set(r.reward.items.map(i=>i.itemId)).size === r.reward.items.length &&
    r.reward.items.every(i=>getItemConfig(i.itemId)?.category === 'material' && (i.itemId.startsWith('forge_') || ['yaogu_2','yaodan_2'].includes(i.itemId)) && int(i.quantity,1,100)) &&
    (r.won || r.reward.items.length === 0);
  } catch { return false; }
}
