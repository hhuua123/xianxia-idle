import { getInventoryPillCounts, SYNC_INTERVAL_MS, TIME } from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { syncClient } from './syncClient';
export function startOnlineSync() {
  syncClient.attach({
    getPlayer: () => useGameStore.getState().player,
    apply: (player, response) => {
      useGameStore.setState({
        player,
        pills: getInventoryPillCounts(player),
        ...(response
          ? {
              clockAtMs: response.serverNow,
              pendingMs: 0,
              lastSummary: response.tickSummary ?? null,
              offlineSummary:
                response.tickSummary &&
                response.tickSummary.appliedSeconds >= TIME.realSecondsPerGameYear
                  ? response.tickSummary
                  : null,
            }
          : {}),
      });
      if (response)
        window.dispatchEvent(
          new CustomEvent('xianxia-sync-results', { detail: response }),
        );
    },
    local: () => {
      useGameStore.setState({ booted: false });
      useGameStore.getState().initialize();
    },
  });
  syncClient.restore();
  const timer = setInterval(() => {
    // Hidden tabs must not split a long absence into short settlements that bypass the 24h cap.
    if (document.visibilityState === 'visible') syncClient.heartbeat();
  }, SYNC_INTERVAL_MS);
  const foreground = () => {
    if (document.visibilityState === 'visible') void syncClient.syncNow();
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
