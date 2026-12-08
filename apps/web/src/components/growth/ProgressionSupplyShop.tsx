import { useEffect, useState, useSyncExternalStore } from 'react';
import { getSupplyOffers, getItemConfig, resourceUnits, type PlayerState } from '@xianxia/shared';
import { useGameStore, settledLocalAction } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GameNumber, ScrollModal, SealButton } from '../game';
import { ItemName } from '../game/RealmGrade';
import { useActionNotice } from '../game/ActionNotice';
import './progression-supplies.css';
export function ProgressionSupplyShop({ vendor }: { vendor: 'market' | 'forging' }) {
  const p = useGameStore(s => s.player), epoch = useGameStore(s => s.inventorySaveEpoch);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [selected, setSelected] = useState<string | null>(null), [quantity, setQuantity] = useState(1), [busy, setBusy] = useState(false), [notice, setNotice] = useActionNotice('');
  useEffect(() => { setSelected(null); setBusy(false); }, [epoch, sync.generation]);
  const offers = getSupplyOffers(p, vendor), offer = offers.find(o => o.itemId === selected);
  const disabled = busy || sync.pending > 0;
  async function buy() {
    if (!offer || disabled) return;
    setBusy(true);const identity={epoch,generation:sync.generation};
    try { const result = await settledLocalAction(useGameStore.getState().growthAction({ type: 'buySupply', itemId: offer.itemId, quantity }));
      if(result.pending)await syncClient.syncNow();
      if(identity.epoch!==useGameStore.getState().inventorySaveEpoch||identity.generation!==syncClient.getSnapshot().generation)return;
      setNotice(result.message); if(result.ok)setSelected(null);
    } catch { setNotice('购买结果尚未确认，请核对原请求。'); } finally { setBusy(false); }
  }
  return <section className="progression-shop" aria-label={vendor === 'market' ? '每日扫荡令' : '炼器材料与洗练石'}>
    <h3>{vendor === 'market' ? '每日扫荡令' : '炼器材料与洗练石'}</h3><p>子时补货，各宗门共用每日限额。{vendor === 'forging' ? '六部位材料每种每日三件。' : '随境界逐渐开放购买上限。'}</p>
    {!offers.length && <p>{vendor === 'market' ? '练气开放地图扫荡令，筑基开放秘境扫荡令。' : '筑基后可购置炼器材料。'}</p>}
    <div className="progression-offers">{offers.map(o => <article key={o.itemId}><img src={getItemConfig(o.itemId)?.icon} alt="" /><div><h4><ItemName itemId={o.itemId} /></h4><p><GameNumber value={o.price} /> 灵石 / 件 · 今日余 {o.remaining}/{o.limit}</p></div><SealButton disabled={disabled || o.remaining < 1 || resourceUnits(p.resources.spiritStone) < o.price} onClick={() => { setSelected(o.itemId); setQuantity(1); }} aria-label={`购买${getItemConfig(o.itemId)?.name}`}>购入</SealButton></article>)}</div>
    <ScrollModal open={!!offer} title="购买每日物资" onClose={() => setSelected(null)}>{offer && <><h3><ItemName itemId={offer.itemId} /></h3><p>{getItemConfig(offer.itemId)?.description}</p><div className="supply-quantity"><label htmlFor={`supply-count-${vendor}`}>数量</label><input id={`supply-count-${vendor}`} type="number" min={1} max={offer.remaining} value={quantity} onChange={e => setQuantity(Math.max(1,Math.min(offer.remaining,Number(e.target.value)||1)))} /><SealButton variant="ink" disabled={disabled} onClick={() => setQuantity(Math.max(1,Math.min(offer.remaining,Math.floor(resourceUnits(p.resources.spiritStone)/offer.price))))}>最大</SealButton></div><p>合计 <GameNumber value={offer.price * quantity} /> 灵石 · 今日余 {offer.remaining} 件</p><SealButton disabled={disabled || quantity > offer.remaining || resourceUnits(p.resources.spiritStone) < offer.price * quantity} onClick={() => void buy()}>确认购买</SealButton></>}</ScrollModal>
    {sync.pending>0&&<SealButton disabled={busy} onClick={()=>void syncClient.syncNow().catch(()=>setNotice('回执尚未确认，请稍后再次核对。'))}>核对原请求</SealButton>}
  </section>;
}
