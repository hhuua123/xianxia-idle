import { PhonePages } from '../phone/PhonePages';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  getItemConfig, getGongfaByBook, getItemPurchaseRealm, getSectShopOffer, REALMS, SECT_RANKS,
  getSupplyOffers, countUnlockedItem, canViewItemGoods, resourceUnits,
  type SectConfig, type RealmId,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type ActionFeedback } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GameNumber, ScrollModal, SealButton } from '../game';
import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import { GongfaArtwork } from '../gongfa/GongfaArtwork';
import './sect-library.css';
import './sect-market.css';
export { SectLibrary } from './SectLibrary';
type Category='equipment'|'sweep'|'pill'|'material'|'misc'|'manual';
const categoryNames:Record<Category,string>={equipment:'装备',sweep:'扫荡令',pill:'丹药',material:'材料',misc:'奇物',manual:'典籍'};
interface MarketOffer {itemId:string;source:'sect'|'supply';category:Category;realm:RealmId|'common';price:number;currency:'contribution'|'spiritStone';affordable:boolean;status:string;remaining?:number;limit?:number;}
export function SectMarket({sect,onResult}:{sect:SectConfig;onResult:(result:ActionFeedback)=>void}) {
  const player=useGameStore(s=>s.player),epoch=useGameStore(s=>s.inventorySaveEpoch);
  const sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const [realm,setRealm]=useState('all'),[category,setCategory]=useState('all'),[selected,setSelected]=useState('');
  const [detailOpen,setDetailOpen]=useState(false),[confirm,setConfirm]=useState<string|null>(null),[quantity,setQuantity]=useState(1),[busy,setBusy]=useState(false);
  useEffect(()=>{setDetailOpen(false);setConfirm(null);setBusy(false);},[epoch,sync.generation]);
  const pending=sync.pending>0,disabled=busy||pending;
  const catalogue:MarketOffer[]=[
    ...sect.shop.filter(g=>canViewItemGoods(player,g.itemId)).map(g=>{
      const o=getSectShopOffer(player,sect.id,g.itemId)!;
      const status=o.paused?'用途调整中，暂停售卖':o.forbidden?'仇恨核心禁售':o.rankRequired?`${SECT_RANKS[o.goods.minRank].name}解锁`:o.memberOnly?'本门弟子专享':o.realmRequired?'境界不足':o.affordable?'可购入':o.currency==='contribution'?'宗门贡献不足':'灵石不足';
      return {itemId:g.itemId,source:'sect' as const,category:getItemConfig(g.itemId)!.category,realm:getItemPurchaseRealm(g.itemId)??'common' as const,price:o.price,currency:o.currency,affordable:o.affordable,status};
    }),
    ...getSupplyOffers(player,'market').map(o=>({itemId:o.itemId,source:'supply' as const,category:'sweep' as const,realm:Object.keys(o.limits)[0] as RealmId,price:o.price,currency:'spiritStone' as const,affordable:!!player.sect.currentSectId&&o.remaining>0&&resourceUnits(player.resources.spiritStone)>=o.price,status:o.remaining<1?'今日售罄':`今日余 ${o.remaining}/${o.limit}`,remaining:o.remaining,limit:o.limit})),
  ];
  const realms=[...REALMS.map(r=>r.id),'common'].filter(id=>catalogue.some(g=>g.realm===id));
  const activeRealm=realms.includes(realm)||realm==='all'?realm:'all';
  const inRealm=catalogue.filter(g=>activeRealm==='all'||g.realm===activeRealm);
  const categories=(Object.keys(categoryNames) as Category[]).filter(c=>inRealm.some(g=>g.category===c));
  const activeCategory=categories.some(c=>c===category)?category:'all';
  const visible=inRealm.filter(g=>activeCategory==='all'||g.category===activeCategory);
  const current=visible.find(g=>g.itemId===selected)??visible[0],item=current&&getItemConfig(current.itemId);
  const confirmation=catalogue.find(g=>g.itemId===confirm);
  const balance=(o:MarketOffer)=>o.currency==='contribution'?player.sect.contribution:resourceUnits(player.resources.spiritStone);
  const art=(id:string,large=false)=>{const skill=getGongfaByBook(id);return skill?<GongfaArtwork className={large?'library-book-main':''} skillId={skill.id} size={large?'main':'thumb'}/>:<img className={large?'library-book-main':''} src={getItemConfig(id)?.icon} alt=""/>;};
  const purchase=(offer:MarketOffer,detail=false)=><SealButton aria-label={`${detail?'详情购入':'购买'}${getItemConfig(offer.itemId)?.name}`} disabled={!offer.affordable||disabled} onClick={()=>{setConfirm(offer.itemId);setQuantity(1);}}>购入</SealButton>;
  async function buy(){
    if(!confirmation?.affordable||disabled||quantity<1||quantity>(confirmation.remaining??1)||balance(confirmation)<confirmation.price*quantity)return;
    const identity={epoch,generation:sync.generation};setBusy(true);
    try {
      const result=await settledLocalAction(confirmation.source==='supply'
        ?useGameStore.getState().growthAction({type:'buySupply',itemId:confirmation.itemId,quantity})
        :useGameStore.getState().sectAction({type:'buy',sectId:sect.id,itemId:confirmation.itemId}));
      if(result.pending)await syncClient.syncNow();
      if(identity.epoch!==useGameStore.getState().inventorySaveEpoch||identity.generation!==syncClient.getSnapshot().generation)return;
      onResult(result);if(result.ok)setConfirm(null);
    }catch{onResult({ok:false,message:'交易尚未确认，请核对原请求。'});}finally{setBusy(false);}
  }
  const detail=item&&current?<><header><h3><ItemName itemId={item.id}/></h3><p><ItemGrade itemId={item.id}/> · {categoryNames[current.category]}</p></header>{art(item.id,true)}<p className="library-description">{item.description}</p><dl className="library-facts"><div><dt>开放境界</dt><dd>{current.realm==='common'?'通用':<RealmLabel realmId={current.realm}/>}</dd></div><div><dt>单件所需{current.currency==='contribution'?'贡献':'灵石'}</dt><dd><GameNumber value={current.price}/></dd></div><div><dt>纳戒持有</dt><dd><GameNumber value={countUnlockedItem(player,item.id)}/></dd></div>{current.source==='supply'&&<div><dt>今日可购</dt><dd>{current.remaining}/{current.limit}</dd></div>}</dl><div className="library-actions">{purchase(current,true)}<small>{current.status}</small></div></>:<p className="library-empty">此类暂无可购之物。</p>;
  return <section className="sect-market-catalogue" aria-label="宗门坊市货架">
    <div className="library-layout"><section className="library-catalogue" aria-label="物资目录">
      <div className="library-catalogue-heading"><nav aria-label="商品境界">{['all',...realms].map(id=><button key={id} aria-pressed={activeRealm===id} onClick={()=>{setRealm(id);setCategory('all');setSelected('');}}>{id==='all'?'全部境界':id==='common'?'通用':REALMS.find(r=>r.id===id)?.name}</button>)}</nav></div>
      <nav className="library-filters" aria-label="坊市品类">{[{id:'all',name:'全部'},...categories.map(id=>({id,name:categoryNames[id]}))].map(c=><button key={c.id} aria-pressed={activeCategory===c.id} onClick={()=>{setCategory(c.id);setSelected('');}}>{c.name}</button>)}</nav>
      <PhonePages label="目录" key={activeRealm+activeCategory}><div className="market-goods-grid">{visible.map(o=><article key={o.itemId} data-selected={current?.itemId===o.itemId}><button className="market-goods-select" aria-label={`查看${getItemConfig(o.itemId)?.name}`} aria-pressed={current?.itemId===o.itemId} onClick={()=>{setSelected(o.itemId);if(window.matchMedia('(max-width:760px)').matches)setDetailOpen(true);}}>{art(o.itemId)}<span><strong><ItemName itemId={o.itemId}/></strong><small><GameNumber value={o.price}/> {o.currency==='contribution'?'贡献':'灵石'}</small><small>{o.status}</small></span></button>{purchase(o)}</article>)}</div></PhonePages>
      {!visible.length&&<p className="library-empty">当前分类暂无商品。</p>}
    </section><section className="library-detail" aria-label="物资详情">{detail}</section></div>
    <ScrollModal open={detailOpen&&!!item} title="物资详情" className="library-mobile-detail" closePosition="top-right" onClose={()=>setDetailOpen(false)}>{detail}</ScrollModal>
    <ScrollModal open={!!confirmation} title="确认兑换" onClose={()=>setConfirm(null)}>{confirmation&&<><p><ItemName itemId={confirmation.itemId}/></p>{confirmation.source==='supply'&&<div className="supply-quantity"><label htmlFor="market-quantity">数量</label><input id="market-quantity" type="number" min={1} max={confirmation.remaining} value={quantity} onChange={e=>setQuantity(Math.max(1,Math.min(confirmation.remaining??1,Number(e.target.value)||1)))}/><SealButton variant="ink" disabled={disabled} onClick={()=>setQuantity(Math.max(1,Math.min(confirmation.remaining??1,Math.floor(balance(confirmation)/confirmation.price))))}>最大</SealButton></div>}<p>消耗 <GameNumber value={confirmation.price*quantity}/> {confirmation.currency==='contribution'?'贡献':'灵石'} · 持有 <GameNumber value={balance(confirmation)}/></p>{confirmation.source==='supply'&&<p>今日剩余 {confirmation.remaining} 件 · 子时补货</p>}<SealButton disabled={!confirmation.affordable||disabled||quantity>(confirmation.remaining??1)||balance(confirmation)<confirmation.price*quantity} onClick={()=>void buy()}>确认购入</SealButton></>}</ScrollModal>
    {pending&&<SealButton disabled={busy} onClick={()=>void syncClient.syncNow().catch(()=>onResult({ok:false,message:'回执尚未确认，请稍后再次核对。'}))}>核对原请求</SealButton>}
  </section>;
}
