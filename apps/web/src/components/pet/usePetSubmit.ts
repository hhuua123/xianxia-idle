import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { PetAction, PetCommand } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient, type SyncView } from '../../services/syncClient';
import type { PetReceipt, UnconfirmedPetAction } from '../../services/petActions';
import { STALE_REASONS, petReason, petWalletSnapshot, type PetWalletSnapshot } from '../../lib/petPresentation';

type CommandType = PetCommand['type'];

/**
 * 页面可见的四类事务状态：
 * - pending：原请求在持久队列中等待服务器（含网络失败后保留、待重试）。
 * - unconfirmed：原请求结果未知（含未收到响应或回执无法匹配）；可能已扣费发放，必须核对。
 * - done：同步层确认的本次动作回执。
 * - failed：本地业务拒绝，或同步层发布的权威拒绝（未结算）。
 */
export type PetSubmitState =
  | { phase: 'idle' }
  | { phase: 'pending'; command: CommandType; actionId: number | null; inFlight: boolean }
  | { phase: 'unconfirmed'; command: CommandType; actionId: number; baseVersion: number; observedVersion: UnconfirmedPetAction['observedVersion'];
      requestId?: string; before: PetWalletSnapshot | null }
  | { phase: 'failed'; reason: string; stale: boolean; command: CommandType }
  | { phase: 'done'; receipt: PetReceipt; command: CommandType; adopted: boolean };

export interface PetSubmitOptions {
  /** 业务回执确认后才调用：成功动画/选中切换只在提交它的页面实例里发生。 */
  onSettled?: (receipt: PetReceipt) => void;
}

interface Tracked {
  actionId: number;
  generation: number;
  command: CommandType;
  /** 提交时本机权威余额；刷新或重开后为 null（不伪造）。 */
  before: PetWalletSnapshot | null;
  owner: symbol | null;
  onSettled?: (receipt: PetReceipt) => void;
}

/** 跨页面实例保留：切页重入后仍能把迟到的回执归到原动作，而不是任意历史回执。 */
let tracked: Tracked | null = null;
/** 仅供测试复位。 */
export const resetPetSubmitTracking = () => { tracked = null; };

function adoptPending(sync: SyncView) {
  const action = sync.petPending;
  if (!sync.online || !action) return;
  if (tracked && tracked.actionId === action.actionId && tracked.generation === sync.generation) return;
  // 刷新、重开或切账号后：只认持久队列里的原动作，没有可信的提交前快照。
  tracked = { actionId: action.actionId, generation: sync.generation, command: action.command.type, before: null, owner: null };
}

/** 浏览器原生网络错误是英文，转为玩家可读说明；其余同步层文案原样展示。 */
const readableSyncMessage = (message: string) =>
  /failed to fetch|networkerror|load failed|network|abort|timeout/i.test(message) ? '网络连接中断，原请求已保留' : message;

export function usePetSubmit() {
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const owner = useRef(Symbol('pet-yard')).current;
  const [result, setResult] = useState<PetSubmitState>({ phase: 'idle' });
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    if (tracked && tracked.generation !== sync.generation) tracked = null;
    adoptPending(sync);
    const outcome = sync.petOutcome;
    if (!outcome || !tracked || outcome.actionId !== tracked.actionId || tracked.generation !== sync.generation) return;
    const settled = tracked;
    tracked = null;
    if (outcome.kind === 'confirmed') {
      const adopted = settled.owner !== owner;
      setResult({ phase: 'done', receipt: outcome.receipt, command: settled.command, adopted });
      if (!adopted) settled.onSettled?.(outcome.receipt);
    } else {
      const reason = outcome.reason;
      setResult({ phase: 'failed', reason, stale: STALE_REASONS.has(reason) || reason.startsWith('stale'), command: settled.command });
    }
  }, [sync, owner]);

  const submit = useCallback((intent: PetCommand | PetAction, options: PetSubmitOptions = {}) => {
    const command = 'kind' in intent ? intent.command.type : intent.type;
    const before = petWalletSnapshot(useGameStore.getState().player);
    setResult({ phase: 'idle' });
    const response = useGameStore.getState().petAction(intent);
    if (!response.ok) {
      setResult({ phase: 'failed', reason: response.message, stale: STALE_REASONS.has(response.message), command });
      return false;
    }
    if (response.pending) {
      const view = syncClient.getSnapshot();
      const queued = view.petPending;
      if (queued) tracked = { actionId: queued.actionId, generation: view.generation, command, before, owner, onSettled: options.onSettled };
      return true;
    }
    if (response.receipt) {
      setResult({ phase: 'done', receipt: response.receipt, command, adopted: false });
      options.onSettled?.(response.receipt);
    }
    return true;
  }, [owner]);

  /** 同步核对：只重放持久队列里的原请求，不生成新意图；进行中的请求直接复用。 */
  const check = useCallback(async () => {
    if (checking) return;
    setChecking(true);
    try { await syncClient.syncNow(); } finally { setChecking(false); }
  }, [checking]);

  const state: PetSubmitState = useMemo(() => {
    if (sync.online && sync.petUnconfirmed) {
      const u = sync.petUnconfirmed;
      const t = tracked && tracked.actionId === u.action.actionId && tracked.generation === sync.generation ? tracked : null;
      return { phase: 'unconfirmed', command: u.action.command.type, actionId: u.action.actionId, baseVersion: u.baseVersion,
        observedVersion: u.observedVersion, requestId: u.requestId, before: t?.before ?? null };
    }
    if (sync.online && sync.petPending)
      return { phase: 'pending', command: sync.petPending.command.type, actionId: sync.petPending.actionId, inFlight: sync.busy };
    return result;
  }, [sync, result]);

  const dismiss = useCallback(() => setResult({ phase: 'idle' }), []);
  // 原请求仍在队列（含待核对）时不能发起新事务；关闭提示不解除业务锁。
  const busy = state.phase === 'pending' || state.phase === 'unconfirmed' || sync.petPending !== null;
  const message = state.phase === 'failed' ? petReason(state.reason) : '';
  return { state, submit, dismiss, busy, message, check, checking: checking || sync.busy, syncMessage: readableSyncMessage(sync.message), needsReauth: sync.online && sync.needsReauth,
    /** 在线但本页尚未拿到权威存档（如刷新后首个同步被待核对挡住）：此时 store 不是云端数据。 */
    authorityMissing: sync.online && !sync.authenticated };
}
