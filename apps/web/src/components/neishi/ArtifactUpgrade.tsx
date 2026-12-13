import {
  ART,
  artifactName,
  artifactStock,
  artifactUpgradeCost,
  computeCombatStats,
  resourceUnits,
  qiV2MinArray,
  type ArtifactIntent,
  type ArtifactInstance,
  type PlayerState,
} from '@xianxia/shared';
import { ArrowRight } from 'lucide-react';
import { description, fmt, item, path, statKeys, statLabels } from './ArtifactParts';
import './artifactUpgrade.css';

type Upgrade =
  | Extract<ArtifactIntent, { type: 'strength' }>
  | { type: 'ascend' | 'skill' | 'passive'; id: number };
export function isUpgrade(c: ArtifactIntent): c is Upgrade {
  return c.type === 'strength' || c.type === 'ascend' || c.type === 'skill' || c.type === 'passive';
}
type Price = { stones: number; qi: number; iron: number };
function Costs({ p, x, c, quote }: { p: PlayerState; x: ArtifactInstance; c: Upgrade; quote: Price | null }) {
  // A rejected preflight has no receipt. The shared price still lets the player see shortfalls.
  const [stones, qi = 0, iron = 0] =
    c.type === 'ascend' ? [ART.ascendPrices[x.grade]] : artifactUpgradeCost(x, c.type);
  const cost = quote ?? { stones, qi, iron };
  const stock = artifactStock(p);
  const raw =
    c.type === 'strength' ? c.raw : c.type === 'ascend' ? ART.raw.map(() => ART.ascendSets[x.grade]) : [];
  const resources = [
    {
      name: '灵石',
      icon: '/assets/lobby_v2/icons/stat_spirit_stone.png',
      need: cost.stones,
      have: resourceUnits(p.resources.spiritStone),
    },
    { name: '灵气', icon: '/assets/lobby_v2/icons/stat_qi.png', need: cost.qi, have: p.spiritQi },
    {
      name: '玄铁',
      icon: '/assets/system/pool_iron.webp',
      need: cost.iron,
      have: resourceUnits(p.resources.iron),
    },
    ...raw.map((need, i) => ({ name: item(i), icon: path('material', i), need, have: stock[i] })),
  ].filter((row) => row.need > 0);
  if (c.type === 'strength' && x.grade > 0)
    resources.push({
      name: ART.spirits[x.grade],
      icon: path('spirit', x.grade),
      need: 1,
      have: p.artifacts.spirits[x.grade],
    });
  const array = qiV2MinArray(cost.qi);
  return (
    <section aria-label="所需资源">
      <div className="fu-head">
        <b>本次消耗</b>
        <small>需要</small>
        <small>持有</small>
      </div>
      {resources.map(({ name, icon, need, have }) => (
        <div className="fu-resource" key={name} data-short={have < need}>
          <span>
            <img src={icon} alt="" />
            {name}
          </span>
          <b>{fmt(need)}</b>
          <span>{fmt(have)}</span>
        </div>
      ))}
      {p.spiritQi < cost.qi && array && p.spiritArrayLevel < array && (
        <small>聚灵阵升至 {array} 级可容纳所需灵气</small>
      )}
    </section>
  );
}
function Effect({ text, prior }: { text: string; prior: string }) {
  const values = prior.match(/\d+(?:\.\d+)?%?/g) ?? [];
  return (
    <>
      {text
        .split(/(\d+(?:\.\d+)?%?)/g)
        .map((part, i) => (i % 2 && values[(i - 1) / 2] !== part ? <strong key={i}>{part}</strong> : part))}
    </>
  );
}
export function ArtifactUpgrade({
  p,
  x,
  c,
  after,
  quote,
}: {
  p: PlayerState;
  x: ArtifactInstance;
  c: Upgrade;
  after?: PlayerState;
  quote: Price | null;
}) {
  const kind = c.type;
  const training = kind === 'skill' || kind === 'passive';
  const ability =
    kind === 'skill' ? ART.skills[x.skill] : kind === 'passive' ? ART.passives[x.passive] : null;
  const level = kind === 'skill' ? x.level : x.passiveLevel;
  const icon = training ? path(kind, x[kind]) : path('form', x.form);
  const current = training ? level + ' 级' : ART.grades[x.grade] + '阶 +' + x.plus;
  const target = training
    ? level + 1 + ' 级'
    : kind === 'ascend'
      ? ART.grades[x.grade + 1] + '阶 +0'
      : ART.grades[x.grade] + '阶 +' + (x.plus + 1);
  const worn = (player: PlayerState) =>
    computeCombatStats({ ...player, artifacts: { ...player.artifacts, equipped: x.id } });
  // Random rune generation is authoritative. Quote only the known body delta.
  const projected =
    after && kind === 'strength' && !x.runes.length
      ? {
          ...after,
          artifacts: {
            ...after.artifacts,
            list: after.artifacts.list.map((v) => (v.id === x.id ? { ...v, runes: x.runes } : v)),
          },
        }
      : after;
  const showStats = projected && (kind === 'strength' || kind === 'passive');
  const before = showStats ? worn(p) : null;
  const next = showStats ? worn(projected) : null;
  const changes = statKeys.filter((k) => before && next && before[k] !== next[k]);
  const precision = (n: number, k: (typeof statKeys)[number]) =>
    before && next && fmt(before[k]) === fmt(next[k])
      ? n.toLocaleString('zh-CN', { maximumFractionDigits: 6 })
      : fmt(n);
  const unlock =
    kind === 'strength'
      ? (x.grade
          ? ({
              [ART.progression.purpleTrainAt]: '双槽可修至四级',
              [ART.progression.masterAt]: '双槽可修至五级，神通五级后可选分支',
            } as Record<number, string>)
          : ({
              [ART.progression.runeAt]: '凝出首条随机蓝纹，以下仅计本体增益',
              [ART.progression.passiveAt]: '开放被动觉醒 · 首选免费',
              [ART.progression.skillAt]: '开放神通觉醒 · 首选免费',
              [ART.progression.masterAt]: '开放更多搭配，双槽可修至三级',
            } as Record<number, string>))[x.plus + 1]
      : undefined;
  const from = ability ? description(ability.desc, level) : '';
  const to = ability ? description(ability.desc, level + 1) : '';
  return (
    <div className="fu-upgrade">
      <header>
        <img src={icon} alt="" />
        <div>
          <div className="fu-name">
            <b>{ability?.name ?? artifactName(x)}</b>
            {training && <small>{artifactName(x)}</small>}
          </div>
          <div className="fu-level">
            {current}
            <ArrowRight size={19} />
            <strong>{target}</strong>
          </div>
        </div>
      </header>
      {ability && (
        <section className="fu-effects" aria-label="效果对比">
          <div>
            <span>当前</span>
            <p>{from}</p>
          </div>
          <div>
            <span>升级后</span>
            <p>
              <Effect text={to} prior={from} />
            </p>
          </div>
          {kind === 'skill' && level === 4 && <small>升至五级后可在重塑中免费初选分支</small>}
        </section>
      )}
      {unlock && <strong>{unlock}</strong>}
      {kind === 'ascend' && (
        <section className="fu-ascend">
          <b>
            器纹槽　{x.runes.length} → {x.runes.length + 1}
          </b>
          <p>新增一条蓝纹，开放全被动和触发，赠一次免费重塑。</p>
        </section>
      )}
      {before && next && changes.length > 0 && (
        <section aria-label="属性对比">
          <div className="fu-subhead">
            <b>佩戴此件时的属性变化</b>
            {next.power !== before.power && <strong>战力 +{fmt(next.power - before.power)}</strong>}
          </div>
          <div className="fb-deltas">
            {changes.map((k) => (
              <span key={k}>
                <b>{statLabels[k]}</b>
                <i>{precision(before[k], k)}</i>
                <ArrowRight size={14} />
                <strong>{precision(next[k], k)}</strong>
              </span>
            ))}
          </div>
        </section>
      )}
      <Costs x={x} p={p} c={c} quote={quote} />
    </div>
  );
}
