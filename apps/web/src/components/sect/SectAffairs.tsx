import { useActionNotice } from '../game/ActionNotice';
import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  getCurrentSectBounties, getRealmConfig, getSectRetreatPlan, SECT_RETREAT_TIERS, getWorkshopToolOffers,
  getAlchemyPillOffers, getAlchemy, alchemyQuote, getItemConfig,
  unitsToMicros, CULTIVATION_MICROS_PER_POINT, TIME, type PlayerState, type AlchemyIntent,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type SectCommand } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GameNumber, SealButton, ScrollModal } from '../game';
import { ItemName, ItemGrade } from '../game/RealmGrade';
import './sect-affairs.css';
import './retreat.css';
import { chineseNumeral } from '../../lib/lobbyPresentation';

type Run = (command: SectCommand) => void;
const amount = (micro: string) => (BigInt(micro) / BigInt(CULTIVATION_MICROS_PER_POINT)).toLocaleString('zh-CN');
function usePending() { return useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot).pending > 0; }

export function SectBountyBoard({player, run}: {player: PlayerState; run: Run}) {
  const rows = getCurrentSectBounties(player), pending = usePending();
  const [selected, setSelected] = useState<string | null>(null);
  const plan = rows.find((r) => r.id === selected);
  return <section className="sect-affairs" aria-label="悬赏交付">
    <header className="sect-affairs-heading"><div><h3>悬赏交付</h3><p>以丹药与历练所得，换取师门所需。</p></div><span>{getRealmConfig(player.realm.realmId).name} · 本境界悬赏</span></header>
    <p className="sect-affairs-note">每单每日一次，零时重置，转派保留记录。仅消耗未锁定的纳戒物品。</p>
    <div className="sect-delivery-grid">{rows.map((r) => <article key={r.id} className="sect-delivery" data-done={r.done}>
      <header><div><h4>{r.name.split('·')[0]}</h4><p>{r.description}</p></div><img src={getItemConfig(r.costItems[0].itemId)?.icon} alt="" /></header>
      <dl><div><dt>需求</dt><dd>{r.costItems.map((c) => <span key={c.itemId}><ItemName itemId={c.itemId}/> ×{c.quantity}</span>)}</dd></div>
        <div><dt>奖励</dt><dd className="sect-delivery-reward">{r.contributionReward > 0 && <span>宗门贡献 +<GameNumber value={r.contributionReward}/></span>}{r.spiritStoneReward > 0 && <span>灵石 +<GameNumber value={r.spiritStoneReward}/></span>}{r.itemRewards.map((x) => <span key={x.itemId}><ItemName itemId={x.itemId}/> ×{x.quantity}</span>)}</dd></div>
        <div><dt>持有</dt><dd>{r.costs.map((c) => <span key={c.itemId} className={c.held < c.quantity ? 'sect-shortage' : ''}><GameNumber value={c.held}/> / {c.quantity}</span>)}</dd></div></dl>
      <footer><span>{r.done ? '今日已交付' : r.eligible ? '物资已齐' : '物资尚缺'}</span><SealButton disabled={pending || !r.eligible} onClick={() => setSelected(r.id)} aria-label={`交付${r.name}`}>{r.done ? '已完成' : '交付'}</SealButton></footer>
    </article>)}</div>
    {!rows.length && <p className="sect-intro">练气后可领取师门悬赏。</p>}
    <ScrollModal open={!!plan} title="确认悬赏交付" onClose={() => setSelected(null)}>{plan && <>
      <h3>{plan.name}</h3><p>本次交付{plan.costItems.map((c) => <span key={c.itemId}> <ItemName itemId={c.itemId}/> ×{c.quantity}</span>)}。</p>
      <p>锁定物品不会消耗，交付后无法撤回。</p><SealButton disabled={pending || !plan.eligible} onClick={() => {run({type:'bounty',bountyId:plan.id});setSelected(null);}}>确认交付</SealButton>
    </>}</ScrollModal>
  </section>;
}

const retreatReason: Record<string, string> = {
  retreat_already_claimed:'今日已闭关，明日子时可再入静室。',
  retreat_storage_full:'修为储备空间不足，请先突破。此次不会消耗每日次数。',
  retreat_realm_required:'筑基后可入室闭关。', retreat_rules_required:'请先同步新版修炼规则。',
  not_in_sect:'拜入宗门后可使用静室。',
};
function formatRetreatTime(seconds: number) {
  const months=Math.round(seconds/TIME.realSecondsPerGameYear*12);
  const years=Math.floor(months/12),remaining=months%12;
  return `${years?`${chineseNumeral(years)}年`:''}${remaining?`${chineseNumeral(remaining)}个月`:''}`;
}
export function SectRetreatRoom({player}: {player: PlayerState; run: Run}) {
  const tier=SECT_RETREAT_TIERS.find(r=>r===player.realm.realmId);
  const plan=getSectRetreatPlan(player,tier),pending=usePending();
  const [count,setCount]=useState<number|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useActionNotice(''),[reward,setReward]=useState<string|null>(null);
  const submitted=useRef(false);
  const sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot),epoch=useGameStore(s=>s.inventorySaveEpoch);
  const identity=useRef({generation:sync.generation,epoch});
  useEffect(()=>{setCount(null);setBusy(false);setReward(null);submitted.current=false;identity.current={generation:sync.generation,epoch};},[sync.generation,epoch]);
  useEffect(()=>{
    if(count===null)return;
    if(count>0){const timer=setTimeout(()=>setCount(n=>n===null?null:n-1),1000);return()=>clearTimeout(timer);}
    if(submitted.current)return;submitted.current=true;setBusy(true);
    const before=useGameStore.getState().player,day=before.sect.dayIndex,previousRetreatDay=before.sect.retreatDay??-1;
    const captured={...identity.current};
    void (async()=>{try{
      const result=await settledLocalAction(useGameStore.getState().sectAction({type:'retreat',tier}));
      if(result.pending)await syncClient.syncNow();
      if(captured.generation!==syncClient.getSnapshot().generation||captured.epoch!==useGameStore.getState().inventorySaveEpoch)return;
      const receipt=useGameStore.getState().player.sect.retreatReceipt;
      if(receipt&&receipt.day>=day&&receipt.day>previousRetreatDay&&receipt.tier===tier)setReward(receipt.gainMicro);
      else setNotice(result.pending?'闭关结果待确认，请核对原请求。':result.message);
    }catch{setNotice('闭关结果尚未确认，请核对原请求。');}finally{setBusy(false);setCount(null);}})();
  },[count,tier]);
  const active=count!==null||busy;
  return <section className="sect-affairs retreat-chamber" aria-label="宗门闭关">
    <div className="retreat-illustration" data-active={active}><img src="/assets/sect-v3/retreat-chamber.webp" alt="静室中收心打坐"/>{active&&<div className="retreat-countdown" role="status" aria-live="polite"><strong>{count===0?'入定':count}</strong><span>{busy?'静候出关回执':'凝神 · 归元'}</span></div>}</div>
    <div className="retreat-selection"><header><h3>{tier?plan.roomName:'宗门闭关'}</h3><p>每日一次 · 子时重置</p></header>
      {tier&&<div className="retreat-plan"><p>相当于{formatRetreatTime(plan.seconds)}修为</p></div>}
      {tier&&<p className="sect-retreat-gain" title="按当前修炼效率折算，仅增修为">预计修为 <strong>+{amount(plan.gainMicro)}</strong></p>}<p className="retreat-yield-note">按当前修炼效率折算，仅增修为。</p>
      <SealButton disabled={active||pending||!!plan.reason} onClick={()=>{submitted.current=false;setNotice('');setCount(3);}}>{active?'闭关中…':plan.done?'今日已闭关':'确认闭关'}</SealButton>
      {plan.reason&&<p role="status">{retreatReason[plan.reason]??'当前不可闭关'}</p>}
      {pending&&<SealButton disabled={busy} onClick={()=>void syncClient.syncNow().catch(()=>setNotice('尚未确认，可稍后再次核对。'))}>核对原请求</SealButton>}
      <p className="sect-affairs-note">每日次数随转派保留。</p>
    </div>
    <ScrollModal open={reward!==null} title="闭关圆满" onClose={()=>setReward(null)}><div className="retreat-result"><h3>{plan.roomName}</h3><p>修为收益</p><strong>+{amount(reward??'0')}</strong><p>修为已入账</p></div></ScrollModal>
  </section>;
}

export function WorkshopMerchant({profession,toolsOnly=false}: {profession: 'alchemy' | 'forging';toolsOnly?:boolean}) {
  const player=useGameStore((s)=>s.player),pending=usePending();
  const [notice,setNotice]=useActionNotice(''),[busy,setBusy]=useState(false),[confirm,setConfirm]=useState<string|null>(null);
  const tools=getWorkshopToolOffers(player,profession);
  const pills=profession==='alchemy'&&!toolsOnly?getAlchemyPillOffers(player).filter((p)=>p.realmId==='qi'):[];
  const tool=tools.find((t)=>t.itemId===confirm),pill=pills.find((p)=>p.itemId===confirm);
  const [selectedTool,setSelectedTool]=useState<string|null>(null),[toolDetailOpen,setToolDetailOpen]=useState(false);
  const currentTool=tools.find(t=>t.itemId===selectedTool)??tools[0];
  async function buy() {
    if(busy||pending||!confirm)return;
    setBusy(true);
    try {
      const p=useGameStore.getState().player;
      const intent: AlchemyIntent={type:'buyPill',itemId:confirm,quantity:1};
      const result=await settledLocalAction(tool
        ?useGameStore.getState().sectAction({type:'buyWorkshopTool',profession,itemId:confirm})
        :useGameStore.getState().growthAction({type:'alchemy',intent,actionId:getAlchemy(p).actionId+1,quote:alchemyQuote(p,intent)}));
      setNotice(result.message);if(result.ok)setConfirm(null);
    } catch {setNotice('交易结果尚未确认，请先核对同步状态。');} finally {setBusy(false);}
  }
  if(toolsOnly&&currentTool){
    const detail=<><header><h3><ItemName itemId={currentTool.itemId}/></h3><p><ItemGrade itemId={currentTool.itemId}/></p></header><img className="alch-shop-main-art" src={getItemConfig(currentTool.itemId)?.icon} alt=""/><section className="shop-effect"><dl><div><dt>持有效果</dt><dd>地火租金 −{currentTool.discountPercent}%</dd></div><div><dt>使用条件</dt><dd>{getRealmConfig(currentTool.realmId).name}及以上</dd></div><div><dt>购置状态</dt><dd>{currentTool.owned?'已持有':'购入一次，持续生效'}</dd></div></dl></section><dl><div><dt>售价</dt><dd><GameNumber value={currentTool.price}/> 灵石</dd></div></dl><div className="alch-shop-detail-action"><SealButton disabled={busy||pending||!currentTool.affordable} onClick={()=>{setToolDetailOpen(false);setConfirm(currentTool.itemId);}}>{currentTool.owned?'已持有':currentTool.realmRequired?'筑基解锁':'购入炉鼎'}</SealButton><small>{!currentTool.owned&&!currentTool.realmRequired&&!currentTool.affordable?'灵石不足':''}</small></div></>;
    return <section className="alchemy-tool-catalogue" aria-label="丹炉购置"><div className="alch-shop-layout"><div className="alchemy-shop-list">{tools.map(t=><article key={t.itemId} data-selected={t.itemId===currentTool.itemId}><button className="alch-shop-select" aria-label={`查看${getItemConfig(t.itemId)?.name}`} onClick={()=>{setSelectedTool(t.itemId);if(window.matchMedia('(max-width:700px)').matches)setToolDetailOpen(true);}}><img src={getItemConfig(t.itemId)?.icon} alt=""/><span><h4><ItemName itemId={t.itemId}/></h4><p><GameNumber value={t.price}/> 灵石</p><strong>{t.owned?'已持有':'购入一次'}</strong></span></button></article>)}</div><section className="alch-shop-detail" aria-label="丹炉详情">{detail}</section></div><ScrollModal open={toolDetailOpen} title="丹炉详情" className="alch-shop-mobile" closePosition="top-right" onClose={()=>setToolDetailOpen(false)}>{detail}</ScrollModal><ScrollModal open={!!confirm} title="确认购买" onClose={()=>setConfirm(null)}><p>购买 <ItemName itemId={currentTool.itemId}/>，消耗 {currentTool.price} 灵石。</p><SealButton disabled={busy||pending||!tool?.affordable} onClick={()=>void buy()}>确认购买</SealButton></ScrollModal></section>;
  }
  return <section className="sect-workshop-merchant" aria-label={profession==='alchemy'?(toolsOnly?'丹炉购置':'长老直售'):'器鼎购置'}>
    {!toolsOnly&&<h3>{profession==='alchemy'?'长老直售':'器鼎购置'}</h3>}<div className="sect-merchant-grid">
      {pills.map((p)=><article key={p.itemId}><img src={getItemConfig(p.itemId)?.icon} alt=""/><div><h4><ItemName itemId={p.itemId}/></h4><p><GameNumber value={p.price}/> 灵石 · 今日余 {p.remaining}/{p.dailyLimit}</p><SealButton disabled={busy||pending||p.remaining<1||player.resources.spiritStone<unitsToMicros(p.price)} onClick={()=>setConfirm(p.itemId)}>购买一颗</SealButton></div></article>)}
      {tools.map((t)=><article key={t.itemId}><img src={getItemConfig(t.itemId)?.icon} alt=""/><div><h4><ItemName itemId={t.itemId}/> <ItemGrade itemId={t.itemId}/></h4><p>{toolsOnly?`地火租金降低${t.discountPercent}% · ${getRealmConfig(t.realmId).name}可用`:getItemConfig(t.itemId)?.description}</p><p><GameNumber value={t.price}/> 灵石 · 购入一次，持续生效</p><SealButton disabled={busy||pending||!t.affordable} onClick={()=>setConfirm(t.itemId)}>{t.owned?'已持有':t.realmRequired?'筑基解锁':'购入炉鼎'}</SealButton></div></article>)}
    </div><ScrollModal open={!!confirm} title="确认购买" onClose={()=>setConfirm(null)}>{confirm&&<><p>购买 <ItemName itemId={confirm}/>，消耗 {tool?.price??pill?.price} 灵石。</p><SealButton disabled={busy||pending||(!!tool&&!tool.affordable)||(!!pill&&pill.remaining<1)} onClick={()=>void buy()}>确认购买</SealButton></>}</ScrollModal>
  </section>;
}
