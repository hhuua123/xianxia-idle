import { fmtInt } from '../../lib/format';
import { formatGameNumber } from '../../utils/formatNumber';
import { useState, type CSSProperties } from 'react';
import {
  getCultivationPerRound,
  getCultivationStorageCap,
  TIME,
  gameAgeSeconds,
  type PlayerState,
} from '@xianxia/shared';
import { JadeProgressBar } from './JadeProgressBar';
function Round({ player }: { player: PlayerState }) {
  const [start] = useState(player.cultivationRoundProgressSec);
  const rate = getCultivationPerRound(player);
  const capped = player.realm.cultivationMicro >= getCultivationStorageCap(player);
  return (
    <div
      className={`cultivation-round-progress ${capped ? 'is-capped' : ''}`}
      style={
        {
          '--round-duration': `${TIME.cultivationRoundSeconds}s`,
          '--round-delay': `-${start}s`,
          '--round-static-width': `${(capped ? 1 : player.cultivationRoundProgressSec / TIME.cultivationRoundSeconds) * 100}%`,
        } as CSSProperties
      }
    >
      <JadeProgressBar
        label={capped ? '修为已蓄满' : `修炼中 · ${TIME.cultivationRoundSeconds}秒一轮`}
        valueText={`+${formatGameNumber(rate)} / 轮`}
        valueTitle={`+${fmtInt(rate)} / 轮`}
        ratio={
          capped ? 1 : player.cultivationRoundProgressSec / TIME.cultivationRoundSeconds
        }
      />
    </div>
  );
}
export function CultivationRoundBar({ player }: { player: PlayerState }) {
  const round = Math.floor(
    (gameAgeSeconds(player.age) - player.cultivationRoundProgressSec) /
      TIME.cultivationRoundSeconds,
  );
  return (
    <Round
      key={`${player.realm.realmId}:${player.realm.periodIndex}:${round}`}
      player={player}
    />
  );
}
