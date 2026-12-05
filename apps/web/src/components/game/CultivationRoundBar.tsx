import { usePresentationElapsed } from '../../hooks/usePresentationElapsed';
import { InfoPopover } from './InfoPopover';
import { fmtInt } from '../../lib/format';
import { formatGameNumber } from '../../utils/formatNumber';
import { useState, type CSSProperties } from 'react';
import {
  getCultivationPerRound,
  getCultivationProgress,
  getCultivationRateSources,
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
          '--round-static-width': `${(capped ? 1 : 1 - player.cultivationRoundProgressSec / TIME.cultivationRoundSeconds) * 100}%`,
        } as CSSProperties
      }
    >
      <JadeProgressBar
        label={capped ? '修为已蓄满' : '修炼效率'}
        trackText={`00:${String(Math.ceil(TIME.cultivationRoundSeconds - player.cultivationRoundProgressSec)).padStart(2, '0')}`}
        valueText={`+${formatGameNumber(rate)} / 轮`}
        valueTitle={`+${fmtInt(rate)} / 轮`}
        ratio={
          capped ? 1 : 1 - player.cultivationRoundProgressSec / TIME.cultivationRoundSeconds
        }
      />
    </div>
  );
}
export function CultivationRoundBar({ player }: { player: PlayerState }) {
  const elapsed = usePresentationElapsed();
  if (player.numericVersion === 3) {
    const progress = getCultivationProgress(player);
    const effective = progress.effectivePerRoundMicro;
    const phaseMs = (progress.phaseMs + elapsed) % CULTIVATION_ROUND_MS;

    return (
      <div className="cultivation-round-progress is-precise">

        <JadeProgressBar
          labelPrefix={<InfoPopover label="修为来源详情">
          <b>每轮修为来源</b>
          {getCultivationRateSources(player).map(source => <span key={source.id}>
            {source.name}：{BigInt(source.micro) >= 0n ? '+' : '−'}{formatCultivationMicro((BigInt(source.micro) < 0n ? -BigInt(source.micro) : BigInt(source.micro)).toString())}
          </span>)}
          <span>每轮浮动：100%–110%</span>
          <strong>总计：{formatCultivationMicro(progress.perRoundRange.minMicro)}–{formatCultivationMicro(progress.perRoundRange.maxMicro)}</strong>
        </InfoPopover>}
          label={`修炼效率：${formatCultivationMicro(progress.perRoundRange.minMicro)}–${formatCultivationMicro(progress.perRoundRange.maxMicro)}`}
          trackText={`00:${String(Math.ceil((CULTIVATION_ROUND_MS - phaseMs) / 1000)).padStart(2, '0')}`}
          valueTitle={`当前有效产率 +${exactCultivationMicro(effective)} / 轮`}
          ratio={1 - phaseMs / CULTIVATION_ROUND_MS}
        />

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
