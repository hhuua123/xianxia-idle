import { PhonePages } from '../phone/PhonePages';
import { PhonePanel } from '../phone/PhonePanel';
import { ActionNotice, useActionNotice } from '../game/ActionNotice';
import { GongfaArtwork, GongfaName } from './GongfaArtwork';
import { useRef, useState, useSyncExternalStore } from 'react';
import {
  GONGFA, GONGFA_CONDITIONS, SKILL_CONFIG,
  canEquipGongfa, computeCombatStats, getGongfa, getGongfaLevel,
  getGongfaPayment, getLearnedGongfa, getSkillCapacity, gongfaEffectName, meetsGongfaRealm,
  equipOriginSkill, qiActionQuote, setActiveSkillOrder, togglePassiveSkill,
  type GongfaCategory, type PlayerState,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type SkillCommand } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { AttributeNumber, exactAttribute, formatAttribute } from '../game/AttributeNumber';
import { ScrollModal, SealButton } from '../game';
import { ManualTierBadge, RealmLabel } from '../game/RealmGrade';
import { GongfaFormation } from './GongfaFormation';
import { gongfaNumber } from './GongfaRequirements';
import { GongfaSource } from './GongfaSource';

const tracks = [
  ['origin', '本源心法', 'manual_book.png', 'gongfa_desk_bg.webp'],
  ['attack', '攻击功法', 'manual_sword_manual.png', 'gongfa_moves_bg.webp'],
  ['defense', '防御功法', 'manual_jade_slip.png', 'gongfa_mind_bg.webp'],
] as const;

const effectQualifier: Record<string, string> = {
  chancePp: '触发概率',
  shieldPctMaxHp: '最大生命',
  healPctMaxHp: '最大生命',
  pctActualHpDamage: '实际生命伤害',
  castCapPctMaxHp: '单次上限 · 最大生命',
  capPctSelfAttack: '上限 · 自身攻击',
  nextDamagePct: '下次命中增伤',
};
const effectTiming: Record<NonNullable<Details['form']['effect']>['event'], string> = {
  after_hit: '本招命中后',
  before_hit_test: '本招判定命中前',
  before_damage: '本招伤害结算前',
  after_primary_hp_damage_dealt: '本体攻击造成生命伤害后',
  after_primary_hp_damage_if_surviving: '受到本体攻击的生命伤害且存活时',
  after_enemy_primary_miss: '闪避敌方本体攻击后',
  own_opportunity_start_after_regen_before_control: '自身行动开始，回神后、判定受控前',
  own_opportunity_end_if_alive: '自身行动结束且存活时',
  battle_start: '开战时',
  before_incoming_primary_damage: '承受敌方本体攻击伤害前',
  combat_stat_overlay: '装配后常驻',
};

type Details = NonNullable<ReturnType<typeof getGongfaLevel>>;

function statRows(details: Details): { label: string; value: number; suffix: string; direction?: string }[] {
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
      const effect = form.effect!;
      if (key === 'pct' && effect.kind === 'conditional_damage') return [{ label: '满足条件时，本招伤害', value, suffix: '%', direction: '+' }];
      const name = gongfaEffectName(effect.kind);
      const qualifier = effectQualifier[key];
      const channels = key === 'pp' && effect.channels?.length
        ? `（${effect.channels.map((channel) => channel === 'physical' ? '物理' : '仙术').join('、')}）` : '';
      const window = ['pp', 'pct'].includes(key) && effect.durationOwnOpportunities
        ? ` · 自身 ${effect.durationOwnOpportunities} 次行动`
        : ['pp', 'pct'].includes(key) && effect.durationTargetOpportunities
          ? ` · 目标 ${effect.durationTargetOpportunities} 次行动` : '';
      const unit = key === 'pp' ? ' 个百分点' : key === 'amount' ? '' : '%';
      const direction = ['pp', 'pct'].includes(key) && effect.kind.endsWith('_down') ? '−'
        : ['pp', 'pct'].includes(key) && (effect.kind.endsWith('_up') || effect.kind.startsWith('next_')) ? '+' : '';
      return [{ label: name + channels + (qualifier ? ` · ${qualifier}` : '') + window, value, suffix: unit, direction }];
    }),
  ];
}

function StatComparison({ current, next }: { current: Details; next?: Details }) {
  const upgrades = next && statRows(next);
  return <dl className="gongfa-effects">
    {statRows(current).map(({ label, value, suffix, direction }) => {
      const after = upgrades?.find((entry) => entry.label === label)?.value;
      return <div key={label}><dt>{label}</dt><dd title={after === undefined ? exactAttribute(value) :
        `${exactAttribute(value)} → ${exactAttribute(after)}`}>
        {direction}{formatAttribute(value)}{suffix}
        {after !== undefined && after !== value && <> → {direction}{formatAttribute(after)}{suffix}</>}
      </dd></div>;
    })}
  </dl>;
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
      {gongfaEffectName(effect.kind)} · {effectTiming[effect.event]}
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
      ? `施放本招前，若目标气血不高于 ${condition.targetHpPp}%，本招伤害提高 ${gongfaNumber(details.row.effectValues!.pct!)}%。`
      : `本招结算伤害前，若目标已被破甲或已有物抗降低，本招伤害提高 ${gongfaNumber(details.row.effectValues!.pct!)}%。`}</p>}
  </>;
}

export function GongfaLoadout({ player, onTraining, initialSkillId, initialTrack }: {
  player: PlayerState; onTraining: () => void; initialSkillId?: string | null; initialTrack?: GongfaCategory;
}) {
  const focus = initialSkillId ? getGongfa(initialSkillId) : undefined;
  const [track, setTrack] = useState<GongfaCategory>(focus?.category ?? initialTrack ?? 'origin');
  const [selectedId, setSelectedId] = useState(focus?.id ?? player.skills.originSkillId);
  const [detailOpen, setDetailOpen] = useState(!!focus);
  const [slot, setSlot] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<'evolve' | null>(null);
  const [notice, setNotice] = useActionNotice('');
  const [saving, setSaving] = useState(false);
  const [orderNotice, setOrderNotice] = useActionNotice('');
  const [orderSync, setOrderSync] = useState('');
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const improveTrigger = useRef<HTMLButtonElement>(null);
  const confirmationQuote = useRef<string | null>(null);
  const confirmSucceeded = useRef(false);
  const ordering = useRef(false);
  const upgrading = useRef(false);
  const action = useGameStore((s) => s.skillAction);
  const { activeSkillIds: active, originSkillId: origin, passiveSkillIds: defense, learned } = player.skills;
  const equippedGroups = [
    { category: 'origin', label: '主修', ids: origin ? [origin] : [] },
    { category: 'attack', label: '出战', ids: active },
    { category: 'defense', label: '防御', ids: defense },
  ] as const;
  const capacity = getSkillCapacity(player);
  const roster = GONGFA.filter((skill) => skill.category === track &&
    !!learned[skill.id]);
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
  const select = (id: string, category?: GongfaCategory) => {
    if (category) setTrack(category);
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

  const reorder = async (from: number, to: number) => {
    if (ordering.current || from === to || !active[from] || !active[to]) return false;
    const ids = [...active];
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id);
    ordering.current = true;
    try {
      const result = await settledLocalAction(action({ type: 'order', ids }));
      const moved = result.ok && useGameStore.getState().player.skills.activeSkillIds[to] === id;
      setOrderNotice(moved
        ? `${getGongfa(id)?.name} 移至第 ${to + 1} 位` : result.message);
      setOrderSync(moved && result.pending ? result.message : '');
      return moved;
    } finally {
      ordering.current = false;
    }
  };

  const upgrade = current?.row.upgradeToNextQiCost ?? null;
  const canEvolve = current?.form.tier === 'blue' && current.row.level === current.form.maxLevel && selected?.evolution;
  const next = progress && current && upgrade !== null
    ? getGongfaLevel(current.skill.id, current.form.tier, current.row.level + 1)
    : progress && current && canEvolve ? getGongfaLevel(current.skill.id, canEvolve.targetTier, canEvolve.targetLevel) : undefined;
  const purpleSecond = canEvolve && current && getGongfaLevel(current.skill.id, canEvolve.targetTier, canEvolve.targetLevel + 1);
  const nextCost = upgrade ?? (canEvolve ? canEvolve.spiritQi : null);
  const payment = nextCost === null ? null : getGongfaPayment(player, nextCost);
  const actionRealm = canEvolve ? canEvolve.realmGate : current?.form.realmGate;
  const actionRealmMet = !!actionRealm && meetsGongfaRealm(player.realm.realmId, actionRealm);
  const evolveFunds = !canEvolve || player.sect.contribution >= canEvolve.contribution;
  const [, , , backdrop] = tracks.find(([id]) => id === track)!;

  const panelStats = computeCombatStats(player);
  const baseline = computeCombatStats({
    ...player, skills: { ...player.skills, originSkillId: null, activeSkillIds: [], passiveSkillIds: [] },
  });
  const netBonuses = SKILL_CONFIG.statMeta.filter(({ id }) => panelStats[id] - baseline[id] > 1e-9);
  const upgradedStats = progress && next && selected && equipped(selected.id) && actionRealmMet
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

  return <div className="gongfa-layout"><ActionNotice message={sync.qiActionPending ? '' : sync.qiActionNotice} announceInitial={false}/>
    {player.qiEconomyRulesVersion && sync.qiActionPending && <p role="status" className="gongfa-note">
      {sync.qiActionPending ? '操作待回执 · ' + sync.message : sync.qiActionNotice}
      {sync.qiActionPending && !sync.busy && <button className="gongfa-link" type="button" onClick={() => void syncClient.syncNow()}>查询同步结果</button>}
    </p>}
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
      <div className={`gongfa-stage gongfa-stage-${track}${track !== 'origin' ? ' gongfa-scroll-stage' : ''}`}>
        {track === 'origin' && <img className="gongfa-stage-background" src={`/assets/ui/${backdrop}`} alt="" />}
        {track === 'origin' && <div className="gongfa-origin-stage">
          {origin && <GongfaArtwork skillId={origin} size="main" width="512" height="512" />}
          <div><h2>{origin ? <GongfaName skillId={origin} player={player} /> : '主修位空缺'}</h2><span>主修 · {origin ? '1' : '0'} / 1</span></div>
        </div>}
        {track !== 'origin' && <GongfaFormation player={player} category={track}
          onSelect={select} onConfigure={(index) => setSlot(index)} reorder={reorder} />}
        {track === 'attack' && orderSync && sync.online && sync.pending > 0 && <p className="gongfa-order-announcement" role="status">
          {sync.busy ? sync.message : orderSync}
        </p>}
      </div>
      {track === 'origin' && <div className="gongfa-equipped-overview" aria-label="当前装配">
        {equippedGroups.map(({ category, label, ids }) => <div key={category}>
          <span>{label}</span>
          {ids.length ? ids.map((id) => <button key={id} type="button" className="gongfa-link"
            onClick={() => select(id, category)}><GongfaName skillId={id} player={player} /></button>) : <small>空缺</small>}
        </div>)}
      </div>}
      <div className="gongfa-line gongfa-library-heading">
        <h2>已习功法</h2><span className="gongfa-note">共 {roster.length} 部</span>
      </div>
      <PhonePages label={tracks.find(([id]) => id === track)![1]} key={track}><ul className="gongfa-books gongfa-learned-list">
        {roster.map((skill) => {
          const known = getLearnedGongfa(player, skill.id)!;
          const form = known.form;
          const worn = equipped(skill.id);
          const eligible = canEquipGongfa(player, skill.id, track);
          return <li key={skill.id} data-equipped={worn}>
            <button type="button" className="gongfa-book-select" aria-pressed={detailOpen && selected?.id === skill.id}
              aria-haspopup="dialog" onClick={() => select(skill.id)}>
              <GongfaArtwork skillId={skill.id} size="thumb" width="128" height="128" loading="lazy" />
              <span><strong><GongfaName skillId={skill.id} player={player} /></strong>
                <small>{skill.sectName} · <ManualTierBadge tier={form.tier} /> · {known.row.level}/{form.maxLevel} 层</small>
              </span>
            </button>
            {worn ? <span className="gongfa-equipped-tag">{track === 'origin' ? '主修' : track === 'attack'
              ? `已上阵 · ${['壹','贰','叁'][active.indexOf(skill.id)]}` : '已护持'}</span>
              : <button type="button" className="gongfa-equip-link" disabled={sync.qiActionPending || !eligible}
                onClick={() => {
                  if (track === 'origin') void perform({type:'origin',skillId:skill.id});
                  else if (track === 'attack' && active.length < capacity.attack) void pickSlot(skill.id, active.length);
                  else if (track === 'defense' && defense.length < capacity.defense) void perform({type:'passive',skillId:skill.id});
                  else {setSlot(0);}
                }}>{!eligible ? '待境界' : track === 'origin' ? '主修' : track === 'attack' ? '上阵' : '护持'}</button>}
          </li>;
        })}
      </ul>
      {!roster.length && <div className="gongfa-empty">
        <p className="gongfa-note">可在本门藏书阁兑换秘籍，于纳戒参悟。</p>
        <button className="gongfa-link" type="button" onClick={() => useGameStore.getState().setActiveTab('bag')}>前往纳戒</button>
      </div>}</PhonePages>
    </section>
    <PhonePanel title="修行总览" trigger="修行总览"><aside className="gongfa-surface gongfa-summary">
      <h2>修行总览</h2>
      <dl className="gongfa-effects">
        {netBonuses.map(({ id, name, percent }) => <div key={id}><dt>{name}</dt>
          <dd><AttributeNumber value={panelStats[id] - baseline[id]} signed suffix={percent ? ' 个百分点' : ''} /></dd></div>)}
        <div><dt>圆满收藏</dt><dd>{player.daoCodex.length} 部</dd></div>
      </dl>

      <SealButton className="gongfa-training-link" onClick={onTraining}>前往演武试招</SealButton>
    </aside></PhonePanel>

    <ScrollModal open={detailOpen && !!current}
      title={selected?.name ?? '功法精研'} focusTitle onClose={() => setDetailOpen(false)} className={`gongfa-manual-modal manual-title-${current?.form.tier ?? 'white'}`}>
      {current && selected && <>
        <div className="gongfa-manual-intro">
          {detailOpen && <GongfaArtwork skillId={selected.id} size="main" width="512" height="512" />}
          <div><ManualTierBadge tier={current.form.tier} /><p>{selected.sectName} · {current.row.level}/{current.form.maxLevel} 层</p>
          <p>{selected.intro}</p></div>
        </div>
        <GongfaSource skill={selected} player={player} />
        <p className="gongfa-note">境界门槛 · <RealmLabel realmId={current.form.realmGate} /></p>
        <EffectWindow details={current} />
        <p className="gongfa-level-preview">{!progress ? '初学（第 1 层）效果'
          : next ? canEvolve ? '蓝九层 → 紫一层' : `第 ${current.row.level} 层 → 第 ${next.row.level} 层` : '本阶圆满'}</p>
        {canEvolve && next && <p className="gongfa-note">紫一层沿用蓝九层的战斗参数，之后还能培养 {next.form.maxLevel - next.row.level} 次。</p>}
        <StatComparison current={current} next={canEvolve ? undefined : next} />
        {purpleSecond && next && <>
          <p className="gongfa-level-preview">进阶后预览 · 紫一层 → 紫二层</p>
          <StatComparison current={next} next={purpleSecond} />
        </>}
        {!progress && <>
          <p className="gongfa-level-preview">满层（第 {current.form.maxLevel} 层）效果</p>
          <StatComparison current={getGongfaLevel(selected.id, current.form.tier, current.form.maxLevel)!} />
        </>}
        {upgradeDelta && upgradeDelta.length > 0 && <p className="gongfa-note">装配后人物增量 · {upgradeDelta.map(({ id, name }) =>
          `${name} +${formatAttribute(upgradedStats![id] - panelStats[id])}`).join(' · ')}</p>}
        {plannedStats && equipDelta && equipDelta.length > 0 && <p className="gongfa-note">装配预览 · {equipDelta.map(({ id, name, percent }) =>
          <span key={id}>{name} <AttributeNumber value={plannedStats[id] - panelStats[id]} signed suffix={percent ? ' 个百分点' : ''} />　</span>)}</p>}
        {progress && payment && <p className="gongfa-upgrade-cost">
          消耗 <strong>{gongfaNumber(payment.qiSpent)}</strong> 灵气
          {canEvolve && <> · <strong>{gongfaNumber(canEvolve.contribution)}</strong> 贡献</>}
        </p>}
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
          {progress && payment && <SealButton ref={improveTrigger} className="gongfa-upgrade-button" variant="gold" disabled={saving || sync.qiActionPending || !actionRealmMet || !payment.affordable || !evolveFunds}
            onClick={async () => {
              if (upgrading.current || saving || sync.qiActionPending) return;
              if (!canEvolve) {
                upgrading.current = true;
                setSaving(true);
                try {
                  await perform({type:'upgrade',skillId:selected.id});
                } catch {
                  setNotice('升级结果尚未确认，请稍后核对。');
                } finally {
                  upgrading.current = false;
                  setSaving(false);
                }
                return;
              }
              const type = 'evolve';
              confirmationQuote.current = qiActionQuote(player, {kind:'skill',command:{type,skillId:selected.id}});
              setNotice('');
              confirmSucceeded.current = false;
              setConfirm(type);
            }}>{canEvolve ? '进阶至紫阶' : '升级'}</SealButton>}
        </div>
        {sync.qiActionPending && player.qiEconomyRulesVersion
          ? <p className="gongfa-note" role="status">{sync.qiActionPending ? '操作待回执 · ' + sync.message : sync.qiActionNotice}
            {sync.qiActionPending && !sync.busy && <button className="gongfa-link" type="button" onClick={() => void syncClient.syncNow()}>查询同步结果</button>}
          </p> : null}
      </>}
    </ScrollModal>
    <ScrollModal open={slot !== null} title={`配置第 ${(slot ?? 0) + 1} 槽`} focusTitle onClose={() => setSlot(null)}>
      <div className="gongfa-dialog">
        {slot !== null && GONGFA.filter((skill) => canEquipGongfa(player, skill.id, track)).map((skill) =>
          <div className="gongfa-choice" key={skill.id}><strong><GongfaName skillId={skill.id} player={player} /></strong>
            <SealButton disabled={saving || sync.qiActionPending || (track === 'attack' ? active[slot] === skill.id : !defense.includes(skill.id) && defense.length >= capacity.defense)} onClick={async () => {
              if (track === 'attack') { await pickSlot(skill.id, slot); return; }
              setSaving(true);
              try {
                if ((await perform({type:'passive',skillId:skill.id})).ok) setSlot(null);
              } finally { setSaving(false); }
            }}>
              {track === 'defense' ? defense.includes(skill.id) ? '卸下' : defense.length >= capacity.defense ? '护持位已满' : '装入此槽' : active[slot] === skill.id ? '当前装配' : '装入此槽'}
            </SealButton></div>)}
      </div>
    </ScrollModal>
    <ScrollModal open={confirm !== null} title={confirm === 'evolve' ? '确认功法进阶' : '确认修炼功法'} focusTitle
      onClose={() => { if (!saving) setConfirm(null); }}
      restoreFocus={() => {
        if (!confirmSucceeded.current && improveTrigger.current && !improveTrigger.current.disabled) {
          improveTrigger.current.focus();
        } else document.querySelector<HTMLElement>('.gongfa-manual-modal[open] .scroll-modal-title')?.focus();
      }}>
      {selected && payment && <p><GongfaName skillId={selected.id} player={player} />
        {payment.creditSpent > 0 && <> · 迁移额度先抵扣 {gongfaNumber(payment.creditSpent)}</>}
        <> · 实扣灵气 {gongfaNumber(payment.qiSpent)}</>
        {confirm === 'evolve' && canEvolve && <> · 贡献 {gongfaNumber(canEvolve.contribution)}</>}
      </p>}

      <SealButton variant="gold" disabled={saving || sync.qiActionPending} onClick={async () => {
        if (!selected || !confirm) return;
        const command = {type:confirm,skillId:selected.id};
        const latest = qiActionQuote(useGameStore.getState().player, {kind:'skill',command});
        if (latest !== confirmationQuote.current) {
          setNotice('报价已变化，请重新打开预览。');
          setConfirm(null);
          return;
        }
        setNotice('');
        setSaving(true);
        const result = await perform(command);
        setSaving(false);
        if (result.ok) { confirmSucceeded.current = true; setConfirm(null); }
      }}>{saving ? '正在保存' : '确认'}</SealButton>
    </ScrollModal>
  </div>;
}
