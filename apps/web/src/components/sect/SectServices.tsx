import { PurchaseControl, usePurchaseSelection } from '../game/PurchaseControl';
import { GameButton } from '../game/GameButton';
import { ScrollArea } from '../phone/PhonePages';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  getItemConfig, getGongfaByBook, getItemPurchaseRealm, getSectShopOffer, REALMS, SECT_RANKS,
  getSupplyOffers, countUnlockedItem, canViewItemGoods, resourceUnits,
  type SectConfig, type RealmId,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GameNumber, ScrollModal } from '../game';
import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import { GongfaArtwork } from '../gongfa/GongfaArtwork';
import './sect-library.css';
import './sect-market.css';
export { SectLibrary } from './SectLibrary';
type Category='equipment'|'sweep'|'pill'|'material'|'misc'|'manual';
const categoryNames:Record<Category,string>={equipment:'装备',sweep:'扫荡令',pill:'丹药',material:'材料',misc:'奇物',manual:'典籍'};
interface MarketOffer {itemId:string;source:'sect'|'supply';category:Category;realm:RealmId|'common';price:number;currency:'contribution'|'spiritStone';affordable:boolean;status:string;remaining?:number;limit?:number;}
export function SectMarket({sect}:{sect:SectConfig}) {
  const player=useGameStore(s=>s.player),epoch=useGameStore(s=>s.inventorySaveEpoch);
  const sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const [realm,setRealm]=useState('all'),[category,setCategory]=useState('all'),[selected,setSelected]=useState('');
  const [detailOpen,setDetailOpen]=useState(false);
  useEffect(()=>{setDetailOpen(false);},[epoch,sync.generation]);
  const catalogue:MarketOffer[]=[
    ...sect.shop.filter(g=>canViewItemGoods(player,g.itemId)).map(g=>{
      const o=getSectShopOffer(player,sect.id,g.itemId)!;
      const status=o.paused?'用途调整中，暂停售卖':o.forbidden?'仇恨核心禁售':o.rankRequired?`${SECT_RANKS[o.goods.minRank].name}解锁`:o.memberOnly?'本门弟子专享':o.realmRequired?'境界不足':o.affordable?'可购入':o.currency==='contribution'?'宗门贡献不足':'灵石不足';
      return {itemId:g.itemId,source:'sect' as const,category:getItemConfig(g.itemId)!.category,realm:getItemPurchaseRealm(g.itemId)??'common' as const,price:o.price,currency:o.currency,affordable:o.affordable,status};
    }),
    ...getSupplyOffers(player,'market').map(o=>({itemId:o.itemId,source:'supply' as const,category:'sweep' as const,realm:Object.keys(o.limits)[0] as RealmId,price:o.price,currency:o.contribution?'contribution' as const:'spiritStone' as const,affordable:!!player.sect.currentSectId&&o.remaining>0&&(o.contribution?player.sect.contribution:resourceUnits(player.resources.spiritStone))>=o.price,status:o.remaining<1?'今日售罄':`今日余 ${o.remaining}/${o.limit}`,remaining:o.remaining,limit:o.limit})),
  ];
  const realms=[...REALMS.map(r=>r.id),'common'].filter(id=>catalogue.some(g=>g.realm===id));
  const activeRealm=realms.includes(realm)||realm==='all'?realm:'all';
  const inRealm=catalogue.filter(g=>activeRealm==='all'||g.realm===activeRealm);
  const categories=(Object.keys(categoryNames) as Category[]).filter(c=>inRealm.some(g=>g.category===c));
  const activeCategory=categories.some(c=>c===category)?category:'all';
  const visible=inRealm.filter(g=>activeCategory==='all'||g.category===activeCategory);
  const current=visible.find(g=>g.itemId===selected)??visible[0],item=current&&getItemConfig(current.itemId);
  const art=(id:string,large=false)=>{const skill=getGongfaByBook(id);return skill?<GongfaArtwork className={large?'library-book-main':''} skillId={skill.id} size={large?'main':'thumb'}/>:<img className={large?'library-book-main':''} src={getItemConfig(id)?.icon} alt=""/>;};
  const selection=usePurchaseSelection();
  const purchase=(offer:MarketOffer,detail=false)=><PurchaseControl selection={selection(offer.itemId)}
    source={offer.source==='supply'?{type:'supply'}:{type:'sect',sectId:sect.id}}
    itemId={offer.itemId} remaining={offer.remaining} price={offer.price}
    contribution={offer.currency==='contribution'} disabled={!offer.affordable}
    label={`${detail?'详情购入':'购买'}${getItemConfig(offer.itemId)?.name}`}/>;
  const detail=item&&current?<><header><h3><ItemName itemId={item.id}/></h3><p><ItemGrade itemId={item.id}/> · {categoryNames[current.category]}</p></header>{art(item.id,true)}<p className="library-description">{item.description}</p><dl className="library-facts"><div><dt>开放境界</dt><dd>{current.realm==='common'?'通用':<RealmLabel realmId={current.realm}/>}</dd></div><div><dt>单件所需{current.currency==='contribution'?'贡献':'灵石'}</dt><dd><GameNumber value={current.price}/></dd></div><div><dt>纳戒持有</dt><dd><GameNumber value={countUnlockedItem(player,item.id)}/></dd></div>{current.source==='supply'&&<div><dt>今日可购</dt><dd>{current.remaining}/{current.limit}</dd></div>}</dl><div className="library-actions">{purchase(current,true)}<small>{current.status}</small></div></>:<p className="library-empty">此类暂无可购之物。</p>;
  return <section className="sect-market-catalogue" aria-label="宗门坊市货架">
    <div className="library-layout"><section className="library-catalogue" aria-label="物资目录">
      <div className="library-catalogue-heading"><nav aria-label="商品境界">{['all',...realms].map(id=><GameButton skin="tab" fit key={id} aria-pressed={activeRealm===id} onClick={()=>{setRealm(id);setCategory('all');setSelected('');}}>{id==='all'?'全部境界':id==='common'?'通用':REALMS.find(r=>r.id===id)?.name}</GameButton>)}</nav></div>
      <nav className="library-filters" aria-label="坊市品类">{[{id:'all',name:'全部'},...categories.map(id=>({id,name:categoryNames[id]}))].map(c=><GameButton skin="tab" fit key={c.id} aria-pressed={activeCategory===c.id} onClick={()=>{setCategory(c.id);setSelected('');}}>{c.name}</GameButton>)}</nav>
      <ScrollArea label="目录" key={activeRealm+activeCategory}><div className="market-goods-grid">{visible.map(o=><article key={o.itemId} data-selected={current?.itemId===o.itemId}><GameButton skin="custom" className="market-goods-select" aria-label={`查看${getItemConfig(o.itemId)?.name}`} aria-pressed={current?.itemId===o.itemId} onClick={()=>{setSelected(o.itemId);if(window.matchMedia('(max-width:760px)').matches)setDetailOpen(true);}}>{art(o.itemId)}<span><strong><ItemName itemId={o.itemId}/></strong><small><GameNumber value={o.price}/> {o.currency==='contribution'?'贡献':'灵石'}</small><small>{o.status}</small></span></GameButton>{purchase(o)}</article>)}</div></ScrollArea>
      {!visible.length&&<p className="library-empty">当前分类暂无商品。</p>}
    </section><section className="library-detail" aria-label="物资详情">{detail}</section></div>
    <ScrollModal open={detailOpen&&!!item} title="物资详情" className="library-mobile-detail" closePosition="top-right" onClose={()=>setDetailOpen(false)}>{detail}</ScrollModal>
  </section>;
}
