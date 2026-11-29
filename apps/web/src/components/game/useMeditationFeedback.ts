import { useEffect } from 'react';
import { cultivationPoints } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { floatText } from './FloatingTextLayer';
/** 只订阅结算摘要生成视效；不驱动游戏计时、不改写收益或存档。全应用仅注册一次。 */
export function useMeditationFeedback() {
  useEffect(() => {
    let elapsed = 0,
      gained = 0;
    return useGameStore.subscribe((state, previous) => {
      const summary = state.lastSummary;
      if (!summary) {
        elapsed = 0;
        gained = 0;
        return;
      }
      if (summary === previous.lastSummary) return;
      if (summary.appliedSeconds <= 0 || summary.appliedSeconds > 5) {
        elapsed = 0;
        gained = 0;
        return;
      }
      elapsed += summary.appliedSeconds;
      gained += summary.cultivationAppliedMicro;
      if (elapsed >= 5) {
        if (gained > 0) floatText(`+${cultivationPoints(gained).toFixed(2)} 修为`);
        elapsed = 0;
        gained = 0;
      }
      if (summary.layersAdvanced > 0) floatText(`境界精进 · ${summary.layersAdvanced} 层`, 'gold');
    });
  }, []);
}
