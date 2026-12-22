import { useState } from 'react';
import type { PlayerState, DiscipleCommand } from '@xianxia/shared';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { syncClient } from '../../services/syncClient';

const errors: Record<string, string> = {
  disciple_stale: '门籍已变化，请稍后再试',
  disciple_team: '今日名额或出战资格已变化',
  disciple_ticket: '可用招募卷不足',
  disciple_name: '姓名或道号不合规',
  disciple_station: '请先收取驻守所得并召回',
  disciple_gift: '今日已赏满或已达境界上限',
  disciple_max: '已达上限',
  disciple_pending: '尚无驻守所得',
  disciple_ritual: '当前修为已满，请先突破',
  inventory_full: '纳戒空间不足，请先整理',
  insufficient_materials: '可用物资不足',
  insufficient_spirit_stone: '灵石不足',
};
export function useDiscipleAction(p: PlayerState) {
  const [busy, lock] = useState(false),
    [note, tell] = useState('');
  /** 需要回执内容时用 run，只关心成败时用 send。 */
  async function run(command: DiscipleCommand) {
    if (busy) return;
    lock(true);
    tell('');
    try {
      const result = await confirmProgressionAction(
        () =>
          syncClient.queue({
            kind: 'disciples',
            command,
            day: p.stamina.lastResetDayKey,
            serial: p.disciples?.serial ?? 0,
          }) ?? { ok: false, message: '请先登录' },
      );
      if (!result.confirmed) {
        const reason = ('reason' in result && result.reason) || syncClient.getSnapshot().message;
        tell(errors[reason] || result.feedback.message || '还未收到回音');
        if (reason === 'disciple_stale' || reason === 'disciple_station') void syncClient.syncNow();
      }
      return result;
    } finally {
      lock(false);
    }
  }
  const send = async (command: DiscipleCommand) => (await run(command))?.confirmed ?? false;
  return { p, busy, run, send, note, tell };
}
export type Desk = ReturnType<typeof useDiscipleAction>;
