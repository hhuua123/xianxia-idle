import {
  announceBreakthrough,
  announceTribulationFailure,
} from './breakthroughPresentation';
import {
  getInventoryPillCounts,
  isCultivationAmount,
  SYNC_HEARTBEAT_POLL_MS,
  TIME,
} from '@xianxia/shared';
import { resetGameSession, useGameStore } from '../stores/gameStore';
import { syncClient, type SyncClient } from './syncClient';
import { backgroundReceipt, currentBattleScene, hideBattleScene, leaveBattleScene } from './receiptClaims';
export function startOnlineSync(client: SyncClient = syncClient) {
  let origin: { id: string; scene: number; generation: number } | undefined;
  const stopTracking = useGameStore.subscribe((next, prev) => {
    if (next.activeTab !== prev.activeTab || next.inventorySaveEpoch !== prev.inventorySaveEpoch)
      leaveBattleScene();
  });
  client.attach({
    getPlayer: () => useGameStore.getState().player,
    reset: resetGameSession,
    queued: id => { origin = { id, scene: currentBattleScene(), generation: client.getSnapshot().generation }; },
    apply: (player, response, queueId) => {
      if (response?.actionResults.length && (!origin || origin.id !== queueId ||
          origin.scene !== currentBattleScene() || origin.generation !== client.getSnapshot().generation)) {
        backgroundReceipt(response);
      }
      const before = useGameStore.getState().player;
      useGameStore.setState({
        player,
        pills: getInventoryPillCounts(player),
        ...(response
          ? {
              clockAtMs: response.serverNow,
              pendingMs: response.pendingMs ?? 0,
              lastSummary: response.tickSummary ?? null,
              offlineSummary:
                response.tickSummary &&
                response.tickSummary.appliedSeconds >= TIME.realSecondsPerGameYear
                  ? response.tickSummary
                  : null,
            }
          : {}),
      });
      if (response) {
        for (const result of response.actionResults) {
          if (!result || typeof result !== 'object' || !('kind' in result)) continue;
          const value = 'consumedCultivationMicro' in result ? result.consumedCultivationMicro : undefined;
          let amount: number | string | undefined;
          if (player.numericVersion === 3) {
            if (isCultivationAmount(value)) amount = value;
          } else if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) {
            amount = value;
          }
          if (result.kind === 'mid-stage' ||
              ((result.kind === 'realm-instant' || result.kind === 'realm-tribulation') &&
                'success' in result && result.success === true))
            announceBreakthrough(before, player, amount);
          if (result.kind === 'realm-tribulation' && 'success' in result &&
              result.success === false && amount !== undefined)
            announceTribulationFailure(player, amount);
        }
        window.dispatchEvent(new CustomEvent('xianxia-sync-results', { detail: response }));
      }
    },
  });
  client.restore();
  const timer = setInterval(() => {
    // Hidden tabs must not split a long absence into short settlements that bypass the 24h cap.
    if (document.visibilityState === 'visible') client.heartbeat();
  }, SYNC_HEARTBEAT_POLL_MS);
  const foreground = () => {
    if (document.visibilityState === 'hidden') hideBattleScene();
    else if (document.visibilityState === 'visible') void client.autoSync('foreground');
  };
  document.addEventListener('visibilitychange', foreground);
  const restored = (event: PageTransitionEvent) => {
    if (event.persisted) foreground();
  };
  window.addEventListener('pageshow', restored);
  return () => {
    stopTracking();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', foreground);
    window.removeEventListener('pageshow', restored);
  };
}
