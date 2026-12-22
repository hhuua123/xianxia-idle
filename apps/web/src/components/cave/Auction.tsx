import {GARDEN,trees,saleTrees,type Tree,type EstateIntent} from '@xianxia/shared';
import {AuctionPrivileges} from '../renown/AuctionPrivileges';
import {AttributeBonuses} from '../game/EquipmentAttributes';
import {puppetRules,getGearConfig,BAG_RECIPES} from '@xianxia/shared';
import {useState} from 'react';
import {eyeValue,auctionSeats,auctionNames,auctionName,auctionCost,auctionSpend,needsAuction,auctionQuote,directPrice,getItemConfig,
  getAlchemyShop,resourceUnits,canViewRealmGoods,moduleUnlocked,type PlayerState,type AuctionBook,type AuctionLot,type AuctionIntent} from '@xianxia/shared';
import {GameButton as Button} from '../game';
import './auction.css';

const portraits=['youth_m6','mid_f1','elder_m2','youth_f3','elder_f1','mid_m3','youth_m1','mid_f4','elder_m5'];

const face=(i:number)=><img src={'/assets/npc/npc_'+portraits[i]+'.webp'} alt=""/>;
const art=(l:AuctionLot)=>l.kind==='机关图谱'?getItemConfig(puppetRules.drawing.itemId)!.icon:l.kind==='炼器图纸'?BAG_RECIPES.find(r=>r.id===l.id)!.icon:l.kind==='炼器心得'?'/assets/ui/manual_scroll.png':l.kind==='丹方'?'/assets/ui/manual_book.png':l.id==='earthheart'?'/assets/inventory/detail_ore.webp':getItemConfig(l.id)?.icon;
const fmt=(n:number)=>n.toLocaleString('zh-CN');
const lotAt=(b:AuctionBook,i:number)=>i===9?b.rare:i===8?b.vip:i===7?b.drawing:i===6?b.reserve:b.lots[i];
type Props={p:PlayerState;send:(a:EstateIntent)=>Promise<AuctionBook|undefined>;go:(tab:'府邸')=>void};
export function Auction({p,send,go}:Props){
 const [seed,chooseSeed]=useState<Tree|null>(null);
 const [idx,select]=useState(-1),[confirm,set]=useState<AuctionIntent['op']|null>(null);
 const eye=eyeValue(p,"auction");
 const day=p.sect.dayIndex,b=p.estate?.auction,wallet=Math.floor(resourceUnits(p.resources.spiritStone));
 const command=(op:AuctionIntent['op'],index=0,price=0)=>send({type:'auction',op,day,index,price});
 if(!canViewRealmGoods(p,'foundation')||!moduleUnlocked(p,'market'))return <p>筑基并学会商盟见闻后，沈掌柜邀你入席。</p>;
 if(!b||needsAuction(p))return <div className="auc welcome">
  <img src="/assets/npc/npc_mid_m2.webp" alt="沈掌柜"/><h3>道友，请上座</h3>
  <p>每日三至六件珍品，依次上拍。首次举牌前可一口价拍得。</p>
  <Button onClick={()=>command('open')}>查看今日拍单</Button></div>;
 const list=[...(b.vip?[b.vip]:[]),...(b.rare?[b.rare]:[]),...b.lots,...(b.reserve?[b.reserve]:[]),...(b.drawing?[b.drawing]:[])];
 const key=(l:AuctionLot)=>l===b.rare?9:l===b.vip?8:l===b.drawing?7:l===b.reserve?6:b.lots.indexOf(l);
 const current=b.lots.findIndex(l=>l.status==='open');
 const lot=lotAt(b,idx);
 const total=list.reduce((n,l)=>n+(l.status==='sold'&&l.day===day?l.paid:0),0);
 const sum=list.reduce((n,l)=>n+(l.star&&!l.paid?auctionCost(l,p):0),0);
 const batch:AuctionLot[]=[];
 if(current>=0)for(const l of b.lots.slice(current)){if(l.star||l.status!=='open')break;batch.push(l);}
 const to=(i:number)=>{set(null);select(i)};
 const seat=(i:number)=> <span key={i}>{face(i)}{auctionNames[i]}<small>{auctionSpend(b,i)?'已付 '+auctionSpend(b,i):['小件','珍材','丹方','精血','灵材','器物','装备','法宝','古物'][i]}</small></span>;
 const submit=async(op:AuctionIntent['op'])=>{
   set(null);
   if(op==='batch'){command(op,current,auctionQuote(b.lots[current],p).next);return;}
   if(!lot)return;
   const quote=auctionQuote(lot,p);
   const updated=await command(op,idx,op==='buy'?quote.buy:quote.next);
   if(op!=='skip'||!updated||updated.day!==day)return;
   // 只跟随本次已确认的结拍结果。地母石暂离后仍可在拍单续拍。
   const settled=lotAt(updated,idx);
   if(settled?.id!==lot.id)return;
   if(settled.status==='held'&&lot.id==='earthheart'){select(-1);return;}
   if(settled.status!=='passed')return;
   select(idx===8&&updated.rare?.status==='held'?9:updated.lots.findIndex(l=>l.status==='open'));
 };
 const stage=(l:AuctionLot)=>{
   const seats=auctionSeats(l),lead=l.bidders.at(-1)!,quote=auctionQuote(l,p);
   const {next,buy,discount}=quote;
   const price=confirm==='buy'?buy:next,first=l.bidders.length===2;
   const other=sum-(l.star&&!l.paid?quote.estimate:0);
   const book=l.kind==='丹方'?getAlchemyShop(p).find(a=>a.recipeId===l.id):undefined;
   const gear=l.kind==='装备'?getGearConfig(l.id):null;
   const learned=l.kind==='炼器心得'&&p.forging?.manualRanks.includes(Number(l.id));
   const hint=l.kind==='机关图谱'?puppetRules.drawing.description:l.kind==='炼器图纸'?'拍得后在纳戒学习，可反复打造芥子袋。':l.kind==='炼器心得'?(learned?'已习得，请让拍':'拍得即学习，用于炼器师晋品'):l.id==='earthheart'?'晋升灵秀山庄，开辟后山药圃':book?'丹堂原价 '+book.manualPrice+' · '+(book.learned?'已习得，请让拍':'拍得即学会'):getItemConfig(l.id)?.description;
   const target=l.status==='held'||idx===current;
   return <>
     <div className="auc-bar"><Button skin="link" onClick={()=>to(-1)}>‹ 今日拍单</Button><span>{idx===9?'珍品专拍':idx===8?'贵宾增拍':idx>=6?'专拍留席':'第 '+(idx+1)+' / '+b.lots.length+' 件'} · {l.kind}{discount>0 && <span className="auc-mirage"> · 蜃天幻瞳 −{discount}%</span>}</span></div>
     <div className="auc-table" key={idx}>
       <section className="auc-show"><h3>{auctionName(l,p)}{l.qty>1?' × '+l.qty:''}</h3>
         <p>{gear?<AttributeBonuses bonuses={gear.statBonuses}/>:hint}</p><img className="auc-object" src={art(l)} alt=""/>
         <div className="auc-seats">{seats.map(id=><span key={id} data-lead={lead===id}>{face(id)}{auctionNames[id]}<small>{id===lead?'领价':l.bidders.includes(id)?'被超越':'观望'}</small></span>)}</div>
       </section>
       <section className="auc-pay">
       {l.paid?<><h3>{l.status==='sold'?'落槌成交':auctionNames[lead]+'拍得'} · {fmt(l.paid)}</h3>
         {l.status==='sold'&&<p>{l.kind==='机关图谱'||l.kind==='炼器图纸'?'图纸已收入纳戒 · 在「图纸」中学习':l.kind==='炼器心得'?'已收录炼器心得':book?'已学会丹方，前往宗门丹堂炼制':l.id==='earthheart'?'已存入洞府府库':'已收入纳戒'} · {l.paid===buy?'一口价':(l.paid>buy?'多付 ':'省下 ')+fmt(Math.abs(l.paid-buy))+' 灵石'}</p>}
         {l.id==='earthheart'&&<Button onClick={()=>go('府邸')}>回府查看</Button>}
         <Button onClick={()=>to(current)}>{current<0?'查看成交簿':'下一件 · '+auctionName(b.lots[current],p)}</Button></>:<>
       <div>{auctionNames[lead]}领价 <strong>{fmt(quote.lead)}</strong></div>
       <small>{discount?'下口加价':'每口'} {fmt(quote.increment)} · 封顶 {fmt(quote.ceiling)} · {first?'':'原'}一口价 {discount>0&&<s>{fmt(directPrice(l))} </s>}<bdi>{fmt(buy)}</bdi></small>
       {first&&<small>沈掌柜 · {auctionSpend(b,seats[2])?auctionNames[seats[2]]+'已花了些灵石。':l.eager?auctionNames[seats[2]]+'特意来问过此物。':'多是散客，不妨试试。'}</small>}
       <details><summary>竞价记录 · {l.bidders.length*2-2} 口</summary>
        {l.bidders.map((id,i)=><div key={i}>{i>1&&'你 '+fmt(quote.at(8+2*i))+' → '}{auctionNames[id]} {fmt(quote.at(i?9+2*i:10))}</div>)}</details>
       {!target?<Button onClick={()=>to(current)}>先看第 {current+1} 件</Button>:confirm?<>
         <p>{confirm==='skip'?'保留原进度，随时续拍。':confirm==='buy'?'立即拍得，不再接受跟价。':first?'举牌后本件一口价失效，无人跟价即成交。':'无人跟价即按本口成交。'}</p>
         {confirm!=='skip'&&<p>成交后余 {fmt(wallet-price)} 灵石{wallet-price<other&&<b> · 其他关注拍品还差 {fmt(other-wallet+price)}</b>}</p>}
         <Button onClick={()=>submit(confirm)}>{confirm==='skip'?'确认离席':confirm==='buy'?'确认拍得':'确认举牌'}</Button>
         <Button skin="link" onClick={()=>set(null)}>再想想</Button>
       </>:<>
         <p>{wallet<next?'还差 '+fmt(next-wallet)+' 灵石':next>buy?'本口比原一口价贵 '+fmt(next-buy):first?'首口举牌后，一口价失效':'未拍得不扣灵石'}</p>
         <Button skin="primary" disabled={wallet<next||book?.learned||learned} onClick={()=>first||next===quote.at(16)||wallet-next<other?set('bid'):submit('bid')}>举牌 {fmt(next)}</Button>
         {first&&<Button className="auc-gold" disabled={wallet<buy||book?.learned||learned} onClick={()=>set('buy')}>一口价拍得 {fmt(buy)}</Button>}
         {l.kind!=='机关图谱'&&<Button skin="link" onClick={()=>l.id==='earthheart'?set('skip'):submit('skip')}>{l.id==='earthheart'?'暂离留席':'让拍'}</Button>}
       </>}</>}
       </section>
     </div>
   </>;
 }
 return <div className="auc">
  <div className="auc-bar"><span>灵石 {fmt(wallet)}</span><span>今日已付 {fmt(total)}</span></div>
  {lot?stage(lot):<>
   {eye>0&&<small className="auc-mirage">蜃天幻瞳 · 估值、竞拍价与一口价均降低 {eye}%</small>}
   <AuctionPrivileges p={p} book={b} send={send}/>
   {p.estate?.rank===2&&b.day===day&&saleTrees.some(id=>!p.estate?.garden?.trees[id])&&<details className="garden-sale">
    <summary>商盟仙种 · 每株 {fmt(GARDEN.seedPrice)} 灵石</summary>
    {saleTrees.filter(id=>!p.estate?.garden?.trees[id]).map(id=><Button key={id} skin="custom" disabled={wallet<GARDEN.seedPrice}
      onClick={()=>{if(seed===id)send({type:'garden',action:{op:'seed',id,day}});chooseSeed(seed===id?null:id)}}>
      <img src={'/assets/garden/'+id+'-2.webp'} alt=""/><span>{trees[id].name}<small>{trees[id].effect} +{trees[id].bonus[0]}%</small></span>
      <b>{wallet<GARDEN.seedPrice?'灵石不足':seed===id?'确认购买':'购种'}</b></Button>)}
   </details>}
   <details><summary>沈掌柜 · 今日九位道友在席　›</summary><div className="auc-seats roster">{auctionNames.map((_,i)=>seat(i))}</div></details>
   <h3>{list.some(l=>l.status==='open'||l.status==='held')?'今日拍单 · '+list.length+' 件':'今日成交簿'}</h3>
   {list.map(l=><div key={key(l)} className="auc-lot">
     <Button skin="custom" onClick={()=>to(key(l))}><img src={art(l)} alt=""/>
       <span>{auctionName(l,p)}{l.qty>1?' × '+l.qty:''}<small>{l===b.vip?'贵宾增拍':l===b.rare?'珍品专拍':l.kind} · {l.status==='held'?'已留席':l.status==='passed'?auctionNames[l.bidders.at(-1)!]+'拍得':l.status==='sold'?'已拍得':key(l)===current?'正在上拍':'候场'}</small></span>
       <span><small>{l.paid?'成交价':l.bidders.length===2?'一口价':'下一口'}</small>{fmt(auctionCost(l,p))}</span>
     </Button>
     {!l.paid&&<Button skin="custom" aria-label={'关注'+auctionName(l,p)} aria-pressed={l.star} onClick={()=>command('star',key(l))}>{l.star?'★':'☆'}</Button>}
   </div>)}
   <small>{sum?'关注估价 '+fmt(sum)+(sum>wallet?' · 还差 '+fmt(sum-wallet):' · 可余 '+fmt(wallet-sum)):'点 ☆ 关注 · 普通拍品每日子时更换，信物可留席'}</small>
   {confirm==='batch'?<><p>跳过 {batch.map(l=>auctionName(l,p)).join('、')}？普通拍品直接让拍，信物留席。</p>
   <Button onClick={()=>submit('batch')}>确认跳过</Button><Button skin="link" onClick={()=>set(null)}>取消</Button></>:current>=0&&<div className="auc-bar">
     <Button skin="primary" onClick={()=>to(current)}>入席 · 第 {current+1} 件</Button>
     {!!batch.length&&<Button skin="link" onClick={()=>set('batch')}>跳过未关注</Button>}
   </div>}
   {list.some(l=>l.status==='held'&&l.id==='earthheart')&&<Button onClick={()=>to(key(list.find(l=>l.status==='held'&&l.id==='earthheart')!))}>续拍地母石</Button>}
   {p.estate?.paid&&<Button skin="link" onClick={()=>go('府邸')}>回府查看</Button>}
  </>}
 </div>
}
