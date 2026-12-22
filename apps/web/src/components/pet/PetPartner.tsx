import { GameButton } from '../game/GameButton';
import { AttributeNumber } from '../game/AttributeNumber';
import { usePhone } from '../phone/PhonePages';
import { useState, type ReactNode } from 'react';
import { PET_CONFIG, COMBAT_STAT_IDS, SKILL_CONFIG, petV3Node, petV3Panel, petV3GoldCount, petV3Aptitudes, petV3Qualified, petV3EmperorBonus, getPetBattleInput } from '@xianxia/shared';
import { GameNumber, ScrollModal } from '../game';
import {
  APTITUDE_INFO, SPECIES_COPY, aptitudeBonusText, bloodStageInfo, petRealmOf, realmPeriodName, speciesAssist, stageRealmCap,
} from '../../lib/petPresentation';
import { AptitudeChip, BloodTag, PetPortrait, PetRealmTag, PotentialSeal, type PetEntry, type PetYard } from './PetBits';

const SPECIES_NAME = { wolf: '狼', snake: '蛇', ape: '猿', tiger: '虎', turtle: '龟', peng: '鹏' } as const;
export const speciesName = (id: keyof typeof SPECIES_NAME) => SPECIES_NAME[id];

/** 灵兽袋：所有实例、出战、锁定、容量。 */
export function PetRoster({ yard, selectedId, onSelect, onAcquire }: {
  yard: PetYard; selectedId: number | null; onSelect: (petId: number) => void; onAcquire: () => void;
}) {
  const empty = Math.max(0, yard.capacity - yard.owned.length);
  return (
    <nav className="pet-roster" aria-label="灵兽袋">
      <header className="pet-roster-head">
        <h2>灵兽袋</h2>
        <span className="pet-roster-cap" aria-label={`容量 ${yard.owned.length}/${yard.capacity}`}>{yard.owned.length}<small>/{yard.capacity}</small></span>
      </header>
      <p className="pet-roster-hint">只有出战的一只参与战斗</p>
      <ul className="pet-roster-list">
        {yard.owned.map(({ pet, form }) => {
          const active = yard.activePetId === pet.petId;
          return (
            <li key={pet.petId}>
              <GameButton skin="custom" type="button" className="pet-roster-item" aria-pressed={selectedId === pet.petId} onClick={() => onSelect(pet.petId)}
                aria-label={`${form.formName} #${pet.petId}${pet.nickname ? `（${pet.nickname}）` : ''} ${realmPeriodName(pet.v3 ? petV3Node(pet.v3.node).realmId : petRealmOf(pet), pet.v3 ? petV3Node(pet.v3.node).periodIndex : pet.periodIndex)}${active ? ' 出战中' : ''}${pet.locked ? ' 已锁定' : ''}`}>
                <PetPortrait speciesId={pet.speciesId} bloodStage={pet.bloodStage} size="thumb" alt="" />
                <span className="pet-roster-text">
                  <strong>{form.formName}</strong>
                  <small>#{pet.petId}{pet.nickname ? ` · ${pet.nickname}` : ''}</small>
                  <span className="pet-roster-tags"><BloodTag stage={pet.bloodStage} compact /><PetRealmTag pet={pet} /></span>
                </span>
                <span className="pet-roster-flags" aria-hidden="true">
                  {active && <span className="pet-flag pet-flag--active">战</span>}
                  {pet.locked && <span className="pet-flag pet-flag--lock">锁</span>}
                </span>
              </GameButton>
            </li>
          );
        })}
        {Array.from({ length: empty }, (_, i) => (
          <li key={`empty-${i}`}>
            <GameButton skin="custom" type="button" className="pet-roster-item pet-roster-empty" aria-label="空位 收服新灵兽" onClick={onAcquire}>
              <span className="pet-roster-empty-mark" aria-hidden="true">＋</span>
              <span className="pet-roster-text"><strong>空位</strong><small>收服新灵兽</small></span>
            </GameButton>
          </li>
        ))}
      </ul>
      {empty === 0 && <p className="pet-roster-hint">灵兽袋已满：主人境界提升后扩容，或灵解多余灵兽</p>}
    </nav>
  );
}

/** 四形态道途：当前、已历、未至（预览）。 */
export function PetPath({ entry, codex }: { entry: PetEntry; codex: string[] }) {
  const { pet } = entry;
  return (
    <ol className="pet-path" aria-label="血脉道途">
      {[1, 2, 3, 4].map((stage) => {
        const form = PET_CONFIG.forms.find((f) => f.speciesId === pet.speciesId && f.bloodStage === stage)!;
        const state = stage < pet.bloodStage ? 'past' : stage === pet.bloodStage ? 'current' : 'future';
        const cap = stageRealmCap(stage);
        return (
          <li key={stage} className="pet-path-step" data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
            <PetPortrait speciesId={pet.speciesId} bloodStage={stage as 1} size="thumb" alt="" preview={state === 'future'} />
            <span className="pet-path-name">{form.formName}</span>
            <span className="pet-path-meta"><BloodTag stage={stage} compact /> <small>至{cap.label}</small></span>
            {state === 'future' && <span className="pet-path-note">{codex.includes(`${pet.speciesId}:${stage}`) ? '曾收录' : '预览'}</span>}
          </li>
        );
      })}
    </ol>
  );
}

export function PetHero({ entry, yard, busy, onActive, onLock, onDispose, cultivationActions }: {
  entry: PetEntry; yard: PetYard; busy: boolean;
  onActive: () => void; onLock: () => void; onDispose: () => void; cultivationActions?: ReactNode;
}) {
  const { pet, form } = entry;
  const active = yard.activePetId === pet.petId;
  const copy = SPECIES_COPY[pet.speciesId];
  const stage = bloodStageInfo(pet.bloodStage);
  const potential = pet.v3 ? (['imperial','emperor','king'] as const).find(tier=>petV3Qualified(pet.v3!,tier)) : undefined;
  return (
    <section className="pet-hero" aria-labelledby="pet-hero-name" data-blood={stage.tone}>
      <div className="pet-hero-stage" data-potential={potential}>
        <span className="pet-hero-halo" aria-hidden="true" />
        <PetPortrait key={form.portraitKey} speciesId={pet.speciesId} bloodStage={pet.bloodStage} alt={`${form.formName}头像`} className="pet-hero-portrait" />
        {potential && <img className="pet-potential-aura" src={`/assets/pets/v3/aura-${potential}.png`} alt={`${potential==='king'?'王':potential==='emperor'?'皇':'帝'}级潜能光圈`} width="384" height="384"/>}
        {active && <span className="pet-hero-stamp" aria-hidden="true">出战</span>}
      </div>
      <div className="pet-hero-id">
        <p className="pet-hero-kicker">{speciesName(pet.speciesId)}系 · {copy.role} · #{pet.petId}</p>
        <h2 id="pet-hero-name">{form.formName}</h2>
        {pet.nickname && <p className="pet-hero-nick">昵称「{pet.nickname}」</p>}
        <div className="pet-hero-tags">
          <PetRealmTag pet={pet} />
          <BloodTag stage={pet.bloodStage} />
          {pet.king && <PotentialSeal kind="king" active />}
          {pet.emperor && <PotentialSeal kind="emperor" active />}
          {pet.v3 && petV3Qualified(pet.v3,'imperial') && <PotentialSeal kind="imperial" active />}
        </div>
        <p className="pet-hero-motto">{copy.motto}</p>
        <div className="pet-hero-actions">
          <GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary" disabled={busy} onClick={onActive}
            aria-pressed={active}>{active ? '撤下休整' : '设为出战'}</GameButton>
          <GameButton skin="secondary" fit type="button" className="pet-btn" disabled={busy} onClick={onLock} aria-pressed={pet.locked}>
            {pet.locked ? '解除锁定' : '锁定'}
          </GameButton>
          <GameButton skin="link" fit type="button" className="pet-btn pet-btn--quiet" disabled={busy || !!pet.v3 && (active || pet.locked)} onClick={onDispose}>{pet.v3 ? '解灵' : '灵解 / 放生'}</GameButton>
        </div>
        {cultivationActions}
        {!active && <p className="pet-hero-note">{pet.v3 ? '未出战 · 已激活的皇级共契仍生效' : '未出战：战斗效果与光环当前不生效。换宠需在战斗外进行。'}</p>}
      </div>
    </section>
  );
}

const STAT_ROWS = [
  ['health', '生命'], ['attack', '攻击'], ['accuracy', '命中'], ['crit', '暴击'], ['physicalResist', '物抗'], ['magicResist', '仙抗'],
] as const;

/** 战斗属性、来源与助攻说明。数值全部来自 getPetYard 的 panel/sources/aura。 */
export function PetCombatCard({ entry, active }: { entry: PetEntry; active: boolean }) {
  const phone = usePhone();
  const [open, setOpen] = useState(false);
  const { pet, panel, sources, aura } = entry;
  const assist = speciesAssist(pet.speciesId);
  const copy = SPECIES_COPY[pet.speciesId];
  const realm = petRealmOf(pet);
  const auraNow = assist.auraFor(realm);
  if (pet.v3) {
    const stats = petV3Panel(pet.v3, pet.bloodStage, pet.speciesId);
    const aptitudes = petV3Aptitudes(pet.v3, pet.bloodStage, pet.speciesId);
    const bonus = petV3EmperorBonus(pet.v3, pet.speciesId);
    const name = (id: string) => id === 'defense' ? '物抗、仙抗' : SKILL_CONFIG.statMeta.find(s => s.id === id)?.name ?? id;
    const number = (n: number) => n.toLocaleString('zh-CN', {maximumFractionDigits: 3});
    return <section className="pet-card pet-combat" aria-labelledby="pet-combat-title">
      <header className="pet-card-head"><h3 id="pet-combat-title">战斗之能</h3><span className={`pet-chip ${active ? 'pet-chip--on' : ''}`}>{active ? '出战生效中' : '未出战'}</span></header>
      <dl className="pet-stats">{phone ? <>
        {SKILL_CONFIG.statMeta.map(({id,name,percent}) => <div key={id}><dt>{name}</dt>
          <dd><AttributeNumber value={stats[id]} suffix={percent ? '%' : ''} /></dd></div>)}
        <div className="pv-gold"><dt>金资质</dt><dd>{petV3GoldCount(pet.v3)} / {COMBAT_STAT_IDS.length}</dd></div>
      </> : STAT_ROWS.map(([id,label]) => <div key={id}><dt>{label}</dt><dd><GameNumber value={stats[id]} suffix={id === 'accuracy' || id === 'crit' ? '%' : ''}/></dd></div>)}</dl>
      <GameButton skin="link" fit type="button" className="pet-link pet-sources-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>查看全部属性与战斗说明</GameButton>
      <div className="pet-assist"><p className="pet-assist-line"><span className="pet-assist-cycle">独立参战 · 速度 <b>{number(stats.speed)}</b></span><span aria-hidden="true">→</span><span>{assist.skillName} · <span className="pet-dmg" data-channel={assist.channelTone}>{assist.channel}</span></span></p>
        <p><span className="pet-assist-label">皇级共契</span>{bonus.fraction > 0 ? <>宿主{name(bonus.stat)} +{number(bonus.fraction*100)}% · 同属性取最高</> : '未激活'}</p></div>
      <ScrollModal scrollBody open={open} focusTitle onClose={()=>setOpen(false)} title="灵兽属性与战斗说明" className="pet-modal pet-v3">      <div className="pet-v3-attributes"><table className="pv-stats"><thead><tr><th>属性</th><th>当前面板</th><th>成长资质</th></tr></thead><tbody>{COMBAT_STAT_IDS.map(id => <tr key={id}><th>{name(id)}</th><td>{number(stats[id])}</td><td>{number(aptitudes[id])}</td></tr>)}</tbody></table><p className="pet-footnote">面板包含境界成长、资质、已解锁血脉天赋和自身潜能。灵兽不继承主人的装备与功法属性。</p></div>
<div className="pet-assist">        <p><span className="pet-assist-label">神通施展</span>首次普攻；神通消耗 {getPetBattleInput(pet).skillSpiritCost} 神识，伤害为普攻的 135%，至少间隔两次自身行动。</p>
        <p><span className="pet-assist-label">物种辅助</span>{['snake','ape','turtle','peng'].includes(pet.speciesId) ? '神通触发：' : ''}{copy.effect}</p>
        <p><span className="pet-assist-label">皇级共契</span>{bonus.fraction > 0 ? <>宿主{name(bonus.stat)} +{number(bonus.fraction*100)}% · 同属性取最高</> : '未激活 · 八条金资质后开启'}</p>
      <p className="pet-battle-rules">灵兽拥有独立神识与回神，按自身速度出手，也会成为敌方目标。退场停止自身攻击与辅助，皇级共契持续生效；战后恢复。</p></div></ScrollModal>
    </section>;
  }
  return (
    <section className="pet-card pet-combat" aria-labelledby="pet-combat-title" data-inactive={!active || undefined}>
      <header className="pet-card-head">
        <h3 id="pet-combat-title">战斗之能</h3>
        <span className={`pet-chip ${active ? 'pet-chip--on' : ''}`}>{active ? '出战生效中' : '未出战 · 不生效'}</span>
      </header>
      <dl className="pet-stats">
        {STAT_ROWS.map(([id, label]) => (
          <div key={id}>
            <dt>{label}</dt>
            <dd><GameNumber value={panel[id]} suffix={id === 'accuracy' || id === 'crit' ? '%' : ''} /></dd>
          </div>
        ))}
      </dl>
      <GameButton skin="link" fit type="button" className="pet-link pet-sources-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '收起属性来源' : '查看属性来源'}
      </GameButton>
      {open && (
        <ul className="pet-sources">
          <li>境界底数：{realmPeriodName(sources.representativeNode.realmId, sources.representativeNode.periodIndex)}裸属性
            （生命 <GameNumber value={sources.realmStats.health} />、攻击 <GameNumber value={sources.realmStats.attack} />）</li>
          <li>灵兽折算：生命 {sources.baseHealthPct}% · 攻击 {sources.baseAttackPct}% · 抗性 {sources.baseResistancePct}%</li>
          <li>形态系数：×{sources.shapeMultiplier}（{bloodStageInfo(pet.bloodStage).name}）</li>
          <li>血脉加成：+{sources.bloodBonusPct}%（血脉 {pet.blood}/100）</li>
          <li>资质：{(Object.keys(APTITUDE_INFO) as (keyof typeof APTITUDE_INFO)[]).map((a) => (
            <span key={a} className="pet-source-apt">{APTITUDE_INFO[a].name}<AptitudeChip level={sources.aptitudeLevels[a]} />{aptitudeBonusText(a, sources.aptitudeLevels[a])}</span>
          ))}</li>
          <li>王级潜能：{pet.king ? `攻击、生命 ×${sources.kingAttackHealthMultiplier}` : '未激活'}</li>
          <li className="pet-muted">灵兽不继承主人的装备、功法、灵根、称号与临时增益。</li>
        </ul>
      )}
      <div className="pet-assist">
        <p className="pet-assist-line">
          <span className="pet-assist-cycle">独立参战 · 速度为主人的 <b>{assist.speedPct}%</b></span>
          <span aria-hidden="true">→</span>
          <span>{assist.skillName} <b>{assist.multiplier}</b> 灵兽攻击 · <span className="pet-dmg" data-channel={assist.channelTone}>{assist.channel}</span></span>
        </p>
        <p><span className="pet-assist-label">物种辅助</span>每出手 {assist.effectEvery} 次：{copy.effect}</p>
        <p data-off={!aura || undefined}>
          <span className="pet-assist-label">皇级光环</span>
          {aura ? <>已生效：{auraNow}</>
            : pet.emperor ? <>本境界无光环（金丹起生效）</>
            : <>未激活 · {assist.auraText.replace('皇级光环：', '')}</>}
        </p>
      </div>
      <p className="pet-battle-rules">
        灵兽在阵中占一个阵位，按速度独立出手，也会被敌方选为目标；无神识池。
        灵兽倒下或主人倒下时退出当场战斗（光环与余效随之消散），战后满血归来，不会死亡。
      </p>
    </section>
  );
}
