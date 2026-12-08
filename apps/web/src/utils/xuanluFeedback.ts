import type {ClientAction,XuanluReceipt} from '@xianxia/shared';
export type XuanluCommand=Extract<Extract<ClientAction,{kind:'world'}>['command'],{type:'xuanluChallenge'|'xuanluSweep'}>;
/** An actionId can collide across windows: the receipt must also describe the requested operation. */
export function matchesXuanluReceipt(value:unknown,command:XuanluCommand):value is XuanluReceipt {
  if(!value||typeof value!=='object')return false;
  const r=value as Partial<XuanluReceipt>;
  return r.source==='xuanlu'&&r.actionId===command.actionId&&
    r.kind===(command.type==='xuanluChallenge'?'challenge':'sweep')&&
    r.floor===(command.type==='xuanluChallenge'?command.floor:command.floors)&&
    (command.type!=='xuanluSweep'||r.dayKey===command.dayKey);
}
export const XUANLU_ACTION_MESSAGES: Record<string,string> = {
  invalid_xuanlu_state:'玄炉记录暂时无法读取，请重新载入存档。',
  xuanlu_realm_required:'玄炉秘境在筑基初期开放。',
  xuanlu_day_mismatch:'扫荡日期已变化，请重新确认。',
  xuanlu_stale_action:'玄炉进度已更新，请核对最新记录后重试。',
  xuanlu_floor_order:'请从尚未通关的下一层开始挑战。',
  xuanlu_sweep_floor:'只能扫荡已通关的层数。',
  xuanlu_swept:'今日已扫荡，子时后可再次扫荡。',
};
