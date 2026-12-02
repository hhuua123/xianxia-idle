import { formatGameNumber } from '../../utils/formatNumber';
import { GameNumber } from '../game/GameNumber';
import { useRef, useState } from 'react';
import {
  computeCombatStats,
  getOriginCultivationMultiplier,
  getPassiveCapacityUsed,
  getSkillCapacity,
  getSkillConfig,
  getSkillUpgradeCost,
  scaleSkillDefinition,
  SKILL_CONFIG,
  SKILLS,
  type PlayerState,
  type SkillDef,
  type SkillTrack,
} from '@xianxia/shared';
import { useGameStore, type SkillCommand } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { fmtInt, fmtMultiplier } from '../../lib/format';
import { JadeProgressBar, ScrollModal, SealButton } from '../game';
import { LoadoutSlots } from './LoadoutSlots';

const tracks = [
  ['origin', '本源心法', 'manual_book.png', 'gongfa_desk_bg.webp'],
  ['active', '出战招式', 'manual_sword_manual.png', 'gongfa_moves_bg.webp'],
  ['passive', '识海秘法', 'manual_jade_slip.png', 'gongfa_mind_bg.webp'],
] as const;

function originEfficiencyAtLevel(player: PlayerState, skillId: string, level: number) {
  return fmtMultiplier(
    getOriginCultivationMultiplier({
      ...player,
      skills: {
        ...player.skills,
        originSkillId: skillId,
        learned: { ...player.skills.learned, [skillId]: { level } },
      },
    }),
  );
}

function skillEffects(skill: SkillDef) {
  return [
    ...SKILL_CONFIG.statMeta.flatMap(({ id, name, percent }) =>
      skill.statBonuses[id]
        ? [
            {
              name,
              value: `+${percent ? fmtInt(skill.statBonuses[id]!) : formatGameNumber(skill.statBonuses[id]!)}${percent ? '%' : ''}`,
              exact: `+${fmtInt(skill.statBonuses[id]!)}${percent ? '%' : ''}`,
            },
          ]
        : [],
    ),
    ...(skill.track === 'active'
      ? [{ name: '神识消耗', value: fmtInt(skill.spiritCost) }]
      : []),
    ...(skill.damageCoefficient
      ? [{ name: '伤害倍率', value: `×${fmtMultiplier(skill.damageCoefficient)}` }]
      : []),
    ...(skill.shieldCoefficient
      ? [{ name: '护盾倍率', value: `×${fmtMultiplier(skill.shieldCoefficient)}` }]
      : []),
    ...(skill.spiritRestore
      ? [{ name: '回神', value: `+${fmtInt(skill.spiritRestore)}` }]
      : []),
    ...(skill.buff
      ? [{ name: SKILL_CONFIG.buffNames[skill.buff], value: `${skill.duration} 回合` }]
      : []),
  ];
}

export function GongfaLoadout({
  player,
  onTraining,
  initialSkillId,
}: {
  player: PlayerState;
  onTraining: () => void;
  initialSkillId?: string | null;
}) {
  const initialSkill = initialSkillId && player.skills.learned[initialSkillId] ? getSkillConfig(initialSkillId) : undefined;
  const [track, setTrack] = useState<SkillTrack>(initialSkill?.track ?? 'origin');
  const [selectedId, setSelectedId] = useState(initialSkill?.id ?? player.skills.originSkillId);
  const [slot, setSlot] = useState<number | null>(null);
  const [upgrading, setUpgrading] = useState(false);
  const [notice, setNotice] = useState('');
  const details = useRef<HTMLDivElement>(null);
  const action = useGameStore((s) => s.skillAction);
  const {
    activeSkillIds: active,
    originSkillId: origin,
    passiveSkillIds: passive,
    learned,
  } = player.skills;
  const available = SKILLS.filter((skill) => learned[skill.id]);
  const library = available.filter((skill) => skill.track === track);
  const selected = library.find((skill) => skill.id === selectedId) ?? library[0];
  const level = selected ? learned[selected.id].level : 0;
  const capacity = getSkillCapacity(player);
  const used = getPassiveCapacityUsed(player);
  const cost = selected ? getSkillUpgradeCost(player, selected.id) : null;
  const indexed = selected ? active.indexOf(selected.id) : -1;
  const effects = selected ? skillEffects(scaleSkillDefinition(selected, level)) : [];
  const nextEffects =
    selected && cost !== null
      ? skillEffects(scaleSkillDefinition(selected, level + 1))
      : [];
  const [, , , backdrop] = tracks.find(([id]) => id === track)!;
  const fullStats = computeCombatStats(player);
  const baseStats = computeCombatStats({
    ...player,
    skills: { ...player.skills, originSkillId: null, passiveSkillIds: [] },
    daoCodex: [],
  });
  const bonuses = SKILL_CONFIG.statMeta.flatMap(({ id, name, percent }) => {
    const delta = Math.floor(fullStats[id]) - Math.floor(baseStats[id]);
    return delta > 0 ? [{ name, delta, percent }] : [];
  });
  const comparison = selected && (
    <dl className="gongfa-effects">
      {selected.track === 'origin' && player.numericVersion !== 3 && (
        <div>
          <dt>主修修炼效率</dt>
          <dd>
            ×{originEfficiencyAtLevel(player, selected.id, level)}
            {cost !== null && (
              <> → ×{originEfficiencyAtLevel(player, selected.id, level + 1)}</>
            )}
          </dd>
        </div>
      )}
      {(cost === null ? effects : nextEffects).map((effect) => {
        const previous = effects.find(({ name }) => name === effect.name);
        return (
          <div key={effect.name}>
            <dt>{effect.name}</dt>
            <dd>
              {cost !== null && (
                <>
                  <span
                    title={previous && 'exact' in previous ? previous.exact : undefined}
                  >
                    {previous?.value ?? '—'}
                  </span>{' '}
                  →{' '}
                </>
              )}
              <span title={'exact' in effect ? effect.exact : undefined}>
                {effect.value}
              </span>
            </dd>
          </div>
        );
      })}
    </dl>
  );
  const select = (id: string) => {
    const skill = getSkillConfig(id);
    if (skill) setTrack(skill.track);
    setSelectedId(id);
  };
  const inspect = (id: string) => {
    select(id);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      details.current?.scrollIntoView({ block: 'start' });
    }
  };
  const perform = (command: SkillCommand) => {
    const result = action(command);
    setNotice(result.message);
    return result;
  };
  const applySlot = (id: string, index: number) => {
    const ids = [...active];
    const previous = ids.indexOf(id);
    if (previous === index) return;
    if (previous >= 0) ids.splice(previous, 1);
    if (previous < 0 && index < ids.length) ids[index] = id;
    else ids.splice(Math.min(index, ids.length), 0, id);
    if (perform({ type: 'order', ids }).ok) {
      select(id);
      setSlot(null);
    }
  };
  const changeTrack = (next: SkillTrack) => {
    setTrack(next);
    setSelectedId(
      next === 'origin'
        ? origin
        : next === 'active'
          ? (active[0] ?? null)
          : (passive[0] ?? null),
    );
    setNotice('');
  };

  return (
    <div className="gongfa-layout">
      <nav className="gongfa-track-tabs" aria-label="功法类别">
        {tracks.map(([id, name, icon]) => (
          <button
            type="button"
            key={id}
            aria-pressed={track === id}
            onClick={() => changeTrack(id)}
          >
            <img src={`/assets/ui/${icon}`} alt="" />
            {name}
          </button>
        ))}
      </nav>
      <section
        className="gongfa-config"
        aria-label={tracks.find(([id]) => id === track)?.[1]}
      >
        <div className={`gongfa-stage gongfa-stage-${track}`}>
          <img className="gongfa-stage-background" src={`/assets/ui/${backdrop}`} alt="" />
          {track === 'origin' && (
            <div className="gongfa-origin-stage">
              {selected ? (
                <>
                  <img src={`/assets/ui/${selected.carrierIcon}`} alt="" />
                  <div>
                    <h2>{selected.name}</h2>
                    <span>
                      {level} 重{origin === selected.id && <b>主修</b>}
                    </span>
                  </div>
                </>
              ) : (
                <p>未习本源心法</p>
              )}
            </div>
          )}
          {track === 'active' && (
            <div className="gongfa-stage-controls">
              <div className="gongfa-line">
                <h3>出战顺序</h3>
                <span>
                  {active.length} / {capacity.active} 槽
                </span>
              </div>
              <LoadoutSlots
                player={player}
                onSelect={(index, id) => (id ? inspect(id) : setSlot(index))}
              />
            </div>
          )}
          {track === 'passive' && (
            <div className="gongfa-stage-controls">
              <JadeProgressBar
                label="识海容量"
                ratio={used / capacity.passive}
                valueText={`${used} / ${capacity.passive}`}
              />
              <div className="gongfa-passive-equipped">
                {passive.map((id) => (
                  <SealButton key={id} variant="ink" onClick={() => inspect(id)}>
                    {getSkillConfig(id)?.name}
                  </SealButton>
                ))}
                {passive.length === 0 && <p className="gongfa-note">尚未装配秘法</p>}
              </div>
            </div>
          )}
        </div>
        <h2 className="gongfa-learned-title">已习功法</h2>
        <ul className="gongfa-books">
          {library.map((skill) => {
            const rank = learned[skill.id].level;
            const status =
              origin === skill.id
                ? '主修'
                : active.includes(skill.id)
                  ? '已出战'
                  : passive.includes(skill.id)
                    ? '已装配'
                    : '';
            return (
              <li key={skill.id}>
                <button
                  type="button"
                  className="gongfa-book-select"
                  aria-pressed={selected?.id === skill.id}
                  onClick={() => inspect(skill.id)}
                >
                  <img src={`/assets/ui/${skill.carrierIcon}`} alt="" />
                  <span>
                    <strong>{skill.name}</strong>
                    <small>
                      {rank}/{SKILL_CONFIG.maxLevel} 重{status && <b>{status}</b>}
                    </small>
                  </span>
                </button>
                <p className="gongfa-note">
                  {skillEffects(scaleSkillDefinition(skill, rank)).map((effect, index) => (
                    <span key={effect.name}>
                      {index > 0 && ' · '}
                      {effect.name}{' '}
                      <span title={'exact' in effect ? effect.exact : undefined}>
                        {effect.value}
                      </span>
                    </span>
                  ))}
                  {skill.track === 'origin' && player.numericVersion !== 3 && (
                    <> · 修炼效率 ×{originEfficiencyAtLevel(player, skill.id, rank)}</>
                  )}
                </p>
                {skill.track === 'active' && (
                  <p className="gongfa-note">{skill.description}</p>
                )}
                {skill.track === 'origin' && origin !== skill.id && (
                  <button
                    type="button"
                    className="gongfa-link"
                    onClick={() => {
                      select(skill.id);
                      perform({ type: 'origin', skillId: skill.id });
                    }}
                  >
                    设为主修<span className="sr-only"> · {skill.name}</span>
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {!library.length && (
          <div className="gongfa-empty">
            <p className="gongfa-note">宗门藏书阁兑换秘籍，于纳戒研习。</p>
            <button
              className="gongfa-link"
              type="button"
              onClick={() => useGameStore.getState().setActiveTab('bag')}
            >
              前往纳戒研习 →
            </button>
          </div>
        )}
      </section>
      <section
        className="gongfa-surface gongfa-detail"
        aria-labelledby="gongfa-detail-title"
      >
        <div className="gongfa-detail-body" ref={details}>
          <h2 id="gongfa-detail-title">功法精研</h2>
          {selected ? (
            <>
              <div className="gongfa-line gongfa-note">
                <span>{tracks.find(([id]) => id === selected.track)?.[1]}</span>
                <span>
                  {level}/{SKILL_CONFIG.maxLevel} 重
                </span>
              </div>
              <h3 className="gongfa-skill-name">{selected.name}</h3>
              <p>{selected.lore}</p>
              {selected.track === 'active' && (
                <p className="gongfa-note">{selected.description}</p>
              )}
              <p className="gongfa-level-preview">
                {cost === null ? '功法圆满' : `第 ${level} 重 → 第 ${level + 1} 重`}
              </p>
              {comparison}
              {cost !== null && (
                <p className="gongfa-note">
                  所需灵气 <GameNumber value={cost} /> · 灵气储备{' '}
                  <GameNumber value={player.spiritQi} />
                </p>
              )}
              {selected.track === 'passive' && (
                <p className="gongfa-note">占用识海容量 {selected.capacityCost}</p>
              )}
              <div className="gongfa-actions">
                {selected.track === 'origin' && (
                  <SealButton
                    onClick={() =>
                      perform({
                        type: 'origin',
                        skillId: origin === selected.id ? null : selected.id,
                      })
                    }
                  >
                    {origin === selected.id ? '卸下' : '设为主修'}
                  </SealButton>
                )}
                {selected.track === 'passive' && (
                  <SealButton
                    onClick={() => perform({ type: 'passive', skillId: selected.id })}
                  >
                    {passive.includes(selected.id) ? '卸下' : '装配'}
                  </SealButton>
                )}
                {selected.track === 'active' &&
                  (indexed >= 0 ? (
                    <>
                      <SealButton
                        variant="ink"
                        onClick={() =>
                          perform({
                            type: 'order',
                            ids: active.filter((id) => id !== selected.id),
                          })
                        }
                      >
                        卸下
                      </SealButton>
                      <SealButton onClick={() => setSlot(indexed)}>换位</SealButton>
                    </>
                  ) : (
                    <SealButton
                      onClick={() => setSlot(Math.min(active.length, capacity.active - 1))}
                    >
                      装配
                    </SealButton>
                  ))}
                <SealButton variant="gold" onClick={() => setUpgrading(true)}>
                  消耗灵气升重
                </SealButton>
              </div>
            </>
          ) : (
            <p className="gongfa-note">从功法库或当前配置中选择一门功法。</p>
          )}
          <div className="gongfa-overview">
            <h3>修行总览</h3>
            <p className="gongfa-note">装配功法与道藏的常驻加成</p>
            <dl className="gongfa-effects">
              {bonuses.map(({ name, delta, percent }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>
                    {percent ? (
                      `+${fmtInt(delta)}%`
                    ) : (
                      <GameNumber value={delta} prefix="+" />
                    )}
                  </dd>
                </div>
              ))}
              {player.numericVersion === 3 ? (
                <div><dt>主修心法</dt><dd>保留战斗属性加成</dd></div>
              ) : (
                <div>
                  <dt>总修炼效率</dt>
                  <dd>×{fmtMultiplier(getOriginCultivationMultiplier(player))}</dd>
                </div>
              )}
              <div>
                <dt>万法归宗</dt>
                <dd>{player.daoCodex.length} 门满重</dd>
              </div>
            </dl>
          </div>
          {notice && (
            <p className="gongfa-note" role="status">
              {notice}
            </p>
          )}
        </div>
        <SealButton className="gongfa-training-link" onClick={onTraining}>
          前往演武试招
        </SealButton>
      </section>
      <ScrollModal
        open={slot !== null}
        title={`配置第 ${(slot ?? 0) + 1} 槽`}
        onClose={() => setSlot(null)}
      >
        {slot !== null && (
          <div className="gongfa-dialog">
            {slot > active.length && (
              <p>出战按连续顺序排列，新招式将装在第 {active.length + 1} 槽。</p>
            )}
            {available
              .filter((skill) => skill.track === 'active')
              .map((skill) => {
                const previous = active.indexOf(skill.id);
                const destination = Math.min(slot, active.length - (previous >= 0 ? 1 : 0));
                return (
                  <div className="gongfa-choice" key={skill.id}>
                    <div>
                      <strong>{skill.name}</strong>
                      {previous >= 0 && (
                        <small>
                          {previous === destination
                            ? `当前位于第 ${previous + 1} 槽`
                            : `当前位于第 ${previous + 1} 槽，装配后将移至第 ${destination + 1} 槽`}
                        </small>
                      )}
                    </div>
                    <SealButton
                      disabled={previous === destination}
                      onClick={() => applySlot(skill.id, destination)}
                    >
                      装配{skill.name}
                    </SealButton>
                  </div>
                );
              })}
            {!available.some((skill) => skill.track === 'active') && (
              <p>于纳戒研习出战秘籍后即可配置。</p>
            )}
            {notice && <p role="status">{notice}</p>}
          </div>
        )}
      </ScrollModal>
      <ScrollModal
        open={upgrading && !!selected}
        title={`升重 · ${selected?.name ?? ''}`}
        onClose={() => setUpgrading(false)}
      >
        {selected && (
          <div className="gongfa-dialog">
            <p>
              {cost === null
                ? `已达 ${level} 重，功法圆满。`
                : `第 ${level} 重 → 第 ${level + 1} 重`}
            </p>
            {cost !== null && (
              <>
                {comparison}
                <p>
                  所需灵气 <GameNumber value={cost} /> · 灵气储备{' '}
                  <GameNumber value={player.spiritQi} />
                </p>
                {player.spiritQi < cost && (
                  <p role="status">
                    灵气不足，还需 <GameNumber value={cost - player.spiritQi} />。
                  </p>
                )}
                <SealButton
                  variant="gold"
                  disabled={player.spiritQi < cost}
                  onClick={() => {
                    const result = perform({ type: 'upgrade', skillId: selected.id });
                    if (result.ok) {
                      setUpgrading(false);
                      if (syncClient.isOnline()) void syncClient.syncNow();
                    }
                  }}
                >
                  确认升重
                </SealButton>
                {notice && <p role="status">{notice}</p>}
              </>
            )}
          </div>
        )}
      </ScrollModal>
    </div>
  );
}
