import { formatGameNumber } from '../../utils/formatNumber';
import { useEffect } from 'react';
import { cultivationPoints, gameAgeSeconds, TIME } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { useFloatingText } from './FloatingTextLayer';
/** 只订阅结算摘要生成视效；不驱动游戏计时、不改写收益或存档。全应用仅注册一次。 */
export function useMeditationFeedback() {
  useEffect(() => {
    return useGameStore.subscribe((state, previous) => {
      const summary = state.lastSummary;
      if (
        state.activeTab !== 'cultivate' ||
        document.querySelector('dialog[open]') ||
        !summary ||
        summary === previous.lastSummary ||
        summary.appliedSeconds <= 0 ||
        summary.appliedSeconds > 5
      )
        return;
      const round = (player: typeof state.player) =>
        Math.floor(
          (gameAgeSeconds(player.age) - player.cultivationRoundProgressSec) /
            TIME.cultivationRoundSeconds,
        );
      if (round(state.player) <= round(previous.player)) return;
      if (summary.cultivationAppliedMicro > 0)
        useFloatingText
          .getState()
          .show(
            `+${formatGameNumber(cultivationPoints(summary.cultivationAppliedMicro))} 修为`,
            'jade',
            true,
          );
      if (summary.layersAdvanced > 0)
        useFloatingText
          .getState()
          .show(`境界精进 · ${summary.layersAdvanced} 层`, 'gold', true);
    });
  }, []);
}
