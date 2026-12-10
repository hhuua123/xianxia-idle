import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  PET_CONFIG, PET_REALMS, PET_SPECIES, countUnlockedItem, queryPetOffer,
  type PetCommand, type PetRealm, type PetShopMaterial, type PetSpecies, type PlayerState,
} from '@xianxia/shared';
import { GameNumber, ItemName } from '../game';
import { MILESTONE_NAMES, SPECIES_COPY, unlockedPetForms, petReason, realmName, speciesAssist } from '../../lib/petPresentation';
import { GrantList, PetPortrait, type PetOffer, type PetYard } from './PetBits';
import { speciesName } from './PetPartner';

export type SourceAnchor = 'daily' | 'hunt' | 'milestone' | 'shop' | 'exchange' | 'potential' | 'adopt';

interface Handlers {
  busy: boolean;
  submitCommand: (command: PetCommand) => void;
  submitOffer: (offer: PetOffer, label: string) => void;
  goTab: (tab: 'map' | 'sect' | 'market' | 'cave') => void;
}

const q = (player: PlayerState, command: PetCommand) => queryPetOffer(player, command);

const SourceSection = createContext<SourceAnchor | null>(null);

function Block({ id, title, note, children }: { id: SourceAnchor; title: string; note?: ReactNode; children: ReactNode }) {
  const section = useContext(SourceSection);
  if (section && section !== id) return null;
  return (
    <section className="pet-src-block" id={`pet-src-${id}`} tabIndex={-1} aria-labelledby={`pet-src-${id}-h`}>
      <header><h3 id={`pet-src-${id}-h`}>{title}</h3>{note && <p className="pet-muted">{note}</p>}</header>
      {children}
    </section>
  );
}

function Status({ state, children }: { state: 'done' | 'ready' | 'locked' | 'blocked'; children: ReactNode }) {
  return <span className="pet-status" data-state={state}>{children}</span>;
}

/** 材料与日常：所有真实获取渠道与其领取状态。 */
export function PetSourcesView({ player, yard, h, section }: { player: PlayerState; yard: PetYard; h: Handlers; section: SourceAnchor }) {
  const sect = useMemo(() => q(player, { type: 'claimSect' }), [player]);
  const hunt = useMemo(() => q(player, { type: 'hunt' }), [player]);
  const huntClaim = useMemo(() => q(player, { type: 'claimHunts' }), [player]);
  const orbEx = useMemo(() => q(player, { type: 'exchangeOrb' }), [player]);
  const ownerIndex = PET_REALMS.indexOf(player.realm.realmId as PetRealm);
  const sectDone = yard.claims.some((c) => c.startsWith('sect:') && c === `sect:${player.stamina.lastResetDayKey}`);
  const milestoneRows = (['join', 'foundation', 'jindan', 'yuanying'] as const).map((id) => {
    const cfg: Record<string, number> = id === 'join' ? PET_CONFIG.rewards.milestones.joinSect : PET_CONFIG.rewards.milestones[id];
    const grant: Record<string, number> = { pet_coupon: cfg.coupons!, pet_essence: cfg.essence! };
    if (cfg.fragments) grant.pet_fragment = cfg.fragments;
    if (cfg.breakthroughPillsOfPriorRealm) grant[`pet_break_${PET_REALMS[PET_REALMS.indexOf(id as PetRealm) - 1]}`] = cfg.breakthroughPillsOfPriorRealm;
    if (cfg.marrowPills) grant.pet_marrow = cfg.marrowPills;
    const claimed = yard.claims.includes(id);
    const ready = yard.pendingMilestones.includes(id);
    const blocked = ready ? q(player, { type: 'claimMilestone', milestone: id }).stopReason : null;
    return { id, grant, claimed, ready, blocked };
  });
  return (
    <SourceSection.Provider value={section}><div className="pet-sources-view">
      <Block id="daily" title="宗门日供" note="每个世界日（UTC+8 零点刷新）一次">
        <div className="pet-src-row">
          <span><GrantList grant={sect.plan.grant} /> {ownerIndex < 1 && <small className="pet-muted">（洗髓丹自主人筑基起发放）</small>}</span>
          {sectDone ? <Status state="done">今日已领</Status>
            : sect.count > 0 ? <button type="button" className="pet-btn pet-btn--primary" disabled={h.busy} onClick={() => h.submitCommand({ type: 'claimSect' })}>领取</button>
            : <Status state={sect.plan.missing.includes('pet_join_sect_required') ? 'locked' : 'blocked'}>{petReason(sect.stopReason ?? sect.plan.missing[0])}</Status>}
        </div>
        {sect.plan.missing.includes('pet_join_sect_required') && <button type="button" className="pet-link" onClick={() => h.goTab('sect')}>前往师门</button>}
      </Block>

      <Block id="hunt" title="巡猎" note="每日前两次合格野外胜利发放奖励；普通野外探索中击败当日档位的妖兽也计入">
        <div className="pet-src-row">
          <span>今日合格胜场 <b>{yard.today.hunts}</b> / 2 · 两胜合计 <GrantList grant={{
            pet_coupon: PET_CONFIG.rewards.daily.firstTwoQualifiedHuntsTotal.coupons,
            pet_essence: PET_CONFIG.rewards.daily.firstTwoQualifiedHuntsTotal.essence,
            pet_fragment: PET_CONFIG.rewards.daily.firstTwoQualifiedHuntsTotal.fragments,
          }} /></span>
          <button type="button" className="pet-btn" disabled={h.busy || hunt.count === 0}
            title={hunt.count === 0 ? petReason(hunt.stopReason) : undefined}
            onClick={() => h.submitCommand({ type: 'hunt' })}>出发巡猎（1 精力）</button>
        </div>
        <div className="pet-src-row">
          <span>待领巡猎奖励：{yard.pendingHuntWins} 场 {huntClaim.count > 0 && <GrantList grant={huntClaim.plan.grant} />}</span>
          {huntClaim.count > 0
            ? <button type="button" className="pet-btn pet-btn--primary" disabled={h.busy} onClick={() => h.submitCommand({ type: 'claimHunts' })}>领取</button>
            : huntClaim.stopReason === 'inventory_full' ? <Status state="blocked">纳戒已满，腾出空间后领取</Status> : <Status state="done">暂无</Status>}
        </div>
        <p className="pet-footnote">巡猎无需灵兽也能获胜。精力 {player.stamina.current}{player.stamina.reserve > 0 ? ` + 储蓄 ${player.stamina.reserve}` : ''}。
          <button type="button" className="pet-link" onClick={() => h.goTab('map')}>前往地图探索</button></p>
      </Block>

      <Block id="milestone" title="境界里程碑" note="按人物境界触发，每项终身一次；可先领再突破灵兽">
        <ul className="pet-src-list">
          {milestoneRows.map((m) => (
            <li key={m.id} className="pet-src-row">
              <span><b>{MILESTONE_NAMES[m.id]}</b> <GrantList grant={m.grant} /></span>
              {m.claimed ? <Status state="done">已领取</Status>
                : m.ready && m.blocked ? <Status state="blocked">{petReason(m.blocked)}</Status>
                : m.ready ? <button type="button" className="pet-btn pet-btn--primary" disabled={h.busy}
                    onClick={() => h.submitCommand({ type: 'claimMilestone', milestone: m.id })}>领取</button>
                : <Status state="locked">未达成</Status>}
            </li>
          ))}
        </ul>
      </Block>

      <Block id="potential" title="潜能赠珠" note="角色首次满足王 / 皇级资格各赠 1 枚兽王珠；资格永久记录，激活前即可领取">
        <ul className="pet-src-list">
          {(['king', 'emperor'] as const).map((kind) => {
            const claimed = yard.claims.includes(kind);
            const eligible = yard.rewardEligible[kind];
            return (
              <li key={kind} className="pet-src-row">
                <span><b>{kind === 'king' ? '首次王级资格' : '首次皇级资格'}</b> <GrantList grant={{ pet_orb: 1 }} /></span>
                {claimed ? <Status state="done">已领取</Status>
                  : eligible ? <button type="button" className="pet-btn pet-btn--primary" disabled={h.busy}
                      onClick={() => h.submitCommand({ type: 'claimPotential', potential: kind })}>领取</button>
                  : <Status state="locked">未达资格</Status>}
              </li>
            );
          })}
        </ul>
      </Block>

      <ExchangeBlock player={player} orbEx={orbEx} h={h} />
      <ShopBlock player={player} yard={yard} h={h} />
      <AdoptBlock player={player} yard={yard} h={h} />
    </div></SourceSection.Provider>
  );
}

function ExchangeBlock({ player, orbEx, h }: { player: PlayerState; orbEx: PetOffer; h: Handlers }) {
  const ownerIndex = PET_REALMS.indexOf(player.realm.realmId as PetRealm);
  const open = PET_REALMS.filter((_, i) => i <= ownerIndex);
  const [realm, setRealm] = useState<PetRealm>(open[open.length - 1] ?? 'qi');
  const [qty, setQty] = useState(1);
  const coupons = countUnlockedItem(player, 'pet_coupon');
  const feed = useMemo(() => q(player, { type: 'exchangeFeed', realmId: realm, quantity: Math.max(1, Math.min(64, qty)) }), [player, realm, qty]);
  return (
    <Block id="exchange" title="兑换" note="固定兑换，不随机">
      <div className="pet-src-row pet-src-row--form">
        <span>兑换券 → 兽元丹（1:1） <small className="pet-muted">持券 {coupons}</small></span>
        <span className="pet-src-controls">
          <select aria-label="兽元丹境界" value={realm} onChange={(e) => setRealm(e.target.value as PetRealm)}>
            {open.map((r) => <option key={r} value={r}>{realmName(r)}兽元丹</option>)}
          </select>
          <input type="number" aria-label="兑换数量" min={1} max={64} value={qty} onChange={(e) => setQty(Math.max(1, Math.min(64, Number(e.target.value) || 1)))} />
          <button type="button" className="pet-btn" disabled={h.busy || feed.count === 0} title={feed.count === 0 ? petReason(feed.stopReason) : undefined}
            onClick={() => h.submitOffer(feed, '兑换兽元丹')}>兑换</button>
        </span>
      </div>
      <p className="pet-footnote">可兑换已开放的任一境界兽元丹，便于新灵兽追赶。</p>
      <div className="pet-src-row">
        <span>兽印碎片 ×{PET_CONFIG.potential.additionalOrbExchange.fragments} → 兽王珠 ×1 <small className="pet-muted">主人筑基起 · 每日 1 次</small></span>
        <button type="button" className="pet-btn" disabled={h.busy || orbEx.count === 0} title={orbEx.count === 0 ? petReason(orbEx.stopReason) : undefined}
          onClick={() => h.submitOffer(orbEx, '兑换兽王珠')}>{orbEx.count === 0 ? petReason(orbEx.stopReason) : '兑换'}</button>
      </div>
    </Block>
  );
}

const SHOP_ITEMS: { id: PetShopMaterial; limit: number }[] = [
  { id: 'pet_coupon', limit: 4 }, { id: 'pet_essence', limit: 2 }, { id: 'pet_marrow', limit: 2 },
];

function ShopBlock({ player, yard, h }: { player: PlayerState; yard: PetYard; h: Handlers }) {
  return (
    <Block id="shop" title="商盟限购" note="价格按主人当前大境界固定，每日限量">
      <ul className="pet-src-list">
        {SHOP_ITEMS.map(({ id, limit }) => {
          const used = yard.today.purchases[id] ?? 0;
          const offer = q(player, { type: 'buyMaterial', itemId: id, quantity: 1 });
          return (
            <li key={id} className="pet-src-row">
              <span><ItemName itemId={id} /> <small className="pet-muted">今日 {used}/{limit}</small></span>
              <span className="pet-src-controls">
                <small><GameNumber value={offer.plan.cost.stones} /> 灵石</small>
                <button type="button" className="pet-btn" disabled={h.busy || offer.count === 0}
                  title={offer.count === 0 ? petReason(offer.stopReason) : undefined}
                  onClick={() => h.submitOffer(offer, '购买')}>{offer.count === 0 ? petReason(offer.stopReason) : '购买 1'}</button>
              </span>
            </li>
          );
        })}
      </ul>
    </Block>
  );
}

function AdoptBlock({ player, yard, h }: { player: PlayerState; yard: PetYard; h: Handlers }) {
  return (
    <Block id="adopt" title="收服灵兽" note={`灵兽袋 ${yard.owned.length}/${yard.capacity}。袋满时购买与兑换不会扣费。`}>
      <ul className="pet-adopt-grid">
        {yard.species.map((row) => {
          const s = { ...row, speciesId: row.speciesId as PetSpecies };
          const buy = q(player, { type: 'buyPet', speciesId: s.speciesId });
          const ex = q(player, { type: 'exchangePet', speciesId: s.speciesId });
          const starter = PET_SPECIES.indexOf(s.speciesId) < 3;
          return (
            <li key={s.speciesId} className="pet-adopt-card" data-locked={!s.unlocked || undefined}>
              <PetPortrait speciesId={s.speciesId} bloodStage={1} size="thumb" alt="" />
              <div>
                <p><b>{s.formName}</b> <small className="pet-muted">{speciesName(s.speciesId)}系 · {SPECIES_COPY[s.speciesId].role}</small></p>
                {!s.unlocked ? (
                  <p className="pet-muted">{s.realmEligible ? '拜入宗门后开放' : starter ? '拜入宗门后开放' : '主人筑基后解锁；解锁后可用碎片兑换或灵石购买'}</p>
                ) : (
                  <div className="pet-actions-row">
                    <button type="button" className="pet-btn pet-btn--small" disabled={h.busy || ex.count === 0}
                      title={ex.count === 0 ? petReason(ex.stopReason) : undefined}
                      onClick={() => h.submitOffer(ex, `兑换${s.formName}`)}>10 碎片兑换</button>
                    <button type="button" className="pet-btn pet-btn--small" disabled={h.busy || buy.count === 0}
                      title={buy.count === 0 ? petReason(buy.stopReason) : undefined}
                      onClick={() => h.submitOffer(buy, `购买${s.formName}`)}><GameNumber value={buy.plan.cost.stones} /> 灵石购买</button>
                  </div>
                )}
                {s.unlocked && (ex.count === 0 || buy.count === 0) && (
                  <p className="pet-footnote">{ex.count === 0 && <>兑换：{petReason(ex.stopReason)}　</>}{buy.count === 0 && <>购买：{petReason(buy.stopReason)}</>}</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <p className="pet-footnote">灵石购买每物种每日 1 只、合计 2 只。</p>
    </Block>
  );
}

/** 图鉴：六系四形态，按历史收录记录点亮；预览不等于已解锁。 */
export function PetCodexView({ yard, ownerRealm, onOpen }: { yard: PetYard; ownerRealm: PlayerState['realm']['realmId']; onOpen: (species: PetSpecies, stage: 1 | 2 | 3 | 4) => void }) {
  const visibleForms = unlockedPetForms(yard.codex, ownerRealm);
  const unlocked = (species: PetSpecies, stage: number) => visibleForms.includes(`${species}:${stage}`);
  const total = visibleForms.length;
  return (
    <div className="pet-codex">
      <p className="pet-codex-summary">已收录 <b>{total}</b> / 24 形态</p>
      {yard.species.map((row) => {
        const s = { ...row, speciesId: row.speciesId as PetSpecies };
        const assist = speciesAssist(s.speciesId);
        const known = [1,2,3,4].some(stage => unlocked(s.speciesId, stage));
        return (
          <section key={s.speciesId} className="pet-codex-row" aria-label={known ? `${speciesName(s.speciesId)}系图鉴` : '未解锁灵兽'}>
            <header>
              {known ? <><h3>{speciesName(s.speciesId)}系 <small>{SPECIES_COPY[s.speciesId].role}</small></h3>
                <p className="pet-muted">{assist.multiplier} {assist.channel} · {SPECIES_COPY[s.speciesId].effect}</p></> : <h3>未解锁</h3>}
            </header>
            <ol className="pet-codex-forms">
              {([1, 2, 3, 4] as const).map((stage) => {
                const form = PET_CONFIG.forms.find((f) => f.speciesId === s.speciesId && f.bloodStage === stage)!;
                const got = unlocked(s.speciesId, stage);
                return (
                  <li key={stage}>
                    <button type="button" className="pet-codex-form" data-got={got || undefined} disabled={!got} onClick={() => onOpen(s.speciesId, stage)}
                      aria-label={got ? `${form.formName}，已收录` : '未解锁'}>
                      {got ? <PetPortrait speciesId={s.speciesId} bloodStage={stage} size="thumb" alt="" /> : <span className="pet-codex-locked" aria-hidden="true">?</span>}
                      <span className="pet-codex-name">{got ? form.formName : '未解锁'}</span>
                      {got && <span className="pet-codex-state">已收录</span>}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
