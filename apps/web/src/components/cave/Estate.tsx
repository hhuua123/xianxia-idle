import {Garden} from './Garden';
import {Auction} from './Auction';
import {useState} from 'react';
import {
  canBid,canViewRealmGoods,crops,getGarden,gardenHarvestCount,trees,estateNeeds,estates,
  getEstate,getSpiritArrayUpgradePlan,moduleUnlocked,resourceUnits,
  type EstateIntent,type PlayerState,
} from '@xianxia/shared';
import {syncClient} from '../../services/syncClient';
import {useGameStore} from '../../stores/gameStore';
import {GameButton as Button,ScrollModal} from '../game';
import {GameInput} from '../game/GameInput';
import './estate.css';

type Tab='府邸'|'指引'|'专拍'|'药圃';
type Panel={p:PlayerState;send:(a:EstateIntent)=>void};
function cropStatus(p:PlayerState){
  const n=gardenHarvestCount(p),g=getGarden(p);
  return n?n+' 块药田可采收':g.active?trees[g.active].name+'镇府 · '+g.plots.filter(t=>t?.crop).length+' 块药田生长中':'选一株镇府仙植，开田种药';
}
export function EstateEntry({start='府邸',label}:{start?:Tab;label?:string}){
  const p=useGameStore(s=>s.player);
  const [tab,setTab]=useState<Tab|null>(null);
  if(p.qiV2?.balanceVersion!==2||!moduleUnlocked(p,'cave'))return null;
  const s=getEstate(p),goal=estates[s.rank+1],needs=estateNeeds(p);
  const hint=!goal?cropStatus(p):!needs.length?'诸事齐备，可以动工':
    !canViewRealmGoods(p,goal.realm)?'先修至'+(s.rank?'筑基期':'练气期'):
    canBid(p)?'到天川商盟竞拍聚灵地母石':'还差 '+needs.join('、');
  return <>
    {start==='府邸'?<Button skin="custom" className="estate-goal" onClick={()=>setTab(goal?'府邸':'药圃')}>
      <span><strong>{goal?'下一步 · '+goal.name:'后山药圃'}</strong><small>{hint}</small></span>
      <b>{goal?(needs.length?'查看筹备':'去建造'):'去药圃'} ›</b>
    </Button>:<Button skin="custom" data-site={s.site} className={start==='药圃'?'estate-anchor':'estate-entry'} onClick={()=>setTab(start)}>{start==='药圃'&&<img width="24" height="24" src="/assets/garden/basket.webp" alt=""/>}{label}</Button>}
    {tab==='药圃'?<Garden p={p} close={()=>setTab(null)}/>:tab&&<ScrollModal scene open title={{府邸:'洞府筹备',指引:'营造指引',专拍:'天川拍卖会',药圃:'后山药圃'}[tab]} className={tab==='专拍'?'estate-dialog auction-dialog':'estate-dialog'} closePosition="top-right" onClose={()=>setTab(null)}>
      <Book p={p} tab={tab} go={setTab}/>
    </ScrollModal>}
  </>;
}
function Book({p,tab,go}:{p:PlayerState;tab:Tab;go:(tab:Tab)=>void}){
  const [busy,setBusy]=useState(false),[note,tell]=useState('');
  const s=getEstate(p);
  async function send(intent:EstateIntent){
    if(busy)return;
    setBusy(true);tell('');
    try{
      const generation=syncClient.getSnapshot().generation;
      const action=syncClient.queue({kind:'growth',command:{type:'estate',intent,revision:s.revision}});
      if(!action?.ok){tell(action?.message||'请先登录');return;}
      await syncClient.syncNow();
      if(syncClient.getSnapshot().generation!==generation)return;
      const current=getEstate(useGameStore.getState().player);
      if(current.revision!==s.revision+1){tell('尚未确认，请核对同步状态和条件');return;}
      if(intent.type==='auction'){
        if(intent.op==='wish')tell(intent.request?'求购已登记，下一场起生效。':'已取消求购。');
        return current.auction;
      }
      else if(intent.type==='promote'){
        tell(estates[current.rank].name+'落成'+(current.rank===2?'，后山药圃已开，采药人寄来一封信':''));
      }
      else if(intent.type==='garden')tell('仙种已送往后山药圃');
      else if(intent.type==='plant')tell('已栽下'+crops[intent.crop].name);
      else if(intent.type==='harvest')tell('已采收，可在丹堂用药');
      else tell(intent.type==='rename'?'已落款':'已舍弃');
    }catch{tell('同步未确认，请核对拍单和余额后再试。');}finally{setBusy(false);}
  }
  return <fieldset className="estate-book" disabled={busy}>
    {tab!=='府邸'&&tab!=='专拍'&&<Button skin="link" onClick={()=>{tell('');go('府邸');}}>‹ 查看府邸</Button>}
    <div role="status">{busy?'正在确认…':note}</div>
    {tab==='府邸'?<Home key={s.rank} p={p} send={send} go={go}/>:tab==='指引'?<Guide p={p}/>:<Auction p={p} send={send} go={go}/>}
  </fieldset>;
}
function Home({p,send,go}:Panel&{go:(tab:Tab)=>void}){
  const s=getEstate(p),next=estates[s.rank+1],needs=estateNeeds(p);
  const [site,place]=useState(s.site),[name,rename]=useState(s.name);
  const ready=next&&canViewRealmGoods(p,next.realm);
  const facilities=['farm','forest','mine','garden'] as const;
  const names=['灵田','林场','矿场','药园'];
  const short=facilities.map((id,i)=>p.caveFacilityLevels[id]<next?.level?names[i]:'').filter(Boolean);
  const idle=facilities.map((id,i)=>!p.caveServants[id]?names[i]:'').filter(Boolean);
  return <>
    {next?<><h3>{estates[s.rank].name}　→　{next.name}</h3>
      <p>{s.rank?'安置地母石，开辟药圃，种药省下炼丹材料。':'筑好小院，筑基后便能竞拍地母石、开辟药圃。'}</p>
      <ul className="estate-checks">
        <li data-met={ready}>修至{s.rank?'筑基':'练气'}期</li>
        <li data-met={!short.length}>四处设施达到 {next.level} 级（{4-short.length}/4）{short.join('、')}</li>
        <li data-met={p.spiritArrayLevel>=next.array}>聚灵阵 {p.spiritArrayLevel} / {next.array} 重</li>
        {s.rank===1&&<li data-met={!!s.paid}>聚灵地母石 · {s.paid?'已入府库':'天川商盟专拍'}</li>}
      </ul>
      <p>落成时另付</p>
      <div className="estate-cost">{(['wood','iron','herb'] as const).map((id,i)=>
        <span key={id}>{['灵木','玄铁','灵草'][i]}<b>{Math.floor(resourceUnits(p.resources[id]))} / {next[id]}</b></span>)}</div>
      {canBid(p)&&<Button skin="primary" onClick={()=>go('专拍')}>前往专拍</Button>}
      {!!idle.length&&<p>可前往{idle.join('、')}派遣灵仆，积攒所需灵材。</p>}
      {!!needs.length&&<p>还差 {needs.join('、')}</p>}
      {!needs.length&&<Button skin="primary" onClick={()=>send({type:'promote',site,name,rank:s.rank?2:1})}>{s.rank?'安置并晋府':'筑成小院'}</Button>}
    </>:<>
      <h3>{s.name||'灵秀山庄'}</h3><p>聚灵地母石以 {s.paid} 灵石成交，{Math.floor(s.placedAt!)} 岁安置。</p>
      <Button skin="primary" onClick={()=>go('药圃')}>前往后山药圃</Button>
    </>}
    <details className="estate-receipt" open={s.rank===1&&!!s.paid&&!needs.length}>
      <summary>题名与安置方位</summary>
      <div className="estate-picture" data-site={site}><strong>{name||estates[s.rank].name}</strong><span>{s.paid?'◆ 地母石':'◇ 预留石位'}</span></div>
      <div className="estate-row"><GameInput aria-label="府名" maxLength={10} placeholder="题名（可留空）" value={name} onChange={e=>rename(e.target.value)}/>
        {(['east','west'] as const).map(x=><Button skin="custom" key={x} aria-pressed={site===x} onClick={()=>place(x)}>{x==='east'?'东麓':'西溪'}</Button>)}
        {!!s.rank&&<Button onClick={()=>send({type:'rename',site,name})}>落款</Button>}
      </div>
    </details>
  </>;
}
function Guide({p}:{p:PlayerState}){
  const next=estates[getEstate(p).rank+1],plan=getSpiritArrayUpgradePlan(p);
  return <>
    <h3>{next?'筹备 · '+next.name:'灵秀山庄已落成'}</h3>
    {next&&<><ul className="estate-checks">
      {(['farm','forest','mine','garden'] as const).map((id,i)=><li key={id} data-met={p.caveFacilityLevels[id]>=next.level}>
        {['灵田','林场','矿场','药园'][i]}　{p.caveFacilityLevels[id]} / {next.level} 级</li>)}
      <li data-met={plan.level>=next.array}>聚灵阵　{plan.level} / {next.array} 重</li>
    </ul><p>{estateNeeds(p).length?'还差 '+estateNeeds(p).join('、'):'条件已齐，可在府邸建造。'}</p></>}
    <h3>聚灵阵 · 第 {plan.level} 重</h3>
    {plan.cost&&plan.level<plan.realmCap?<><p>再升一重需灵木 {plan.cost.wood}、玄铁 {plan.cost.iron}、灵草 {plan.cost.herb}、灵石 {plan.spiritStoneCost}。</p>
      {plan.materials.map((m,i)=>m.capacityShortage>0&&<p key={i}>先扩建{({wood:'林场',herb:'药园',iron:'矿场'} as const)[m.material]}至 {m.minimumLevel} 级。</p>)}
      {plan.spiritStoneShortage>0&&<p>灵石不足，可在精炼工坊精炼原石。</p>}
      {plan.affordable&&<p>材料齐备，可前往灵阵升阵。</p>}
    </>:<p>已达当前上限。</p>}
    <p>筑基后，可在「道友」中差遣营造傀儡驻守。</p>
  </>;
}
