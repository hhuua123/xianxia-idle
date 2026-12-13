import { ConfirmDialog } from '../game/ConfirmButton';
import { GameChoice, GameQuantity } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { usePhoneList } from '../phone/PhonePages';
import {NpcDialogue} from '../game/NpcDialogue';
import { useActionNotice } from '../game/ActionNotice';
import {ProgressionSupplyShop} from '../growth/ProgressionSupplyShop';
import {ForgingWorkshop} from '../growth/ForgingWorkshop';
import { AlchemyWorkshop } from '../growth/AlchemyWorkshop';
import { WorkshopMerchant } from './SectAffairs';
import { useState, useSyncExternalStore } from 'react';
import { FORGING, getForging, realmMeets, ALCHEMY, getAlchemyGiftPlan, alchemyQuote, getAlchemy, getItemConfig, type AlchemyIntent, type SectBuilding, type SectConfig, type SectNpc } from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { GameNumber, ScrollModal, SealButton } from '../game';
import { ItemName } from '../game/RealmGrade';
import './sect-npc-dialog.css';

/** 会面只读；仅赠礼确认走现有权威事务，不给交谈发放隐性奖励。 */
export function SectNpcDialog({ npc, sect, building, onClose, onService }: {
  npc: SectNpc; sect: SectConfig; building: SectBuilding;
  onClose: () => void; onService: () => void;
}) {
  const player = useGameStore(s => s.player);
  // Keep the original world trigger across dialogue/shop modal replacements.
  const [opener] = useState(() => document.activeElement instanceof HTMLElement ? document.activeElement : null);
  function endMeeting() {
    onClose();
    requestAnimationFrame(() => { if (opener?.isConnected) opener.focus({preventScroll:true}); });
  }
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [view, setView] = useState<'intro' | 'talk' | 'gift' | 'mentor' | 'shop'>('intro');
  const [line, setLine] = useState(npc.dialogue);
  const [fromMentor, setFromMentor] = useState(false);
  function back() {
    if (view === 'intro') return endMeeting();
    setView(fromMentor ? 'mentor' : 'intro');
    setFromMentor(false);
    setLine(npc.dialogue);
  }
  const [selected, setSelected] = useState<Record<number, number>>({});
  const [notice, setNotice] = useActionNotice('');
  const [giftReview, setGiftReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const profession = npc.id === 'alchemist' ? 'alchemy' : npc.id === 'smith' ? 'forging' : null;
  const figure = sect.keyFigures.find(person => person.name === npc.name);
  const intro = figure?.bio ?? `${npc.name}是${sect.name}的${npc.role}，常驻${building.name}。${building.intro}`;
  const affinity = profession ? getAlchemy(player).affinity[`${sect.id}:${profession}`] ?? 0 : 0;
  const threshold = profession === 'forging' ? FORGING.giftThreshold : ALCHEMY.giftThreshold;
  const training = profession === 'forging' ? getForging(player) : getAlchemy(player);
  const eligible = realmMeets(player, 'foundation');
  const needsGift = eligible && !training.apprenticed && player.realm.realmId !== 'yuanying' && affinity < threshold;
  const path = profession === 'alchemy' ? '丹道' : '器道';
  const guidance = profession==='alchemy' && player.realm.realmId==='qi'
    ? '破境在即？我这里备有练气破境丹，凭灵石便可换取。若想学炼丹，待筑基后再来。'
    : !eligible ? `等道友到达筑基期，再分心来研究${path}吧。`
    : needsGift ? `道不可轻传。挑些闲置的物品赠我，按售价值计，还差 ${threshold - affinity} 点认可便可拜师。`
    : !training.apprenticed ? '道友诚心可鉴。若愿入我门下，便来拜师学艺吧。'
    : training.rank ? (profession === 'alchemy' ? '选好丹方，备齐药材，就去开炉吧。' : '去器房试试身手吧。')
    : profession === 'alchemy' ? '先来参加一品考核。考过之后，来我这里选购丹方。'
    : getForging(player).manualRanks.includes(1) ? '心得已授，确认晋级后便可开炉。' : '先请授一品心得，再确认晋级。';
  const gifts = player.inventory.filter(item => !item.locked && !item.enhanceLevel &&
    (getItemConfig(item.itemId)?.sellPrice ?? 0) > 0 &&
    !Object.values(player.equipmentSlots).some(gear => gear?.instanceId === item.instanceId));
  const giftList = usePhoneList(gifts, 2, '备礼');
  const offers = gifts.filter(item => selected[item.instanceId] > 0).map(item => ({
    instanceId: item.instanceId, quantity: Math.min(selected[item.instanceId], item.quantity, 9999),
  }));
  const totalValue = offers.reduce((sum, item) => sum + (getItemConfig(gifts.find(gift => gift.instanceId === item.instanceId)!.itemId)?.sellPrice ?? 0) * item.quantity, 0);
  const giftPlan=profession?getAlchemyGiftPlan(player,profession,offers):null;
  const totalCount = offers.reduce((sum, item) => sum + item.quantity, 0);
  function changeQuantity(instanceId: number, quantity: number) {
    setSelected(previous => ({...previous, [instanceId]: quantity}));
    setNotice('');
  }
  const disabled = busy || sync.pending > 0;

  async function sendGift() {
    if (!offers.length || !profession || disabled) return;
    const before = useGameStore.getState().player;
    const intent: AlchemyIntent = { type: 'giftBatch', profession, items: offers };
    const command = { type: 'alchemy' as const, intent, actionId: getAlchemy(before).actionId + 1, quote: alchemyQuote(before, intent) };
    const generation = syncClient.getSnapshot().generation;
    setBusy(true); setNotice('');
    try {
      const result = await settledLocalAction(useGameStore.getState().growthAction(command));
      if (result.pending) await syncClient.syncNow();
      if (generation !== syncClient.getSnapshot().generation) return;
      const receipt = useGameStore.getState().player.alchemy?.lastReceipt;
      if (receipt?.actionId === command.actionId && receipt.quote === command.quote && receipt.command === 'giftBatch') {
        if ((getAlchemy(useGameStore.getState().player).affinity[`${sect.id}:${profession}`] ?? 0) >= threshold) {
          setFromMentor(false);
          setView('mentor');
        }
        setNotice(receipt.returnedQuantity ? `${npc.name}只收下所需薄礼，退回 ${receipt.returnedQuantity} 份，已留在纳戒。` : `${npc.name}收下了你的心意。`); setSelected({});
      } else setNotice(result.pending ? '赠礼结果尚未确认，请核对原请求。' : result.message);
    } catch { setNotice('赠礼结果尚未确认，请核对原请求，勿重复赠送。'); }
    finally { setBusy(false); }
  }
  if(view==='intro'||view==='talk')return <NpcDialogue title={`与${npc.name}交流`} name={npc.name} portrait={npc.avatar}
    identity={<>{npc.role}{figure?.realm?` · ${figure.realm}`:''}</>} location={`${sect.name} · ${building.name}`} line={profession && view==='intro' ? guidance : line}
    recognition={profession && needsGift?<>赠礼认可 <GameNumber value={affinity}/> / <GameNumber value={threshold}/></>:undefined}
    onClose={back} backLabel={view==='talk'?'返回选项':undefined} onBiography={()=>{setView('talk');setLine(intro);}}
    choices={view==='talk'?<>
      <GameButton skin="custom" type="button" className="npc-dialogue-choice" onClick={()=>setLine(npc.dialogue)}>请教日常</GameButton>
      <GameButton skin="custom" type="button" className="npc-dialogue-choice" onClick={()=>setLine(sect.motto)}>谈及师门</GameButton>
      <GameButton skin="custom" type="button" className="npc-dialogue-choice" onClick={()=>setLine(building.intro)}>询问此处</GameButton>
    </>:<>
      <GameButton skin="custom" type="button" className="npc-dialogue-choice" onClick={()=>setView('talk')}>交谈</GameButton>
      {profession&&needsGift&&<GameButton skin="custom" type="button" className="npc-dialogue-choice" data-primary="true" onClick={()=>setView('gift')}>送礼</GameButton>}
      {profession==='alchemy'&&<GameButton skin="custom" type="button" className="npc-dialogue-choice" onClick={()=>setView('shop')}>丹方与丹药</GameButton>}
      {profession==='forging'&&<GameButton skin="custom" type="button" className="npc-dialogue-choice" onClick={()=>setView('shop')}>炼器物资</GameButton>}
      {profession&&eligible&&!needsGift&&<GameButton skin="custom" type="button" className="npc-dialogue-choice" data-primary={!training.rank} onClick={()=>setView('mentor')}>拜师与考核</GameButton>}
      <GameButton skin="custom" type="button" className="npc-dialogue-choice" data-primary={!profession || !!training.rank} onClick={onService}>{building.id==='library'?'学习功法':building.id==='market'?'购买物资':`前往${building.name}`}</GameButton>
    </>}/>;
  return <ScrollModal open title={`与${npc.name}交流`} className={`sect-conversation ${view==='gift'?'sect-conversation-gift-view':''} ${view==='shop'?'sect-conversation-shop':''} ${view==='shop'&&profession==='forging'?'sect-conversation-forging-shop':''}`} closePosition="top-right" closeLabel={fromMentor?'返回拜师与考核':'返回会面'} onClose={back}
    footer={view==='mentor' && <footer className="sect-conversation-actions">
      {profession === 'alchemy' && <SealButton variant="ink" onClick={() => {setFromMentor(true);setView('shop');}}>丹方与丹药</SealButton>}
      {profession === 'forging' && <SealButton variant="ink" onClick={() => {setFromMentor(true);setView('shop');}}>炼器物资</SealButton>}
      <SealButton onClick={onService}>{building.id === 'library' ? '学习功法' : building.id === 'market' ? '购买物资' : `前往${building.name}`}</SealButton>
    </footer>}>
    <header className="sect-conversation-person">
      <div className="sect-conversation-portrait"><img src={npc.avatar} alt={npc.name} /></div>
      <div><span className="sect-conversation-location">{sect.name} · {building.name}</span><h3>{npc.name}</h3><p>{npc.role}{figure?.realm ? ` · ${figure.realm}` : ''}</p>
        {profession && view==='gift' && <small>赠礼认可 <GameNumber value={affinity} /> / <GameNumber value={threshold}/></small>}
      </div>
    </header>
    <section className="sect-conversation-body">
      {view!=='shop'&&view!=='gift'&&<blockquote aria-live="polite">「{guidance}」</blockquote>}
      {view === 'shop' && profession === 'alchemy' && <AlchemyWorkshop shopOnly />}
      {view === 'shop' && profession === 'forging' && <><ProgressionSupplyShop vendor="forging"/><WorkshopMerchant profession="forging"/></>}
      {view === 'mentor' && profession === 'forging' && <ForgingWorkshop mentorOnly/>}
      {view === 'mentor' && profession === 'alchemy' && <AlchemyWorkshop mentorOnly />}
      {view === 'gift' && <div className="sect-conversation-gifts">
        <div className="sect-gift-heading"><h4>备一份薄礼</h4><span>还差 {Math.max(0, threshold - affinity - (giftPlan?.value ?? 0))} 点 · 满额退回余礼</span></div>
        <div className="sect-conversation-gift-list">{giftList.visible.map(item => {
          const count = Math.min(selected[item.instanceId] ?? 0, item.quantity, 9999);
          const name = getItemConfig(item.itemId)?.name ?? item.itemId;
          const value = getItemConfig(item.itemId)?.sellPrice ?? 0;
          const fillCount = value > 0 ? Math.min(item.quantity, 9999, Math.ceil(Math.max(0, threshold - affinity - totalValue + value * count) / value)) : 0;
          return <div key={item.instanceId} className="sect-gift-row" data-selected={count > 0}>
            <label><GameChoice type="checkbox" checked={count > 0} disabled={disabled} onChange={() => changeQuantity(item.instanceId, count ? 0 : 1)}/><ItemName itemId={item.itemId}/><small>×{item.quantity}</small></label>
            {count > 0 && <div className="sect-conversation-quantity">
              <GameQuantity label={`${name}赠礼数量`} value={count} max={Math.min(9999,item.quantity)} disabled={disabled} change={amount=>changeQuantity(item.instanceId,amount)}/>
              <GameButton skin="secondary" fit className="sect-conversation-fill" disabled={disabled || fillCount < 1 || count === fillCount} onClick={() => changeQuantity(item.instanceId, fillCount)}>送满</GameButton>
            </div>}
          </div>;
        })}</div>
        {giftList.controls}
        {!gifts.length && <p>纳戒暂无可赠之物。</p>}
        <div className="sect-conversation-offer">
          <p>已选 {offers.length} 种 · {totalCount} 份 <span>认可 +<GameNumber value={giftPlan?.value??0}/></span></p>
          {!!giftPlan?.returnedQuantity&&<p>将退回 {giftPlan.returnedQuantity} 份，保留在纳戒</p>}
          <SealButton disabled={disabled || offers.length === 0} onClick={() => setGiftReview(true)}>{busy ? '赠送中…' : `确认赠与${npc.name}`}</SealButton>
        </div>
      </div>}

      {giftReview && giftPlan && <ConfirmDialog title={'赠礼 · ' + npc.name} label="确认送出" risk="change"
        resetKey={JSON.stringify(giftPlan)} disabled={disabled || !giftPlan.accepted.length}
        onCancel={() => setGiftReview(false)} onConfirm={() => { setGiftReview(false); void sendGift(); }}>
        <p><strong>送出后无法取回，不获得灵石。</strong>认可 +{giftPlan.value}，余礼 {giftPlan.returnedQuantity} 份保留在纳戒。</p>
        <ul>{giftPlan.accepted.map(({instanceId,quantity}) => (
          <li key={instanceId}><ItemName itemId={gifts.find(g => g.instanceId === instanceId)!.itemId} /> #{instanceId} ×{quantity}</li>
        ))}</ul>
      </ConfirmDialog>}
      {view==='gift' && sync.pending > 0 && <ActionStatus waiting={busy}><p>尚有事务等待确认，请先核对，再赠新礼。</p><SealButton disabled={busy} onClick={async () => { setBusy(true); try { await syncClient.syncNow(); setNotice('核对完成，请查看当前认可与纳戒。'); } catch { setNotice('尚未确认，原请求已保留，可稍后再次核对。'); } finally { setBusy(false); } }}>核对原请求</SealButton></ActionStatus>}
    </section>
  </ScrollModal>;
}
