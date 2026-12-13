import { GameButton, GameStepper } from '../game/GameButton';
import {
  ART,
  SECRET_REALM_DAILY,
  artifactStock,
  getItemConfig,
  type PlayerState,
  type ArtifactIntent,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
export const path = (kind: string, id: number) => `/assets/artifacts/${kind}-${id}.png`;
export const fmt = (n: number) => n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
export const item = (i: number, fire = false) => getItemConfig((fire ? ART.fuel : ART.raw)[i])!.name;
export const description = (desc: string, level: number) =>
  desc
    .replace(/\s/g, '')
    .replace(/\(([\d.]+)\+([\d.]*)[xy]\)/g, (_, n, m) =>
      String(Number((+n + (+m || 1) * (level - 1)).toFixed(4))),
    )
    .replaceAll('H', '最大生命')
    .replaceAll('M', '最大神识')
    .replaceAll('pp', '个百分点');
export const trig = (i: number) =>
  ART.triggers[i].desc + ' · 强度 ' + ART.triggers[i].strength + '% · ' + ART.triggers[i].limit;
export type Ask = (intent: ArtifactIntent, title: string, info?: string) => void;

export function Materials({
  p,
  cost,
  fire = false,
  change,
}: {
  p: PlayerState;
  cost: number[];
  fire?: boolean;
  change?: (v: number[]) => void;
}) {
  const stock = artifactStock(p, fire ? ART.fuel : ART.raw);
  return (
    <div className="fb-materials">
      {stock.map((n, i) => (
        <div key={i} data-low={n < cost[i]}>
          <img src={path('material', i + (fire ? 4 : 0))} alt="" />
          <span>
            {item(i, fire)}
            <small>
              {n} / {cost[i]}
            </small>
          </span>
          {change && (
            <GameStepper
              compact
              name={item(i)}
              min={0}
              max={2}
              value={cost[i]}
              change={(next) => change(cost.map((v, j) => (i === j ? next : v)))}
            />
          )}
          {n < cost[i] && (
            <GameButton
              skin="link"
              className="fb-source"
              onClick={() => {
                useGameStore.getState().setActiveTab('map');
                useGameStore.setState({ artifactSource: (['ice', 'fire', 'dragon', 'shadow'] as const)[i] });
              }}
            >
              {SECRET_REALM_DAILY.realms[i].name} ›
            </GameButton>
          )}
        </div>
      ))}
    </div>
  );
}

export const statLabels = {
  health: '生命',
  attack: '攻击',
  spirit: '神识',
  qiRecovery: '回神',
  physicalResist: '物抗',
  magicResist: '仙抗',
  speed: '速度',
  crit: '暴击',
};
export const statKeys = Object.keys(statLabels) as (keyof typeof statLabels)[];
