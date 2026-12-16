import { GongfaEffects } from './GongfaEffects';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { PhonePages } from '../phone/PhonePages';
import { PhonePanel } from '../phone/PhonePanel';
import { ActionNotice, useActionNotice } from '../game/ActionNotice';
import { GongfaArtwork, GongfaName } from './GongfaArtwork';
import { useRef, useState, useSyncExternalStore } from 'react';
import {
  GONGFA, SKILL_CONFIG,
  canEquipGongfa, computeCombatStats, getGongfa, getGongfaLevel,
  getGongfaPayment, getLearnedGongfa, getSkillCapacity, meetsGongfaRealm,
  equipOriginSkill, qiActionQuote, setActiveSkillOrder, togglePassiveSkill,
  type GongfaCategory, type PlayerState,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type SkillCommand } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { AttributeNumber, formatAttribute } from '../game/AttributeNumber';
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
  const payment = nextCost === null ? null : getGongfaPayment(player, nextCost, !canEvolve);
  const actionRealm = canEvolve ? canEvolve.realmGate : current?.form.realmGate;
  const actionRealmMet = !!actionRealm && meetsGongfaRealm(player.realm.realmId, actionRealm);
  const evolveFunds = !canEvolve || player.sect.contribution >= canEvolve.contribution;
  const slots = track === 'origin' ? (origin ? [origin] : []) : track === 'attack' ? active : defense;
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

  // A transient grid child would shift every column during each upgrade.
  const pendingReview = player.qiEconomyRulesVersion && sync.qiActionPending && !sync.busy
    ? <ActionStatus>
        <span>升级结果待确认</span>
      </ActionStatus> : null;
  return <div className="gongfa-layout"><ActionNotice message={sync.qiActionPending ? '' : sync.qiActionNotice} announceInitial={false}/>
    {!detailOpen && pendingReview}
    <nav className="gongfa-track-tabs" aria-label="功法类别">
      {tracks.map(([id, name, icon]) => (
        <GameButton skin="custom" type="button" key={id} aria-pressed={track === id} onClick={() => {
          setTrack(id);
          setSelectedId(null);
          setNotice('');
        }}><img src={`/assets/ui/${icon}`} alt="" />{name}</GameButton>
      ))}
    </nav>
    <section className="gongfa-config" aria-label={tracks.find(([id]) => id === track)?.[1]}>
      <div className={`gongfa-stage gongfa-stage-${track}${track !== 'origin' ? ' gongfa-scroll-stage' : ''}`}>
        {track === 'origin' && <img className="gongfa-stage-background" src={`/assets/ui/${backdrop}`} alt="" />}
        {track === 'origin' && <div className="gongfa-origin-stage">
          {origin && <GongfaArtwork skillId={origin} size="main" width="512" height="512" />}
          <div><h2>{origin ? <GongfaName skillId={origin} player={player} /> : '主修位空缺'}</h2><span>主修 · {origin ? '1' : '0'} / 1</span>
            <GameButton type="button" skin="secondary" fit className="gf-origin-switch" onClick={()=>setSlot(0)}>
              {origin ? '更换主修' : '选择主修'}
            </GameButton>
          </div>
        </div>}
        {track !== 'origin' && <GongfaFormation player={player} category={track}
          onSelect={select} onConfigure={(index) => setSlot(index)} reorder={reorder} />}
        {track === 'attack' && orderSync && sync.online && sync.pending > 0 && <ActionStatus waiting={sync.busy}>
          {sync.busy ? sync.message : orderSync}
        </ActionStatus>}
      </div>
      {track === 'origin' && <div className="gongfa-equipped-overview" aria-label="当前装配">
        {equippedGroups.map(({ category, label, ids }) => <div key={category}>
          <span>{label}</span>
          {ids.length ? ids.map((id) => <GameButton skin="link" fit key={id} type="button" className="gongfa-link"
            onClick={() => select(id, category)}><GongfaName skillId={id} player={player} /></GameButton>) : <small>空缺</small>}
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
            <GameButton skin="custom" type="button" className="gongfa-book-select" aria-pressed={detailOpen && selected?.id === skill.id}
              aria-haspopup="dialog" onClick={() => select(skill.id)}>
              <GongfaArtwork skillId={skill.id} size="thumb" width="128" height="128" loading="lazy" />
              <span><strong><GongfaName skillId={skill.id} player={player} /></strong>
                <small>{skill.sectName} · <ManualTierBadge tier={form.tier} /> · {known.row.level}/{form.maxLevel} 层</small>
              </span>
            </GameButton>
            {worn ? <span className="gongfa-equipped-tag">{track === 'origin' ? '主修' : track === 'attack'
              ? `已上阵 · ${['壹','贰','叁'][active.indexOf(skill.id)]}` : '已护持'}</span>
              : !eligible ? <span className="gongfa-note">待境界</span> : null}
          </li>;
        })}
      </ul>
      {!roster.length && <div className="gongfa-empty">
        <p className="gongfa-note">可在本门藏书阁兑换秘籍，于纳戒参悟。</p>
        <GameButton skin="link" fit className="gongfa-link" type="button" onClick={() => useGameStore.getState().setActiveTab('bag')}>前往纳戒</GameButton>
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
          <p className="gongfa-note">境界门槛 · <RealmLabel realmId={current.form.realmGate} /></p></div>
        </div>
        <p className="gongfa-level-preview">{!progress ? '初学（第 1 层）效果'
          : next ? canEvolve ? '蓝九层 → 紫一层' : `第 ${current.row.level} 层 → 第 ${next.row.level} 层` : '本阶圆满'}</p>
        {canEvolve && next && <p className="gongfa-note">紫一层沿用蓝九层的战斗参数，之后还能培养 {next.form.maxLevel - next.row.level} 次。</p>}
        <GongfaEffects current={current} next={canEvolve ? undefined : next} />
        {purpleSecond && next && <>
          <p className="gongfa-level-preview">进阶后预览 · 紫一层 → 紫二层</p>
          <GongfaEffects current={next} next={purpleSecond} />
        </>}
        {!progress && <>
          <p className="gongfa-level-preview">满层（第 {current.form.maxLevel} 层）效果</p>
          <GongfaEffects current={getGongfaLevel(selected.id, current.form.tier, current.form.maxLevel)!} />
        </>}
        <p className="gongfa-note gf-intro">{selected.intro}</p>
        <GongfaSource skill={selected} player={player} />
        {upgradeDelta && upgradeDelta.length > 0 && <p className="gongfa-note">装配后人物增量 · {upgradeDelta.map(({ id, name }) =>
          `${name} +${formatAttribute(upgradedStats![id] - panelStats[id])}`).join(' · ')}</p>}
        {plannedStats && equipDelta && equipDelta.length > 0 && <p className="gongfa-note">装配预览 · {equipDelta.map(({ id, name, percent }) =>
          <span key={id}>{name} <AttributeNumber value={plannedStats[id] - panelStats[id]} signed suffix={percent ? ' 个百分点' : ''} />　</span>)}</p>}
        {progress && payment && <p className="gongfa-upgrade-cost">
          消耗 <strong>{gongfaNumber(payment.qiSpent)}</strong> 灵气
          {canEvolve && <> · <strong>{gongfaNumber(canEvolve.contribution)}</strong> 贡献</>}
        </p>}
        <div className="gongfa-actions">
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
        {pendingReview}
      </>}
    </ScrollModal>
    <ScrollModal open={slot !== null} title={track === 'origin' ? '主修心法' : `配置第 ${(slot ?? 0) + 1} 槽`}
      focusTitle onClose={() => setSlot(null)}>
      <div className="gongfa-dialog">
        {slot !== null && roster.filter(skill => canEquipGongfa(player, skill.id, track)).map(skill => {
          const here = slots[slot] === skill.id;
          const otherDefense = track === 'defense' && !here && defense.includes(skill.id);
          const full = track === 'defense' && !here && defense.length >= capacity.defense;
          return <div className="gongfa-choice" key={skill.id}>
            <strong><GongfaName skillId={skill.id} player={player} />
              {here && <small className="gf-current"> · 当前装配</small>}
            </strong>
            <SealButton disabled={saving || sync.qiActionPending || otherDefense || full} onClick={async () => {
              setSaving(true);
              try {
                if (track === 'attack' && !here) { await pickSlot(skill.id, slot); return; }
                const result = await perform(track === 'origin'
                  ? { type: 'origin', skillId: here ? null : skill.id }
                  : track === 'attack' ? { type: 'order', ids: active.filter(id => id !== skill.id) }
                  : { type: 'passive', skillId: skill.id });
                if (result.ok) setSlot(null);
              } finally { setSaving(false); }
            }}>
              {here ? '卸下' : otherDefense ? '已护持' : full ? '护持位已满' : track === 'origin' ? '设为主修' : '装入此槽'}
            </SealButton>
          </div>;
        })}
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
