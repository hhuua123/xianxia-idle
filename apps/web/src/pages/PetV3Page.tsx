import { getItemConfig } from '@xianxia/shared';
import { PurchaseControl } from '../components/game/PurchaseControl';
import { ConfirmButton } from '../components/game/ConfirmButton';
import { GameChoice, GameSelect } from '../components/game/GameFields';
import { GameButton } from '../components/game/GameButton';
import { ActionStatus } from '../components/game/ActionStatus';
import { PhonePages, usePhone } from '../components/phone/PhonePages';
import { PhonePanel } from '../components/phone/PhonePanel';
import {useEffect,useMemo,useState,type Ref,type ReactNode} from 'react';
import {COMBAT_STAT_IDS,PET_REALMS,PET_SPECIES,PET_V3,SKILL_CONFIG,countUnlockedItem,getPetYard,getRealmConfig,petForm,petV3Node,petV3Panel,petV3Aptitudes,petV3GoldCount,petV3Qualified,petV3EmperorBonus,petV3OwnerBonuses,queryPetOffer,resourceUnits,type PetCommand,type PetInstance,type PetSpecies,type CombatStatId,type PetV3Potential,type PlayerState} from '@xianxia/shared';
import {useGameStore} from '../stores/gameStore';
import {GameBackButton,GameNumber,ScrollModal} from '../components/game';
import {ActionNotice} from '../components/game/ActionNotice';
import {usePetSubmit} from '../components/pet/usePetSubmit';
import {PetPortrait,OfferCost,GrantList,type PetOffer} from '../components/pet/PetBits';
import {PetRoster,PetHero,PetCombatCard} from '../components/pet/PetPartner';
import {PetCodexView,PetSourcesView} from '../components/pet/PetSources';
import {consumePetNav} from '../components/pet/PetEntryLinks';
import {PetStarterPicker,PetLegacyArchiveView} from '../components/pet/PetOnboarding';
import {CodexDetail} from '../components/pet/PetDialogs';
import {itemName,petReason,realmPeriodName,MILESTONE_NAMES,unlockedPetForms} from '../lib/petPresentation';
import type {PetReceipt} from '../services/petActions';
import './pet-v3.css';
const grades=['绿色·通灵','蓝色·凝脉','紫色·化玄','金色·神裔'];
const tiers=['king','emperor','imperial'] as const;
const tierNames={king:'王',emperor:'皇',imperial:'帝'};
const statName=(id:string)=>id==='defense'?'物抗、仙抗':SKILL_CONFIG.statMeta.find(s=>s.id===id)?.name??id;
const fmt=(n:number)=>n.toLocaleString('zh-CN',{maximumFractionDigits:3});
const realmText=(node:number)=>{const n=petV3Node(node);return `${realmPeriodName(n.realmId,n.periodIndex)}${n.layer}阶`;};
const itemIcon=(id:string)=><img className="pv-icon" src={getItemConfig(id)!.icon} alt="" width="64" height="64"/>;
const icon=(name:string)=><img className="pv-icon" src={`/assets/pets/v3/${name}.png`} alt="" width="64" height="64"/>;
export function PetBloodCombine({speciesId}:{speciesId:PetSpecies}) {
 const player=useGameStore(s=>s.player),h=usePetSubmit();
 const offer=queryPetOffer(player,{type:'v3Combine',speciesId,quantity:1});
 return <div className="pv-combine"><p>10 缕合成 1 滴 · 无额外费用</p><GameButton skin="secondary" fit type="button" className="pet-btn" disabled={h.busy||!offer.count} onClick={()=>h.submit(offer.action)}>合成一滴精血</GameButton><p role="status">{h.state.phase==='failed'?h.message:''}</p></div>;
}
function Action({player,command,label,busy,onClick,children}:{player:PlayerState;command:PetCommand;label:string;busy:boolean;onClick:(offer:PetOffer)=>void;children?:ReactNode}) {
 const offer=queryPetOffer(player,command);
 return <div className="pv-action"><OfferCost offer={offer} player={player}/>{Object.keys(offer.grant).length>0&&<p>获得：<GrantList grant={offer.grant}/></p>}{children}<GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary" disabled={busy||!offer.count} onClick={()=>onClick(offer)}>{label}</GameButton>{!offer.count&&<p className="pet-muted">{petReason(offer.stopReason??offer.plan.missing[0])}</p>}</div>;
}
function GrowthTable({pet}:{pet:PetInstance}) {
 const p=pet.v3!,apt=petV3Aptitudes(p,pet.bloodStage,pet.speciesId),stats=petV3Panel(p,pet.bloodStage,pet.speciesId);
 return <table className="pv-stats"><thead><tr><th>属性</th><th>当前面板</th><th>成长资质</th></tr></thead><tbody>{COMBAT_STAT_IDS.map(id=><tr key={id}><th>{statName(id)}</th><td>{fmt(stats[id])}</td><td data-quality={p.multipliers[id]===13500?'gold':p.multipliers[id]>=10000?'green':'grey'}>{fmt(apt[id])}</td></tr>)}</tbody></table>;
}
export function PetV3Page({backRef}:{backRef:Ref<HTMLButtonElement>}) {
 const player=useGameStore(s=>s.player),setTab=useGameStore(s=>s.setActiveTab),yard=useMemo(()=>getPetYard(player),[player]),h=usePetSubmit();
 const phone=usePhone();
 const [growthOpen,setGrowthOpen]=useState(false);
 const [selected,setSelected]=useState<number|null>(null),[tab,setGrowthTab]=useState('修炼'),[view,setView]=useState<'伙伴'|'图鉴'>('伙伴');
 const grow=(method:'修炼'|'洗练')=>{ setGrowthTab(method); setGrowthOpen(true); };
 const [sources,setSources]=useState<'收服'|'物资'|'旧物'|null>(null),[confirm,setConfirm]=useState<{offer:PetOffer;title:string;body:ReactNode}|null>(null);
 const [detail,setDetail]=useState<'absorb'|'potential'|'evolve'|null>(null),[selectedBlood,setSelectedBlood]=useState<PetSpecies|null>(null);
 const [protection,setProtection]=useState<PetV3Potential|null>(null),[keep,setKeep]=useState<CombatStatId[]>([]);
 const [codex,setCodex]=useState<{speciesId:PetSpecies;stage:1|2|3|4}|null>(null),[exchangeSpecies,setExchangeSpecies]=useState<PetSpecies>('wolf');
 const pet=yard.owned.find(x=>x.pet.petId===selected)?.pet??yard.owned.find(x=>x.pet.petId===yard.activePetId)?.pet??yard.owned[0]?.pet,p=pet?.v3;
 const contractLoss=()=>{
   if(!pet||!p)return '';
   const {stat,fraction}=petV3EmperorBonus(p,pet.speciesId);
   const others=petV3OwnerBonuses(yard.owned.flatMap(({pet:x})=>x.petId!==pet.petId&&x.v3?[{speciesId:x.speciesId,progress:x.v3}]:[]));
   const loss=fraction-others[stat==='defense'?'physicalResist':stat==='attack'?'attack':'health'];
   return loss>0 ? `皇级共契 · ${statName(stat)}加成减少 ${fmt(loss*100)} 个百分点` : '皇级共契加成不变';
 };
 const id=pet?.petId;
 const entry=yard.owned.find(row=>row.pet.petId===id);
 const training=pet?queryPetOffer(player,{type:'v3Train',petId:pet.petId,quantity:1}):null;
 const node=p?petV3Node(p.node):null;
 useEffect(()=>{const nav=consumePetNav();if(nav?.view==='codex')setView('图鉴');if(nav?.view==='legacy')setSources('旧物');if(nav?.view==='sources')setSources(nav.anchor==='adopt'?'收服':nav.anchor==='exchange'?'旧物':'物资');},[]);
 useEffect(()=>{setGrowthOpen(false);setProtection(null);setKeep([]);setDetail(null);setSelectedBlood(null);},[id]);
 useEffect(()=>{if(h.state.phase==='unconfirmed'){setConfirm(null);setGrowthOpen(false);setSources(null);setDetail(null);}},[h.state.phase]);
 const settled=(r:PetReceipt)=>{setConfirm(null);if(['starter','buyPet','exchangePet','claimPending'].includes(r.command)){setSources(null);setSelected(useGameStore.getState().player.pets?.owned.at(-1)?.petId??null);}};
 const submit=(o:PetOffer)=>h.submit(o.action,{onSettled:settled});
 const ask=(o:PetOffer,title:string,body:ReactNode)=>setConfirm({offer:o,title,body});
 const action=(command:PetCommand,label:string,onClick:(o:PetOffer)=>void=submit)=><Action player={player} command={command} label={label} busy={h.busy} onClick={onClick}/>;
 const refine=pet?queryPetOffer(player,{type:'v3Refine',petId:pet.petId,quantity:1}):null;
 const receipt=h.state.phase==='done'?h.state.receipt:null;
 const message=h.state.phase==='failed'?h.message:receipt?.stopReason?petReason(receipt.stopReason):
   receipt&&Object.keys(receipt.grant).length>0?<GrantList grant={receipt.grant}/>:'';
 return <section className="pet-v3 pet-v3-restored"><header className="pet-header"><div className="pet-header-title"><GameBackButton ref={backRef} label="返回大厅" onClick={()=>setTab('cultivate')}/><h1>{phone?'灵兽苑':'凡人修行路 · 灵兽苑'}</h1></div>
 {!h.authorityMissing&&<dl className="pet-resources" aria-label="灵兽资源"><div className="pet-resource"><dt>灵气</dt><dd><GameNumber value={player.spiritQi}/></dd></div><div className="pet-resource"><dt>灵石</dt><dd><GameNumber value={resourceUnits(player.resources.spiritStone)}/></dd></div><div className="pet-resource"><dt>洗髓丹</dt><dd>{countUnlockedItem(player,'pet_marrow')}</dd></div><div className="pet-resource"><dt>潜能丹</dt><dd>{countUnlockedItem(player,'pet_potential')}</dd></div></dl>}
 <nav className="pet-views" aria-label="灵兽苑分区">{(['伙伴','图鉴'] as const).map(v=><GameButton skin="custom" type="button" key={v} aria-selected={view===v} onClick={()=>setView(v)}>{v}{v==='图鉴'&&<small> {unlockedPetForms(yard.codex,player.realm.realmId).length}/24</small>}</GameButton>)}</nav></header>
 <ActionNotice message={message} eventKey={h.state}/>
 {(h.state.phase==='pending'||h.state.phase==='unconfirmed')&&
   <ActionStatus className="pet-banner" waiting={h.state.phase==='pending' && h.state.inFlight}>
     {h.state.phase==='pending' && h.state.inFlight ? '灵兽事务处理中…' : <>
       <span>{h.state.phase==='unconfirmed'?'结果待核对，可能已扣费，勿重复购买。':'灵兽操作待核对，原请求已保留。'}</span>
       {h.needsReauth ? <span>请在设置中重新登录同一账号。</span> :
         <span>正在自动确认…</span>}
     </>}
   </ActionStatus>}
 <main className="pet-main"><PhonePages label={view}>{h.authorityMissing?<p role="status">正在恢复云端存档，正在自动确认。</p>:<>
 {yard.pendingStarter&&<div className="pet-banner"><p>初宠已为你保留，腾出空位后即可领取。</p>{action({type:'claimPending'},'领取待领灵兽')}</div>}
 {pet&&!yard.pendingStarter&&!yard.claims.includes('starter')&&<details><summary>领取宗门免费初宠</summary><PetStarterPicker player={player} busy={h.busy} onClaim={speciesId=>submit(queryPetOffer(player,{type:'starter',speciesId}))}/></details>}
 {view==='图鉴'?<PetCodexView yard={yard} ownerRealm={player.realm.realmId} onOpen={(speciesId,stage)=>setCodex({speciesId,stage})}/>:!pet?<>{yard.claims.includes('starter')?<div className="pv-empty-yard"><PetRoster yard={yard} selectedId={null} onSelect={setSelected} onAcquire={()=>setSources('收服')}/><p>灵兽袋尚空，点击空位收服新伙伴。</p></div>:<PetStarterPicker player={player} busy={h.busy} onClaim={speciesId=>submit(queryPetOffer(player,{type:'starter',speciesId}))}/>}</>:p&&entry&&<div className="pet-layout pv-layout">
 <PetRoster yard={yard} selectedId={id??null} onSelect={setSelected} onAcquire={()=>setSources('收服')}/>
 <div className="pet-center"><PetHero entry={entry} yard={yard} busy={h.busy}
 onActive={()=>submit(queryPetOffer(player,{type:'active',petId:yard.activePetId===id?null:pet.petId}))}
 cultivationActions={phone ? <div className="pv-hero-cultivation"><p>血脉 <b>{p.blood} / {pet.bloodStage*10}</b></p><meter aria-label="血脉进度" value={p.blood} max={pet.bloodStage*10}/></div> : <div className="pv-hero-cultivation"><p>血脉 <b>{p.blood} / {pet.bloodStage*10}</b></p><div><GameButton skin="secondary" fit type="button" className="pet-btn" onClick={()=>{setSelectedBlood(null);setDetail('absorb');}}>吸纳</GameButton><GameButton skin="secondary" fit type="button" className="pet-btn" onClick={()=>setDetail('potential')}>潜能</GameButton>{pet.bloodStage<4&&<GameButton skin="secondary" fit type="button" className="pet-btn" onClick={()=>setDetail('evolve')}>进阶</GameButton>}</div></div>}
 onLock={()=>submit(queryPetOffer(player,{type:'lock',petId:pet.petId,locked:!pet.locked}))}
 onDispose={()=>ask(queryPetOffer(player,{type:'v3Dissolve',petId:pet.petId}),'解灵确认',<><p>{petForm(pet.speciesId,pet.bloodStage).formName} · {grades[pet.bloodStage-1]} · {realmText(p.node)}</p><p>{petV3GoldCount(p)} 条金资质；{tiers.filter(t=>petV3Qualified(p,t)).map(t=>tierNames[t]).join('、')||'无'}潜能</p><p>解灵后永久失去此兽 #{pet.petId} 及其境界、血脉、资质与潜能。培养投入不返还，图鉴记录保留。</p><p>仅获得 {PET_V3.dissolveRanges[pet.bloodStage-1].join('～')} 缕同类精血。</p><p>{contractLoss()}</p></>)}/><PetCombatCard entry={entry} active={yard.activePetId===id}/></div>
 {phone&&<nav className="phone-dock pv-dock" aria-label="培养方式">
   <GameButton skin="custom" type="button" onClick={()=>grow('修炼')}><img src="/assets/ui/stat_spirit_qi.svg" alt=""/>修炼</GameButton>
   <GameButton skin="custom" type="button" onClick={()=>grow('洗练')}>{itemIcon('pet_marrow')}洗练</GameButton>
   <GameButton skin="custom" type="button" onClick={()=>{setSelectedBlood(null);setDetail('absorb');}}>{itemIcon(`pet_blood_${pet.speciesId}_drop`)}吸纳</GameButton>
   <GameButton skin="custom" type="button" onClick={()=>setDetail('potential')}>{itemIcon('pet_potential')}潜能</GameButton>
   {pet.bloodStage<4&&<GameButton skin="custom" type="button" onClick={()=>setDetail('evolve')}>{icon(`emblem-${pet.speciesId}`)}进阶</GameButton>}
 </nav>}
 <PhonePanel open={growthOpen} onOpenChange={setGrowthOpen} title={'灵兽'+tab} className="pet-modal pet-v3 pet-v3-restored">
 <div className="pet-growth pv-growth">
 {!phone&&<nav className="pet-tabs pv-tabs" aria-label="培养方式">{['修炼','洗练'].map(t=><GameButton skin="custom" type="button" aria-selected={t===tab} key={t} onClick={()=>setGrowthTab(t)}>{t}</GameButton>)}</nav>}
 {tab==='修炼'&&node&&training&&<section className="pv-cultivation"><h2>境界培养</h2><div className="pv-realm-seal"><span>{getRealmConfig(node.realmId).name}</span><strong>{node.layer}<small>阶</small></strong><em>{getRealmConfig(node.realmId).periodNames[node.periodIndex]}</em></div><ol className="pet-segments" aria-label="本境界培养段">{getRealmConfig(node.realmId).periodNames.map((name,i)=><li key={name} data-state={i===node.periodIndex?'now':i<node.periodIndex?'done':'todo'}><span className="pet-seg-bar"><i style={{width:`${i<node.periodIndex?100:i===node.periodIndex?node.layer*10:0}%`}}/></span><small>{name}</small></li>)}</ol><div className="pv-realm-next"><span>下一阶</span><b>{p.node<PET_V3.gradeCaps[pet.bloodStage-1]?realmText(p.node+1):pet.bloodStage===4?'已达当前版本上限':'需先提升品阶'}</b><small>本品阶可至 {realmText(PET_V3.gradeCaps[pet.bloodStage-1])}</small></div><div className="pv-training-cost"><span>灵气 <b>{fmt(training.cost.qi||training.plan.cost.qi)}</b></span><small>现有 {fmt(player.spiritQi)}</small>{Object.entries(training.plan.cost.items).map(([item,n])=><span key={item}>{itemName(item)} <b>×{n}</b><small>现有 {countUnlockedItem(player,item)}</small></span>)}</div><GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary pv-train-button" disabled={h.busy||!training.count} onClick={()=>submit(training)}>{node.layer===10?'突破境界':'修炼一阶'}</GameButton><p className="pv-training-note">{!training.count?petReason(training.stopReason??training.plan.missing[0]):node.layer===10?'突破消耗 10 颗当前境界的灵兽破境丹，资质保留。':'引灵入体，凝练一阶。'}</p></section>}
 {tab==='洗练'&&<section className="pv-refine-panel"><header className="pv-refine-heading"><h2>洗髓易质</h2><span>金资质 <b>{petV3GoldCount(p)} / 11</b></span></header><p className="pv-pity">距离保底 <b>{100-p.refineCount%100}</b> 次 · 每 100 次必得一条金资质</p><details className="pv-refine-help"><summary>洗练规则</summary><p>每次洗练所有未锁定属性。数值可能降低；金色为满值，自动锁定。单属性自然出金率：{PET_V3.refineWeights[pet.bloodStage-1][10]/100}%。每条锁定增加基础灵石费的 25%。</p></details><table className="pv-stats"><thead><tr><th>属性</th><th>成长资质</th><th>锁定</th></tr></thead><tbody>{COMBAT_STAT_IDS.map(stat=><tr key={stat}><th>{statName(stat)}</th><td data-quality={p.multipliers[stat]===13500?'gold':p.multipliers[stat]>=10000?'green':'grey'}>{fmt(petV3Aptitudes(p,pet.bloodStage,pet.speciesId)[stat])}</td><td><GameButton skin="custom" type="button" disabled={h.busy||p.multipliers[stat]!==13500} aria-label={`${statName(stat)}${p.locks.includes(stat)?'解锁':'锁定'}`} onClick={()=>{const o=queryPetOffer(player,{type:'v3AptitudeLock',petId:pet.petId,stat,locked:!p.locks.includes(stat)});p.locks.includes(stat)?ask(o,'解锁满值资质',<p>解锁 {statName(stat)} 后，下次洗练可能失去金资质，并使对应潜能休眠。</p>):submit(o);}}>{p.locks.includes(stat)?'已锁':'未锁'}</GameButton></td></tr>)}</tbody></table><div className="pv-refine-controls"><div className="pv-wallet" aria-label="现有洗练资源"><span>灵石 <b>{fmt(resourceUnits(player.resources.spiritStone))}</b></span><span>洗髓丹 <b>{countUnlockedItem(player,'pet_marrow')}</b></span></div><div className="pv-refine-buttons">{([1,10,100] as const).map((quantity,i)=><GameButton skin={i===2?"primary":"secondary"} fit type="button" className={`pet-btn ${i===2?'pet-btn--primary':''}`} key={quantity} disabled={h.busy||!refine?.count} onClick={()=>{const offer=queryPetOffer(player,{type:'v3Refine',petId:pet.petId,quantity});if(!COMBAT_STAT_IDS.some(stat=>p.multipliers[stat]===13500&&!p.locks.includes(stat)))return submit(offer);ask(offer,['洗练一次','洗练十次','自动洗练'][i],<>
   <p>{petForm(pet.speciesId,pet.bloodStage).formName} #{pet.petId} · {p.locks.length} 条锁定资质保留。</p>
   <p>所有未锁定资质将被覆盖，无法还原。数值可能降低，未锁金资质可能丢失，对应潜能可能休眠。</p>
   <p>每次消耗 1 颗洗髓丹、{fmt(offer.cost.stones)} 灵石。{quantity>1&&<>最多 {quantity} 次，出金或资源不足即停。</>}按实际次数扣费，不返还。</p>
 </>);}}>{['洗练一次','洗练十次','自动洗练'][i]}</GameButton>)}</div>{!refine?.count&&<p role="status">{petReason(refine?.stopReason??refine?.plan.missing[0])}</p>}</div></section>}
 </div></PhonePanel></div>}
 </>}</PhonePages></main>
 <ScrollModal focusTitle open={detail!==null&&!!p&&!h.authorityMissing} title={detail==='absorb'?'吸纳灵血':detail==='potential'?'灵兽潜能':'灵兽进阶'} onClose={()=>setDetail(null)} className="pet-modal pet-v3">
 {pet&&p&&detail==='absorb'&&<div className="pv-absorb"><p className="pv-blood-level">血脉 <b>{p.blood} / {pet.bloodStage*10}</b><small>每滴同类灵血提升 1 点血脉</small></p><div className="pv-blood-selection" role="group" aria-label="选择灵血">{PET_SPECIES.filter(species=>species===pet.speciesId||countUnlockedItem(player,`pet_blood_${species}_drop`)>0).map(species=>{const held=countUnlockedItem(player,`pet_blood_${species}_drop`);return <GameButton skin="secondary" fit type="button" className="pet-btn" key={species} aria-pressed={selectedBlood===species} disabled={h.busy||species!==pet.speciesId||held===0} onClick={()=>setSelectedBlood(species)}>{itemIcon(`pet_blood_${species}_drop`)}<span>{itemName(`pet_blood_${species}_drop`)}<small>持有 {held}{species!==pet.speciesId?' · 非同类':''}</small></span></GameButton>;})}</div><GameButton skin="primary" fit type="button" className="pet-btn pet-btn--primary" disabled={h.busy||selectedBlood!==pet.speciesId||!queryPetOffer(player,{type:'v3Absorb',petId:pet.petId,quantity:1}).count} onClick={()=>submit(queryPetOffer(player,{type:'v3Absorb',petId:pet.petId,quantity:1}))}>吸纳一滴</GameButton><p className="pet-footnote">{p.blood>=pet.bloodStage*10?'当前血脉已满。':'选择同类灵血后吸纳。精血合成请前往纳戒。'}</p><ol className="pv-talents">{PET_V3.bloodEffects[pet.speciesId].map(([stat,bp],i)=><li key={i} data-active={p.blood>=(i+1)*10}><div><b>{PET_V3.bloodNames[pet.speciesId][i]}</b><span>{(i+1)*10} 点 · {statName(String(stat))} +{Number(bp)/100}%{p.blood>=(i+1)*10?' · 已激活':' · 未解锁'}</span></div></li>)}</ol></div>}
 {pet&&p&&detail==='evolve'&&<div className="pv-evolve-dialog">{pet.bloodStage<4&&<div className="pv-evolve"><h3>颜色进阶</h3><p>{p.node===PET_V3.gradeCaps[pet.bloodStage-1]?'✓':'○'} 境界达到 {realmText(PET_V3.gradeCaps[pet.bloodStage-1])}<br/>{p.blood===pet.bloodStage*10?'✓':'○'} 血脉达到 {pet.bloodStage*10}</p><label>保资质丹<GameSelect aria-label="保资质丹" value={protection??'none'} onChange={v=>{setProtection(v==='none'?null:v as PetV3Potential);setKeep([]);}}
        options={[{value:'none',label:'不使用 · 全部重置'},...tiers.map(t=>({value:t,label:'保'+tierNames[t]+'丹 · 持有 '+countUnlockedItem(player,'pet_protect_'+t)}))]} /></label>{protection&&<fieldset><legend>选择保留 {PET_V3.potentialThresholds[tiers.indexOf(protection)]} 条现有金资质（已选 {keep.length}）</legend>{COMBAT_STAT_IDS.filter(id=>p.multipliers[id]===13500).map(stat=><label key={stat}><GameChoice type="checkbox" checked={keep.includes(stat)} onChange={e=>setKeep(e.target.checked?[...keep,stat]:keep.filter(x=>x!==stat))}/>{statName(stat)}</label>)}</fieldset>}{action({type:'v3Evolve',petId:pet.petId,protection,keep},'查看进阶确认',o=>ask(o,'颜色进阶确认',<><p>{grades[pet.bloodStage-1]} → {grades[pet.bloodStage]}</p><p>境界、实际血脉、保底计数和潜能强化档位保留。</p><p>保留满值：{keep.map(statName).join('、')||'无'}。其余资质（含已锁定项）全部重置为灰色初始值，无法还原。潜能可能休眠，皇级加成随资格变化。</p>{o.preview?.pet&&<GrowthTable pet={o.preview.pet}/>}</>))}</div>}</div>}
 {pet&&p&&detail==='potential'&&<div className="pv-potential-dialog">{!petV3Qualified(p,'king')?<div className="pv-dormant"><p>未激活潜能</p><span>5 金成王 · 8 金成皇 · 11 金成帝</span><small>当前 {petV3GoldCount(p)} 条金资质</small></div>:<>{tiers.filter(t=>petV3Qualified(p,t)).map(t=>{const i=tiers.indexOf(t),rank=p.potentialRanks[t],stat=PET_V3.potentialStats[pet.speciesId][i],factor=PET_V3.potentialRealmBp[PET_REALMS.indexOf(petV3Node(p.node).realmId)]/10000*(t==='emperor'&&stat==='defense'?3:1),bp=PET_V3.potentialEffectsBp[t][rank-1]*factor;return <article className="pv-potential" key={t}>{icon(`badge-${t}`)}<div><h3>{tierNames[t]}级 · {PET_V3.potentialNames[pet.speciesId][i]}</h3><p>{t==='emperor'?'宿主':'自身'}{statName(stat)} <b>+{fmt(bp/100)}%</b><small> {rank} / 7 档</small></p>{rank<7&&<p>下一档 +{fmt(PET_V3.potentialEffectsBp[t][rank]*factor/100)}%</p>}</div></article>;})}<p>一起提升当前已激活的潜能；未激活项保留原档位。</p>{action({type:'v3PotentialAll',petId:pet.petId},'激活潜能')}</>}</div>}
 </ScrollModal>
 <ScrollModal open={sources!==null&&!h.authorityMissing} title={sources??''} onClose={()=>setSources(null)} className="pet-modal pet-v3"><div className="pv-sources">
 {sources==='收服'&&<PetSourcesView section="adopt" player={player} yard={yard} h={{busy:h.busy,submitCommand:c=>submit(queryPetOffer(player,c)),submitOffer:submit,goTab:setTab}}/>}
 {sources==='物资'&&<><h3>培养物资</h3>{PET_V3.shop.map(row=><div key={row.id}><h4>{itemName(row.id)}</h4><p>每日限购 {row.limit}，今日已购 {player.pets?.shopV3?.[row.id]??0}</p><p>{row.price.toLocaleString()} 灵石 / 颗</p>
 <PurchaseControl source={{type:'pet'}} price={row.price} itemId={row.id} remaining={row.limit-(player.pets?.shopV3?.[row.id]??0)}
  disabled={h.busy||!queryPetOffer(player,{type:'v3Buy',itemId:row.id,quantity:1}).count}
  submit={quantity=>submit(queryPetOffer(player,{type:'v3Buy',itemId:row.id,quantity}))}/></div>)}<p>筑基及以上破境丹在炼丹坊购买或炼制；保帝丹留待后续拍卖获取。</p><GameButton skin="secondary" fit type="button" className="pet-btn" onClick={()=>setTab('sect')}>前往炼丹坊</GameButton><h3>修行供给</h3>{action({type:'v3Gift'},'领取新制赠礼 · 20 颗洗髓丹')}{action({type:'claimSect'},'领取宗门日供 · 2 颗洗髓丹')}{(['join','foundation','jindan','yuanying'] as const).map(m=><div key={m}>{action({type:'claimMilestone',milestone:m},`领取${MILESTONE_NAMES[m]}`)}</div>)}</>}
 {sources==='旧物'&&<><p>旧材料保留原数量，以下兑换在确认后消耗。迁移前灵兽档案已保存在存档内。</p>{yard.legacy&&<details><summary>旧伙伴档案</summary><PetLegacyArchiveView legacy={yard.legacy}/></details>}{!!player.pets?.v2Archive?.length&&<details><summary>改版前灵兽档案 · {player.pets.v2Archive.length} 只</summary>{player.pets.v2Archive.map(old=><p key={old.petId}>#{old.petId} {petForm(old.speciesId,old.bloodStage).formName} · 原品阶 {old.bloodStage} · 分期 {old.periodIndex+1} · 培养进度 {old.progress} · 血脉 {old.blood}/100 · {old.emperor?'皇级':old.king?'王级':'普通'}</p>)}</details>}<label>精血兑换物种<GameSelect aria-label="精血兑换物种" value={exchangeSpecies} onChange={v=>setExchangeSpecies(v as PetSpecies)} options={PET_SPECIES.map(s=>({value:s,label:petForm(s,1).formName}))} /></label>{['pet_essence','pet_fragment','pet_orb','pet_coupon','pet_feed_qi','pet_feed_foundation','pet_feed_jindan','pet_feed_yuanying','pet_break_qi','pet_break_foundation','pet_break_jindan'].filter(item=>countUnlockedItem(player,item)>0).map(item=><div key={item}><h4>{itemName(item)} · {countUnlockedItem(player,item)}</h4>{action({type:'v3LegacyExchange',itemId:item,speciesId:exchangeSpecies,quantity:1},'兑换一份',o=>ask(o,'旧物兑换确认',<p>消耗 1 份{itemName(item)}，兑换后无法换回。获得 <GrantList grant={o.grant}/></p>))}</div>)}</>}
 </div></ScrollModal>
 <ScrollModal open={!!confirm} title={confirm?.title??''} onClose={()=>{if(!h.busy)setConfirm(null);}} className="pet-modal pet-v3">{confirm&&<div className="pv-confirm">{confirm.body}{confirm.offer.action.command.type!=='v3Refine'&&<OfferCost offer={confirm.offer} player={player}/>}<ConfirmButton
   risk={confirm.offer.action.command.type==='v3Dissolve'?'permanent':'change'}
   resetKey={JSON.stringify(confirm.offer.action.command)}
   skin={confirm.offer.action.command.type==='v3Dissolve'?'danger':'primary'} fit
   className="pet-btn" disabled={h.busy||!confirm.offer.count} onClick={()=>submit(confirm.offer)}
 >{h.busy?'等待结算…':'确认执行'}</ConfirmButton><GameButton skin="secondary" fit type="button" className="pet-btn" disabled={h.busy} onClick={()=>setConfirm(null)}>取消</GameButton></div>}</ScrollModal>
 {codex&&<CodexDetail open rulesVersion={3} {...codex} got={yard.codex.includes(`${codex.speciesId}:${codex.stage}`)} onClose={()=>setCodex(null)}/>}
 </section>;
}
