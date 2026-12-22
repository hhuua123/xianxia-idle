import type { FishingCommand } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { FishingGround } from './FishingGround';

export function FishingGame({ onBack, backLabel }: { onBack: () => void; backLabel?: string }) {
  const player = useGameStore(s => s.player);
  const run = async (command: FishingCommand) => {
    const { confirmed, feedback, reason } = await confirmProgressionAction(() => useGameStore.getState().fishingAction(command));
    return confirmed ? null : { reason, message: feedback.message || '结果尚未确认，正在自动同步。' };
  };
  return <FishingGround player={player} now={syncClient.now} run={run} onBack={onBack} backLabel={backLabel} />;
}
