import { SoulSandPicker, SoulSummary } from './SoulSandPicker';
import { DesktopScrollArea } from '../phone/PhonePages';
import {gardenWorkshopRemaining} from '@xianxia/shared';
import { PurchaseControl } from '../game/PurchaseControl';
import { GameSelect } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import {ArtifactForgeEntry} from '../neishi/ArtifactWorkshop';
import { ActionStatus } from '../game/ActionStatus';
import { WorkshopLayout } from './WorkshopLayout';
import {EquipmentAttributes} from '../game/EquipmentAttributes';
import './progression-supplies.css';
import { useActionNotice } from '../game/ActionNotice';
import {useState,useEffect,useRef,useSyncExternalStore} from 'react';
import {canViewRealmGoods,forgingDurationMs,FORGING,BAG_RECIPES,knowsBlueprint,forgingRecipes,RING_BAGS,getForging,getForgingPlan,forgingPromotion,forgingQuote,getAlchemy,getItemConfig,getRealmConfig,resourceUnits,SKILL_CONFIG,hasWorkshopTool,countUnlockedItem,type ForgingIntent,type ForgingReceipt} from '@xianxia/shared';
import {confirmProgressionAction} from '../../services/confirmedProgression';
import {useGameStore} from '../../stores/gameStore';
import {useForgingJourney} from '../../stores/forgingJourney';
import {syncClient} from '../../services/syncClient';
import {GameBackButton,GameNumber,SealButton,ScrollModal} from '../game';
import {ItemName} from '../game/RealmGrade';
import {WorkshopItemModal} from './WorkshopItemModal';
import './alchemy-page.css';
import './forging.css';

const reasons:Record<string,string>={forging_sand_missing:'请调配足量铸魂砂，核对器灵值和库存',forging_busy:'器鼎正在炼制，请稍候',forging_tool_required:'尚未拥有可用的玄火炼器鼎',sect_required:'请先拜入宗门',forging_realm_required:'当前无法炼制',forging_rank_required:'炼器师品阶不足，请向长老晋级',forging_ore_missing:'洞府玄铁不足',forging_material_missing:'配方材料不足，请核对妖骨、妖丹与部位专材',forging_rent_missing:'租用地火的灵石不足',inventory_full:'纳戒空间不足，请先整理',forging_apprentice_required:'请先向炼器长老拜师',forging_manual_required:'请先研习下一品炼器心得',forging_set_required:'请先制作当前品阶的六部位整套装备',forging_affinity_required:'导师认可不足五千，请先赠礼',forging_manual_known:'此心得已经掌握',forging_already_apprenticed:'已经拜师',forging_max_rank:'已达当前最高品阶',stale_forging_quote:'进度已变化，请重新确认',insufficient_spirit_stone:'灵石不足'};
import {Foundry} from '../foundry/Foundry';
import {vessels,vesselTier} from '@xianxia/shared';
export function ForgingWorkshop({standalone=false,mentorOnly=false}:{standalone?:boolean;mentorOnly?:boolean}) {
  const p=useGameStore(s=>s.player),sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const [blueprint,setBlueprint]=useState(()=>BAG_RECIPES.some(r=>r.id===p.forging?.job?.recipeId));
  const [rank,setRank]=useState(()=>forgingRecipes.find(r=>r.id===p.forging?.job?.recipeId)?.rank??1),[slot,setSlot]=useState('weapon');
  const [refineId,setRefineId]=useState<number|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useActionNotice(''),[confirm,setConfirm]=useState<ForgingIntent|null>(null),[receipt,setReceipt]=useState<ForgingReceipt|null>(null);
  const [equipmentPicker,setEquipmentPicker]=useState<'furnace'|'fire'|null>(null);
  const activeCraft=useRef<number|null>(null);
  const [detailItem,setDetailItem]=useState<string|null>(null);
  const epoch=useGameStore(s=>s.inventorySaveEpoch);
  useEffect(()=>{setDetailItem(null);setEquipmentPicker(null);activeCraft.current=null;},[sync.generation,epoch]);
  const [sand,setSand]=useState<number[]>();
  const state=getForging(p),promotion=forgingPromotion(p),plan=getForgingPlan(p,blueprint?BAG_RECIPES[rank-1].id:`${FORGING.ranks[rank-1].realmId}_${slot}`,sand)!;
  const duration=forgingDurationMs(plan.recipe.id);
  const estimate=gardenWorkshopRemaining(p,duration);
  const durationText=blueprint?`${Math.ceil(estimate/60000)} 分钟`:`${Math.ceil(estimate/1000)}秒`;
  const heldPlan=p.inventory.some(i=>i.itemId===BAG_RECIPES[rank-1].planId);
  const job=state.job,ownFurnace=hasWorkshopTool(p,'forging')&&state.furnace!=='public';
  const [foundryOpen,viewFoundry]=useState(false);
  const tier=ownFurnace?vesselTier(p,'forging'):p.realm.realmId==='qi'?1:2;
  const ding=getItemConfig(vessels.forging[tier-1])!;
  const ownedDing=hasWorkshopTool(p,'forging')?getItemConfig(vessels.forging[vesselTier(p,'forging')-1])!.name:'';
  const ready=!!job&&blueprint&&job.remainingMs===0;
  const seconds=Math.ceil(gardenWorkshopRemaining(p,job?.remainingMs??0)/1000);
  const timeLeft=blueprint?`${Math.floor(seconds/60).toString().padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`:`${seconds} 秒`;
  useEffect(()=>{
    if(job){activeCraft.current=job.instanceId;return;}
    if(activeCraft.current!==null&&state.lastReceipt?.instanceId===activeCraft.current&&state.completedInstanceId===activeCraft.current){setReceipt(state.lastReceipt);setNotice('器成，已收入纳戒。');}
    activeCraft.current=null;
  },[job,state.lastReceipt,p.inventory,setNotice]);
  const pending=syncClient.hasBlockingWrite();
  const disabled=busy||pending||!!job,affinity=p.sect.currentSectId?getAlchemy(p).affinity[p.sect.currentSectId+':forging']??0:0;
  async function run(intent:ForgingIntent) {
    if(busy || pending || (intent.type==='collect' ? !ready : !!job))return;setBusy(true);setNotice('');
    const before=useGameStore.getState().player,c={type:'forging' as const,intent,actionId:getForging(before).actionId+1,quote:forgingQuote(before,intent)},generation=sync.generation,epoch=useGameStore.getState().inventorySaveEpoch;
    try {
      const r=await confirmProgressionAction(()=>useGameStore.getState().growthAction(c));
      if(generation!==syncClient.getSnapshot().generation||epoch!==useGameStore.getState().inventorySaveEpoch)return;
      const result=useGameStore.getState().player.forging?.lastReceipt;
      setConfirm(null);
      if(r.confirmed&&result?.actionId===c.actionId&&result.quote===c.quote){
        if(result.command==='craft')setSand(undefined);
        if(result.itemId&&!result.timed)setReceipt(result);
        if(result.command==='setFurnace')setEquipmentPicker(null);
      } else if(!syncClient.hasBlockingWrite()) {
        setNotice(reasons[r.reason??r.feedback.message]??r.feedback.message);
      }
    }catch{
      setConfirm(null);
      setNotice(syncClient.hasBlockingWrite()?'正在自动确认炼器结果，请勿重复提交。':'炼器未完成，请稍后重试。');
    }finally{setBusy(false);}
  }
  const shortage=plan.materials.filter(m=>m.held<m.quantity);
  const craftStatus=ready?'芥子袋已炼成，请在器鼎处取器。':
    blueprint&&job?'炼制中，完成后回器鼎取器。':
    plan.reason==='blueprint_required'?(heldPlan?'图纸已在纳戒，请在「图纸」中学习。':'尚未学会图纸，请前往拍卖会。'):
    plan.reason==='ring_bag_limit'?'已使用和持有的芥子袋已达本品上限。':
    plan.reason==='forging_rank_required'?`需${FORGING.ranks[rank-1].name}炼器师，当前${state.rank?FORGING.ranks[state.rank-1].name+'炼器师':state.apprenticed?'为炼器学徒':'尚未拜师'}。请向炼器长老晋级。`:
    plan.reason==='forging_realm_required'?`需达到${getRealmConfig(plan.recipe.realmId).name}境界。`:
    plan.reason==='forging_material_missing'?`缺少${shortage.map(m=>`${getItemConfig(m.itemId)?.name} ×${m.quantity-m.held}`).join('、')}。`:
    plan.reason==='forging_ore_missing'?`洞府玄铁还缺 ${Math.ceil(plan.recipe.iron-resourceUnits(p.resources.iron))}。`:
    plan.reason==='forging_rent_missing'?`地火租金还缺 ${Math.ceil(plan.rent-resourceUnits(p.resources.spiritStone))} 灵石。`:
    plan.reason?(reasons[plan.reason]??plan.reason):'材料已齐，可开炉。';
  const mentor=<section className="forge-mentor"><h2>炼器师传承</h2><p>当前身份：{state.rank?`${FORGING.ranks[state.rank-1].name}炼器师`:state.apprenticed?'炼器学徒':'尚未拜师'}</p><p>导师认可 <GameNumber value={affinity}/> / {FORGING.giftThreshold.toLocaleString()} · 元婴可免礼拜师</p>
    {!state.apprenticed&&<SealButton disabled={disabled||(affinity<FORGING.giftThreshold&&p.realm.realmId!=='yuanying')} onClick={()=>setConfirm({type:'apprentice'})}>拜师学艺</SealButton>}
    {state.apprenticed&&<>
    {state.rank>0&&state.rank<FORGING.ranks.length&&<p>掌握下一阶心得，并制作过当前品阶六部位整套装备后晋级。无需装备图纸。</p>}
    <div className="forge-manuals">{FORGING.ranks.filter(r=>r.rank===state.rank+1).map(r=><article key={r.rank}><h3>{r.manualName}</h3><p>{r.name} · <GameNumber value={r.manualPrice}/> 灵石</p><PurchaseControl source={{type:'forging',rank:r.rank}} itemId={r.manualName} price={r.manualPrice}
      disabled={busy||!canViewRealmGoods(p,r.realmId)||state.manualRanks.includes(r.rank)}
      label="请授心得" text={!canViewRealmGoods(p,r.realmId)?`${getRealmConfig(r.realmId).name}后请授`:state.manualRanks.includes(r.rank)?'已研习':'请授心得'}/></article>)}</div>
    {promotion.next&&<><h3>晋升{promotion.next.name}炼器师</h3>{state.rank>0&&<div className="forge-set">{SKILL_CONFIG.equipmentSlots.map(s=><span key={s.id} data-done={!promotion.missing.includes(s.id)}>{s.name} · {promotion.missing.includes(s.id)?'未制作':'已制作'}</span>)}</div>}<p>{promotion.reason==='forging_realm_required'?`请先修炼至${getRealmConfig(promotion.next.realmId).name}。`:promotion.reason?reasons[promotion.reason]:'晋级条件已齐备'}</p><SealButton disabled={disabled||!promotion.ready} onClick={()=>setConfirm({type:'promote'})}>确认晋级</SealButton></>}
    </>}
  </section>;
  const refinable=[...p.inventory,...Object.values(p.equipmentSlots).filter((i):i is NonNullable<typeof i>=>i!==null)].filter(i=>i.forgedRolls&&!i.locked);
  const refining=refinable.find(i=>i.instanceId===refineId)??refinable[0];
  const receiptGear=[...p.inventory,...Object.values(p.equipmentSlots)].find(i=>i?.instanceId===receipt?.instanceId);
  const messages=<>
    <ScrollModal open={equipmentPicker!==null} title={equipmentPicker==='furnace'?'更换器鼎':'更换地火'} className="alch-equipment-picker" onClose={()=>setEquipmentPicker(null)} closeLabel="返回炼器">
      <section aria-label="当前使用"><small>当前使用</small><h3>{equipmentPicker==='furnace'?(ownFurnace?ding.name:'宗门公用器鼎'):`宗门地火 · ${FORGING.ranks[rank-1].name}`}</h3><p>{equipmentPicker==='furnace'?'器鼎不会消耗，自有器鼎可减免地火租金。':'按配方品阶租用宗门地火，租金在开炉时结算。'}</p></section>
      {equipmentPicker==='furnace'?<section aria-label="可用器鼎"><h3>选择器鼎</h3><SealButton disabled={disabled||!ownFurnace} onClick={()=>void run({type:'setFurnace',furnace:'public'})}>{ownFurnace?'使用宗门公用器鼎':'宗门公用器鼎 · 使用中'}</SealButton>{hasWorkshopTool(p,'forging')?<SealButton disabled={disabled||ownFurnace} onClick={()=>void run({type:'setFurnace',furnace:'owned'})}>{ownFurnace?ownedDing+' · 使用中':'使用'+ownedDing+' · 租金减免10%'}</SealButton>:<div className="alch-equipment-empty"><strong>无自有器鼎</strong><p>可向炼器长老购买玄火炼器鼎。</p></div>}</section>:<section aria-label="自有地火"><h3>自有地火</h3><div className="alch-equipment-empty"><strong>无</strong><p>尚未拥有自己的地火</p></div></section>}
    </ScrollModal><WorkshopItemModal itemId={detailItem} onClose={()=>setDetailItem(null)}/>{pending&&(!busy||!sync.busy)&&<ActionStatus waiting={sync.busy}>结果尚未确认，正在自动同步…</ActionStatus>}
    <ScrollModal scrollBody open={confirm!==null} title={confirm?.type==='craft'?'确认炼器':'确认师承事务'} onClose={()=>{if(!busy)setConfirm(null);}}>{confirm&&<><p>{confirm.type==='craft'?<>炼制 <ItemName itemId={plan.recipe.itemId}/>，消耗玄铁 {plan.recipe.iron}、{plan.materials.map(m=>`${getItemConfig(m.itemId)?.name} ${m.quantity}`).join('、')}，地火租金 {plan.rent} 灵石，炼制需{durationText}。{blueprint&&'完成后请回炼器房取器。'}{plan.price.iron.saved>0&&<>法宝共省玄铁 {plan.price.iron.saved}，其中出炉返还 {plan.price.iron.refund}。</>}{plan.price.rent.refund>0&&<>出炉返还 {plan.price.rent.refund} 灵石。</>}</>:confirm.type==='buyManual'?<>研习{FORGING.ranks[confirm.rank-1].manualName}，消耗 {FORGING.ranks[confirm.rank-1].manualPrice} 灵石。</>:confirm.type==='refine'?'消耗洗练石一颗，各项打造系数提高2个百分点，上限120%。':confirm.type==='promote'?'确认晋级炼器师，制作记录永久保留。':'确认拜入器道师承。'}</p>{confirm.type==='craft'&&plan.sand&&<><p>{plan.sand.consumed.map(m=>getItemConfig(m.itemId)?.name+' ×'+m.quantity).join('、')}</p><SoulSummary plan={plan.sand}/></>}<SealButton disabled={disabled} onClick={()=>void run(confirm)}>确认</SealButton></>}</ScrollModal>
    <ScrollModal open={receipt!==null} title={receipt?.command==='refine'?'洗练完成':'器成 · 淬火收锋'} onClose={()=>setReceipt(null)}>{receipt?.itemId&&<div className="alch-result"><GameButton skin="custom" className="workshop-item-link" aria-label={`查看${getItemConfig(receipt.itemId)?.name}属性与介绍`} onClick={()=>setDetailItem(receipt.itemId)}><img src={getItemConfig(receipt.itemId)?.icon} alt=""/><h3><ItemName itemId={receipt.itemId}/></h3></GameButton><p>{receipt.command==='refine'?'属性已提升':receipt.command==='collect'?'已收入纳戒 · 在「道具」中使用':'打造完成 · 已收入纳戒'}</p>{receiptGear&&<><EquipmentAttributes itemId={receiptGear.itemId} level={receiptGear.enhanceLevel} rolls={receiptGear.forgedRolls} mix={receiptGear.soulMix}/><p>{Object.entries(receiptGear.forgedRolls??{}).map(([id,n])=>`${SKILL_CONFIG.statMeta.find(s=>s.id===id)?.name} ${n/100}%`).join(' · ')}</p></>}</div>}</ScrollModal></>;
  if(mentorOnly)return <div className="forge-page">{mentor}{messages}</div>;
  if(!standalone)return <div className="alchemy-launch"><img src={ding.icon} alt="炼器鼎与地火"/><div><h3>地火锻形，百炼成器</h3><p>{ready?'芥子袋已经炼成，可入内取器。':'铸造装备、打造芥子袋，或重铸本命炉鼎。'}</p><SealButton onClick={()=>useForgingJourney.setState({open:true})}>进入炼器房</SealButton></div></div>;
  return <main className="alch-page forge-page"><header className="alch-top"><GameBackButton label="返回宗门" onClick={()=>useForgingJourney.setState({open:false})}/><h1>炼器房</h1><div><span>灵石 <GameNumber value={resourceUnits(p.resources.spiritStone)}/></span></div></header>
    <nav className="forge-modes" aria-label="炼器方式">
      <GameButton skin="tab" fit aria-pressed={!blueprint} disabled={!!job} onClick={()=>setBlueprint(false)}>自由铸造</GameButton>
      <GameButton skin="tab" fit aria-pressed={blueprint} disabled={!!job} onClick={()=>setBlueprint(true)}>图纸打造</GameButton>
      <GameButton skin="tab" fit onClick={()=>viewFoundry(true)}>{p.foundry?.job?.remainingMs===0?'炉鼎取回':'炉鼎重铸'}</GameButton>
    </nav>
    {foundryOpen&&<Foundry close={()=>viewFoundry(false)}/>}
    <WorkshopLayout key={String(blueprint)} active={!!job} forging blueprint={blueprint}>
      {blueprint ? <section className="alch-folio alch-library">
        <h2>芥子袋图谱</h2>
        <DesktopScrollArea label="芥子袋图谱"><div className="alch-recipe-list forge-plans">
          {BAG_RECIPES.map(r=><GameButton skin="custom" key={r.id} aria-pressed={rank===r.rank} disabled={!!job} onClick={()=>setRank(r.rank)}>
            <img src={r.icon} alt=""/>
            <span>{getItemConfig(r.id)?.name}图纸<small>{knowsBlueprint(p,r.id)?'已学会 · 可重复打造':p.inventory.some(i=>i.itemId===r.planId)?'已收入纳戒 · 待学习':getRealmConfig(r.realmId).name+'起 · 拍卖会'}</small></span>
          </GameButton>)}
        </div></DesktopScrollArea>
      </section> :
      <section className="alch-folio alch-library"><h2>六器谱 <ArtifactForgeEntry/></h2><nav className="alch-ranks" aria-label="炼器品阶">{FORGING.ranks.map(r=><GameButton skin="tab" fit key={r.rank} aria-pressed={rank===r.rank} onClick={()=>setRank(r.rank)}>{r.name}</GameButton>)}</nav><DesktopScrollArea label="六器谱" key={rank}><div className="alch-recipe-list">{FORGING.recipes.filter(r=>r.rank===rank).map(r=><div className="workshop-recipe-row" key={r.id}><GameButton skin="custom" aria-pressed={slot===r.slot} aria-label={`选择${getItemConfig(r.itemId)?.name}`} onClick={()=>{setSand(undefined);setSlot(r.slot);}}><img src={getItemConfig(r.itemId)?.icon} alt=""/><span><ItemName itemId={r.itemId}/><small>{SKILL_CONFIG.equipmentSlots.find(s=>s.id===r.slot)?.name}</small></span></GameButton><GameButton skin="custom" className="workshop-recipe-detail" aria-label={`查看${getItemConfig(r.itemId)?.name}详情`} onClick={()=>setDetailItem(r.itemId)}>详情</GameButton></div>)}</div></DesktopScrollArea></section>}
      <div className="alch-stage-column"><section className="alch-stage forge-stage" aria-label="炼器鼎与地火"><div className="alch-stage-heading"><h2>{ownFurnace?ding.name:'宗门公用器鼎'}</h2><span>{FORGING.ranks[rank-1].name}地火</span><p>{ownFurnace?tier+'阶 · 地火租金减免 10%':'公用最高二阶 · 开炉时租用地火'}</p></div><div className="alch-furnace-object" data-active={busy||!!job}><div className="alch-embers"/><img src={ding.icon} alt={ding.name}/><div className="alch-furnace-caption"><span>{ownFurnace?'自有'+ding.name:'宗门公用器鼎'}</span><GameButton skin="custom" aria-label="更换器鼎" disabled={disabled} onClick={()=>setEquipmentPicker('furnace')}>换鼎</GameButton></div></div><div className="alch-stage-bottom"><span>宗门地火 · {FORGING.ranks[rank-1].name}<GameButton skin="custom" aria-label="更换地火" disabled={disabled} onClick={()=>setEquipmentPicker('fire')}>更换</GameButton></span><p>{blueprint?'依图织界，芥子纳须弥':'矿骨塑形，妖丹蕴灵'}</p></div></section>
      <section className="alch-timer" aria-label="炼器倒计时">
        <div><strong>{job?<ItemName itemId={forgingRecipes.find(r=>r.id===job.recipeId)!.itemId}/>: '器鼎静候'}</strong><span>每件{durationText}</span></div>
        <div>
          <b>{job?(job.remainingMs?`炼制中 · ${timeLeft}`:'炼制完成'):'尚未开炉'}</b>
          <span>{blueprint?(ready?'待取器':'炼成后手动取器'):job?(job.remainingMs?'熔金 · 锻形 · 淬火':'纳戒已满 · 成器暂存'):'开炉后自动收器'}</span>
        </div>
        {ready&&<GameButton skin="primary" className="forge-collect" disabled={busy||pending}
          onClick={()=>void run({type:'collect',instanceId:job.instanceId,recipeId:job.recipeId})}>取器</GameButton>}
        <progress aria-label="炼器进度" value={job?duration-job.remainingMs:0} max={duration}/>
      </section></div>
      <section className="alch-folio alch-prescription" aria-label="炼器材料与开炉"><DesktopScrollArea label="炼器配方"><div className="forge-folio-scroll" role="region" aria-label="炼器配方" tabIndex={0}><h2><GameButton skin="custom" className="workshop-item-link" aria-label={`查看${getItemConfig(plan.recipe.itemId)?.name}属性与介绍`} onClick={()=>setDetailItem(plan.recipe.itemId)}>{blueprint&&<img className="forge-bag-art" src={getItemConfig(plan.recipe.itemId)?.icon} alt=""/>}<ItemName itemId={plan.recipe.itemId}/></GameButton></h2><p className="alch-batch-label">{blueprint?`使用后纳戒 +${RING_BAGS.slots} 格 · 本品已用 ${state.bagsUsed?.[plan.recipe.id]??0}/${RING_BAGS.limit}`:`${FORGING.ranks[rank-1].name}装备 · 打造系数 80%–120%`}</p><div className="alch-material-heading"><span>所需材料</span><span>持有 / 消耗</span></div><div className="alch-materials"><div><img src="/assets/icons/item_raw_ore.png" alt=""/><span>洞府玄铁<small>矿场出产</small></span><b className={resourceUnits(p.resources.iron)<plan.recipe.iron?'short':''}><GameNumber value={resourceUnits(p.resources.iron)}/> / {plan.recipe.iron}</b></div>{plan.materials.map(m=><div key={m.itemId}><img src={getItemConfig(m.itemId)?.icon} alt=""/><span><ItemName itemId={m.itemId}/><small>{m.itemId.startsWith('forge_')?'炼器师每日售卖':'野外副本掉落'}</small></span><b className={m.held<m.quantity?'short':''}>{m.held} / {m.quantity}</b></div>)}</div>{plan.sand&&<SoulSandPicker player={p} plan={plan.sand} disabled={disabled} change={setSand}/>}<div className="alch-rent"><span>地火租金</span><b><GameNumber value={plan.rent}/> 灵石</b></div><div className="alch-craft-controls"><p id="forge-craft-status" className="forge-craft-status" data-blocked={(!job&&!!plan.reason)||pending} role="status">{busy?'炼制结果确认中…':pending?'正在同步上一笔操作…':craftStatus}</p><GameButton skin="custom" className="alch-ignite" aria-describedby="forge-craft-status" disabled={disabled||!!plan.reason} onClick={()=>setConfirm({type:'craft',recipeId:plan.recipe.id,...(plan.sand&&{sand:plan.sand.counts})})}>{ready?'等待取器':busy||job?'炼制中…':'开炉炼器'}</GameButton></div>{!blueprint&&<details className="forge-refine" aria-label="装备洗练"><summary>装备洗练 <span>洗练石 {countUnlockedItem(p,'refine_stone')} 颗</span></summary><p>每颗系数 +2 个百分点，上限 120%。</p>{refining?<><GameSelect aria-label="选择洗练装备" value={refining.instanceId} onChange={v=>setRefineId(Number(v))}
        options={refinable.map(i=>({value:i.instanceId, label:getItemConfig(i.itemId)?.name+' #'+i.instanceId}))} /><EquipmentAttributes itemId={refining.itemId} level={refining.enhanceLevel} rolls={refining.forgedRolls} mix={refining.soulMix}/><p>{Object.entries(refining.forgedRolls!).map(([id,n])=>`${SKILL_CONFIG.statMeta.find(s=>s.id===id)?.name} ${n/100}%`).join(' · ')}</p><SealButton disabled={disabled||countUnlockedItem(p,'refine_stone')<1||Object.values(refining.forgedRolls!).every(n=>n===12000)} onClick={()=>setConfirm({type:'refine',instanceId:refining.instanceId})}>消耗洗练石 · 洗练</SealButton></>:<p>暂无可洗练装备。</p>}</details>}</div></DesktopScrollArea></section>
    </WorkshopLayout>{messages}</main>;
}
