import { GameButton } from '../game/GameButton';
import { useActionNotice } from '../game/ActionNotice';
import {useCallback,useEffect,useRef,useState,useSyncExternalStore,type CSSProperties} from 'react';
import {dailySweepOffer,dailyResetOffer,isArtifactRealm,ADVANCED_DROPS, ADVANCED_ENHANCE_MATERIALS, hasAdvancedDrops,SHA_FIRST_CLEAR_BONUS,type AdvancedEnhanceMaterial,SECRET_REALM_DAILY as rules,dailyRealmState,dailyRealmEntry,dailyRealmsUnlocked,dailyRealmReward,getItemConfig,resourceUnits,type PlayerState,type DailyRealmId,type DailyRealmCommand,type DailyRealmReceipt} from '@xianxia/shared';
import {useGameStore} from '../../stores/gameStore';
import {syncClient} from '../../services/syncClient';
import {claimReceipt,isBackgroundReceipt,useAutoBattle,useBattleScene} from '../../services/receiptClaims';
import {confirmProgressionAction} from '../../services/confirmedProgression';
import {BattleReportModal,ScrollModal} from '../game';
import {ItemName} from '../game/RealmGrade';
import './secret-realms.css';
type Intent = Omit<Extract<DailyRealmCommand,{type:'sweep'}>,'day'|'serial'>|Omit<Extract<DailyRealmCommand,{type:'reset'}>,'day'|'serial'>|Omit<Extract<DailyRealmCommand,{type:'challenge'}>,'day'|'serial'>|Omit<Extract<DailyRealmCommand,{type:'towerStart'}>,'day'|'serial'>|{type:'reveal'|'flag'|'chord';cell:number};
type RunResult={error?:string;receipt?:DailyRealmReceipt|null;background?:boolean};
function dailyOutcome(receipt: DailyRealmReceipt) {
  return receipt.won ? `第${receipt.floor}层已破，奖励已收入纳戒。` : '挑战未成，可以重试本层。';
}

export function SecretRealms({onBack,initialId}:{onBack:()=>void;initialId?:DailyRealmId}) {
  const player=useGameStore(s=>s.player),epoch=useGameStore(s=>s.inventorySaveEpoch);
  const sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const run=async(command:DailyRealmCommand):Promise<RunResult>=>{
    const identity={epoch,generation:sync.generation};
    const result=await confirmProgressionAction(()=>useGameStore.getState().dailyRealmAction(command), response=>{
      if (isBackgroundReceipt(response)) return;
      const item=response.actionResults.at(-1);
      if((command.type==='challenge'||command.type==='sweep') && item && typeof item==='object' && 'realmId' in item &&
        item.realmId===command.realmId && 'floor' in item && item.floor===command.floor) claimReceipt(item);
    });
    if(identity.epoch!==useGameStore.getState().inventorySaveEpoch||identity.generation!==syncClient.getSnapshot().generation)return {error:'存档已切换，请重新进入秘境'};
    if(!result.confirmed)return {error:result.feedback.message};
    if(result.response && isBackgroundReceipt(result.response)) return {background:true};
    const after=dailyRealmState(useGameStore.getState().player);
    const receipt=result.response?result.response.actionResults.at(-1):after.receipt;
    if(command.type==='challenge'||command.type==='sweep'){
      if(!receipt||typeof receipt!=='object'||!('realmId' in receipt)||receipt.realmId!==command.realmId||!('floor' in receipt)||receipt.floor!==command.floor)return {error:'回执与本次挑战不符，请核对最新进度'};
      return {receipt:receipt as DailyRealmReceipt};
    }
    return {receipt:after.receipt?.realmId==='tower'?after.receipt:null};
  };
  return <SecretRealmsView initialId={initialId} key={`${epoch}:${sync.generation}`} player={player} run={run} blocked={syncClient.hasBlockingWrite()} onBack={onBack}/>;
}
export function SecretRealmsView({player,run,onBack,blocked=false,initialId=null}:{player:PlayerState;run:(c:DailyRealmCommand)=>Promise<RunResult>;onBack:()=>void;blocked?:boolean;initialId?:DailyRealmId|null}) {
  const [selected,setSelected]=useState<DailyRealmId|null>(initialId),[busy,setBusy]=useState(false),[auto,setAuto]=useState(false),[,setNotice]=useActionNotice(''),[mark,setMark]=useState(false),[report,setReport]=useState<DailyRealmReceipt|null>(null);
  const [inspected,setInspected]=useState<number|null>(null),[help,setHelp]=useState(false);
  const [playbackDone,setPlaybackDone]=useState(false);
  useBattleScene(selected ?? 'realms');
  useAutoBattle(auto);
  const finishPlayback=useCallback(()=>setPlaybackDone(true),[]);
  const flight=useRef(false),mounted=useRef(true),s=dailyRealmState(player),unlocked=dailyRealmsUnlocked(player);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  // 只在换日或换秘境时清理，初次挂载时不要覆盖已经发起的自动挑战。
  const previousRealm = useRef({ day: s.day, selected });
  useEffect(() => {
    if (previousRealm.current.day === s.day && previousRealm.current.selected === selected) return;
    previousRealm.current = { day: s.day, selected };
    setAuto(false);
    setReport(null);
    setNotice('');
  }, [s.day, selected, setNotice]);
  useEffect(()=>setInspected(null),[s.day,selected,s.cleared[selected??'ice']]);
  const cleared=selected?s.cleared[selected]??0:0,max=selected==='tower'?4:6,floor=Math.min(cleared+1,max),cfg=rules.realms.find(r=>r.id===selected);
  const [choice,setChoice]=useState<AdvancedEnhanceMaterial>(ADVANCED_ENHANCE_MATERIALS[0]);
  const reset=dailyResetOffer(player,selected), sweep=dailySweepOffer(player,selected);
  const artifact=isArtifactRealm(selected);
  const round=artifact?(s.resets?.[selected]??0)+1:1;
  const [swept,setSwept]=useState<DailyRealmReceipt|null>(null);
  useEffect(()=>setSwept(null),[s.day,selected]);
  const [resetSerial,setResetSerial]=useState<number|null>(null);
  useEffect(()=>setResetSerial(null),[selected,s.day,s.serial]);
  const advanced=hasAdvancedDrops(player,selected);
  const nextEntry=dailyRealmEntry(player,selected,floor);
  const shortage=cleared<max && nextEntry?.shortage;
  async function act(intent:Intent){
    if(flight.current||blocked||!unlocked)return;
    flight.current=true;setBusy(true);setNotice('');
    try{
      const command=intent.type==='challenge' && advanced && ADVANCED_DROPS[intent.floor] ? {...intent,choice} : intent;
      const r=await run({...command,day:s.day,serial:s.serial+1});if(!mounted.current||r.background)return;
      if(r.error){setNotice(r.error);setAuto(false);return;}
      if(intent.type==='reset'){setInspected(null);setNotice('重置成功，可扫荡今日已通关层数。');return;}
      if (!r.receipt) return;
      if(intent.type==='sweep'){setInspected(null);setSwept(r.receipt);return;}
      if (intent.type === 'challenge' && r.receipt.report) {
        setPlaybackDone(false);
        setReport(r.receipt);
      } else {
        setNotice(dailyOutcome(r.receipt));
        if (!r.receipt.won) setAuto(false);
      }
    }catch{if(mounted.current){setNotice('暂未取得结算结果，请稍后重试。');setAuto(false);}}
    finally{flight.current=false;if(mounted.current)setBusy(false);}
  }
  useEffect(()=>{
    if(!auto||report||busy||blocked||!selected||selected==='tower'||cleared>=6)return;
    if (shortage) { setAuto(false); return; }
    const timer=window.setTimeout(()=>void act({type:'challenge',realmId:selected,floor:cleared+1}),900);
    return()=>window.clearTimeout(timer);
  },[auto,report,busy,blocked,selected,cleared,s.serial,s.day,shortage,advanced,choice]);
  useEffect(()=>{
    if (!auto || !report || !playbackDone) return;
    if (!report.won || report.floor >= 6) { setAuto(false); return; }
    const timer=window.setTimeout(()=>setReport(null),1200);
    return()=>window.clearTimeout(timer);
  },[auto,report,playbackDone]);
  // 云端进度可能先于战报更新至满层，保留自动模式直到本次请求和回放均已结束。
  useEffect(() => {
    if (!busy && !report && cleared >= max) setAuto(false);
  }, [busy, cleared, max, report]);
  const board=s.board,disabled=busy||blocked||!unlocked;
  const back=()=>{if(selected){setAuto(false);setSelected(null);}else onBack();};
  const shown=inspected??floor;
  const entry=dailyRealmEntry(player,selected,shown);
  const coordinates=[[12,82],[27,66],[42,51],[57,38],[73,25],[89,12]];
  const cn=['一','二','三','四','五','六'];
  const names:Record<string,string>={ice:'冰魄藏真',fire:'赤焰炼心',dragon:'金雷问道',shadow:'幽林觅魂',sha:'浮林凝珠',fu:'浮世寻晶'};
  const rewardView=(id:DailyRealmId,n:number,detail=false)=>{
    const last=s.receipt;
    const r=detail&&last?.won&&!last.sweepFrom&&last.realmId===id&&last.floor===n?last.reward:dailyRealmReward(id,n,player,choice);
    const rewards=detail&&(n>cleared||r===last?.reward)?r.items:r.items.slice(0,1);
    return <>{rewards.map(i=><span key={i.itemId}><img src={getItemConfig(i.itemId)?.icon} alt=""/><ItemName itemId={i.itemId}/> ×{i.quantity}</span>)}{r.spiritStones>0&&<span><img src="/assets/icons/item_spirit_stone.png" alt=""/>灵石 ×{r.spiritStones}</span>}</>;};
  const destinations=rules.realms.map(r=>({id:r.id as DailyRealmId,name:r.name,rewards:r.id==='sha'?'煞海珠':r.id==='fu'?'浮世石':`${getItemConfig(r.material3)?.name} · ${getItemConfig(r.material6)?.name}`})).concat({id:'tower',name:'四层妖塔',rewards:'灵兽洗髓丹'});
  return <main className="secret-screen" data-view={selected==='tower'?'tower':selected?'realm':'map'} aria-label="七境洞天">
    <header className="secret-header"><GameButton skin="custom" className="secret-back secret-plaque" aria-label={selected?'返回秘境地图':'返回山河舆图'} onClick={back}><span aria-hidden="true">‹</span><span>{selected?'返回秘境地图':'返回山河舆图'}</span></GameButton><h1>{selected==='tower'?'四层妖塔':cfg?.name??'七境洞天'}</h1>{cfg&&<span className="secret-subtitle secret-plaque">{names[selected!]}</span>}<span className="secret-daily secret-plaque">{artifact?`今日第 ${round} 轮`:selected?'每日通关一次':'筑基后期开启'}</span><GameButton skin="custom" className="secret-help-button" onClick={()=>setHelp(true)}>玩法</GameButton></header>
    {!selected?<section className="secret-world" aria-label="七境地图"><div className="secret-world-art"/>
      <div className="secret-world-grid">{destinations.map((r,i)=><GameButton skin="custom" className="secret-destination" data-realm={r.id} key={r.id} onClick={()=>setSelected(r.id)} style={{'--place':i,'--sprite-x':`${[0,33.33,66.66,100,15,50,85][i]}%`,'--sprite-y':i<4?'0%':'100%'} as CSSProperties}><span className="secret-mobile-art"/><h2 className="secret-plaque">{r.name}</h2><span className="secret-map-progress">今日进度：{s.cleared[r.id]??0}/{r.id==='tower'?4:6}</span><span className="secret-map-loot secret-plaque">{r.rewards}</span></GameButton>)}</div>
    </section>:selected==='tower'?<section className="secret-tower-layout">
      <aside className="secret-pagoda"><img className="secret-pagoda-art" src="/assets/secret-realms/v2/tower-art.webp" alt="四重封妖塔"/><ol aria-label="妖塔层数进度">{[4,3,2,1].map(n=><li key={n} data-active={n===floor} data-cleared={n<=cleared}><b>第{n}层</b><span><img src={getItemConfig('pet_marrow')?.icon} alt=""/>×{rules.towerRewards[n-1]}{n<=cleared?' ✓':''}</span></li>)}</ol></aside>
      <div className="secret-mine-wrap"><div className="secret-mine-board" role="group" aria-label={`第${board?.floor??floor}层七乘七扫雷阵盘`}>{(board?.cells??Array(49).fill(-2) as number[]).map((v,i)=>{
        const seen=!!board?.sighted?.includes(i),flag=board?.flags.includes(i)??false,done=!board||board.status==='lost'||board.status==='won';
        return <GameButton skin="custom" key={i} className="secret-mine-cell" data-value={v} data-flag={flag} data-sighted={seen} disabled={disabled||done||seen} aria-label={`第${Math.floor(i/7)+1}行第${i%7+1}列，${seen?'灵目封印':flag?'已标记':v===-2?'未探查':v===-1?'煞气':`相邻${v}处煞气`}`} onContextMenu={e=>{e.preventDefault();if(!done&&!seen)void act({type:'flag',cell:i});}} onClick={()=>void act({type:v>=0?'chord':mark?'flag':'reveal',cell:i})}>{flag?(seen?'瞳':'封'):v===-1?'煞':v===-2?'✧':v===0?'':v}</GameButton>;
      })}</div></div>
      <aside className="secret-control secret-tower-control"><h2>第{cn[(board?.floor??floor)-1]}层 · 入塔试心</h2><div className="secret-tower-counters"><p>剩余煞气 <strong>{rules.towerMines[(board?.floor??floor)-1]-(board?.flags.length??0)}</strong></p><p className="secret-current-reward">奖励 {rewardView('tower',board?.floor??floor)}</p></div>
        <div className="secret-mine-modes"><GameButton skin="custom" aria-label="探查阵位" aria-pressed={!mark} onClick={()=>setMark(false)}>▦ 探查阵位</GameButton><GameButton skin="custom" aria-label="封印标记" aria-pressed={mark} onClick={()=>setMark(true)}>⚑ 封印标记</GameButton></div>
        {cleared<4&&(!board||board.status==='lost'||board.status==='won')?<GameButton skin="custom" className="secret-primary secret-plaque" disabled={disabled} onClick={()=>void act({type:'towerStart',floor})}>{board?.status==='lost'?'重试本层':`布阵 · 第${floor}层`}</GameButton>:<p className="secret-board-state" role="status">{cleared===4?'四层已破 · 今日功成':board?.status==='lost'?'触及煞气 · 可重新布阵':'探查安全阵位，封印煞气'}</p>}
        <div className="secret-rules"><h3>玩法规则</h3><p>◇ {board?.sighted?'瞳印锁定煞气，首探展开周围安全格。':'首探及周围安全，可能多亮几格。'}</p><p>◇ 数字代表邻近煞气数量。</p><p>◇ 标记齐全后，点数字连开。</p></div>
      </aside>
    </section>:<section className="secret-realm-layout" data-artifact={artifact}>
      <div className="secret-route" data-resource={selected==='sha'||selected==='fu'} aria-label="六层登临路线" style={{backgroundImage:`url(/assets/secret-realms/v2/${selected}-route.webp)`}}>
        {coordinates.map(([x,y],i)=><GameButton skin="custom" key={i} className="secret-stage-node" style={{left:`${x}%`,top:`${y}%`}} data-current={i===cleared} data-selected={i+1===shown} data-cleared={i<cleared} data-material={dailyRealmReward(selected,i+1).items.length>0} aria-label={`查看第${i+1}层奖励`} aria-pressed={i+1===shown} onClick={()=>setInspected(i+1)}><b>第{cn[i]}层{i<cleared?' ✓':''}</b><span className="secret-node-loot secret-plaque">{rewardView(selected,i+1)}</span>{(selected==='sha'||selected==='fu')&&<small>{selected==='sha'?'灵木':'玄铁'} {(selected==='sha'?rules.woodCosts:rules.ironCosts)[i]}</small>}</GameButton>)}
        {advanced && cleared<6 && <div className="secret-material" role="group" aria-label="元婴额外奖励">
          <span>三层另得 {ADVANCED_DROPS[3]} 份 · 六层另得 {ADVANCED_DROPS[6]} 份</span>
          {ADVANCED_ENHANCE_MATERIALS.map(id=><GameButton key={id} skin="custom" aria-pressed={choice===id}
            disabled={busy||auto||!!report} onClick={()=>setChoice(id)}><img src={getItemConfig(id)?.icon} alt=""/>{getItemConfig(id)?.name}</GameButton>)}
        </div>}
        {selected==='sha' && !player.shaFirstClearClaimed && <span className="secret-gift">初破一层 · 另赠煞海珠 ×{SHA_FIRST_CLEAR_BONUS}</span>}
      </div>
      <aside className="secret-control secret-realm-control" data-resource={!!entry}><div className="secret-layer-heading"><h2>第{cn[shown-1]}层</h2><span className="secret-plaque">{shown<=3?'筑基后期':'金丹前期'}</span></div>
        <section className="secret-current-drop"><h3>当层奖励</h3><div className="secret-current-reward">{rewardView(selected,shown,true)}</div></section>
        {entry && <div className="secret-entry-cost" data-short={entry.shortage}>
          <p>胜利消耗{entry.name} <b>{entry.amount}</b></p>
          <small>持有 {Math.floor(resourceUnits(entry.available))} · 失败不扣除</small>
        </div>}
        <div className="secret-rules"><h3>挑战规则</h3><p>◇ 胜利后进入下一层。</p><p>◇ 失败可重试。</p><p>◇ {artifact?'重置后可扫荡今日已破层数。':'当日奖励不重复。'}</p></div>
        <div className="secret-progress"><p>{artifact?`第${cn[round-1]}轮 · 已破`:'今日已破'} <strong>{cleared}/6</strong></p><div aria-label="每日层数进度">{cn.map((n,i)=><span key={n} data-done={i<cleared}>{i<cleared?'✓':'○'}</span>)}</div></div>
        <div className="secret-actions"><GameButton skin="custom" className="secret-primary secret-plaque" disabled={disabled||shortage||cleared===6||auto||shown!==floor} onClick={()=>void act({type:'challenge',realmId:selected,floor})}>{busy?'正在结算…':cleared===6?(reset?'本轮已通关':'今日已通关'):shown<floor?'本层已通关':shown>floor?'需先通过前层':shortage?nextEntry!.name+'不足':`挑战第${floor}层`}</GameButton><GameButton skin="custom" className="secret-plaque" disabled={(!auto&&(disabled||shortage))||cleared===6} aria-pressed={auto} onClick={()=>{setInspected(null);setAuto(v=>!v);}}>{auto?'停止自动挑战':'自动挑战'}</GameButton></div>
        {artifact&&<div className="secret-repeat">
          <GameButton skin="custom" className="secret-plaque secret-reset" disabled={!reset||!cleared||disabled||auto||!!report}
            onClick={()=>setResetSerial(s.serial)}>
            {reset?<><span>重置秘境</span><small>{reset.label} · 余{rules.resetCosts.length-reset.resetNo+1}次</small></>:'今日重置已用尽'}
          </GameButton>
          <GameButton skin="custom" className="secret-plaque secret-sweep" disabled={!sweep||disabled||auto||!!report}
            onClick={()=>sweep&&void act(sweep)}>
            <span>一键扫荡</span>
            <small>{sweep?sweep.from===sweep.floor?`第${sweep.floor}层`:`第${sweep.from}～${sweep.floor}层`:round===1?'重置后可用':'本轮暂无可扫层数'}</small>
          </GameButton>
        </div>}
        <GameButton skin="custom" className="secret-report" disabled={!s.receipt?.report||s.receipt.realmId!==selected} onClick={()=>{setAuto(false);setPlaybackDone(false);setReport(s.receipt);}}>查看最近战报</GameButton>
      </aside>
    </section>}
    <footer className="secret-footer"><span role="status">{!unlocked?'筑基后期开启秘境':(selected==='tower'&&board?.status==='lost'?'触及煞气，阵局已显。可重试本层。':selected==='tower'?`今日已破 ${cleared} / 4 层 · 失败可重新布阵`:selected?`${isArtifactRealm(selected)?'本轮':'今日'}已破 ${cleared} / 6 层 · 前三层筑基后期，后三层金丹前期`:'法宝秘境每日各可重置两次 · 失败可重试')}</span></footer>
    {swept&&<ScrollModal open title="扫荡完成" onClose={()=>setSwept(null)} focusTitle>
      <div className="secret-reset-confirm">
        <h3>{cfg?.name} · 第{swept.sweepFrom}{swept.floor!==swept.sweepFrom?'～'+swept.floor:''}层</h3>
        <ul className="secret-sweep-loot">
          {swept.reward.spiritStones>0&&<li><img src="/assets/icons/item_spirit_stone.png" alt=""/>灵石 <strong>×{swept.reward.spiritStones}</strong></li>}
          {swept.reward.items.map(i=><li key={i.itemId}><img src={getItemConfig(i.itemId)?.icon} alt=""/><ItemName itemId={i.itemId}/><strong>×{i.quantity}</strong></li>)}
        </ul>
        <GameButton skin="primary" onClick={()=>setSwept(null)}>收下</GameButton>
      </div>
    </ScrollModal>}
    {reset&&<ScrollModal open={resetSerial===s.serial} title="重置秘境" onClose={()=>setResetSerial(null)}>
      <div className="secret-reset-confirm">
        <h3>{cfg?.name} · 今日第{reset.resetNo}次重置</h3>
        <p>花费 <strong>{reset.label}</strong>，从第一层重新挑战。已得奖励保留，可直接扫荡至第{Math.max(cleared,s.best?.[reset.realmId]??0)}层。</p>
        <p>本轮已破 {cleared} 层 · 重置后今日还可重置 {rules.resetCosts.length-reset.resetNo} 次</p>
        {!reset.affordable&&<p role="status">{reset.stones?'灵石':'仙缘'}不足</p>}
        <div><GameButton skin="secondary" onClick={()=>setResetSerial(null)}>取消</GameButton>
          <GameButton skin="primary" disabled={disabled||!reset.affordable||!cleared||auto||!!report}
            onClick={()=>{setResetSerial(null);void act({type:'reset',realmId:reset.realmId,resetNo:reset.resetNo});}}>确认重置</GameButton></div>
      </div>
    </ScrollModal>}
    <ScrollModal open={help} title="秘境玩法" onClose={()=>setHelp(false)}><p>法宝秘境每日各可重置两次，首次消耗 {rules.resetCosts[0].amount} 灵石，第二次消耗 {rules.resetCosts[1].amount} 仙缘。通过第一层后即可重置。第二、三轮可一键扫荡到今日已通关的最高层，跳过本轮已领奖的楼层。其余秘境每天通关一次。失败可重试。自动挑战切到后台仍按回放倍速继续，离开秘境、失败或材料不足时停止。</p><p>四层妖塔中，探明全部安全阵位即可过关。首探及周围安全，空白自动展开。新阵首探时可能多亮几格，按数字就能推完。刷新保留阵局，次日重置。</p><p>数字表示周围八格的煞气数。例如「2」周围只有两格未探，这两格就都要封印。用标记模式或鼠标右键封印，再次标记可取消。周围封印数与数字一致时，点数字可连开其余邻格。标错仍可能触雷。</p></ScrollModal>
    <BattleReportModal continueInBackground={auto} report={report?.report??null} reward={report?.reward} onPlaybackComplete={finishPlayback} onClose={()=>{setAuto(false);setReport(null);}} closeLabel={auto?'停止自动挑战并关闭':'关闭'} scene={{id:`daily.${selected}`,kind:'trial',subtitle:`第${report?.floor??floor}层`}} settlementNote={report ? dailyOutcome(report) + (auto && report.won && report.floor < 6 ? ' 将继续下一层，关闭可停止。' : '') : undefined} title="秘境守关战报"/>
  </main>;
}
