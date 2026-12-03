/**
 * 其他模块到灵兽苑的轻量入口：宗门日供、野外巡猎、商盟限购。
 * 只复用灵兽业务查询/动作，不在各模块另造灵兽逻辑。
 */
import { useMemo, useState, useSyncExternalStore } from 'react';
import { getPetYard, queryPetOffer } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GrantList } from './PetBits';
import { petReason } from '../../lib/petPresentation';
import type { SourceAnchor } from './PetSources';

type PetView = 'partners' | 'sources' | 'codex' | 'legacy';
let pending: { view: PetView; anchor?: SourceAnchor } | null = null;

export function openPetYard(view: PetView = 'partners', anchor?: SourceAnchor) {
  pending = { view, anchor };
  useGameStore.getState().setActiveTab('beasts');
}
export function consumePetNav() {
  const next = pending;
  pending = null;
  return next;
}

/** 师门大殿：灵兽日供可就地领取。 */
export function PetSectDaily() {
  const player = useGameStore((s) => s.player);
  const [note, setNote] = useState('');
  const offer = useMemo(() => queryPetOffer(player, { type: 'claimSect' }), [player]);
  const yard = useMemo(() => getPetYard(player), [player]);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  if (yard.version !== 2) return null;
  // 有灵兽事务待结算/待核对时不发起新事务，引导去灵兽苑核对。
  const held = sync.online && sync.petPending !== null;
  const claimed = yard.claims.includes(`sect:${player.stamina.lastResetDayKey}`);
  return (
    <section className="pet-entry" aria-label="灵兽日供">
      <h3>灵兽日供</h3>
      <p className="sect-intro"><GrantList grant={offer.plan.grant} /> · 每日一次</p>
      <div className="pet-entry-actions">
        {claimed ? <span className="pet-status" data-state="done">今日已领</span> : (
          <button type="button" className="pet-btn pet-btn--primary" disabled={held || offer.count === 0}
            onClick={() => {
              const r = useGameStore.getState().petAction({ type: 'claimSect' });
              setNote(r.ok ? (r.pending ? '已提交，等待结算' : '已领取，材料入纳戒') : petReason(r.message));
            }}>{held ? '灵兽事务待核对' : offer.count === 0 ? petReason(offer.stopReason) : '领取灵兽日供'}</button>
        )}
        <button type="button" className="pet-link" onClick={() => openPetYard(held ? 'partners' : 'sources', held ? undefined : 'daily')}>{held ? '前往灵兽苑核对' : '前往灵兽苑'}</button>
      </div>
      {note && <p className="pet-footnote" role="status">{note}</p>}
    </section>
  );
}

/** 地图：说明合格胜场计入灵兽巡猎。 */
export function PetHuntLink() {
  const player = useGameStore((s) => s.player);
  const yard = useMemo(() => getPetYard(player), [player]);
  if (yard.version !== 2 || !yard.species[0]?.unlocked) return null;
  return (
    <button type="button" className="pet-entry-chip" onClick={() => openPetYard('sources', 'hunt')}
      aria-label={`灵兽巡猎：今日 ${yard.today.hunts}/2，待领 ${yard.pendingHuntWins} 场`}>
      灵兽巡猎 {yard.today.hunts}/2{yard.pendingHuntWins > 0 && <b> · 待领 {yard.pendingHuntWins}</b>}
    </button>
  );
}

/** 商盟：灵兽材料与灵兽的限购在灵兽苑结算。 */
export function PetShopLink() {
  return (
    <button type="button" className="pet-entry-chip" onClick={() => openPetYard('sources', 'shop')}>
      灵兽材料 · 限购与兑换
    </button>
  );
}
