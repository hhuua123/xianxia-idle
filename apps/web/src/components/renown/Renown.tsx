import { useLayoutEffect, useRef, useState } from 'react';
import {
  RENOWN,
  RENOWN_RANKS,
  TRIAL_CONFIG,
  SECRET_REALMS,
  VISIT_RULES,
  renownRank,
} from '@xianxia/shared';
import { useGameStore, settledLocalAction } from '../../stores/gameStore';
import { GameButton, ScrollModal, SealButton } from '../game';
import './renown.css';

function range(values: readonly number[]) {
  return Math.min(...values) + '～' + Math.max(...values);
}
const ways = [
  ['宗门悬赏', range(Object.values(RENOWN.bounties)), '每份按境界结算，每日刷新'],
  ['宗门大比', RENOWN.tournament.sect.join(' / '), '参赛、前八、冠军，取最高档'],
  ['川国大比', RENOWN.tournament.chuanguo.join(' / '), '参赛、前八、冠军，取最高档'],
  ['论剑台', TRIAL_CONFIG.arena.stages.map((s) => s.reputation).join(' / '), '练气、筑基、金丹各派首胜'],
  ['秘境首领', range(RENOWN.bosses), '川国地图各处守关首胜'],
  ['问鼎碑', range(RENOWN.tower), '第 10 至 90 层，每十层首通'],
  ['宗门禁地', range(RENOWN.forbidden), '内围各层首通'],
  [
    '洞府来客',
    range(
      [VISIT_RULES.tea, VISIT_RULES.duelLoss, ...Object.values(VISIT_RULES.gains)].filter((n) => n > 0),
    ),
    `声望满 ${RENOWN_RANKS[2].at} 后应帖、奉茶或切磋`,
  ],
  ['击退截杀', range(SECRET_REALMS.map((r) => r.ambushBonus.reputation)), '在野外击退敌对宗门执法弟子'],
];
export const seal = (i: number) => '/assets/renown/seal-' + i + '.png';

export function Renown({ onClose }: { onClose: () => void }) {
  const p = useGameStore((s) => s.player),
    equip = useGameStore((s) => s.equipPlayerTitle);
  const [guide, showGuide] = useState(false),
    [note, tell] = useState(''),
    [busy, setBusy] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const index = renownRank(p.reputation),
    rank = RENOWN_RANKS[index],
    next = RENOWN_RANKS[index + 1];
  const wearingArenaTitle = TRIAL_CONFIG.arena.stages.some((stage) => stage.title === p.equippedTitleId);
  const percent = next ? ((p.reputation - rank.at) / (next.at - rank.at)) * 100 : 100;
  useLayoutEffect(() => {
    const container = list.current,
      current = container?.children[index];
    if (container && current) {
      const offset = current.getBoundingClientRect().top - container.getBoundingClientRect().top;
      container.scrollTop += offset - (container.clientHeight - current.clientHeight) / 2;
    }
  }, [index, guide]);
  async function wear() {
    setBusy(true);
    try {
      const result = await settledLocalAction(equip(rank.title));
      tell(result.ok ? '已佩戴「' + rank.title + '」' : result.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <ScrollModal
      open
      scene
      closePosition="top-right"
      title="川国声望"
      className="renown-dialog"
      onClose={onClose}
    >
      <div className="renown-sheet">
        <div className="rn-banner">
          <img src={seal(index)} alt="" />
          <div>
            <small>川 国　·　第 {index + 1} 阶</small>
            <h3>{rank.title}</h3>
            <b>{p.reputation.toLocaleString('zh-CN')}</b>
            {next && ' / ' + next.at.toLocaleString('zh-CN')}
          </div>
          <div className="rn-meter">
            <i style={{ width: percent + '%' }} />
          </div>
          <p>
            {next
              ? '还差 ' +
                (next.at - p.reputation).toLocaleString('zh-CN') +
                ' 声望，晋为「' +
                next.title +
                '」'
              : '已达川国最高名望'}
          </p>
        </div>
        <div className="rn-content">
          <nav className="rn-tabs" aria-label="名望详情">
            <GameButton skin="custom" aria-pressed={!guide} onClick={() => showGuide(false)}>
              名望待遇
            </GameButton>
            <GameButton skin="custom" aria-pressed={guide} onClick={() => showGuide(true)}>
              如何扬名
            </GameButton>
          </nav>
          {guide ? (
            <div className="rn-list">
              {ways.map(([name, count, why]) => (
                <div className="rn-line" key={name}>
                  <div>
                    <b>{name}</b>
                    <small>{why}</small>
                  </div>
                  <strong>+{count}</strong>
                </div>
              ))}
            </div>
          ) : (
            <ol className="rn-list" ref={list}>
              {RENOWN_RANKS.map(({ title, at, benefit }, i) => (
                <li
                  className="rn-line"
                  key={title}
                  aria-current={i === index ? 'step' : undefined}
                  data-locked={i > index}
                >
                  <img src={seal(i)} alt="" />
                  <div>
                    <b>{title}</b>
                    <small>{benefit}</small>
                  </div>
                  <strong>{i === index ? '当前' : at.toLocaleString('zh-CN')}</strong>
                </li>
              ))}
            </ol>
          )}
        </div>
        <footer className="rn-footer">
          <p role="status">
            {note ||
              (index
                ? wearingArenaTitle
                  ? '换下论剑称号会失去其修为加成，声望待遇常驻。'
                  : '换称号也保留声望待遇。'
                : `声望永久累计，达到 ${RENOWN_RANKS[1].at} 即可佩戴首个名望称号。`)}
          </p>
          {index > 0 && (
            <SealButton disabled={busy || p.equippedTitleId === rank.title} onClick={() => void wear()}>
              {p.equippedTitleId === rank.title ? '已佩戴' : '佩戴称号'}
            </SealButton>
          )}
        </footer>
      </div>
    </ScrollModal>
  );
}
