import type { SyncResponse } from '@xianxia/shared';
import { actionFailureMessage, type ActionFeedback, type GrowthFeedback } from '../stores/gameStore';
import { syncClient } from './syncClient';

// 网络中断后 SyncClient 按原始请求号退避重试。保持页面的回执监听，
// 但不主动补发动作，也不无限期锁住界面。
function waitForRecovery(id: string, generation: number) {
  const waiting = () => {
    const status = syncClient.getSnapshot();
    return (
      status.authenticated &&
      status.generation === generation &&
      status.pending > 0 &&
      syncClient.getPendingRequestId() === id
    );
  };
  if (!waiting()) return;
  return new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(finish, 8500);
    const unsubscribe = syncClient.subscribe(() => {
      if (!waiting()) finish();
    });
  });
}

/** 成功必须来自本次提交的服务端回执。存档版本递增或其他窗口的同类操作都不能代替它。 */
export async function confirmProgressionAction(
  submit: () => ActionFeedback | GrowthFeedback,
  onCommit?: (response: SyncResponse) => void,
) {
  const generation = syncClient.getSnapshot().generation;
  const early: SyncResponse[] = [];
  let requestId: string | undefined;
  let response: SyncResponse | undefined, rejection: SyncResponse | undefined;
  const accept = (data: SyncResponse) => {
    if (!requestId || response || rejection || generation !== syncClient.getSnapshot().generation) return;
    if (syncClient.rejectedRequestId(data) === requestId) rejection = data;
    else if (data.qiActionCommit?.requestId === requestId && data.actionResults.length) {
      response = data;
      onCommit?.(data);
    }
  };
  const receive = (event: Event) => {
    const data = (event as CustomEvent<SyncResponse>).detail;
    if (requestId) accept(data);
    else early.push(data);
  };
  window.addEventListener('xianxia-sync-results', receive);
  try {
    const immediate = submit();
    const feedback = immediate.completion ? await immediate.completion : immediate;
    if (!feedback.pending) return { feedback, confirmed: feedback.ok, response: undefined };
    requestId =
      feedback.requestId ?? (immediate.completion ? undefined : syncClient.getPendingRequestId());
    early.forEach(accept);
    if (requestId && !response && !rejection) {
      await syncClient.syncNow();
      if (!response && !rejection) await waitForRecovery(requestId, generation);
    }
    if (response) return { feedback: { ok: true, message: '' }, confirmed: true, response };
    const status = syncClient.getSnapshot();
    const message = rejection
      ? actionFailureMessage(rejection.message)
      : generation !== status.generation
        ? '已切换存档。'
        : !status.authenticated
          ? status.message || '请重新登录。'
          : requestId && status.pending && syncClient.getPendingRequestId() === requestId
            ? '网络波动，正在自动同步，请勿重复操作。'
            : '未收到匹配的操作回执，请稍后查看存档进度。';
    return { feedback: { ok: false, message }, confirmed: false, response: undefined, reason: rejection?.message };
  } finally {
    window.removeEventListener('xianxia-sync-results', receive);
  }
}
