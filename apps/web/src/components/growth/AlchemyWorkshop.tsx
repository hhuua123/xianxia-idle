import { DesktopScrollArea } from '../phone/PhonePages';
import {GARDEN,gardenWorkshopRemaining,gardenHerbChoices,getGarden} from '@xianxia/shared';
import { GameChoice } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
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
import { crops, cropEffect, dewRecipe, ALCHEMY, ALCHEMY_EXAM, canViewRealmGoods, getAlchemy, getAlchemyPlan, getAlchemyShop, getAlchemyPillOffers, getAlchemyRealmRanks, knowsAlchemyRecipe, alchemyPromotion, alchemyQuote, getItemConfig, resourceUnits, type AlchemyIntent, type AlchemyReceipt } from '@xianxia/shared';
import {confirmProgressionAction} from '../../services/confirmedProgression';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { SealButton, ScrollModal, GameNumber, GameBackButton } from '../game';
import { ItemName } from '../game/RealmGrade';
import './alchemy.css';
const labels:Record<string,string>={breakthrough:'破境丹',demon:'心魔丹',pet:'灵兽丹',attribute:'属性丹',health:'生命',attack:'攻击',spirit:'神识',physicalResist:'物抗',magicResist:'法抗',speed:'速度'};
const reasons:Record<string,string>={alchemy_busy:'请待成丹并取丹后再开炉',alchemy_realm_required:'当前境界尚不能炼制此丹药',alchemy_recipe_required:'尚未掌握此丹方，请向炼丹长老购买',alchemy_recipe_known:'此丹方已掌握',alchemy_daily_limit:'今日可购数量不足',alchemy_not_for_sale:'此丹药不出售',insufficient_spirit_stone:'灵石不足',sect_required:'请先拜入宗门',alchemy_rank_required:'炼丹师品数不足',alchemy_herb_missing:'洞府灵草不足',alchemy_rent_missing:'租火灵石不足',alchemy_material_missing:'副本药材不足',inventory_full:'纳戒空间不足',alchemy_affinity_required:'赠礼认可价值尚未达到五千',alchemy_foundation_required:'筑基期后方可赠礼拜师',alchemy_exam_required:'尚未达到考核要求',alchemy_exam_failed:'火候尚欠，请重新参悟',stale_alchemy_quote:'进度已变化，请重新确认',use_alchemy_workshop:'请使用丹堂新丹方'};
import {vessels,vesselTier} from '@xianxia/shared';
export function AlchemyWorkshop({ standalone = false, mentorOnly = false, shopOnly = false }: { standalone?: boolean; mentorOnly?: boolean; shopOnly?: boolean }) {
 const player=useGameStore(s=>s.player),act=useGameStore(s=>s.growthAction),sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
 const owned=vesselTier(player,'alchemy');
 const furnaceTier=owned||(player.realm.realmId==='qi'?1:2);
 const vessel=getItemConfig(vessels.alchemy[furnaceTier-1])!;
 const draft=useAlchemyJourney.getState().draft;
 const [tab,setTab]=useState(standalone ? (draft?.tab && draft.tab!=='master' && draft.tab!=='legacy' ? draft.tab : 'breakthrough') : 'master'),[selected,setSelected]=useState(draft?.selected??ALCHEMY.recipes[0].id),[requestedRank,setRank]=useState(draft?.rank??1),[busy,setBusy]=useState(false),[,setNotice]=useActionNotice(''),[exam,setExam]=useState(false),[answers,setAnswers]=useState<[number,number,number]>([0,0,0]);
 const ranks=getAlchemyRealmRanks(player),rank=ranks.includes(requestedRank)?requestedRank:(ranks[0]??0);
 useEffect(()=>{if(standalone)useAlchemyJourney.setState({draft:{tab,selected,rank}});},[standalone,tab,selected,rank]);
 function source(target:'map'|'cave') {
  useAlchemyJourney.setState({open:false,active:true,generation:sync.generation,epoch:useGameStore.getState().inventorySaveEpoch});
  useGameStore.getState().setActiveTab(target);
 }
 const [shopTab,setShopTab]=useState<'manual'|'pill'|'furnace'>(player.realm.realmId==='qi'?'pill':'manual');

 const [equipmentPicker,setEquipmentPicker]=useState<'furnace'|'fire'|null>(null);
 const [detailItem,setDetailItem]=useState<string|null>(null);
 const epoch=useGameStore(s=>s.inventorySaveEpoch);
 useEffect(()=>{setDetailItem(null);},[sync.generation,epoch]);
 const [lastRecipeId,setLastRecipeId]=useState<string|null>(null);
 const [resultPanel,setResultPanel]=useState<AlchemyReceipt|null>(null);
 const state=getAlchemy(player),promotion=alchemyPromotion(player),sect=player.sect.currentSectId??'',affinity=state.affinity[sect+':alchemy']??0;
 const job=state.job;
 const ready=job?Math.floor(job.elapsedMs/ALCHEMY.batchDurationMs):0;
 const batchMinutes=Math.ceil(gardenWorkshopRemaining(player,ALCHEMY.batchDurationMs,'dan')/60000);
 const seconds=job?Math.ceil(gardenWorkshopRemaining(player,ALCHEMY.batchDurationMs-job.elapsedMs%ALCHEMY.batchDurationMs,'dan')/1000):0;
 const countdown=`${Math.floor(seconds/60).toString().padStart(2,'0')}:${(seconds%60).toString().padStart(2,'0')}`;
 const paused=job?.reserve?.paused;
 const canCollect=!!job&&ready>job.delivered;
 const [dewFor,chooseDew]=useState<string|null>(null);
 const entries=ALCHEMY.recipes.filter(r=>r.rank===rank&&r.category===tab&&canViewRealmGoods(player,r.realmId)),recipe=entries.find(r=>r.id===selected)??entries[0]??ALCHEMY.recipes.find(r=>r.id===(job?.recipeId??lastRecipeId)&&canViewRealmGoods(player,r.realmId));
 const [amount,setAmount]=useState(1);
 const choices=recipe&&dewRecipe(recipe.id)?gardenHerbChoices(player,recipe.id):[];
 const dew=choices.find(id=>dewFor===recipe?.id+':'+id);
 const plan=recipe?getAlchemyPlan(player,recipe.id,dew):null;
 const batches=dew?Math.min(amount,Math.max(1,plan?.max??1)):1;
 useEffect(()=>{if(recipe&&recipe.id!==lastRecipeId)setLastRecipeId(recipe.id);},[recipe,lastRecipeId]);
 const pending=syncClient.hasBlockingWrite();
 const shop=getAlchemyShop(player);
 async function run(intent:AlchemyIntent) {
  if(busy||pending)return;setBusy(true);setNotice('');
  const before=useGameStore.getState().player,command={type:'alchemy' as const,intent,actionId:getAlchemy(before).actionId+1,quote:alchemyQuote(before,intent)};
  const generation=sync.generation;
  try {
   const result=await confirmProgressionAction(()=>act(command));
   if(generation!==syncClient.getSnapshot().generation)return;
   const receipt=useGameStore.getState().player.alchemy?.lastReceipt;
   if(result.confirmed&&receipt?.actionId===command.actionId&&receipt.quote===command.quote) {
    if(receipt.command==='collect')setResultPanel(receipt);
    chooseDew(null);
    setNotice(receipt.command==='craft'?`已开炉 · 共${receipt.batches}炉，每炉${batchMinutes}分钟 · 成丹后请取丹`:receipt.command==='buyManual'?'丹方已掌握，可前往丹房配药':receipt.command==='buyPill'?`购得 ${getItemConfig(receipt.itemId!)?.name} ${receipt.quantity}颗，已收入纳戒`:'');setExam(false);
   } else if(!syncClient.hasBlockingWrite()) setNotice(reasons[result.reason??result.feedback.message]??result.feedback.message);
  } catch {setNotice(syncClient.hasBlockingWrite()?'正在自动确认丹堂结果，请勿重复提交。':'丹堂操作未完成，请稍后重试。');} finally {setBusy(false);}
 }
 const occupation=state.rank?['','一品','二品','三品'][state.rank]+'炼丹师':state.apprenticed?'丹堂学徒':'尚未拜师';
 if(shopOnly) {
  const qiPills=getAlchemyPillOffers(player).filter(x=>x.realmId==='qi');
  const offers=[...shop.map(x=>({...x,category:x.recipe.category,rank:shopTab==='pill'&&x.recipe.realmId==='qi'?0:x.recipe.rank})),...qiPills.map(x=>({...x,recipeId:null,category:x.itemId.endsWith('_demon')?'demon':'breakthrough',rank:0,learned:false,manualPrice:0,pillPrice:x.price}))];
  const goods=offers.filter(x=>shopTab==='manual'?x.recipeId!==null:x.pillPrice!==null);
  const shelfRanks=[...new Set(goods.map(x=>x.rank))].sort((a,b)=>a-b);
  const shelfRank=shelfRanks.includes(requestedRank)?requestedRank:shelfRanks.at(-1);
  return <section className="alchemy-elder-shop" aria-label="长老丹药铺">
   <nav className="alchemy-shop-tabs" aria-label="长老商店分类"><GameButton skin="custom" aria-label="求购丹方" aria-pressed={shopTab==='manual'} onClick={()=>setShopTab('manual')}>丹方</GameButton><GameButton skin="custom" aria-label="购买丹药" aria-pressed={shopTab==='pill'} onClick={()=>setShopTab('pill')}>丹药</GameButton><GameButton skin="custom" aria-label="购买丹炉" aria-pressed={shopTab==='furnace'} onClick={()=>setShopTab('furnace')}>丹炉</GameButton><span>灵石 <GameNumber value={resourceUnits(player.resources.spiritStone)}/></span></nav>
   {shopTab==='furnace'?<WorkshopMerchant profession="alchemy" toolsOnly/>:<>
    <p>{shopTab==='manual'?'研习一次，永久掌握。':shelfRank===0?'成丹以灵石购取，无须拜师。子时补货。':'子时补货 · 属性丹每种限1颗，每日合计限3颗。'}</p>
    <nav className="alch-ranks" aria-label="货架品阶">{shelfRanks.map(n=><GameButton skin="tab" fit key={n} aria-pressed={shelfRank===n} onClick={()=>setRank(n)}>{['练气','一品','二品','三品'][n]}</GameButton>)}</nav>
    {!shelfRanks.length?<p className="alch-shop-empty">当前境界暂无可购{shopTab==='manual'?'丹方':'丹药'}。</p>:<AlchemyShopCatalogue key={shopTab + String(shelfRank)} offers={goods.filter(x=>x.rank===shelfRank)} manual={shopTab==='manual'} balance={resourceUnits(player.resources.spiritStone)} disabled={busy}/>}
   </>}

   {pending && !sync.busy && <ActionStatus waiting={busy}>结果尚未确认，正在自动同步…</ActionStatus>}
  </section>;
 }
 if(standalone) return <main className="alch-page alchemy-workshop">
  <header className="alch-top"><GameBackButton label="返回丹堂" onClick={()=>useAlchemyJourney.setState({open:false})}/><h1>炼丹</h1><div><span>{occupation}</span><span>灵石 <GameNumber value={resourceUnits(player.resources.spiritStone)}/></span><span>灵草 <GameNumber value={resourceUnits(player.resources.herb)}/></span></div></header>

  <WorkshopLayout active={!!job}>
   <aside className="alch-folio alch-library" aria-label="丹方目录"><h2>丹方录</h2>
    <nav className="alch-categories" aria-label="丹药类别">{[['breakthrough','破境'],['demon','心魔'],['pet','灵兽'],['attribute','属性']].map(([id,name])=><GameButton skin="tab" fit key={id} aria-pressed={tab===id} onClick={()=>{setTab(id);}}>{name}</GameButton>)}</nav>
    <nav className="alch-ranks" aria-label="丹药品阶">{ranks.map(n=><GameButton skin="tab" fit key={n} aria-pressed={rank===n} onClick={()=>{setRank(n);}}>{['','一品','二品','三品'][n]}</GameButton>)}</nav>
    <DesktopScrollArea label="丹方录" key={rank}><div className="alch-recipe-list">{entries.map(r=><div className="workshop-recipe-row" key={r.id}><GameButton skin="custom" aria-pressed={r.id===recipe?.id} aria-label={`选择${getItemConfig(r.itemId)?.name}`} onClick={()=>{setSelected(r.id);}}><img src={getItemConfig(r.itemId)?.icon} alt=""/><span><ItemName itemId={r.itemId}/><small>{!knowsAlchemyRecipe(player,r.id)?'未掌握 · 向长老求购':'已掌握'}</small></span></GameButton><GameButton skin="custom" className="workshop-recipe-detail" aria-label={`查看${getItemConfig(r.itemId)?.name}详情`} onClick={()=>setDetailItem(r.itemId)}>详情</GameButton></div>)}</div></DesktopScrollArea>
   </aside>
   {!ranks.length&&<section className="alch-folio"><h2>丹房静候</h2><p>当前境界暂无可炼丹方。</p></section>}
   {recipe&&plan&&<>
    <div className="alch-stage-column"><section className="alch-stage alchemy-furnace" aria-label="炼丹实景"><div className="alch-stage-heading"><h2><GameButton skin="custom" className="workshop-item-link" aria-label={`查看${getItemConfig(recipe.itemId)?.name}属性与介绍`} onClick={()=>setDetailItem(recipe.itemId)}><ItemName itemId={recipe.itemId}/></GameButton></h2><span>{['','一品','二品','三品'][rank]}</span><p>{recipe.category==='attribute'?`每颗 ${labels[recipe.stat!]} +${recipe.increment} · 已服 ${state.used[recipe.itemId]??0}/20`:recipe.category==='breakthrough'?'渡劫成功率 +10个百分点':recipe.category==='demon'?'每颗降低心魔强度5个百分点 · 至多10颗':'灵兽突破分期或大境界需10颗'}</p></div>
     <AlchemyFurnace furnace={{visualId:vessel.id,name:owned?vessel.name:'宗门公用丹炉',gradeLabel:furnaceTier+'阶'}} active={busy||!!job} disabled={busy||pending||!!job} onChange={()=>setEquipmentPicker('furnace')}/><div className="alch-stage-bottom"><span>宗门地火 · {['','一品','二品','三品'][rank]}<GameButton skin="custom" type="button" aria-label="更换地火" disabled={busy||pending} onClick={()=>setEquipmentPicker('fire')}>更换</GameButton></span><p>一炉十份药 · 成丹8–{plan.bonus.max}颗</p></div>
    </section>
     <section className="alch-timer" aria-label="炼丹倒计时">
      <div><strong>{job?<ItemName itemId={ALCHEMY.recipes.find(r=>r.id===job.recipeId)!.itemId}/>: '丹炉静候'}</strong><span>{job?(canCollect?'待取丹':'炉火正旺'):'每炉'+batchMinutes+'分钟'}</span></div>
      <div><b>{job?(paused?'等待补足':ready===job.quantities.length?'炼制完成':`第 ${ready+1} 炉 · ${countdown}`):'尚未开炉'}</b><span>{job?(paused?({herb:'灵草不足',rent:'灵石不足',bag:'纳戒空间不足'}[paused]+' · 暂停开炉'):canCollect?'成丹待取':`剩余约 ${Math.ceil(gardenWorkshopRemaining(player,job.quantities.length*ALCHEMY.batchDurationMs-job.elapsedMs,'dan')/60000)} 分钟`):'成丹后回丹房取丹'}</span></div>
       {canCollect&&<GameButton skin="primary" fit disabled={busy||pending} onClick={()=>void run({type:'collect'})}>取丹</GameButton>}
      <progress aria-label="炼丹进度"  value={job?.elapsedMs??0} max={job?job.quantities.length*ALCHEMY.batchDurationMs:1}/>
     </section>
    </div>
    <section className="alch-folio alch-prescription" aria-label="配药笺"><h2>配药笺</h2>
     {!!choices.length&&<div className="alch-dew garden-aids">
       <div>{choices.map(id=><GameButton key={id} skin="custom" aria-pressed={dew===id} disabled={busy||pending||!!job}
          onClick={()=>{chooseDew(dew===id?null:recipe.id+':'+id);setAmount(1)}} aria-label={dew===id?'恢复原方':'单炉用'+crops[id].name}>
          <img src={'/assets/garden/'+id+'.webp'} alt=""/>{crops[id].name} ×{getGarden(player).stock[id]}</GameButton>)}</div>
       <small>{dew?'每炉用一株 · '+(recipe.id.endsWith('_pet')?'妖肉 −'+GARDEN.beastMeatSaved:cropEffect(dew)):'选一味药圃灵药辅助炼丹，可连炼多炉'}</small>
     </div>}<p className="alch-batch-label">本次炼制 · {dew&&<GameButton skin="custom" aria-label="减少炉数" disabled={batches<=1} onClick={()=>setAmount(batches-1)}>−</GameButton>} {batches} 炉 {dew&&<GameButton skin="custom" aria-label="增加炉数" disabled={batches>=plan.max} onClick={()=>setAmount(batches+1)}>＋</GameButton>}{plan.bonus.herb.saved>0 && <> · 法宝每炉省 {plan.bonus.herb.saved} 灵草</>}</p><div className="alch-material-heading"><span>药材</span><span>持有 / 所需</span></div>
     <div className="alch-materials">{plan.materials.map(m=><div key={m.itemId}><img src={getItemConfig(m.itemId)?.icon} alt=""/><span><ItemName itemId={m.itemId}/><small>副本药材</small></span><b className={m.held<m.quantity*batches?'short':''}><GameNumber value={m.held}/> / <GameNumber value={m.quantity*batches}/></b></div>)}<div><img src="/assets/icons/item_herb.png" alt="" onError={e=>{e.currentTarget.src='/assets/ui/stat_cultivation.png';}}/><span>洞府灵草</span><b className={resourceUnits(player.resources.herb)<plan.bonus.herb.paid*batches?'short':''}><GameNumber value={resourceUnits(player.resources.herb)}/> / <GameNumber value={plan.bonus.herb.paid*batches}/></b></div></div>
     <div className="alch-rent"><span>租用{['','一','二','三'][rank]}品地火</span><b><GameNumber value={plan.rent}/> 灵石 / 炉</b></div><div className="alchemy-sources"><GameButton skin="custom" onClick={()=>source('map')}>寻药 · 前往秘境</GameButton><GameButton skin="custom" onClick={()=>source('cave')}>培草 · 前往洞府</GameButton></div>
     <div className="alch-craft-controls">
      <p>本次租金 <b><GameNumber value={plan.rent*batches}/> 灵石</b></p><p>保底 {8*batches} 颗，至多 {plan.bonus.max*batches} 颗</p><GameButton skin="custom" className="alch-ignite" disabled={busy||pending||!!plan.reason} onClick={()=>void run({type:'craft',recipeId:recipe.id,batches,...(dew?{dew}:{})})}>{canCollect?'请到丹炉取丹':job?'炼制中…':busy?'开炉中…':'引火开炉'}</GameButton><small className={!job&&plan.reason?'short':''}>{canCollect?'取丹后可再开炉':plan.reason?(reasons[plan.reason]??plan.reason):'每炉 '+batchMinutes+' 分钟 · 成丹后请取丹'}</small>
      {plan.reason==='alchemy_rank_required'&&<GameButton skin="custom" className="alch-mentor" onClick={()=>useAlchemyJourney.setState({open:false})}>请教丹师 · 师承考核</GameButton>}
     </div>
    </section>
   </>}
  </WorkshopLayout>
  {pending&&(!busy||!sync.busy)&&<ActionStatus waiting={sync.busy}>结果尚未确认，正在自动同步…</ActionStatus>}
  <WorkshopItemModal itemId={detailItem} onClose={()=>setDetailItem(null)}/>
  <ScrollModal open={equipmentPicker!==null} title={equipmentPicker==='furnace'?'更换丹炉':'更换地火'} className="alch-equipment-picker" onClose={()=>setEquipmentPicker(null)} closeLabel="返回炼丹">
   <section aria-label="当前使用"><small>当前使用</small><h3>{equipmentPicker==='furnace'?(owned?vessel.name:'宗门公用丹炉'):`宗门地火 · ${['','一品','二品','三品'][rank]}`}</h3><p>{equipmentPicker==='furnace'?(owned?'已认主 · 地火租金减免 20%':'公用丹炉最高二阶。'):'按所选丹方租用对应品阶地火，租金在开炉时结算。'}</p></section>
   <section aria-label={equipmentPicker==='furnace'?'自有丹炉':'自有地火'}><h3>{equipmentPicker==='furnace'?'自有丹炉':'自有地火'}</h3><div className="alch-equipment-empty"><strong>{equipmentPicker==='furnace'&&owned?owned+'阶 · '+vessel.name:'无'}</strong><p>{equipmentPicker==='furnace'?(owned?'前往炼器房重铸丹炉':'筑基后可向炼丹长老购置。'):'尚未拥有自己的地火'}</p></div></section>
  </ScrollModal>
  <ScrollModal open={!!resultPanel} title="丹成 · 炉火暂歇" className="alch-result" onClose={()=>setResultPanel(null)}>{resultPanel?.itemId&&<><GameButton skin="custom" className="workshop-item-link" aria-label={`查看${getItemConfig(resultPanel.itemId)?.name}属性与介绍`} onClick={()=>setDetailItem(resultPanel.itemId)}><img src={getItemConfig(resultPanel.itemId)?.icon} alt=""/><h3><ItemName itemId={resultPanel.itemId}/></h3></GameButton><div className="alch-yield">炼制成功 {resultPanel.quantity} 颗</div><p>灵丹已收入纳戒</p>{resultPanel.stopReason&&<p>{reasons[resultPanel.stopReason]??resultPanel.stopReason}，已停炉</p>}</>}</ScrollModal>
 </main>;
 if(!mentorOnly) return <div className="alchemy-workshop"><div className="alchemy-launch"><img src={vessel.icon} alt={vessel.name}/><div><h3>{canCollect?'灵丹已成，静候收取':job?'丹炉炼制中':'丹火已备，静候开炉'}</h3><p>{canCollect?'请入丹房取丹，取丹后可继续开炉。':job?'成丹后请回丹房取丹。':'选一卷丹方，以百草凝聚灵丹。'}</p><SealButton onClick={()=>useAlchemyJourney.setState({open:true})}>{canCollect?'前往取丹':job?'查看丹炉':'开炉炼丹'}</SealButton></div></div></div>;
 return <div className="alchemy-workshop alchemy-mentor-dialog">
  <p>当前身份：{occupation}</p><p>导师认可 {affinity.toLocaleString()} / {ALCHEMY.giftThreshold.toLocaleString()} · 元婴修士可免礼拜师</p>
  {!state.apprenticed&&<SealButton disabled={busy||pending||(affinity<ALCHEMY.giftThreshold&&player.realm.realmId!=='yuanying')} onClick={()=>void run({type:'apprentice'})}>拜师学艺</SealButton>}
  {state.apprenticed&&state.rank<3&&<><p>晋升{['','一品','二品','三品'][promotion.nextRank]}：已炼 {promotion.count}/{promotion.required} 颗 · 配方类别 {promotion.categories}/{promotion.categoryRequired}</p><SealButton disabled={!promotion.ready||busy||pending} onClick={()=>setExam(true)}>领取心得 · 参加考核</SealButton></>}
  {state.rank===3&&<p>已达当前丹道上限。</p>}
  {pending&&(!busy||!sync.busy)&&<ActionStatus waiting={sync.busy}>结果尚未确认，正在自动同步…</ActionStatus>}
  <ScrollModal open={exam} className="alchemy-exam" title="丹道考核" onClose={()=>setExam(false)}><p>导师提供考场练习药材，不消耗或发放正式物品。</p>{ALCHEMY_EXAM.map((q,i)=><fieldset key={q.question}><legend>{q.question}</legend>{q.choices.map((text,n)=><label key={text} className="alchemy-answer"><GameChoice type="radio" name={'alchemy-exam-'+i} checked={answers[i]===n} onChange={()=>setAnswers(old=>old.map((v,j)=>j===i?n:v) as [number,number,number])}/>{text}</label>)}</fieldset>)}<SealButton disabled={busy||pending} onClick={()=>void run({type:'examine',answers})}>呈交答卷</SealButton></ScrollModal>
 </div>;
}
