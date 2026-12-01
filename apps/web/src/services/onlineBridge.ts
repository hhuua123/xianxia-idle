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
import { useGameStore } from '../stores/gameStore';
import { syncClient, type SyncClient } from './syncClient';
export function startOnlineSync(client: SyncClient = syncClient) {
  client.attach({
    getPlayer: () => useGameStore.getState().player,
    apply: (player, response) => {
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
    local: () => {
      useGameStore.setState({ booted: false });
      useGameStore.getState().initialize();
    },
  });
  client.restore();
  const timer = setInterval(() => {
    // Hidden tabs must not split a long absence into short settlements that bypass the 24h cap.
    if (document.visibilityState === 'visible') client.heartbeat();
  }, SYNC_HEARTBEAT_POLL_MS);
  const foreground = () => {
    if (document.visibilityState === 'visible') void client.autoSync('foreground');
  };
  document.addEventListener('visibilitychange', foreground);
  const restored = (event: PageTransitionEvent) => {
    if (event.persisted) foreground();
  };
  window.addEventListener('pageshow', restored);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', foreground);
    window.removeEventListener('pageshow', restored);
  };
}
