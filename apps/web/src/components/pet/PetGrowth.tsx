import { GameChoice } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { useMemo, useState, type ReactNode } from 'react';
import {
  PET_APTITUDES, PET_CONFIG, PET_REALMS, countUnlockedItem, queryPetOffer, resourceUnits,
  type PetAptitude, type PetCommand, type PetRealm, type PlayerState,
} from '@xianxia/shared';
import { GameNumber, ItemName, JadeProgressBar } from '../game';
import {
  APTITUDE_INFO, APTITUDE_LEVEL_NAMES, aptitudeBonusText, bloodStageInfo, breakItemId, feedItemId, itemName, petRealmOf, petReason,
  realmName, realmPeriodName, stageRealmCap,
} from '../../lib/petPresentation';
import {
  AptitudeChip, BloodTag, Check, OfferCost, PetPortrait, PotentialSeal, StatDelta, type PetEntry, type PetOffer, type PetYard,
} from './PetBits';

export type GrowthTab = 'train' | 'blood' | 'aptitude';
export type Sacrifice = { type: 'fragments' } | { type: 'pet'; petId: number };
export interface GrowthHandlers {
  busy: boolean;
  /** 直接以当前可见报价提交（报价即确认内容）。 */
  submitOffer: (offer: PetOffer, label: string) => void;
  /** 打开二次确认。 */
  confirm: (kind: 'breakthrough' | 'refine' | 'potential', offer: PetOffer, sacrifice?: Sacrifice) => void;
  submitCommand: (command: PetCommand) => void;
  showSource: (itemId: string) => void;
}

const quote = (player: PlayerState, command: PetCommand) => queryPetOffer(player, command);

export interface Guidance { tone: 'grow' | 'owner' | 'bottleneck' | 'ready' | 'short' | 'done'; title: string; text: string; tab: GrowthTab }

/** 道途指引：把业务查询的停因翻成“现在卡在哪、下一步做什么”。 */
export function petGuidance(player: PlayerState, entry: PetEntry, breakOffer: PetOffer | null): Guidance {
  const { pet, progress } = entry;
  if (progress.terminal) return {
    tone: 'done', tab: 'aptitude', title: '已达本篇顶峰 · 元婴中期',
    text: '境界已至本篇上限，仍可吸纳血脉、淬炼资质与激活潜能。',
  };
  const train = quote(player, { type: 'train', petId: pet.petId, quantity: 1 });
  const missing = train.plan.missing;
  if (missing.includes('pet_owner_phase_blocked')) return {
    tone: 'owner', tab: 'train', title: '主人境界不足 · 培养进度已存满',
    text: `主人达到${realmPeriodName(petRealmOf(pet), pet.periodIndex + 1)}后自动晋升，不再消耗丹药或灵气。`,
  };
  if (missing.includes('pet_blood_bottleneck')) {
    if (breakOffer && breakOffer.count > 0) return { tone: 'ready', tab: 'blood', title: '条件已齐 · 可以血脉突破', text: '突破后同一只灵兽换形、换名，进入下一大境界。' };
    const lack = breakOffer ? breakOffer.plan.missing.filter((m) => m !== 'pet_materials_insufficient').length +
      breakOffer.plan.inventory.filter((i) => i.available < i.required).length : 0;
    return { tone: 'bottleneck', tab: 'blood', title: `血脉瓶颈 · 尚缺 ${lack} 项`, text: '本境界培养已圆满，跨入下一大境界必须完成一次血脉突破。' };
  }
  if (train.count > 0) {
    const left = progress.feedRequiredToCompleteSegment - pet.progress;
    return { tone: 'grow', tab: 'train', title: '正常成长', text: `本段还需 ${left} 颗兽元丹圆满。` };
  }
  const first = missing.filter((m) => m !== 'pet_materials_insufficient')[0];
  const lacking = train.plan.inventory.filter((i) => i.available < i.required).map((i) => itemName(i.itemId));
  const what = first ? petReason(first) : lacking.length ? `缺少${lacking.join('、')}` : petReason(missing[0]);
  return { tone: 'short', tab: 'train', title: `暂时养不动 · ${what}`, text: '下方列出缺项与获取途径。' };
}

function Segmented<T extends string | number>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return <div className="pet-seg" role="radiogroup" aria-label={label}>
    {options.map((o) => (
      <GameButton skin="custom" key={String(o.value)} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)}>{o.label}</GameButton>
    ))}
  </div>;
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return <section className="pet-sec"><header><h4>{title}</h4>{aside}</header>{children}</section>;
}

/* ───────────────────────── 培养 ───────────────────────── */
function TrainTab({ player, entry, h }: { player: PlayerState; entry: PetEntry; h: GrowthHandlers }) {
  const { pet, progress } = entry;
  const [qty, setQty] = useState<1 | 5 | 64>(1);
  const realm = petRealmOf(pet);
  const feed = feedItemId(realm);
  const offer = useMemo(() => quote(player, { type: 'train', petId: pet.petId, quantity: qty }), [player, pet.petId, qty]);
  const maxOffer = useMemo(() => quote(player, { type: 'train', petId: pet.petId, quantity: 64 }), [player, pet.petId]);
  const coupons = countUnlockedItem(player, 'pet_coupon');
  const haveFeed = countUnlockedItem(player, feed);  const wanted = qty === 64 ? progress.feedRequiredToCompleteSegment - pet.progress : qty;
  const exchangeQty = Math.max(1, Math.min(coupons, 64, wanted - haveFeed));
  const exchange = useMemo(() => coupons > 0 ? quote(player, { type: 'exchangeFeed', realmId: realm, quantity: Math.max(1, exchangeQty) }) : null,
    [player, realm, coupons, exchangeQty]);
  const after = offer.count > 0 ? offer.preview?.pet : undefined;
  const gated = ['pet_owner_phase_blocked', 'pet_blood_bottleneck', 'pet_terminal'].some((m) => offer.plan.missing.includes(m));
  const feedShort = !gated && offer.plan.missing.includes('pet_materials_insufficient') && haveFeed < (offer.plan.cost.items[feed] ?? 1);
  const segments = PET_CONFIG.growth.realmNodes.filter((n) => n.petRealmId === realm);
  return (
    <>
      <Section title="境界培养" aside={<span className="pet-muted">{realmName(realm)} · 第 {pet.periodIndex + 1}/{segments.length} 段</span>}>
        <ol className="pet-segments" aria-label="本境界培养段">
          {segments.map((n) => {
            const state = n.petPeriodIndex < pet.periodIndex ? 'done' : n.petPeriodIndex === pet.periodIndex ? 'now' : 'todo';
            const fill = state === 'done' ? 1 : state === 'now' ? pet.progress / n.feedRequiredToCompleteSegment : 0;
            return <li key={n.petPeriodIndex} data-state={state}>
              <span className="pet-seg-bar"><i style={{ width: `${fill * 100}%` }} /></span>
              <small>{realmPeriodName(realm, n.petPeriodIndex)}{n.crossRealmAtFull ? ' · 圆满' : n.terminal ? ' · 顶峰' : ''}</small>
            </li>;
          })}
        </ol>
        <JadeProgressBar label="本段进度" ratio={pet.progress / progress.feedRequiredToCompleteSegment}
          valueText={`${pet.progress} / ${progress.feedRequiredToCompleteSegment} 颗`} />
      </Section>
      {!progress.terminal && (
        <Section title="喂养兽元丹" aside={<span className="pet-muted">每次 1 颗 <ItemName itemId={feed} /></span>}>
          <Segmented label="培养次数" value={qty} onChange={setQty}
            options={[{ value: 1, label: '1 次' }, { value: 5, label: '5 次' }, { value: 64, label: `尽量（可 ${maxOffer.count} 次）` }]} />
          <p className="pet-exec">
            本次可执行 <b>{offer.count}</b> 次
            {offer.stopReason && <span className="pet-stop"> · 停止原因：{petReason(offer.stopReason)}</span>}
          </p>
          {gated ? <p className="pet-muted">{petReason(offer.plan.missing.find((m) => m.startsWith('pet_owner') || m === 'pet_blood_bottleneck' || m === 'pet_terminal'))}，当前不会扣除任何资源。</p>
            : <OfferCost offer={offer} player={player} />}
          {after && (
            <div className="pet-preview-row">
              <span>培养后</span>
              <span>{realmPeriodName(realm, after.periodIndex)} · {after.progress}/{PET_CONFIG.growth.realmNodes.find((n) => n.petRealmId === realm && n.petPeriodIndex === after.periodIndex)?.feedRequiredToCompleteSegment}</span>
              <span>生命 <StatDelta before={entry.panel.health} after={offer.preview!.stats.health} /></span>
              <span>攻击 <StatDelta before={entry.panel.attack} after={offer.preview!.stats.attack} /></span>
            </div>
          )}
          <GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary pet-btn--wide" disabled={h.busy || offer.count === 0}
            onClick={() => h.submitOffer(offer, `培养 ×${offer.count}`)}>
            {offer.count > 0 ? `培养 ×${offer.count}` : '无法培养'}
          </GameButton>
          <p className="pet-footnote">兽元丹按<strong>灵兽当前境界</strong>取用：{realmName(realm)}灵兽吃「<ItemName itemId={feed} />」，与主人境界无关。灵气只从主池扣除，费用按灵兽境界固定。</p>
          {feedShort && (
            <div className="pet-inline-fix">
              <p>兽元丹不足（持有 {haveFeed}）。</p>
              {exchange && exchange.count > 0 ? (
                <GameButton skin="secondary" fit type="button" className="pet-btn" disabled={h.busy} onClick={() => h.submitOffer(exchange, '兑换兽元丹')}>
                  用 {exchangeQty} 张兑换券换 {exchangeQty} 颗
                </GameButton>
              ) : <GameButton skin="link" fit type="button" className="pet-link" onClick={() => h.showSource('pet_coupon')}>兑换券不足 · 查看获取途径</GameButton>}
            </div>
          )}
          {offer.plan.missing.includes('pet_qi_capacity') && (
            <div className="pet-inline-fix"><p>灵气主池容量不足：需聚灵阵至少 {offer.plan.qi.minArrayLevel ?? '?'} 级。等待恢复无法突破容量上限。</p>
              <GameButton skin="link" fit type="button" className="pet-link" onClick={() => h.showSource('spirit_qi')}>去提升聚灵阵</GameButton></div>
          )}
          {!offer.plan.missing.includes('pet_qi_capacity') && offer.plan.missing.includes('pet_qi_insufficient') && (
            <div className="pet-inline-fix"><p>灵气主池余额不足，等待聚灵阵产出即可。灵池储备不能直接支付。</p></div>
          )}
        </Section>
      )}
    </>
  );
}

/* ─────────────────────── 血脉 · 突破 ─────────────────────── */
function BloodTab({ player, yard, entry, sacrifice, setSacrifice, breakOffer, h }: {
  player: PlayerState; yard: PetYard; entry: PetEntry; sacrifice: Sacrifice; setSacrifice: (s: Sacrifice) => void;
  breakOffer: PetOffer | null; h: GrowthHandlers;
}) {
  const { pet } = entry;
  const stage = pet.bloodStage;
  const per = PET_CONFIG.blood.progressPerEssence[stage - 1]!;
  const full = PET_CONFIG.blood.essenceToFull[stage - 1]!;
  const absorb1 = useMemo(() => quote(player, { type: 'absorb', petId: pet.petId, quantity: 1 }), [player, pet.petId]);
  const absorbAll = useMemo(() => quote(player, { type: 'absorb', petId: pet.petId, quantity: 64 }), [player, pet.petId]);
  const essence = countUnlockedItem(player, 'pet_essence');
  const realm = petRealmOf(pet);
  const target = (PET_REALMS as readonly PetRealm[])[stage];
  const candidates = useMemo(() => yard.owned.filter((o) => o.pet.petId !== pet.petId && o.pet.speciesId === pet.speciesId && o.pet.bloodStage === 1)
    .map((o) => {
      const offer = quote(player, { type: 'breakthrough', petId: pet.petId, sacrifice: { type: 'pet', petId: o.pet.petId } });
      const valid = !offer.plan.missing.includes('pet_invalid_sacrifice');
      const why = o.pet.locked ? '已锁定' : yard.activePetId === o.pet.petId ? '出战中' : valid ? '' : '已有培养投入，不作祭材';
      return { entry: o, valid, why };
    }), [yard, player, pet.petId, pet.speciesId]);
  return (
    <>
      <Section title="血脉" aside={<BloodTag stage={stage} />}>
        <JadeProgressBar variant="gold" label="血脉进度" ratio={pet.blood / 100} valueText={`${pet.blood} / 100`} />
        <p className="pet-muted">每份兽血精华 +{per}，本阶需 {full} 份填满；满血脉提升攻击/生命 {PET_CONFIG.blood.maxAttackHealthBonusBp / 100}%。主人境界不足时也可先把血脉填满。</p>
        {pet.blood < 100 ? (
          <div className="pet-actions-row">
            <GameButton skin="secondary" fit type="button" className="pet-btn" disabled={h.busy || absorb1.count === 0} onClick={() => h.submitOffer(absorb1, '吸纳 1 份')}>
              吸纳 1 份
            </GameButton>
            <GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary" disabled={h.busy || absorbAll.count === 0} onClick={() => h.submitOffer(absorbAll, `吸纳 ${absorbAll.count} 份`)}>
              {absorbAll.count > 0 ? `吸纳 ${absorbAll.count} 份${absorbAll.preview?.pet.blood === 100 ? '（至满）' : ''}` : '精华不足'}
            </GameButton>
            <span className="pet-muted">持有精华 {essence}</span>
            {absorbAll.count === 0 && <GameButton skin="link" fit type="button" className="pet-link" onClick={() => h.showSource('pet_essence')}>获取途径</GameButton>}
          </div>
        ) : <p className="pet-ok-line">血脉已满 100</p>}
      </Section>
      {target && breakOffer ? (
        <BreakthroughSection player={player} entry={entry} breakOffer={breakOffer} sacrifice={sacrifice}
          setSacrifice={setSacrifice} candidates={candidates} realm={realm} target={target} h={h} />
      ) : (
        <Section title="血脉突破"><p className="pet-muted">返祖已是本篇最高形态。帝级、真灵等后续玩法尚未开放。</p></Section>
      )}
    </>
  );
}

function BreakthroughSection({ player, entry, breakOffer, sacrifice, setSacrifice, candidates, realm, target, h }: {
  player: PlayerState; entry: PetEntry; breakOffer: PetOffer; sacrifice: Sacrifice; setSacrifice: (s: Sacrifice) => void;
  candidates: { entry: PetEntry; valid: boolean; why: string }[]; realm: string; target: string; h: GrowthHandlers;
}) {
  const { pet } = entry;
  const plan = breakOffer.plan;
  const missing = new Set(plan.missing);
  const next = plan.preview!;
  const nextStage = (pet.bloodStage + 1) as 2;
  const cap = stageRealmCap(nextStage);
  const inv = (id: string) => plan.inventory.find((i) => i.itemId === id);
  const pill = inv(breakItemId(realm as 'qi'));
  const frag = inv('pet_fragment');
  const stones = resourceUnits(player.resources.spiritStone);
  const go = (id: string) => <GameButton skin="link" fit type="button" className="pet-link" onClick={() => h.showSource(id)}>获取</GameButton>;
  return (
    <Section title="血脉突破" aside={<span className="pet-muted">{bloodStageInfo(pet.bloodStage).name} → {bloodStageInfo(nextStage).name}</span>}>
      <div className="pet-evolve-preview" data-blood={bloodStageInfo(nextStage).tone}>
        <PetPortrait speciesId={pet.speciesId} bloodStage={nextStage} alt={`下一形态 ${next.form.formName}（预览）`} preview />
        <div>
          <p className="pet-kicker">下一形态 · 预览</p>
          <p className="pet-evolve-name">{next.form.formName}</p>
          <p className="pet-muted"><BloodTag stage={nextStage} /> 境界上限 {cap.label}</p>
          <dl className="pet-evolve-stats">
            <div><dt>生命</dt><dd><StatDelta before={entry.panel.health} after={next.stats.health} /></dd></div>
            <div><dt>攻击</dt><dd><StatDelta before={entry.panel.attack} after={next.stats.attack} /></dd></div>
            <div><dt>物抗</dt><dd><StatDelta before={entry.panel.physicalResist} after={next.stats.physicalResist} /></dd></div>
            <div><dt>仙抗</dt><dd><StatDelta before={entry.panel.magicResist} after={next.stats.magicResist} /></dd></div>
          </dl>
          <p className="pet-footnote">突破后进入{realmPeriodName(target, 0)}，培养与血脉归零重修；保留编号、资质、潜能、锁定与出战。</p>
        </div>
      </div>
      <ul className="pet-checklist" aria-label="突破条件">
        <Check ok={!missing.has('pet_owner_realm_required')}>主人达到 {realmPeriodName(target, 0)}</Check>
        <Check ok={!missing.has('pet_training_incomplete')}>本境界培养圆满（{realmPeriodName(realm, stageRealmCap(pet.bloodStage).periodIndex)}进度满）</Check>
        <Check ok={!missing.has('pet_blood_incomplete')}>血脉 100（当前 {pet.blood}）</Check>
        {pill && <Check ok={pill.available >= pill.required} action={pill.available < pill.required && go(pill.itemId)}>
          <ItemName itemId={pill.itemId} /> ×{pill.required}（持有 {pill.available}）<small className="pet-muted"> · 适用于{realmName(realm)}灵兽突破</small>
        </Check>}
        <Check ok={!missing.has('pet_qi_capacity')} action={missing.has('pet_qi_capacity') && go('spirit_qi')}>
          主池容量 ≥ <GameNumber value={plan.qi.cost} /> 灵气（当前容量 <GameNumber value={plan.qi.capacity} />{plan.qi.minArrayLevel ? `，需聚灵阵 ${plan.qi.minArrayLevel} 级` : ''}）
        </Check>
        <Check ok={!missing.has('pet_qi_insufficient')}>主池余额 <GameNumber value={plan.qi.available} /> / <GameNumber value={plan.qi.cost} /> 灵气</Check>
        <Check ok={!missing.has('pet_stones_insufficient')} action={missing.has('pet_stones_insufficient') && go('spirit_stone')}>
          灵石 <GameNumber value={stones} /> / <GameNumber value={plan.stones.cost} />
        </Check>
        <Check ok={sacrifice.type === 'fragments' ? !!frag && frag.available >= frag.required : !missing.has('pet_invalid_sacrifice')}
          action={sacrifice.type === 'fragments' && frag && frag.available < frag.required && go('pet_fragment')}>
          祭材：{sacrifice.type === 'fragments' ? <>兽印碎片 ×{PET_CONFIG.blood.sacrificeFragments[pet.bloodStage - 1]}（持有 {countUnlockedItem(player, 'pet_fragment')}）</>
            : <>同种一阶灵兽 #{sacrifice.petId}</>}
        </Check>
      </ul>
      <fieldset className="pet-sacrifice">
        <legend>选择祭材（二选一）</legend>
        <label><GameChoice type="radio" name="sacrifice" checked={sacrifice.type === 'fragments'} onChange={() => setSacrifice({ type: 'fragments' })} />
          兽印碎片 ×{PET_CONFIG.blood.sacrificeFragments[pet.bloodStage - 1]}</label>
        {candidates.map(({ entry: c, valid, why }) => (
          <label key={c.pet.petId} data-disabled={!valid || undefined}>
            <GameChoice type="radio" name="sacrifice" disabled={!valid}
              checked={sacrifice.type === 'pet' && sacrifice.petId === c.pet.petId}
              onChange={() => setSacrifice({ type: 'pet', petId: c.pet.petId })} />
            <PetPortrait speciesId={c.pet.speciesId} bloodStage={1} size="thumb" alt="" />
            {c.form.formName} #{c.pet.petId}{why && <small className="pet-muted"> · {why}</small>}
          </label>
        ))}
        {candidates.length === 0 && <p className="pet-footnote">也可献祭一只同种、一阶、未锁定、未出战且没有任何培养投入的灵兽代替碎片。</p>}
      </fieldset>
      <GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary pet-btn--wide pet-btn--evolve" disabled={h.busy || breakOffer.count === 0}
        onClick={() => h.confirm('breakthrough', breakOffer, sacrifice)}>
        {breakOffer.count > 0 ? `血脉突破 · 化为${next.form.formName}` : '条件未齐'}
      </GameButton>
    </Section>
  );
}

/* ─────────────────────── 资质 · 潜能 ─────────────────────── */
function AptitudeTab({ player, yard, entry, h }: { player: PlayerState; yard: PetYard; entry: PetEntry; h: GrowthHandlers }) {
  const { pet } = entry;
  const refineOffers = useMemo(() => Object.fromEntries(PET_APTITUDES.map((a) =>
    [a, pet.aptitudes[a] < 2 ? quote(player, { type: 'refine', petId: pet.petId, aptitude: a }) : null])) as Record<PetAptitude, PetOffer | null>,
  [player, pet.petId, pet.aptitudes]);
  const ownerIndex = PET_REALMS.indexOf(player.realm.realmId as 'qi');
  const unlockRealms = PET_CONFIG.aptitude.ownerUnlockRealms;
  const golds = PET_APTITUDES.filter((a) => pet.aptitudes[a] === 2).length;
  const allGreen = PET_APTITUDES.every((a) => pet.aptitudes[a] >= 1);
  const potentials = (['king', 'emperor'] as const).map((kind) => {
    const cfg = PET_CONFIG.potential[kind];
    const offer = quote(player, { type: 'activatePotential', petId: pet.petId, potential: kind });
    const claim = quote(player, { type: 'claimPotential', potential: kind });
    const minIdx = PET_REALMS.indexOf(cfg.minimumPetRealm as 'qi');
    const checks: [boolean, string][] = [
      [ownerIndex >= PET_REALMS.indexOf(cfg.minimumOwnerRealm as 'qi'), `主人达到${realmName(cfg.minimumOwnerRealm)}`],
      [pet.bloodStage - 1 >= minIdx, `灵兽达到${realmName(cfg.minimumPetRealm)}（${bloodStageInfo(minIdx + 1).name}形态）`],
      [allGreen, '六项资质均至少绿色'],
    ];
    if (kind === 'emperor') {
      checks.push([golds >= PET_CONFIG.potential.emperor.goldCountAtLeast, `至少 ${PET_CONFIG.potential.emperor.goldCountAtLeast} 项金色（当前 ${golds}）`]);
      checks.push([pet.king, '已激活王级']);
    }
    return { kind, offer, claim, checks, active: pet[kind], eligible: entry.canActivate[kind] };
  });
  const orbs = countUnlockedItem(player, 'pet_orb');
  return (
    <>
      <Section title="六项资质" aside={<span className="pet-muted">定向淬炼 · 无随机</span>}>
        <ul className="pet-apt-list">
          {PET_APTITUDES.map((a) => {
            const level = pet.aptitudes[a];
            const offer = refineOffers[a];
            const unlockRealm = unlockRealms[level];
            const realmOk = level < 2 && unlockRealm ? ownerIndex >= PET_REALMS.indexOf(unlockRealm as 'qi') : true;
            return (
              <li key={a} className="pet-apt-row">
                <span className="pet-apt-name">{APTITUDE_INFO[a].name}</span>
                <AptitudeChip level={level} />
                <span className="pet-apt-bonus">{aptitudeBonusText(a, level)}{level < 2 && <> → <b>{aptitudeBonusText(a, level + 1)}</b></>}</span>
                {offer ? (
                  <span className="pet-apt-act">
                    <small className="pet-muted">{offer.plan.cost.items.pet_marrow ?? 0} 洗髓丹 · <GameNumber value={offer.plan.cost.stones} /> 灵石</small>
                    <GameButton skin="secondary" fit type="button" className="pet-btn pet-btn--small" disabled={h.busy || offer.count === 0}
                      title={offer.count === 0 ? petReason(offer.plan.missing[0]) : undefined}
                      onClick={() => h.confirm('refine', offer)}>
                      {realmOk ? `淬炼至${APTITUDE_LEVEL_NAMES[level + 1]}` : `主人${realmName(unlockRealm!)}开放`}
                    </GameButton>
                  </span>
                ) : <span className="pet-apt-act pet-muted">已至金色</span>}
              </li>
            );
          })}
        </ul>
        <p className="pet-footnote">白→绿需主人{realmName(unlockRealms[0]!)}，绿→金需主人{realmName(unlockRealms[1]!)}；只升不降，不重洗其他项。洗髓丹持有 {countUnlockedItem(player, 'pet_marrow')}。
          {golds === 6 && ' 全金资质已记录；帝级效果本篇未开放。'}</p>
        <GameButton skin="link" fit type="button" className="pet-link" onClick={() => h.showSource('pet_marrow')}>洗髓丹获取途径</GameButton>
      </Section>
      <Section title="王 / 皇潜能" aside={<span className="pet-muted">兽王珠持有 {orbs}</span>}>
        <div className="pet-potentials">
          {potentials.map((p) => (
            <article key={p.kind} className="pet-potential" data-active={p.active || undefined}>
              <header>
                <PotentialSeal kind={p.kind} active={p.active} />
                <div>
                  <h5>{p.kind === 'king' ? '王级潜能' : '皇级潜能'}</h5>
                  <p className="pet-muted">{p.kind === 'king' ? `攻击、生命 ×${PET_CONFIG.potential.king.attackHealthMultiplierBp / 10000}` : '解锁主人光环（金丹 / 元婴形态生效）'}</p>
                </div>
                <span className="pet-chip" data-state={p.active ? 'on' : p.eligible ? 'ready' : 'off'}>
                  {p.active ? '已激活' : p.eligible ? '资格达成 · 未激活' : '未达资格'}
                </span>
              </header>
              <ul className="pet-checklist pet-checklist--compact">
                {p.checks.map(([ok, text]) => <Check key={text} ok={ok}>{text}</Check>)}
              </ul>
              {!p.active && (
                <div className="pet-actions-row">
                  <GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary" disabled={h.busy || p.offer.count === 0}
                    onClick={() => h.confirm('potential', p.offer)}>激活（耗 1 兽王珠）</GameButton>
                  {p.eligible && orbs < 1 && <GameButton skin="link" fit type="button" className="pet-link" onClick={() => h.showSource('pet_orb')}>兽王珠获取</GameButton>}
                </div>
              )}
              <p className="pet-orb-reward">
                首次{p.kind === 'king' ? '王' : '皇'}级资格赠珠：
                {yard.claims.includes(p.kind) ? <span>已领取</span>
                  : p.claim.count > 0 ? <GameButton skin="secondary" fit type="button" className="pet-btn pet-btn--small" disabled={h.busy}
                      onClick={() => h.submitCommand({ type: 'claimPotential', potential: p.kind })}>领取 1 枚兽王珠</GameButton>
                  : <span className="pet-muted">角色首次满足资格后可领（可在激活前领取）</span>}
              </p>
            </article>
          ))}
        </div>
      </Section>
    </>
  );
}

export function PetGrowthPanel({ player, yard, entry, tab, setTab, guidance, sacrifice, setSacrifice, breakOffer, h }: {
  player: PlayerState; yard: PetYard; entry: PetEntry; tab: GrowthTab; setTab: (t: GrowthTab) => void; guidance: Guidance;
  sacrifice: Sacrifice; setSacrifice: (s: Sacrifice) => void; breakOffer: PetOffer | null; h: GrowthHandlers;
}) {
  const tabs: { id: GrowthTab; label: string }[] = [
    { id: 'train', label: '培养' }, { id: 'blood', label: '血脉 · 突破' }, { id: 'aptitude', label: '资质 · 潜能' },
  ];
  return (
    <section className="pet-growth" aria-label="养成">
      <div className="pet-guide" data-tone={guidance.tone} role="status">
        <p className="pet-guide-title">{guidance.title}</p>
        <p className="pet-guide-text">{guidance.text}</p>
        {guidance.tab !== tab && <GameButton skin="link" fit type="button" className="pet-link" onClick={() => setTab(guidance.tab)}>前往处理</GameButton>}
      </div>
      <div className="pet-tabs" role="tablist" aria-label="养成分页">
        {tabs.map((t) => (
          <GameButton skin="custom" key={t.id} type="button" role="tab" aria-selected={tab === t.id} id={`pet-tab-${t.id}`} aria-controls={`pet-panel-${t.id}`}
            onClick={() => setTab(t.id)} data-alert={(t.id === guidance.tab && guidance.tone !== 'grow' && guidance.tone !== 'done') || undefined}>{t.label}</GameButton>
        ))}
      </div>
      <div className="pet-tabpanel" role="tabpanel" id={`pet-panel-${tab}`} aria-labelledby={`pet-tab-${tab}`}>
        {tab === 'train' && <TrainTab player={player} entry={entry} h={h} />}
        {tab === 'blood' && <BloodTab player={player} yard={yard} entry={entry} sacrifice={sacrifice} setSacrifice={setSacrifice} breakOffer={breakOffer} h={h} />}
        {tab === 'aptitude' && <AptitudeTab player={player} yard={yard} entry={entry} h={h} />}
      </div>
    </section>
  );
}
