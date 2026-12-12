import { WorkshopLayout } from './WorkshopLayout';
import './progression-supplies.css';
import { useActionNotice } from '../game/ActionNotice';
import {WorkshopItemModal} from './WorkshopItemModal';
import {AlchemyShopCatalogue} from './AlchemyShopCatalogue';
import {WorkshopMerchant} from '../sect/SectAffairs';
import { AlchemyFurnace } from './AlchemyFurnace';
import './alchemy-page.css';
import {useAlchemyJourney} from '../../stores/alchemyJourney';
import { useState, useEffect, useSyncExternalStore } from 'react';
import { ALCHEMY, ALCHEMY_EXAM, canViewRealmGoods, getAlchemy, getAlchemyPlan, getAlchemyShop, getAlchemyPillOffers, getAlchemyRealmRanks, knowsAlchemyRecipe, alchemyPromotion, alchemyQuote, getItemConfig, resourceUnits, type AlchemyIntent, type AlchemyReceipt } from '@xianxia/shared';
import { useGameStore, settledLocalAction } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { SealButton, ScrollModal, GameNumber, GameBackButton } from '../game';
import { ItemName } from '../game/RealmGrade';
import './alchemy.css';
const labels:Record<string,string>={breakthrough:'破境丹',demon:'心魔丹',pet:'灵兽丹',attribute:'属性丹',health:'生命',attack:'攻击',spirit:'神识',physicalResist:'物抗',magicResist:'法抗',speed:'速度'};
const reasons:Record<string,string>={alchemy_busy:'丹炉正在炼制，请待此批完成',alchemy_realm_required:'当前境界尚不能炼制此丹药',alchemy_recipe_required:'尚未掌握此丹方，请向炼丹长老购买',alchemy_recipe_known:'此丹方已掌握',alchemy_daily_limit:'今日可购数量不足',alchemy_not_for_sale:'此丹药不出售',insufficient_spirit_stone:'灵石不足',sect_required:'请先拜入宗门',alchemy_rank_required:'炼丹师品数不足',alchemy_herb_missing:'洞府灵草不足',alchemy_rent_missing:'租火灵石不足',alchemy_material_missing:'副本药材不足',inventory_full:'纳戒空间不足',alchemy_affinity_required:'赠礼认可价值尚未达到五千',alchemy_foundation_required:'筑基期后方可赠礼拜师',alchemy_exam_required:'尚未达到考核要求',alchemy_exam_failed:'火候尚欠，请重新参悟',stale_alchemy_quote:'进度已变化，请重新确认',use_alchemy_workshop:'请使用丹堂新丹方'};
export function AlchemyWorkshop({ standalone = false, mentorOnly = false, shopOnly = false }: { standalone?: boolean; mentorOnly?: boolean; shopOnly?: boolean }) {
 const player=useGameStore(s=>s.player),act=useGameStore(s=>s.growthAction),sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
 const draft=useAlchemyJourney.getState().draft;
 const [tab,setTab]=useState(standalone ? (draft?.tab && draft.tab!=='master' && draft.tab!=='legacy' ? draft.tab : 'breakthrough') : 'master'),[selected,setSelected]=useState(draft?.selected??ALCHEMY.recipes[0].id),[requestedRank,setRank]=useState(draft?.rank??1),[batches,setBatches]=useState(draft?.batches??1),[busy,setBusy]=useState(false),[notice,setNotice]=useActionNotice(''),[exam,setExam]=useState(false),[answers,setAnswers]=useState<[number,number,number]>([0,0,0]);
 const ranks=getAlchemyRealmRanks(player),rank=ranks.includes(requestedRank)?requestedRank:(ranks[0]??0);
 useEffect(()=>{if(standalone)useAlchemyJourney.setState({draft:{tab,selected,rank,batches}});},[standalone,tab,selected,rank,batches]);
 function source(target:'map'|'cave') {
  useAlchemyJourney.setState({open:false,active:true,generation:sync.generation,epoch:useGameStore.getState().inventorySaveEpoch});
  useGameStore.getState().setActiveTab(target);
 }
 const [shopTab,setShopTab]=useState<'manual'|'pill'|'furnace'>('manual');
 const [purchase,setPurchase]=useState<AlchemyIntent|null>(null);
 const [equipmentPicker,setEquipmentPicker]=useState<'furnace'|'fire'|null>(null);
 const [detailItem,setDetailItem]=useState<string|null>(null);
 const epoch=useGameStore(s=>s.inventorySaveEpoch);
 useEffect(()=>{setDetailItem(null);},[sync.generation,epoch]);
 const [lastRecipeId,setLastRecipeId]=useState<string|null>(null);
 const [resultPanel,setResultPanel]=useState<AlchemyReceipt|null>(null);
 const state=getAlchemy(player),promotion=alchemyPromotion(player),sect=player.sect.currentSectId??'',affinity=state.affinity[sect+':alchemy']??0;
 const job=state.job;
 const ready=job?Math.floor(job.elapsedMs/ALCHEMY.batchDurationMs):0;
 const seconds=job?Math.ceil((ALCHEMY.batchDurationMs-job.elapsedMs%ALCHEMY.batchDurationMs)/1000):0;
 const countdown=`${Math.floor(seconds/60).toString().padStart(2,'0')}:${(seconds%60).toString().padStart(2,'0')}`;
 const waitingForBag=!!job&&ready>job.delivered;
 const entries=ALCHEMY.recipes.filter(r=>r.rank===rank&&r.category===tab&&canViewRealmGoods(player,r.realmId)),recipe=entries.find(r=>r.id===selected)??entries[0]??ALCHEMY.recipes.find(r=>r.id===(job?.recipeId??lastRecipeId)&&canViewRealmGoods(player,r.realmId)),plan=recipe?getAlchemyPlan(player,recipe.id):null;
 useEffect(()=>{if(recipe&&recipe.id!==lastRecipeId)setLastRecipeId(recipe.id);},[recipe,lastRecipeId]);
 const amount=Math.min(batches,Math.max(1,plan?.max??1));
 const pending=sync.pending>0;
 const shop=getAlchemyShop(player);
 async function run(intent:AlchemyIntent) {
  if(busy||pending)return;setBusy(true);setNotice('');
  const before=useGameStore.getState().player,command={type:'alchemy' as const,intent,actionId:getAlchemy(before).actionId+1,quote:alchemyQuote(before,intent)};
  const generation=sync.generation;
  try {
   const result=await settledLocalAction(act(command));
   if(result.pending) await syncClient.syncNow();
   if(generation!==syncClient.getSnapshot().generation)return;
   const receipt=useGameStore.getState().player.alchemy?.lastReceipt;
   if(receipt?.actionId===command.actionId&&receipt.quote===command.quote) {
    setNotice(receipt.command==='craft'?`已开炉 · 共${receipt.batches}炉，每炉15分钟，依次炼制`:receipt.command==='buyManual'?'丹方已掌握，可前往丹房配药':receipt.command==='buyPill'?`购得 ${getItemConfig(receipt.itemId!)?.name} ${receipt.quantity}颗，已收入纳戒`:receipt.itemId?`开炉成丹 · ${getItemConfig(receipt.itemId)?.name} ${receipt.quantity}颗 · 共${receipt.batches}炉${receipt.stopReason?'，'+(reasons[receipt.stopReason]??receipt.stopReason)+'，已停炉':''}`:'师承事务已办妥');setExam(false);setPurchase(null);
   } else setNotice(result.pending?'结果尚未确认，请点击核对原请求，不要重复开炉':reasons[result.message]??result.message);
  } catch {setNotice('事务尚未确认，请核对原请求后再开炉');} finally {setBusy(false);}
 }
 async function reconcile() {
  if(busy)return;setBusy(true);
  try {await syncClient.syncNow();if(syncClient.getSnapshot().pending===0){setPurchase(null);setNotice('已核对当前事务，请查看丹方与纳戒。');}else setNotice('结果仍待确认，原请求已保留。');}
  catch {setNotice('结果尚未确认，原请求已保留，请稍后重试。');}
  finally {setBusy(false);}
 }
 const occupation=state.rank?['','一品','二品','三品'][state.rank]+'炼丹师':state.apprenticed?'丹堂学徒':'尚未拜师';
 if(shopOnly) {
  const qiPills=getAlchemyPillOffers(player).filter(x=>x.realmId==='qi');
  const shelfRank=shopTab==='pill'&&requestedRank===0?0:shopTab==='pill'?Math.min(rank,2):rank;
  const shelfRanks=shopTab==='pill'?[...(qiPills.length?[0]:[]),...ranks.filter(n=>n<3)]:ranks;
  const offers=[...shop.map(x=>({...x,category:x.recipe.category,rank:x.recipe.rank})),...qiPills.map(x=>({...x,recipeId:null,category:'breakthrough',rank:0,learned:false,manualPrice:0,pillPrice:x.price}))];
  const offer=purchase?.type==='buyManual'?offers.find(x=>x.recipeId===purchase.recipeId):purchase?.type==='buyPill'?offers.find(x=>x.itemId===purchase.itemId):undefined;
  const price=offer?(purchase?.type==='buyManual'?offer.manualPrice:offer.pillPrice??0):0;
  return <section className="alchemy-elder-shop" aria-label="长老丹药铺">
   <nav className="alchemy-shop-tabs" aria-label="长老商店分类"><button aria-label="求购丹方" aria-pressed={shopTab==='manual'} onClick={()=>setShopTab('manual')}>丹方</button><button aria-label="购买丹药" aria-pressed={shopTab==='pill'} onClick={()=>{setShopTab('pill');if(!ranks.length)setRank(0);}}>丹药</button><button aria-label="购买丹炉" aria-pressed={shopTab==='furnace'} onClick={()=>setShopTab('furnace')}>丹炉</button><span>灵石 <GameNumber value={resourceUnits(player.resources.spiritStone)}/></span></nav>
   {shopTab==='furnace'?<WorkshopMerchant profession="alchemy" toolsOnly/>:<>
    <p>{shopTab==='manual'?'研习一次，永久掌握。':'子时补货 · 属性丹每种限1颗，每日合计限3颗。'}</p>
    <nav className="alch-ranks" aria-label="货架品阶">{shelfRanks.map(n=><button key={n} aria-pressed={shelfRank===n} onClick={()=>setRank(n)}>{['炼气','一品','二品','三品'][n]}</button>)}</nav>
    {!shelfRanks.length?<p className="alch-shop-empty">当前境界暂无可购丹方。</p>:<AlchemyShopCatalogue key={shopTab + shelfRank} offers={offers.filter(x=>x.rank===shelfRank&&(shopTab==='manual'?x.recipeId!==null:x.pillPrice!==null))} manual={shopTab==='manual'} balance={resourceUnits(player.resources.spiritStone)} disabled={busy||pending} onPurchase={setPurchase}/>}
   </>}

   {pending&&<SealButton disabled={busy} onClick={()=>void reconcile()}>核对原请求</SealButton>}
   <ScrollModal open={!!purchase} title={shopTab==='manual'?'请授丹方':'购入灵丹'} onClose={()=>setPurchase(null)} closeLabel="再想想"><p>{offer&&<ItemName itemId={offer.itemId}/>} {shopTab==='manual'?'丹方':'×1'}</p><p>需付 <GameNumber value={price}/> 灵石 · 持有 <GameNumber value={resourceUnits(player.resources.spiritStone)}/></p><SealButton disabled={busy||pending} onClick={()=>purchase&&void run(purchase)}>确认购买</SealButton>{pending&&<><p role="status">{notice||'结果尚未确认，请核对原请求。'}</p><SealButton disabled={busy} onClick={()=>void reconcile()}>核对原请求</SealButton></>}</ScrollModal>
  </section>;
 }
 if(standalone) return <main className="alch-page alchemy-workshop">
  <header className="alch-top"><GameBackButton label="返回丹堂" onClick={()=>useAlchemyJourney.setState({open:false})}/><h1>炼丹</h1><div><span>{occupation}</span><span>灵石 <GameNumber value={resourceUnits(player.resources.spiritStone)}/></span><span>灵草 <GameNumber value={resourceUnits(player.resources.herb)}/></span></div></header>

  <WorkshopLayout active={!!job}>
   <aside className="alch-folio alch-library" aria-label="丹方目录"><h2>丹方录</h2>
    <nav className="alch-categories" aria-label="丹药类别">{[['breakthrough','破境'],['demon','心魔'],['pet','灵兽'],['attribute','属性']].map(([id,name])=><button key={id} aria-pressed={tab===id} onClick={()=>{setTab(id);setBatches(1);}}>{name}</button>)}</nav>
    <nav className="alch-ranks" aria-label="丹药品阶">{ranks.map(n=><button key={n} aria-pressed={rank===n} onClick={()=>{setRank(n);setBatches(1);}}>{['','一品','二品','三品'][n]}</button>)}</nav>
    <div className="alch-recipe-list">{entries.map(r=><div className="workshop-recipe-row" key={r.id}><button aria-pressed={r.id===recipe?.id} aria-label={`选择${getItemConfig(r.itemId)?.name}`} onClick={()=>{setSelected(r.id);setBatches(1);}}><img src={getItemConfig(r.itemId)?.icon} alt=""/><span><ItemName itemId={r.itemId}/><small>{!knowsAlchemyRecipe(player,r.id)?'未掌握 · 向长老求购':'已掌握'}</small></span></button><button className="workshop-recipe-detail" aria-label={`查看${getItemConfig(r.itemId)?.name}详情`} onClick={()=>setDetailItem(r.itemId)}>详情</button></div>)}</div>
   </aside>
   {!ranks.length&&<section className="alch-folio"><h2>丹房静候</h2><p>当前境界暂无可炼丹方。</p></section>}
   {recipe&&plan&&<>
    <div className="alch-stage-column"><section className="alch-stage alchemy-furnace" aria-label="炼丹实景"><div className="alch-stage-heading"><h2><button className="workshop-item-link" aria-label={`查看${getItemConfig(recipe.itemId)?.name}属性与介绍`} onClick={()=>setDetailItem(recipe.itemId)}><ItemName itemId={recipe.itemId}/></button></h2><span>{['','一品','二品','三品'][rank]}</span><p>{recipe.category==='attribute'?`每颗 ${labels[recipe.stat!]} +${recipe.increment} · 已服 ${state.used[recipe.itemId]??0}/20`:recipe.category==='breakthrough'?'渡劫成功率 +10个百分点':recipe.category==='demon'?'每颗降低心魔强度5个百分点 · 至多10颗':'灵兽突破分期或大境界需10颗'}</p></div>
     <AlchemyFurnace active={busy||!!job} disabled={busy||pending||!!job} onChange={()=>setEquipmentPicker('furnace')}/><div className="alch-stage-bottom"><span>宗门地火 · {['','一品','二品','三品'][rank]}<button type="button" aria-label="更换地火" disabled={busy||pending} onClick={()=>setEquipmentPicker('fire')}>更换</button></span><p>一炉十份药 · 成丹8–12颗</p></div>
    </section>
     <section className="alch-timer" aria-label="炼丹倒计时">
      <div><strong>{job?<ItemName itemId={ALCHEMY.recipes.find(r=>r.id===job.recipeId)!.itemId}/>: '丹炉静候'}</strong><span>{job?`已入纳戒 ${job.delivered} / ${job.quantities.length} 炉`:'每炉15分钟'}</span></div>
      <div><b>{job?(ready===job.quantities.length?'炼制完成':`第 ${ready+1} 炉 · ${countdown}`):'尚未开炉'}</b><span>{job?(waitingForBag?'纳戒已满 · 成丹暂存':`剩余约 ${Math.ceil((job.quantities.length*ALCHEMY.batchDurationMs-job.elapsedMs)/60000)} 分钟`):'多炉依次炼制'}</span></div>
      <progress aria-label="整批炼丹进度" value={job?.elapsedMs??0} max={job?job.quantities.length*ALCHEMY.batchDurationMs:1}/>
     </section>
    </div>
    <section className="alch-folio alch-prescription" aria-label="配药笺"><h2>配药笺</h2><p className="alch-batch-label">本次炼制 · {amount} 炉</p><div className="alch-material-heading"><span>药材</span><span>持有 / 所需</span></div>
     <div className="alch-materials">{plan.materials.map(m=><div key={m.itemId}><img src={getItemConfig(m.itemId)?.icon} alt=""/><span><ItemName itemId={m.itemId}/><small>副本药材</small></span><b className={m.held<m.quantity*amount?'short':''}><GameNumber value={m.held}/> / <GameNumber value={m.quantity*amount}/></b></div>)}<div><img src="/assets/icons/item_herb.png" alt="" onError={e=>{e.currentTarget.src='/assets/ui/stat_cultivation.png';}}/><span>洞府灵草</span><b className={resourceUnits(player.resources.herb)<recipe.herb*amount?'short':''}><GameNumber value={resourceUnits(player.resources.herb)}/> / <GameNumber value={recipe.herb*amount}/></b></div></div>
     <div className="alch-rent"><span>租用{['','一','二','三'][rank]}品地火</span><b><GameNumber value={plan.rent}/> 灵石 / 炉</b></div><div className="alchemy-sources"><button onClick={()=>source('map')}>寻药 · 前往秘境</button><button onClick={()=>source('cave')}>培草 · 前往洞府</button></div>
     <div className="alch-craft-controls"><div className="alch-count"><span>炼制炉数</span><div className="alchemy-stepper"><button aria-label="减少一炉" disabled={amount<=1||busy||pending} onClick={()=>setBatches(amount-1)}>−</button><output>{amount}</output><button aria-label="增加一炉" disabled={amount>=plan.max||busy||pending} onClick={()=>setBatches(amount+1)}>＋</button></div><button className="alch-max" aria-label="备齐最多炉" disabled={busy||pending||plan.max<1} onClick={()=>setBatches(plan.max)}>最大</button></div>
      <p>本次租金 <b><GameNumber value={plan.rent*amount}/> 灵石</b></p><p>保底 {amount*8} 颗，至多 {amount*12} 颗</p><button className="alch-ignite" disabled={!!plan.reason||busy||pending} onClick={()=>void run({type:'craft',recipeId:recipe.id,batches:amount})}>{job?'炼制中…':busy?'开炉中…':'引火开炉'}</button><small className={plan.reason?'short':''}>{plan.reason?(reasons[plan.reason]??plan.reason):`每炉15分钟 · 本批约${amount*15}分钟`}</small>
      {plan.reason==='alchemy_rank_required'&&<button className="alch-mentor" onClick={()=>useAlchemyJourney.setState({open:false})}>请教丹师 · 师承考核</button>}
     </div>
    </section>
   </>}
  </WorkshopLayout>
  {pending&&<div className="alchemy-notice" role="status">尚有事务待确认，请核对原请求{pending&&<SealButton disabled={busy} onClick={()=>void reconcile()}>核对原请求</SealButton>}</div>}
  <WorkshopItemModal itemId={detailItem} onClose={()=>setDetailItem(null)}/>
  <ScrollModal open={equipmentPicker!==null} title={equipmentPicker==='furnace'?'更换丹炉':'更换地火'} className="alch-equipment-picker" onClose={()=>setEquipmentPicker(null)} closeLabel="返回炼丹">
   <section aria-label="当前使用"><small>当前使用</small><h3>{equipmentPicker==='furnace'?'宗门公用丹炉':`宗门地火 · ${['','一品','二品','三品'][rank]}`}</h3><p>{equipmentPicker==='furnace'?'借用宗门丹炉炼制。':'按所选丹方租用对应品阶地火，租金在开炉时结算。'}</p></section>
   <section aria-label={equipmentPicker==='furnace'?'自有丹炉':'自有地火'}><h3>{equipmentPicker==='furnace'?'自有丹炉':'自有地火'}</h3><div className="alch-equipment-empty"><strong>无</strong><p>{equipmentPicker==='furnace'?'尚未拥有自己的丹炉':'尚未拥有自己的地火'}</p></div></section>
  </ScrollModal>
  <ScrollModal open={!!resultPanel} title="丹成 · 炉火暂歇" className="alch-result" onClose={()=>setResultPanel(null)}>{resultPanel?.itemId&&<><button className="workshop-item-link" aria-label={`查看${getItemConfig(resultPanel.itemId)?.name}属性与介绍`} onClick={()=>setDetailItem(resultPanel.itemId)}><img src={getItemConfig(resultPanel.itemId)?.icon} alt=""/><h3><ItemName itemId={resultPanel.itemId}/></h3></button><strong>{resultPanel.quantity} 颗</strong><p>已完成 {resultPanel.batches} 炉 · 灵丹已收入纳戒</p>{resultPanel.stopReason&&<p>{reasons[resultPanel.stopReason]??resultPanel.stopReason}，已停炉</p>}</>}</ScrollModal>
 </main>;
 if(!mentorOnly) return <div className="alchemy-workshop"><div className="alchemy-launch"><img src="/assets/alchemy/furnace-sect-bronze.png" alt="宗门公用丹炉"/><div><h3>丹火已备，静候开炉</h3><p>选一卷丹方，以百草凝聚灵丹。</p><SealButton onClick={()=>useAlchemyJourney.setState({open:true})}>开炉炼丹</SealButton></div></div></div>;
 return <div className="alchemy-workshop alchemy-mentor-dialog">
  <p>当前身份：{occupation}</p><p>导师认可 {affinity.toLocaleString()} / {ALCHEMY.giftThreshold.toLocaleString()} · 元婴修士可免礼拜师</p>
  {!state.apprenticed&&<SealButton disabled={busy||pending||(affinity<ALCHEMY.giftThreshold&&player.realm.realmId!=='yuanying')} onClick={()=>void run({type:'apprentice'})}>拜师学艺</SealButton>}
  {state.apprenticed&&state.rank<3&&<><p>晋升{['','一品','二品','三品'][promotion.nextRank]}：已炼 {promotion.count}/{promotion.required} 颗 · 配方类别 {promotion.categories}/{promotion.categoryRequired}</p><SealButton disabled={!promotion.ready||busy||pending} onClick={()=>setExam(true)}>领取心得 · 参加考核</SealButton></>}
  {state.rank===3&&<p>已达当前丹道上限。</p>}
  {pending&&<div className="alchemy-notice" role="status">尚有待核对事务{pending&&<SealButton disabled={busy} onClick={()=>void reconcile()}>核对师承事务</SealButton>}</div>}
  <ScrollModal open={exam} className="alchemy-exam" title="丹道考核" onClose={()=>setExam(false)}><p>导师提供考场练习药材，不消耗或发放正式物品。</p>{ALCHEMY_EXAM.map((q,i)=><fieldset key={q.question}><legend>{q.question}</legend>{q.choices.map((text,n)=><label key={text} className="alchemy-answer"><input type="radio" name={'alchemy-exam-'+i} checked={answers[i]===n} onChange={()=>setAnswers(old=>old.map((v,j)=>j===i?n:v) as [number,number,number])}/>{text}</label>)}</fieldset>)}<SealButton disabled={busy||pending} onClick={()=>void run({type:'examine',answers})}>呈交答卷</SealButton></ScrollModal>
 </div>;
}
