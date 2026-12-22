import { DeepRetreat } from './DeepRetreat';
import { PurchaseControl } from '../game/PurchaseControl';
import { ConfirmButton } from '../game/ConfirmButton';
import { ActionStatus } from '../game/ActionStatus';
import { useActionNotice } from '../game/ActionNotice';
import { useState, useEffect, useRef, useSyncExternalStore } from 'react';
import {
  getCurrentSectBounties, getRealmConfig, getSectRetreatPlan, SECT_RETREAT_TIERS, getWorkshopToolOffers,
  getAlchemyPillOffers, getItemConfig,
  unitsToMicros, CULTIVATION_MICROS_PER_POINT, TIME, type PlayerState,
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
        <div><dt>奖励</dt><dd className="sect-delivery-reward"><span>声望 +{r.reputationReward}</span>{r.contributionReward > 0 && <span>宗门贡献 +<GameNumber value={r.contributionReward}/></span>}{r.spiritStoneReward > 0 && <span>灵石 +<GameNumber value={r.spiritStoneReward}/></span>}{r.itemRewards.map((x) => <span key={x.itemId}><ItemName itemId={x.itemId}/> ×{x.quantity}</span>)}</dd></div>
        <div><dt>持有</dt><dd>{r.costs.map((c) => <span key={c.itemId} className={c.held < c.quantity ? 'sect-shortage' : ''}><GameNumber value={c.held}/> / {c.quantity}</span>)}</dd></div></dl>
      <footer><span>{r.done ? '今日已交付' : r.eligible ? '物资已齐' : '物资尚缺'}</span><SealButton disabled={pending || !r.eligible} onClick={() => setSelected(r.id)} aria-label={`交付${r.name}`}>{r.done ? '已完成' : '交付'}</SealButton></footer>
    </article>)}</div>
    {!rows.length && <p className="sect-intro">练气后可领取师门悬赏。</p>}
    <ScrollModal open={!!plan} title="确认悬赏交付" onClose={() => setSelected(null)}>{plan && <>
      <h3>{plan.name}</h3><p>本次交付{plan.costItems.map((c) => <span key={c.itemId}> <ItemName itemId={c.itemId}/> ×{c.quantity}</span>)}。</p>
      <p>交付后以上物品无法取回，锁定物品保留。今日不可再次交付此单。</p>
      <p>获得 声望 +{plan.reputationReward}　{plan.contributionReward > 0 && <>贡献 +{plan.contributionReward} </>}{plan.spiritStoneReward > 0 && <>灵石 +{plan.spiritStoneReward} </>}{plan.itemRewards.map(x => <span key={x.itemId}><ItemName itemId={x.itemId}/> ×{x.quantity}</span>)}</p>
      <ConfirmButton risk="change" resetKey={plan.id} variant="jade" disabled={pending || !plan.eligible} onClick={() => {run({type:'bounty',bountyId:plan.id});setSelected(null);}}>确认交付</ConfirmButton>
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
      else setNotice(result.pending?'闭关结果待确认，正在自动同步。':result.message);
    }catch{setNotice('闭关结果尚未确认，正在自动同步。');}finally{setBusy(false);setCount(null);}})();
  },[count,tier]);
  const [deep, setDeep] = useState(false);
  const canChallenge = tier === 'jindan' || tier === 'yuanying';
  const active=count!==null||busy;
  return <section className="sect-affairs retreat-chamber" aria-label="宗门闭关">
    <div className="retreat-illustration" data-active={active}><img src="/assets/sect-v3/retreat-chamber.webp" alt="静室中收心打坐"/>{active&&<div className="retreat-countdown" role="status" aria-live="polite"><strong>{count===0?'入定':count}</strong><span>{busy?'静候出关回执':'凝神 · 归元'}</span></div>}</div>
    <div className="retreat-selection"><header><h3>{tier?plan.roomName:'宗门闭关'}</h3><p>每日一次 · 子时重置</p></header>
      {tier&&<div className="retreat-plan"><p>相当于{formatRetreatTime(plan.seconds)}修为</p></div>}
      {tier&&<p className="sect-retreat-gain" title="按当前修炼效率折算，仅增修为">预计修为 <strong>+{amount(plan.gainMicro)}</strong></p>}<p className="retreat-yield-note">按当前修炼效率折算，仅增修为。</p>
      <div className="retreat-actions">
        <SealButton disabled={active||pending||!!plan.reason} onClick={()=>{submitted.current=false;setNotice('');setCount(3);}}>{active?'闭关中…':plan.done?'今日已闭关':'确认闭关'}</SealButton>
        {canChallenge && <SealButton variant="gold" disabled={active} onClick={()=>setDeep(true)}>深度闭关</SealButton>}
      </div>
      {deep && canChallenge && <DeepRetreat key={sync.generation+'-'+epoch} player={player} pending={pending} close={()=>setDeep(false)} />}
      {plan.reason&&<p role="status">{retreatReason[plan.reason]??'当前不可闭关'}</p>}
      {pending&&<ActionStatus waiting={busy}>结果尚未确认，正在自动同步…</ActionStatus>}
      <p className="sect-affairs-note">每日次数随转派保留。</p>
    </div>
    <ScrollModal open={reward!==null} title="闭关圆满" onClose={()=>setReward(null)}><div className="retreat-result"><h3>{plan.roomName}</h3><p>修为收益</p><strong>+{amount(reward??'0')}</strong><p>修为已入账</p></div></ScrollModal>
  </section>;
}

export function WorkshopMerchant({profession,toolsOnly=false}: {profession: 'alchemy' | 'forging';toolsOnly?:boolean}) {
  const player=useGameStore((s)=>s.player);
  const tools=getWorkshopToolOffers(player,profession);
  const pills=profession==='alchemy'&&!toolsOnly?getAlchemyPillOffers(player).filter((p)=>p.realmId==='qi'):[];
  return <section className="sect-workshop-merchant" aria-label={profession==='alchemy'?(toolsOnly?'丹炉购置':'长老直售'):'器鼎购置'}>
    {!toolsOnly&&<h3>{profession==='alchemy'?'长老直售':'器鼎购置'}</h3>}<div className="sect-merchant-grid">
      {pills.map((p)=><article key={p.itemId}><img src={getItemConfig(p.itemId)?.icon} alt=""/><div><h4><ItemName itemId={p.itemId}/></h4><p><GameNumber value={p.price}/> 灵石 · 今日余 {p.remaining}/{p.dailyLimit}</p><PurchaseControl source={{type:'pill'}} itemId={p.itemId} price={p.price} remaining={p.remaining}/></div></article>)}
      {tools.map((t)=><article key={t.itemId}><img src={getItemConfig(t.itemId)?.icon} alt=""/><div><h4><ItemName itemId={t.itemId}/> <ItemGrade itemId={t.itemId}/></h4><p>{toolsOnly?`地火租金降低${t.discountPercent}% · ${getRealmConfig(t.realmId).name}可用`:getItemConfig(t.itemId)?.description}</p><p><GameNumber value={t.price}/> 灵石 · 购入一次，持续生效</p><PurchaseControl source={{type:'tool',profession}} itemId={t.itemId} price={t.price} disabled={!t.affordable} label={t.owned?'已持有':t.realmRequired?'筑基解锁':'购入炉鼎'} text={t.owned?'已持有':t.realmRequired?'筑基解锁':'购入炉鼎'}/></div></article>)}
    </div>
  </section>;
}
