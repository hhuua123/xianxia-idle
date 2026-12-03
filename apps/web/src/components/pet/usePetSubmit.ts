import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { PetAction, PetCommand } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import type { PetReceipt } from '../../services/petActions';
import { STALE_REASONS, isDefiniteRejection, petReason, petWalletSnapshot, type PetWalletSnapshot } from '../../lib/petPresentation';

export type PetSubmitState =
  | { phase: 'idle' }
  | { phase: 'pending'; command: PetCommand['type']; actionId: number | null }
  | { phase: 'failed'; reason: string; stale: boolean; command: PetCommand['type'] }
  /** 已送达但回执未能核实：服务器可能已执行，不能告诉玩家“未扣费”。 */
  | { phase: 'unconfirmed'; reason: string; command: PetCommand['type']; actionId: number | null; before: PetWalletSnapshot }
  | { phase: 'done'; receipt: PetReceipt; command: PetCommand['type'] };

export interface PetSubmitOptions {
  /** 业务回执确认后才调用：成功动画/选中切换只在这里发生。 */
  onSettled?: (receipt: PetReceipt) => void;
}

/**
 * 统一提交灵兽事务：本地即时回执，联机等待 syncClient 的 petOutcome。
 * 页面在回执到达前只展示“提交中”，不会提前改图或扣资源。
 */
export function usePetSubmit() {
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [state, setState] = useState<PetSubmitState>({ phase: 'idle' });
  const settled = useRef<PetSubmitOptions['onSettled']>(undefined);
  const before = useRef<PetWalletSnapshot | null>(null);

  useEffect(() => {
    if (state.phase !== 'pending' || !sync.petOutcome) return;
    const outcome = sync.petOutcome;
    if (state.actionId !== null && outcome.actionId !== state.actionId) return;
    if (outcome.receipt) {
      setState({ phase: 'done', receipt: outcome.receipt, command: state.command });
      settled.current?.(outcome.receipt);
    } else {
      const reason = outcome.reason ?? 'pet_receipt_unconfirmed';
      if (isDefiniteRejection(reason))
        setState({ phase: 'failed', reason, stale: STALE_REASONS.has(reason) || reason.startsWith('stale'), command: state.command });
      else setState({ phase: 'unconfirmed', reason, command: state.command, actionId: state.actionId,
        before: before.current ?? petWalletSnapshot(useGameStore.getState().player) });
    }
  }, [sync.petOutcome, state]);

  const submit = useCallback((intent: PetCommand | PetAction, options: PetSubmitOptions = {}) => {
    const command = 'kind' in intent ? intent.command.type : intent.type;
    settled.current = options.onSettled;
    before.current = petWalletSnapshot(useGameStore.getState().player);
    const result = useGameStore.getState().petAction(intent);
    if (!result.ok) {
      setState({ phase: 'failed', reason: result.message, stale: STALE_REASONS.has(result.message), command });
      return false;
    }
    if (result.pending) {
      setState({ phase: 'pending', command, actionId: 'kind' in intent ? intent.actionId : null });
      return true;
    }
    if (result.receipt) {
      setState({ phase: 'done', receipt: result.receipt, command });
      options.onSettled?.(result.receipt);
    } else setState({ phase: 'idle' });
    return true;
  }, []);

  const dismiss = useCallback(() => setState({ phase: 'idle' }), []);
  // 未确认期间先让玩家核对，再允许下一笔（避免把可能已成交的购买当成失败重下）。
  const busy = state.phase === 'pending' || state.phase === 'unconfirmed' || sync.petPending !== null;
  return { state, submit, dismiss, busy, message: state.phase === 'failed' || state.phase === 'unconfirmed' ? petReason(state.reason) : '' };
}
