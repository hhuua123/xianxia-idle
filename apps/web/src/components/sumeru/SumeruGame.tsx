import { useSyncExternalStore } from 'react';
import { sumeruState, type SumeruCommand } from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { SumeruSanctuary } from './SumeruSanctuary';
const errors:Record<string,string>={sumeru_daily:'该异兽今日已挑战，请明日再来。',sumeru_active:'已有镇压正在进行，请先完成本次挑战。',sumeru_realm:'境界尚不足以挑战此异兽。',sumeru_pets:'上阵灵宠已发生变化，请重新选择。',sumeru_stale:'挑战状态已更新，请重新进入须弥渡。',sumeru_inputs:'出剑记录校验未通过，请重新进入恢复挑战。',inventory_full:'纳戒空间不足，请整理纳戒后回来结算。'};
export function SumeruGame({onClose}:{onClose:()=>void}) {
  const player=useGameStore(s=>s.player),epoch=useGameStore(s=>s.inventorySaveEpoch);
  const sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const run=async(command:SumeruCommand)=>{
    const response=await settledLocalAction(useGameStore.getState().sumeruAction(command));
    if(!response.ok)return errors[response.message]??response.message;
    if(response.pending)await syncClient.syncNow();
    const state=sumeruState(useGameStore.getState().player);
    const accepted=command.type==='start'?state.session?.runId===command.serial:state.receipt?.runId===command.runId&&!state.session;
    return accepted?null:'尚未收到天道确认，请稍后重试；今日次数不会重复扣除。';
  };
  return <SumeruSanctuary key={`${sync.generation}:${epoch}`} player={player} now={syncClient.now} run={run} onClose={onClose} journalKey={`sumeru:${sync.online ? syncClient.getApiBaseUrl() : 'local'}:${sync.online ? sync.username : 'save'}`}/>;
}
