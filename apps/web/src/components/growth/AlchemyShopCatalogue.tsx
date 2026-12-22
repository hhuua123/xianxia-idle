import { PurchaseControl, usePurchaseSelection } from '../game/PurchaseControl';
import { GameButton } from '../game/GameButton';
import { DesktopScrollArea, usePhone } from '../phone/PhonePages';
import {useState} from 'react';
import {getItemConfig} from '@xianxia/shared';
import {GameNumber,ScrollModal} from '../game';
import {ItemName,ItemGrade} from '../game/RealmGrade';
import './alchemy-shop.css';
export interface AlchemyShopOffer {itemId:string;recipeId:string|null;rank:number;category:string;learned:boolean;manualPrice:number;pillPrice:number|null;remaining:number;dailyLimit:number}
type Offer=AlchemyShopOffer;
const categories:Record<string,string>={all:'全部',breakthrough:'破境',demon:'心魔',pet:'灵兽',attribute:'属性'};
export function AlchemyShopCatalogue({offers,manual,balance,disabled}:{offers:Offer[];manual:boolean;balance:number;disabled:boolean}) {
 const [category,setCategory]=useState('all'),[selected,setSelected]=useState(''),[detailOpen,setDetailOpen]=useState(false);
 const visible=offers.filter(x=>category==='all'||x.category===category),current=visible.find(x=>x.itemId===selected)??visible[0];
 const phone = usePhone();
 const price=(x:Offer)=>manual?x.manualPrice:x.pillPrice!;
 const art=(x:Offer)=>manual?'/assets/ui/manual_scroll.png':getItemConfig(x.itemId)?.icon??'/assets/icons/item_pill.png';
 const status=(x:Offer)=>manual?(x.learned?'已掌握':`需${['','一','二','三'][x.rank]}品丹师炼制`):`今日可购 ${x.remaining} / ${x.dailyLimit} 颗`;
 const selection=usePurchaseSelection();
 const buy=(x:Offer)=>{
   const text=manual?(x.learned?'已掌握':'购得丹方'):'购入';
   return <PurchaseControl selection={selection(x.itemId)} source={manual?{type:'recipe',recipeId:x.recipeId??''}:{type:'pill'}}
     itemId={x.itemId} price={price(x)} remaining={manual?1:x.remaining}
     disabled={disabled||(manual?x.learned||!x.recipeId:x.remaining<1)}
     text={text} label={manual?text:'购买'+getItemConfig(x.itemId)?.name}/>;
 };
 const detail=current?<><header><h3><ItemName itemId={current.itemId}/>{manual&&' · 丹方'}</h3><p>{categories[current.category]} · <ItemGrade itemId={current.itemId}/></p></header><img className="alch-shop-main-art" src={art(current)} alt=""/><p className="alch-shop-description">{getItemConfig(current.itemId)?.description}</p><dl><div><dt>{manual?'研习所得':'今日限售'}</dt><dd>{manual?'掌握此丹方，可按方炼制':status(current)}</dd></div><div><dt>所需灵石</dt><dd><GameNumber value={price(current)}/>{!manual&&' / 颗'}</dd></div><div><dt>当前持有</dt><dd><GameNumber value={balance}/></dd></div></dl><div className="alch-shop-detail-action">{buy(current)}<small>{manual?(current.learned?'丹方已掌握，无需重复购买':status(current)):current.remaining<1?'今日已售罄，子时再来':balance<price(current)?'灵石不足':'购入后收入纳戒'}</small></div></>:<p className="alch-shop-empty">此类暂无可购之物。</p>;
 return <><nav className="alch-shop-filters" aria-label="货架类别">{Object.entries(categories).filter(([id])=>id==='all'||offers.some(x=>x.category===id)).map(([id,name])=><GameButton skin="tab" fit key={id} aria-pressed={category===id} onClick={()=>{setCategory(id);setSelected('');}}>{name}</GameButton>)}</nav><div className="alch-shop-layout"><DesktopScrollArea label="丹药货架" key={category+manual}><div className="alchemy-shop-list">{visible.map(x=><article key={x.itemId} data-selected={current?.itemId===x.itemId}><GameButton skin="custom" className="alch-shop-select" aria-label={`查看${getItemConfig(x.itemId)?.name}${manual?'丹方':''}`} aria-pressed={current?.itemId===x.itemId} onClick={()=>{setSelected(x.itemId);if(phone)setDetailOpen(true);}}><img src={art(x)} alt=""/><span><h4><ItemName itemId={x.itemId}/>{manual&&' · 丹方'}</h4><p>{status(x)}</p><strong><GameNumber value={price(x)}/> 灵石{!manual&&' / 颗'}</strong></span></GameButton>{buy(x)}</article>)}</div>
   </DesktopScrollArea>
   {phone && !visible.length && <p className="alch-shop-empty">此类暂无可购之物。</p>}
   <section className="alch-shop-detail" aria-label="丹药货品详情"><DesktopScrollArea label="货品详情" key={current?.itemId}>{detail}</DesktopScrollArea></section></div><ScrollModal open={detailOpen&&!!current} title="丹药货品详情" className="alch-shop-mobile" closePosition="top-right" onClose={()=>setDetailOpen(false)}>{detail}</ScrollModal></>;
}
