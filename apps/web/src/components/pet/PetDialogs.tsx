import { ConfirmButton } from '../game/ConfirmButton';
import { GameChoice } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { PET_APTITUDES, PET_CONFIG, PET_V3, petV3Node, queryPetOffer, type PetSpecies, type PlayerState } from '@xianxia/shared';
import { ScrollModal } from '../game';
import {
  APTITUDE_INFO, APTITUDE_LEVEL_NAMES, SPECIES_COPY, bloodStageInfo, petReason, realmPeriodName, speciesAssist, stageRealmCap,
} from '../../lib/petPresentation';
import type { PetReceipt } from '../../services/petActions';
import { AptitudeChip, BloodTag, GrantList, OfferCost, PetPortrait, PetRealmTag, StatDelta, type PetEntry, type PetOffer } from './PetBits';
import type { Sacrifice } from './PetGrowth';
import { speciesName } from './PetPartner';

/** 通用二次确认：确认时展示的就是将要提交的报价。 */
export function PetConfirm({ open, title, offer, player, busy, confirmLabel, onConfirm, onClose, children, danger = false }: {
  open: boolean; title: string; offer: PetOffer | null; player: PlayerState; busy: boolean; confirmLabel: string;
  onConfirm: () => void; onClose: () => void; children?: ReactNode; danger?: boolean;
}) {
  const command = offer?.action.command;
  const risk = command?.type === 'breakthrough'
    ? command.sacrifice.type === 'pet' ? 'permanent' : 'change'
    : 'none';
  return (
    <ScrollModal open={open} title={title} onClose={onClose} className="pet-modal">
      {offer && (
        <div className="pet-confirm">
          {children}
          <h4 className="pet-confirm-h">本次消耗</h4>
          <OfferCost offer={offer} player={player} />
          {Object.keys(offer.grant).length > 0 && <p>获得：<GrantList grant={offer.grant} /></p>}
          {offer.count === 0 && <p className="pet-error">{petReason(offer.stopReason ?? offer.plan.missing[0])}</p>}
          <div className="pet-confirm-actions">
            <GameButton skin="secondary" fit type="button" className="pet-btn" onClick={onClose}>取消</GameButton>
            <ConfirmButton risk={risk} resetKey={JSON.stringify(command)} skin={danger?"danger":"primary"} fit className={`pet-btn ${danger ? 'pet-btn--danger' : 'pet-btn--primary'}`} disabled={busy || offer.count === 0} onClick={onConfirm}>
              {busy ? '提交中…' : confirmLabel}
            </ConfirmButton>
          </div>
        </div>
      )}
    </ScrollModal>
  );
}

export function BreakthroughConfirmBody({ entry, offer, sacrifice, sacrificeEntry }: {
  entry: PetEntry; offer: PetOffer; sacrifice: Sacrifice; sacrificeEntry?: PetEntry;
}) {
  const next = offer.plan.preview!;
  const nextStage = (entry.pet.bloodStage + 1) as 2;
  return (
    <>
      <div className="pet-confirm-evolve">
        <figure><PetPortrait speciesId={entry.pet.speciesId} bloodStage={entry.pet.bloodStage} size="thumb" alt="" /><figcaption>{entry.form.formName}</figcaption></figure>
        <span aria-hidden="true" className="pet-arrow">→</span>
        <figure><PetPortrait speciesId={entry.pet.speciesId} bloodStage={nextStage} size="thumb" alt="" preview /><figcaption>{next.form.formName}</figcaption></figure>
      </div>
      <p>#{entry.pet.petId} 将进入 {realmPeriodName(stageRealmCap(nextStage).realmId, 0)}，形态升为 <BloodTag stage={nextStage} />。培养进度与血脉清零，保留资质、潜能、锁定与出战。</p>
      <p className="pet-confirm-sac">祭材：{sacrifice.type === 'fragments'
        ? `兽印碎片 ×${PET_CONFIG.blood.sacrificeFragments[entry.pet.bloodStage - 1]}`
        : <>献祭 <b>{sacrificeEntry?.form.formName} #{sacrifice.petId}</b>（此兽将永久消失，不返还任何资源）</>}</p>
    </>
  );
}

/** 灵解 / 放生：展示目标实例、会失去的成长、可得回收与禁止原因。 */
export function PetDisposeDialog({ entry, player, active, busy, onClose, onSubmit }: {
  entry: PetEntry | null; player: PlayerState; active: boolean; busy: boolean; onClose: () => void; onSubmit: (offer: PetOffer) => void;
}) {
  const [mode, setMode] = useState<'dissolve' | 'release'>('dissolve');
  const [ack, setAck] = useState(false);
  useEffect(() => { setAck(false); }, [entry?.pet.petId, mode]);
  const offer = useMemo(() => entry ? queryPetOffer(player, { type: 'dispose', petId: entry.pet.petId, mode }) : null, [entry, player, mode]);
  if (!entry || !offer) return <ScrollModal open={false} title="" onClose={onClose}><span /></ScrollModal>;
  const { pet, form } = entry;
  const blocked = offer.plan.missing.includes('pet_protected');
  const losses = [
    `${realmPeriodName(['qi', 'foundation', 'jindan', 'yuanying'][pet.bloodStage - 1]!, pet.periodIndex)}培养进度 ${pet.progress}`,
    `血脉 ${pet.blood}/100（本阶已吸纳 ${pet.paidEssence} 份）`,
    `资质：${PET_APTITUDES.map((a) => `${APTITUDE_INFO[a].name}${APTITUDE_LEVEL_NAMES[pet.aptitudes[a]]}`).join(' ')}`,
    pet.king || pet.emperor ? `潜能：${pet.emperor ? '王级、皇级' : '王级'}（兽王珠不返还）` : null,
  ].filter(Boolean) as string[];
  return (
    <ScrollModal open title={`处置 ${form.formName} #${pet.petId}`} onClose={onClose} className="pet-modal">
      <div className="pet-confirm">
        <div className="pet-dispose-target">
          <PetPortrait speciesId={pet.speciesId} bloodStage={pet.bloodStage} size="thumb" alt="" />
          <div><b>{form.formName}</b> #{pet.petId}{pet.nickname && `「${pet.nickname}」`}<br /><PetRealmTag pet={pet} /> <BloodTag stage={pet.bloodStage} compact /></div>
        </div>
        <div className="pet-seg" role="radiogroup" aria-label="处置方式">
          <GameButton skin="custom" type="button" role="radio" aria-checked={mode === 'dissolve'} onClick={() => setMode('dissolve')}>灵解（回收精华）</GameButton>
          <GameButton skin="custom" type="button" role="radio" aria-checked={mode === 'release'} onClick={() => setMode('release')}>放生（无回收）</GameButton>
        </div>
        {blocked ? (
          <p className="pet-error">不可处置：{pet.locked ? '已锁定，请先解锁。' : active ? '正在出战，请先撤下。' : petReason('pet_protected')}</p>
        ) : (
          <>
            <h4 className="pet-confirm-h">将失去</h4>
            <ul className="pet-loss">{losses.map((l) => <li key={l}>{l}</li>)}<li>以及所有已投入的灵气、灵石与丹药</li></ul>
            <h4 className="pet-confirm-h">可得回收</h4>
            <p>{mode === 'dissolve' ? <GrantList grant={offer.grant} /> : '无'}</p>
            {mode === 'dissolve' && <p className="pet-footnote">回收 = 形态基础 + 本阶真实吸纳份数的 {PET_CONFIG.blood.dissolveCurrentStagePaidEssenceRefundPercent}%（向下取整）。图鉴收录保留。</p>}
            <label className="pet-ack"><GameChoice type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} /> 我已确认失去以上成长，操作不可撤销</label>
          </>
        )}
        <div className="pet-confirm-actions">
          <GameButton skin="secondary" fit type="button" className="pet-btn" onClick={onClose}>取消</GameButton>
          <ConfirmButton risk="permanent" resetKey={pet.petId + mode} skin="danger" fit className="pet-btn pet-btn--danger" disabled={busy || blocked || !ack || offer.count === 0} onClick={() => onSubmit(offer)}>
            {busy ? '提交中…' : mode === 'dissolve' ? '确认灵解' : '确认放生'}
          </ConfirmButton>
        </div>
      </div>
    </ScrollModal>
  );
}

/** 进化揭示：业务已结算后才出现，可跳过，不承担任何结算。 */
export function EvolutionReveal({ from, receipt, onClose }: {
  from: { speciesId: PetSpecies; bloodStage: 1 | 2 | 3 | 4; formName: string } | null; receipt: PetReceipt | null; onClose: () => void;
}) {
  const result = receipt?.result;
  const open = !!(from && result);
  useEffect(() => {
    if (!open) return;
    // 捕获阶段先处理：Esc 只关闭揭示层，不触发全局“返回大厅”。
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onClose(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, onClose]);
  if (!open) return null;
  const stage = result.pet.bloodStage;
  return (
    <div className="pet-reveal" role="dialog" aria-modal="true" aria-label={`进化成功：${result.form.formName}`} data-blood={bloodStageInfo(stage).tone} onClick={onClose}>
      <div className="pet-reveal-ink" aria-hidden="true" />
      <div className="pet-reveal-stage">
        <span className="pet-reveal-old" aria-hidden="true"><PetPortrait speciesId={from.speciesId} bloodStage={from.bloodStage} alt="" /></span>
        <span className="pet-reveal-new"><PetPortrait speciesId={result.pet.speciesId} bloodStage={stage} alt={result.form.formName} /></span>
      </div>
      <div className="pet-reveal-text">
        <p className="pet-reveal-kicker">血脉突破 · {from.formName} 化形</p>
        <h2>{result.form.formName}</h2>
        <p><BloodTag stage={stage} /> · #{result.pet.petId} · {realmPeriodName(stageRealmCap(stage).realmId, result.pet.periodIndex)}</p>
        <p className="pet-muted">生命 {result.stats.health} · 攻击 {result.stats.attack}</p>
        <GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary" autoFocus onClick={onClose}>收下</GameButton>
      </div>
      <GameButton skin="custom" type="button" className="pet-reveal-skip" onClick={onClose}>跳过</GameButton>
    </div>
  );
}

export function CodexDetail({ open, speciesId, stage, got, onClose, rulesVersion }: {
  open: boolean; speciesId: PetSpecies; stage: 1 | 2 | 3 | 4; got: boolean; onClose: () => void; rulesVersion?:3;
}) {
  const form = PET_CONFIG.forms.find((f) => f.speciesId === speciesId && f.bloodStage === stage)!;
  const assist = speciesAssist(speciesId);
  const cap = stageRealmCap(stage);
  const v3Cap=petV3Node(PET_V3.gradeCaps[stage-1]);
  return (
    <ScrollModal open={open} title={form.formName} onClose={onClose} className="pet-modal">
      <div className="pet-codex-detail" data-blood={bloodStageInfo(stage).tone}>
        <PetPortrait speciesId={speciesId} bloodStage={stage} alt={form.formName} preview={!got} />
        <div>
          <p className="pet-kicker">{speciesName(speciesId)}系 · {SPECIES_COPY[speciesId].role} · {got ? '已收录' : '未收录（仅预览）'}</p>
          <h3>{form.formName}</h3>
          {rulesVersion===3?<><p><BloodTag stage={stage}/> 修炼上限：{realmPeriodName(v3Cap.realmId,v3Cap.periodIndex)}{v3Cap.layer}阶</p><p>独立出战，拥有神识池。首次普攻，神识充足且间隔满足时施展神通，神通伤害为普攻的 135%。</p><p>血脉天赋：{PET_V3.bloodNames[speciesId].join(' · ')}</p><p>潜能：{PET_V3.potentialNames[speciesId].join(' · ')}。皇级加成持有即生效。</p></>:<><p><BloodTag stage={stage} /> 境界：{realmPeriodName(cap.realmId, 0)} — {cap.label}</p>
          <p>助攻 {assist.multiplier} 灵兽攻击 · {assist.channel}</p>
          <p>{SPECIES_COPY[speciesId].effect}</p>
          <p className="pet-muted">{assist.auraText}</p></>}
        </div>
      </div>
    </ScrollModal>
  );
}

export function StatsPreview({ before, after }: { before: Record<string, number>; after: Record<string, number> }) {
  return <dl className="pet-evolve-stats">
    {(['health', 'attack'] as const).map((k) => <div key={k}><dt>{k === 'health' ? '生命' : '攻击'}</dt><dd><StatDelta before={before[k]!} after={after[k]!} /></dd></div>)}
  </dl>;
}

export { AptitudeChip };
