import { useState } from 'react';
import {
  GONGFA, GONGFA_ALTERNATE_SOURCES, GONGFA_CONDITIONS, SECTS, SKILL_CONFIG,
  canEquipGongfa, computeCombatStats, getGongfa, getGongfaArt, getGongfaLevel,
  getGongfaPayment, getLearnedGongfa, getSkillCapacity, gongfaEffectName, meetsGongfaRealm,
  equipOriginSkill, setActiveSkillOrder, togglePassiveSkill,
  type GongfaCategory, type GongfaDefinition, type PlayerState, type SectId,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type SkillCommand } from '../../stores/gameStore';
import { AttributeNumber, exactAttribute, formatAttribute } from '../game/AttributeNumber';
import { GameNumber, ScrollModal, SealButton } from '../game';
import { ManualTierBadge, RealmLabel } from '../game/RealmGrade';
import { LoadoutSlots } from './LoadoutSlots';

const tracks = [
  ['origin', '本源心法', 'manual_book.png', 'gongfa_desk_bg.webp'],
  ['attack', '攻击功法', 'manual_sword_manual.png', 'gongfa_moves_bg.webp'],
  ['defense', '防御功法', 'manual_jade_slip.png', 'gongfa_mind_bg.webp'],
] as const;

const effectValues: Record<string, [string, string]> = {
  pp: ['概率属性', ' 个百分点'], chancePp: ['触发概率', '%'], pct: ['效果强度', '%'],
  amount: ['神识回复', ''], shieldPctMaxHp: ['护盾 · 最大生命', '%'],
  healPctMaxHp: ['治疗 · 最大生命', '%'], pctActualHpDamage: ['基于实际生命伤害', '%'],
  castCapPctMaxHp: ['单次上限 · 最大生命', '%'], capPctSelfAttack: ['上限 · 自身攻击', '%'],
  nextDamagePct: ['下次命中增伤', '%'],
};
const sourceNames: Record<string, string> = {
  city_focus_inheritance: '天川城商肆',
  fair_star_chart_inheritance: '天川集市',
  wanderer_clear_mind_inheritance: '散修游商',
  wanderer_armor_break_inheritance: '散修游商',
  forbidden_floor5_star_chart_inheritance: '宗门禁地第五层',
};
type Details = NonNullable<ReturnType<typeof getGongfaLevel>>;

function statRows(details: Details) {
  const { row, form } = details;
  const bonuses = { ...row.flatStats, ...(form.effect?.kind === 'constant_evade' ? { evade: row.effectValues?.pp } : {}) };
  return [
    ...SKILL_CONFIG.statMeta.flatMap(({ id, name, percent }) => bonuses[id] === undefined
      ? [] : [{ label: name, value: bonuses[id]!, suffix: percent ? ' 个百分点' : '' }]),
    ...(row.originPercent ? [{
      label: row.originPercent.stat === 'health' ? '生命乘区' : '攻击乘区',
      value: row.originPercent.pp, suffix: '%',
    }] : []),
    ...(row.damageCoefficient ? [{ label: '伤害倍率', value: row.damageCoefficient * 100, suffix: '%' }] : []),
    ...Object.entries(row.effectValues ?? {}).flatMap(([key, value]) => {
      if (key === 'pp' && form.effect?.kind === 'constant_evade') return [];
      const [label, suffix] = effectValues[key];
      return [{ label, value, suffix }];
    }),
  ];
}

function StatComparison({ current, next }: { current: Details; next?: Details }) {
  const upgrades = next && statRows(next);
  return <dl className="gongfa-effects">
    {statRows(current).map(({ label, value, suffix }) => {
      const after = upgrades?.find((entry) => entry.label === label)?.value;
      return <div key={label}><dt>{label}</dt><dd title={after === undefined ? exactAttribute(value) :
        `${exactAttribute(value)} → ${exactAttribute(after)}`}>
        {formatAttribute(value)}{suffix}
        {after !== undefined && after !== value && <> → {formatAttribute(after)}{suffix}</>}
      </dd></div>;
    })}
  </dl>;
}

function SkillSource({ skill }: { skill: GongfaDefinition }) {
  const source = skill.acquisition;
  const alternates = [...new Set(GONGFA_ALTERNATE_SOURCES.filter((entry) =>
    skill.sectId !== 'common' && entry.skillBySect[skill.sectId] === skill.id,
  ).map((entry) => sourceNames[entry.offerId]))];
  return <p className="gongfa-note">
    来源 · {source.route === 'initial_character_grant' ? '初入修行传授'
      : source.route === 'join_sect_direct_teaching' ? `拜入${skill.sectName}传授`
      : `${skill.sectName}藏经阁 · ${source.priceContribution} 贡献`}
    {alternates.length > 0 && <> · {alternates.join('、')}</>}
  </p>;
}

function EffectWindow({ details }: { details: Details }) {
  const { form } = details;
  const effect = form.effect;
  const condition = effect?.predicate ? GONGFA_CONDITIONS[effect.predicate] : undefined;
  const own = effect?.durationOwnOpportunities ?? effect?.windowOwnOpportunities;
  const target = effect?.durationTargetOpportunities ?? effect?.windowTargetOpportunities;
  return <>
    {form.damageWeights && <p className="gongfa-note">
      物理 {form.damageWeights.physical * 100}% / 仙术 {form.damageWeights.magic * 100}% · 神识 {form.spiritCost} · 冷却 {form.cooldown} 次自身机会
    </p>}
    {form.cooldown && <p className="gongfa-note">第 1 次施法后，第 {form.cooldown + 1} 次可再次施放。</p>}
    {effect && <p className="gongfa-note">
      {gongfaEffectName(effect.kind)}
      {own && ` · 后续 ${own} 次自身行动机会`}
      {target && ` · 后续 ${target} 次目标行动机会`}
      {effect.shieldLifetimeEnemyOpportunities && ` · 护盾持续 ${effect.shieldLifetimeEnemyOpportunities} 次敌方行动机会`}
      {effect.icd && ` · 内置冷却 ${effect.icd} 次自身机会`}
      {effect.uses && ` · 每场 ${effect.uses} 次`}
      {effect.charges && ` · 生效 ${effect.charges} 次`}
      {effect.opportunities && ` · 自身第 ${effect.opportunities.join('、')} 次行动结束`}
      {effect.battleHealCapPctMaxHp && ` · 每场至多治疗 ${effect.battleHealCapPctMaxHp}% 最大生命`}
      {effect.battleShieldGeneratedCapPctMaxHp && ` · 每场至多新增 ${effect.battleShieldGeneratedCapPctMaxHp}% 最大生命的护盾`}
      {effect.enemyMaxHpCapPp && ` · 反震至多 ${effect.enemyMaxHpCapPp}% 敌方最大生命`}
      {effect.channels && ` · 适用${effect.channels.map((channel) => channel === 'physical' ? '物理' : '仙术').join('、')}`}
      {effect.thresholdHpPp && ` · 气血不高于 ${effect.thresholdHpPp}%`}
      {effect.thresholdSpiritPp && ` · 神识不低于 ${effect.thresholdSpiritPp}%`}
    </p>}
    {condition && <p className="gongfa-note">{condition.sample === 'before_cast'
      ? `施法前取样 · 目标当前生命 ≤ ${condition.targetHpPp}% 时增伤。`
      : '本次伤害结算前取样 · 目标须已有物抗降低（包括旧破甲）。'}</p>}
  </>;
}

export function GongfaLoadout({ player, onTraining, initialSkillId }: {
  player: PlayerState; onTraining: () => void; initialSkillId?: string | null;
}) {
  const focus = initialSkillId ? getGongfa(initialSkillId) : undefined;
  const [track, setTrack] = useState<GongfaCategory>(focus?.category ?? 'origin');
  const [librarySect, setLibrarySect] = useState<'learned' | 'common' | SectId>('learned');
  const [selectedId, setSelectedId] = useState(focus?.id ?? player.skills.originSkillId);
  const [detailOpen, setDetailOpen] = useState(!!focus);
  const [slot, setSlot] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<'upgrade' | 'evolve' | null>(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const action = useGameStore((s) => s.skillAction);
  const { activeSkillIds: active, originSkillId: origin, passiveSkillIds: defense, learned } = player.skills;
  const capacity = getSkillCapacity(player);
  const roster = GONGFA.filter((skill) => skill.category === track &&
    (librarySect === 'learned' ? !!learned[skill.id] : skill.sectId === librarySect));
  const selected = selectedId ? getGongfa(selectedId) : roster[0];
  const current = selected && (getLearnedGongfa(player, selected.id) ?? getGongfaLevel(selected.id, selected.manualTier, 1));
  const progress = !!selected && learned[selected.id];
  const gateMet = !!current && meetsGongfaRealm(player.realm.realmId, current.form.realmGate);
  const equipped = (id: string) => origin === id || active.includes(id) || defense.includes(id);

  const perform = async (command: SkillCommand) => {
    const result = await settledLocalAction(action(command));
    setNotice(result.message);
    return result;
  };
  const select = (id: string) => {
    setSelectedId(id);
    setNotice('');
    setDetailOpen(true);
  };
  const pickSlot = async (id: string, index: number) => {
    const ids = [...active];
    const from = ids.indexOf(id);
    if (from === index) return;
    if (from >= 0) ids.splice(from, 1);
    if (from < 0 && index < ids.length) ids[index] = id;
    else ids.splice(Math.min(index, ids.length), 0, id);
    if ((await perform({ type: 'order', ids })).ok) {
      setSelectedId(id);
      setSlot(null);
    }
  };

  const upgrade = current?.row.upgradeToNextQiCost ?? null;
  const canEvolve = current?.form.tier === 'blue' && current.row.level === current.form.maxLevel && selected?.evolution;
  const next = current && upgrade !== null
    ? getGongfaLevel(current.skill.id, current.form.tier, current.row.level + 1)
    : current && canEvolve ? getGongfaLevel(current.skill.id, 'purple', 1) : undefined;
  const nextCost = upgrade ?? (canEvolve ? canEvolve.spiritQi : null);
  const payment = nextCost === null ? null : getGongfaPayment(player, nextCost);
  const evolveRealm = !canEvolve || meetsGongfaRealm(player.realm.realmId, canEvolve.realmGate);
  const evolveFunds = !canEvolve || player.sect.contribution >= canEvolve.contribution;
  const [, , , backdrop] = tracks.find(([id]) => id === track)!;

  const panelStats = computeCombatStats(player);
  const baseline = computeCombatStats({
    ...player, skills: { ...player.skills, originSkillId: null, activeSkillIds: [], passiveSkillIds: [] },
  });
  const netBonuses = SKILL_CONFIG.statMeta.filter(({ id }) => panelStats[id] - baseline[id] > 1e-9);
  const upgradedStats = progress && next && selected && equipped(selected.id) && evolveRealm
    ? computeCombatStats({ ...player, skills: { ...player.skills, learned: {
      ...learned, [selected.id]: { level: next.row.level, manualTier: next.form.tier },
    } } }) : null;
  const upgradeDelta = upgradedStats && SKILL_CONFIG.statMeta.filter(({ id }) => upgradedStats[id] > panelStats[id] + 1e-9);
  const plannedEquip = detailOpen && selected && progress && gateMet && !equipped(selected.id)
    ? selected.category === 'origin' ? equipOriginSkill(player, selected.id)
      : selected.category === 'defense' ? togglePassiveSkill(player, selected.id)
        : setActiveSkillOrder(player, [...active.slice(0, capacity.attack - 1), selected.id])
    : null;
  const plannedStats = plannedEquip?.ok && computeCombatStats(plannedEquip.nextState);
  const equipDelta = plannedStats && SKILL_CONFIG.statMeta.filter(({ id }) => Math.abs(plannedStats[id] - panelStats[id]) > 1e-9);

  return <div className="gongfa-layout">
    <nav className="gongfa-track-tabs" aria-label="功法类别">
      {tracks.map(([id, name, icon]) => (
        <button type="button" key={id} aria-pressed={track === id} onClick={() => {
          setTrack(id);
          setSelectedId(null);
          setNotice('');
        }}><img src={`/assets/ui/${icon}`} alt="" />{name}</button>
      ))}
    </nav>
    <section className="gongfa-config" aria-label={tracks.find(([id]) => id === track)?.[1]}>
      <div className={`gongfa-stage gongfa-stage-${track}`}>
        <img className="gongfa-stage-background" src={`/assets/ui/${backdrop}`} alt="" />
        {track === 'origin' && <div className="gongfa-origin-stage">
          {origin && <img src={getGongfaArt(origin, 'thumb')} alt="" width="128" height="128" />}
          <div><h2>{origin ? getGongfa(origin)?.name : '主修位空缺'}</h2><span>主修 · {origin ? '1' : '0'} / 1</span></div>
        </div>}
        {track === 'attack' && <div className="gongfa-stage-controls">
          <div className="gongfa-line"><h3>出战顺序</h3><span>{active.length} / {capacity.attack} 槽</span></div>
          <LoadoutSlots player={player} onSelect={(index, id) => id ? select(id) : setSlot(index)}
            move={(index, delta) => pickSlot(active[index], index + delta)} />
        </div>}
        {track === 'defense' && <div className="gongfa-stage-controls">
          <div className="gongfa-line"><h3>防御装配</h3><span>{defense.length} / {capacity.defense} 槽</span></div>
          <div className="gongfa-passive-equipped">
            {defense.map((id) => <SealButton key={id} variant="ink" onClick={() => select(id)}>{getGongfa(id)?.name}</SealButton>)}
            {!defense.length && <p className="gongfa-note">防御位空缺</p>}
          </div>
        </div>}
      </div>
      <div className="gongfa-line gongfa-library-heading">
        <h2>{librarySect === 'learned' ? '已习功法' : '传承图鉴'}</h2>
        <label className="gongfa-note">法库 <select aria-label="功法法库" value={librarySect}
          onChange={(event) => setLibrarySect(event.currentTarget.value as typeof librarySect)}>
          <option value="learned">我的功法</option>
          <option value="common">散修启蒙</option>
          {SECTS.map((sect) => <option value={sect.id} key={sect.id}>{sect.name}</option>)}
        </select></label>
      </div>
      <ul className="gongfa-books">
        {roster.map((skill) => {
          const known = getLearnedGongfa(player, skill.id);
          const form = known?.form ?? skill.forms[0];
          const text = !known ? '未参悟' : !meetsGongfaRealm(player.realm.realmId, form.realmGate)
            ? '已传承 · 待境界' : equipped(skill.id) ? track === 'origin' ? '主修' : '已装配' : '已学未装配';
          return <li key={skill.id}>
            <button type="button" className="gongfa-book-select" aria-pressed={detailOpen && selected?.id === skill.id}
              aria-haspopup="dialog" onClick={() => select(skill.id)}>
              <img src={getGongfaArt(skill.id, 'thumb')} alt="" width="128" height="128" loading="lazy" />
              <span><strong>{skill.name}</strong><small>
                <ManualTierBadge tier={form.tier} />{known ? ` ${known.row.level}/${form.maxLevel} 层` : ''} · {text}
              </small></span>
            </button>
          </li>;
        })}
      </ul>
      {!roster.length && <div className="gongfa-empty">
        <p className="gongfa-note">可在本门藏经阁兑换秘籍，于纳戒参悟。</p>
        <button className="gongfa-link" type="button" onClick={() => useGameStore.getState().setActiveTab('bag')}>前往纳戒</button>
      </div>}
    </section>
    <aside className="gongfa-surface gongfa-summary">
      <h2>修行总览</h2>
      <dl className="gongfa-effects">
        {netBonuses.map(({ id, name, percent }) => <div key={id}><dt>{name}</dt>
          <dd><AttributeNumber value={panelStats[id] - baseline[id]} signed suffix={percent ? ' 个百分点' : ''} /></dd></div>)}
        <div><dt>圆满收藏</dt><dd>{player.daoCodex.length} 部</dd></div>
      </dl>
      {notice && <p role="status" className="gongfa-note">{notice}</p>}
      <SealButton className="gongfa-training-link" onClick={onTraining}>前往演武试招</SealButton>
    </aside>

    <ScrollModal open={detailOpen && !!current}
      title={selected?.name ?? '功法精研'} focusTitle onClose={() => setDetailOpen(false)} className="gongfa-manual-modal">
      {current && selected && <>
        <div className="gongfa-manual-intro">
          <img src={getGongfaArt(selected.id, 'main')} alt="" width="512" height="512" />
          <div><ManualTierBadge tier={current.form.tier} /><p>{selected.sectName} · {current.row.level}/{current.form.maxLevel} 层</p>
          <p>{selected.intro}</p></div>
        </div>
        <SkillSource skill={selected} />
        <p className="gongfa-note">境界门槛 · <RealmLabel realmId={current.form.realmGate} /></p>
        <EffectWindow details={current} />
        <p className="gongfa-level-preview">{next ? canEvolve ? '蓝九层 → 紫一层' : `第 ${current.row.level} 层 → 第 ${next.row.level} 层` : '本阶圆满'}</p>
        <StatComparison current={current} next={next} />
        {upgradeDelta && upgradeDelta.length > 0 && <p className="gongfa-note">装配后人物增量 · {upgradeDelta.map(({ id, name }) =>
          `${name} +${formatAttribute(upgradedStats![id] - panelStats[id])}`).join(' · ')}</p>}
        {plannedStats && equipDelta && equipDelta.length > 0 && <p className="gongfa-note">装配预览 · {equipDelta.map(({ id, name, percent }) =>
          <span key={id}>{name} <AttributeNumber value={plannedStats[id] - panelStats[id]} signed suffix={percent ? ' 个百分点' : ''} />　</span>)}</p>}
        {progress && payment && <>
          <p className="gongfa-note">本次灵气 <GameNumber value={payment.cost} />
            {payment.creditSpent > 0 && <> · 迁移额度 <GameNumber value={payment.creditSpent} /> · 实扣灵气 <GameNumber value={payment.qiSpent} /></>}
            {canEvolve && <> · 贡献 {canEvolve.contribution} · <RealmLabel realmId={canEvolve.realmGate} /></>}
          </p>
          {payment.qiSpent > payment.poolCapacity && <p className="gongfa-note">实扣灵气超过当前池容量 {payment.poolCapacity.toLocaleString('zh-CN')}，需先提升聚灵阵。</p>}
        </>}
        <div className="gongfa-actions">
          {progress && gateMet && selected.category === 'origin' && <SealButton onClick={() =>
            perform({ type: 'origin', skillId: origin === selected.id ? null : selected.id })}>
            {origin === selected.id ? '卸下' : '设为主修'}
          </SealButton>}
          {progress && gateMet && selected.category === 'defense' && <SealButton
            disabled={!defense.includes(selected.id) && defense.length >= capacity.defense}
            onClick={() => perform({ type: 'passive', skillId: selected.id })}>
            {defense.includes(selected.id) ? '卸下' : defense.length >= capacity.defense ? '防御位已满' : '装配'}
          </SealButton>}
          {progress && gateMet && selected.category === 'attack' && <>
            {active.includes(selected.id) && <SealButton variant="ink" onClick={() => perform({
              type: 'order', ids: active.filter((id) => id !== selected.id),
            })}>卸下</SealButton>}
            {!active.includes(selected.id) ? <SealButton onClick={() => pickSlot(selected.id, Math.min(active.length, capacity.attack - 1))}>
              {active.length >= capacity.attack ? `替换第 ${capacity.attack} 槽` : '装配'}
            </SealButton> : <SealButton onClick={() => setSlot(active.indexOf(selected.id))}>选择该槽功法</SealButton>}
          </>}
          {progress && payment && <SealButton variant="gold" disabled={!gateMet || !payment.affordable || !evolveRealm || !evolveFunds}
            onClick={() => { setNotice(''); setConfirm(canEvolve ? 'evolve' : 'upgrade'); }}>{canEvolve ? '进阶至紫阶' : '消耗灵气升层'}</SealButton>}
        </div>
        {notice && <p className="gongfa-note" role="status">{notice}</p>}
      </>}
    </ScrollModal>
    <ScrollModal open={slot !== null} title={`配置第 ${(slot ?? 0) + 1} 槽`} focusTitle onClose={() => setSlot(null)}>
      <div className="gongfa-dialog">
        {slot !== null && GONGFA.filter((skill) => canEquipGongfa(player, skill.id, 'attack')).map((skill) =>
          <div className="gongfa-choice" key={skill.id}><strong>{skill.name}</strong>
            <SealButton disabled={active[slot] === skill.id} onClick={() => pickSlot(skill.id, slot)}>
              {active[slot] === skill.id ? '当前装配' : '装入此槽'}
            </SealButton></div>)}
      </div>
    </ScrollModal>
    <ScrollModal open={confirm !== null} title={confirm === 'evolve' ? '确认功法进阶' : '确认修炼功法'} focusTitle onClose={() => { if (!saving) setConfirm(null); }}>
      {selected && payment && <p>{selected.name} · 实扣灵气 <GameNumber value={payment.qiSpent} />
        {payment.creditSpent > 0 && <> · 迁移额度 <GameNumber value={payment.creditSpent} /></>}
        {confirm === 'evolve' && canEvolve && <> · 贡献 {canEvolve.contribution}</>}
      </p>}
      {notice && <p role="status">{notice}</p>}
      <SealButton variant="gold" disabled={saving} onClick={async () => {
        if (!selected || !confirm) return;
        setNotice('');
        setSaving(true);
        const result = await perform({ type: confirm, skillId: selected.id });
        setSaving(false);
        if (result.ok) setConfirm(null);
      }}>{saving ? '正在保存' : '确认'}</SealButton>
    </ScrollModal>
  </div>;
}
