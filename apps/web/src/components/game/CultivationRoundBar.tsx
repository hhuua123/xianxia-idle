import { fmtInt } from '../../lib/format';
import { formatGameNumber } from '../../utils/formatNumber';
import { useState, type CSSProperties } from 'react';
import {
  getCultivationPerRound,
  getCultivationProgress,
  getQiCultivationBonusBp,
  getCultivationStorageCap,
  CULTIVATION_ROUND_MS,
  TIME,
  gameAgeSeconds,
  type PlayerState,
} from '@xianxia/shared';
import { JadeProgressBar } from './JadeProgressBar';
import {
  cultivationPointsToMicro,
  exactCultivationMicro,
  formatCultivationMicro,
} from '../../lib/cultivationPresentation';
function Round({ player }: { player: PlayerState }) {
  const [start] = useState(player.cultivationRoundProgressSec);
  const rate = getCultivationPerRound(player);
  const capped = BigInt(player.realm.cultivationMicro) >= BigInt(getCultivationStorageCap(player));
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
  if (player.numericVersion === 3) {
    const progress = getCultivationProgress(player);
    const base = cultivationPointsToMicro(progress.basePerRoundPoints);
    const effective = progress.effectivePerRoundMicro;
    const arrayBonus = getQiCultivationBonusBp(player);
    return (
      <div className="cultivation-round-progress is-precise">
        <JadeProgressBar
          label={`修炼中 · ${CULTIVATION_ROUND_MS / 1000}秒一轮`}
          valueText={`有效 +${formatCultivationMicro(effective)} / 轮`}
          valueTitle={`当前有效产率 +${exactCultivationMicro(effective)} / 轮`}
          ratio={progress.phaseMs / CULTIVATION_ROUND_MS}
        />
        <p className="cultivation-base-rate" title={`基础产率 +${exactCultivationMicro(base)} / 轮`}>
          基础 +{formatCultivationMicro(base)} / 轮
          {player.qiEconomyRulesVersion && <> · 聚灵阵 +{arrayBonus / 100}%（+{formatCultivationMicro((BigInt(base) * BigInt(arrayBonus) / 10000n).toString())} / 轮）</>}
        </p>
      </div>
    );
  }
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
