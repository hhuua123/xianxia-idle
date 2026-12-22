import { SUMERU, getItemConfig } from '@xianxia/shared';
import { ConfirmButton } from '../game/ConfirmButton';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { PhoneScrollArea, usePhone } from '../phone/PhonePages';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { eligibleSumeruPets, getMapDayKey, getRealmConfig, petForm, simulateSumeru, sumeruBoss, sumeruReceiptBoss, sumeruCursor, sumeruFormation, sumeruSessionBoss, sumeruState, sumeruTicket, visibleSumeruBosses, type PlayerState, type SumeruBossId, type SumeruCommand, type SumeruSession } from '@xianxia/shared';
import './sumeru.css';
import './sumeru-viewport.css';
import './sumeru-feedback.css';
const art = (name:string) => `/assets/sumeru/${name}.webp`;
const number = (n:number) => Math.round(n).toLocaleString('zh-CN');
export interface SumeruProps {player:PlayerState;now:()=>number;run:(command:SumeruCommand)=>Promise<string|null>;onClose:()=>void;journalKey?:string;initialResult?:boolean}
/** Presentation takes an explicit player/clock/action port; previews never touch a real save. */
export function SumeruSanctuary({player,now,run,onClose,journalKey,initialResult=false}:SumeruProps) {
  const state=sumeruState(player),session=state.session;
  const available=visibleSumeruBosses(player.realm.realmId);
  const [selected,setSelected]=useState<SumeruBossId>((available[0]?.id??'jiao') as SumeruBossId);
  const phone=usePhone();
  const [prepare,setPrepare]=useState<'target'|'formation'>('target');
  const [slots,setSlots]=useState<(number|null)[]>(()=>Array.from({length:9},(_,i)=>eligibleSumeruPets(player).sort((a,b)=>['wolf','turtle','tiger','snake','ape','peng'].indexOf(a.speciesId)-['wolf','turtle','tiger','snake','ape','peng'].indexOf(b.speciesId))[i]?.petId??null));
  const [picker,setPicker]=useState<number|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [showResult,setShowResult]=useState(initialResult),[confirmLeave,setConfirmLeave]=useState(false);
  const [revision,tick]=useState(0),dialog=useRef<HTMLDialogElement>(null),hits=useRef<number[]>([]),loadedRun=useRef<string>('');
  const [rewardsOpen,setRewardsOpen]=useState(false);
  const [strikeFeedback,setStrikeFeedback]=useState<{runId:number;at:number;judge:'perfect'|'good'|'miss';damage:number;combo:number}|null>(null);
  const [storageWarning,setStorageWarning]=useState(false);
  const observedRun=useRef<number|null>(session?.runId??null);
  useEffect(()=>{if(session){observedRun.current=session.runId;}else if(observedRun.current!==null&&state.receipt?.runId===observedRun.current){setShowResult(true);observedRun.current=null;}},[session,state.receipt]);
  const key=session?`${journalKey??'preview'}:${session.runId}:${session.startedAtMs}`:'';
  if(key!==loadedRun.current){
    loadedRun.current=key;hits.current=[];
    if(journalKey&&key)try { const raw=JSON.parse(sessionStorage.getItem(key)??'[]') as unknown;
      if(Array.isArray(raw)&&raw.length<=188&&raw.every((n,i)=>Number.isInteger(n)&&n>=20&&n<=45000&&n%20===0&&(i===0||n-raw[i-1]>=240)))hits.current=raw;
    }catch{/* A missing local input journal never restores the spent daily attempt. */}
  }
  useEffect(()=>{dialog.current?.showModal();return()=>dialog.current?.close();},[]);
  useEffect(()=>{if(!session)return;const id=window.setInterval(()=>tick(n=>n+1),40);return()=>clearInterval(id);},[session]);
  const boss=session?sumeruSessionBoss(session):sumeruBoss(selected)!;
  const countdown=session?Math.max(0,Math.ceil((session.startedAtMs-now())/1000)):0;
  const elapsed=session?Math.min(boss.durationMs,Math.max(0,Math.floor((now()-session.startedAtMs)/SUMERU.stepMs)*SUMERU.stepMs)):0;
  const battle=useMemo(()=>session?simulateSumeru(session,hits.current,elapsed):null,[session,elapsed,revision]);
  const formation=useMemo(()=>sumeruFormation(player,slots.filter((id):id is number=>id!==null)),[player,slots]);
  const receipt=showResult?state.receipt:null;
  const used=(state.used[selected]??-1)>=getMapDayKey(Math.floor(now()/1000));
  const act=async(command:SumeruCommand)=>{
    if(busy)return;setBusy(true);setNotice('');
    try {const error=await run(command);if(error){setNotice(error);setConfirmLeave(false);return;}
      if(command.type==='finish'){setShowResult(true);setConfirmLeave(false);if(journalKey)sessionStorage.removeItem(key);}
    }catch{setNotice('暂未收到结算回执，请重试。已开始的挑战会保留。');}finally{setBusy(false);}
  };
  const finish=()=>session&&act({type:'finish',runId:session.runId,hits:[...hits.current],elapsedMs:elapsed});
  const strike=()=>{
    if(!session||!battle||battle.result!=='running'||countdown>0||busy)return;
    const at=Math.min(boss.durationMs,Math.max(0,Math.floor((now()-session.startedAtMs)/20)*20));
    if(at<SUMERU.stepMs||at>=boss.durationMs||at-(hits.current.at(-1)??-1000)<SUMERU.strikeCooldownMs)return;
    const before=simulateSumeru(session,hits.current,at-SUMERU.stepMs);
    const after=simulateSumeru(session,[...hits.current,at],at);
    if(after.lastHitMs!==at||!after.lastJudge)return;
    hits.current.push(at);
    setStrikeFeedback({runId:session.runId,at,judge:after.lastJudge,damage:after.playerDamage-before.playerDamage,combo:after.combo});
    if(journalKey)try{sessionStorage.setItem(key,JSON.stringify(hits.current));}catch{setStorageWarning(true);}
    tick(n=>n+1);
  };
  const feedback=session&&strikeFeedback?.runId===session.runId&&elapsed-strikeFeedback.at<1200?strikeFeedback:null;
  const verdict=feedback?.judge==='perfect'?'会心一击':feedback?.judge==='good'?'稳击命中':'失手反噬';
  const close=()=>receipt?setShowResult(false):session?setConfirmLeave(true):onClose();
  const ticket=sumeruTicket(receipt?.rewardId??boss.rewardId)!;
  return <dialog ref={dialog} className={`sumeru-dialog ${session?'is-battle':''} ${receipt?'is-result':''}`} aria-labelledby="sumeru-title" onCancel={e=>{e.preventDefault();close();}}>
    <div className="sumeru-paper" tabIndex={-1} autoFocus>
      <header className="sumeru-header">
        <h1 id="sumeru-title">须弥渡 · {'镇压异兽'}</h1>
        <div className="sumeru-header-end"><span>{getRealmConfig(player.realm.realmId).name}</span><GameButton skin="custom" className="sumeru-reward-help" onClick={()=>setRewardsOpen(true)}>奖励说明</GameButton><GameButton skin="custom" aria-label={receipt?'返回须弥渡':'返回玉真子对话'} onClick={close}>×</GameButton></div>
        {!session&&!receipt&&<div className="sumeru-dialogue"><img src={art('yuzhenzi')} alt="玉真子"/><strong>玉真子</strong><p>「道友，请携灵宠助我镇住渡中异兽。」</p></div>}
      </header>
      {receipt?<section className="sumeru-result">
        <div className="sumeru-scroll"><small>须弥渡 · 镇压战报</small><h2>{receipt.battle.result==='victory'?'异兽伏诛':'镇压告一段落'}</h2><p>{sumeruBoss(receipt.bossId)!.name}</p>
          <div className="sumeru-result-damage"><span>本次镇压伤害</span><strong>{((1-receipt.battle.bossHp/sumeruReceiptBoss(receipt).hp)*100).toFixed(1)}<small>%</small></strong></div>
          <img className="sumeru-ticket" src={getItemConfig(ticket.id)!.icon} alt={ticket.name}/><h3 style={{color:ticket.color}}>{ticket.name} × {receipt.quantity}</h3>
          <p>{!!receipt.battle.autoHits && '灵目出击 '+receipt.battle.autoHits+' 次 · '}{receipt.quantity?'奖励已收入纳戒':'伤害不足 10%，本次未获得招募卷'}</p>
          <dl><div><dt>会心破绽</dt><dd>{receipt.battle.perfect} 次</dd></div><div><dt>最高连击</dt><dd>{receipt.battle.maxCombo}</dd></div><div><dt>灵宠伤害</dt><dd>{number(receipt.battle.petDamage)}</dd></div></dl>
          <p className="sumeru-muted">{receipt.battle.result!=='victory'&&'别气馁，培养上阵灵宠，抓住破绽再试。'}每只异兽每日仅可挑战一次</p>
        </div>
      </section>:session&&battle?<>
        <section className="sumeru-enemy-status"><div><h2>{boss.name}</h2><span>剩余 {Math.ceil((boss.durationMs-battle.elapsedMs)/1000)} 息</span></div>
          <div className="sumeru-boss-hp" role="progressbar" aria-label="异兽气血" aria-valuenow={Math.round(battle.bossHp/boss.hp*100)} aria-valuemin={0} aria-valuemax={100}><i style={{width:`${battle.bossHp/boss.hp*100}%`}}/><span>{number(battle.bossHp)} / {number(boss.hp)}</span></div>
          <p>已造成伤害 <strong>{((1-battle.bossHp/boss.hp)*100).toFixed(1)}%</strong><i className="sumeru-damage-track"><i style={{width:`${(1-battle.bossHp/boss.hp)*100}%`}}/></i><span>本次可得 <b style={{color:ticket.color}}>{ticket.grade}招募卷 × {battle.tickets}</b></span></p>
        </section>
        <div className={`sumeru-arena ${battle.frenzyMs?'is-frenzy':''}`} data-pet-count={session.formation.pets.length}>
          <img className="sumeru-arena-beast" src={art(boss.art)} alt={boss.name}/>
          {session.formation.pets.map((pet,i)=><div className={`sumeru-combat-pet pet-position-${i}`} key={pet.petId} style={{animationDelay:`${i*.16}s`}}><img src={art(`pet-${pet.speciesId}`)} alt={pet.name} style={{transform:((i<=2||i===6)===(['wolf','turtle','tiger'].includes(pet.speciesId)))?undefined:'scaleX(-1)'}}/><span>{pet.name}</span></div>)}
          <svg className="sumeru-attack-trails" viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="sumeru-bolt"><stop stopColor="#b3e2b7" stopOpacity="0"/><stop offset=".8" stopColor="#e1f6b8"/><stop offset="1" stopColor="#fff8c7"/></linearGradient></defs>{session.formation.pets.map((pet,i)=>{const from=[[180,180],[220,290],[370,300],[670,300],[830,290],[850,150],[70,70],[930,70],[500,340]][i];return <path key={pet.petId} d={`M${from[0]},${from[1]} Q500,100 500,180`} pathLength="100" stroke="url(#sumeru-bolt)" style={{animationDuration:`${pet.intervalMs/(battle.frenzyMs?2:1)}ms`,animationDelay:`${i*100}ms`,animationPlayState:battle.result==='running'&&!countdown?'running':'paused'}}/>})}</svg>
          {countdown>0&&<div className="sumeru-countdown" role="status" aria-label={`开战倒计时 ${countdown} 秒`}><div className="sumeru-countdown-ring"/><strong key={countdown}>{countdown}</strong><span>凝神 · 待战</span><small>倒计时结束后出剑</small></div>}
          {feedback&&<div key={`${feedback.runId}:${feedback.at}`} className={`sumeru-strike-event judge-${feedback.judge}`}><div className="sumeru-impact" aria-hidden="true"><i/><i/><b/></div><div className="sumeru-verdict" role="status"><strong>{verdict}</strong><b>{feedback.judge==='miss'?'连击中断':`伤害 ${number(feedback.damage)}`}</b><small>{feedback.judge==='perfect'?`灵宠共鸣 · ${feedback.combo} 连击`:feedback.judge==='good'?`${feedback.combo} 连击`:'护阵受损 · 瞄准玉色或金色区域'}</small></div></div>}
          {battle.result!=='running'&&<div className={`sumeru-battle-ended ${battle.result==='victory'?'is-victory':''}`} role="status"><strong>{battle.result==='victory'?'异兽伏诛':battle.result==='defeat'?'护阵溃散':'时限已到'}</strong><span>造成 {((1-battle.bossHp/boss.hp)*100).toFixed(1)}% 伤害 · 可得 {battle.tickets} 张招募卷</span></div>}
          <div className="sumeru-combo">连击 <b>× {battle.combo}</b></div><div className="sumeru-arena-caption">{battle.frenzyMs?'灵宠共鸣 · 合击加速':'灵宠自动合击 · 静候破绽'}</div>
        </div>
        <div className="sumeru-battle-pets"><span className="sumeru-assist-label">助战灵宠 <b>{session.formation.pets.length} / 9</b></span>{Array.from({length:9},(_,i)=>{const pet=session.formation.pets[i];return <div key={i}>{pet?<img src={petForm(pet.speciesId,pet.bloodStage).thumb} alt={pet.name}/>:<span>空</span>}</div>})}</div>
        <section className="sumeru-controls"><div className="sumeru-guard"><span>护阵气血</span><div><i style={{width:`${battle.guardHp/session.formation.health*100}%`}}/></div><strong>{number(battle.guardHp)}</strong><small>异兽蓄势 {Math.round(battle.roarMs/boss.roarIntervalMs*100)}%</small></div>
          <p className="sumeru-timing-tip">{session.formation.autoPerSecond?<><span>镇荒兽瞳</span> 已出击 {battle.autoHits??0} 次 · 手动出剑可触发会心</>:<>灵剑行至<span>金色破绽</span>时出剑，可触发会心与灵宠共鸣</>}</p>
          <div className="sumeru-timing" aria-label="出剑时机"><i className="sumeru-good-zone" style={{left:`${battle.zone-boss.goodWidth/2}%`,width:`${boss.goodWidth}%`}}/><i className="sumeru-perfect-zone" style={{left:`${battle.zone-boss.perfectWidth/2}%`,width:`${boss.perfectWidth}%`}}/>{feedback&&<span key={feedback.at} className={`sumeru-timing-flash judge-${feedback.judge}`} aria-hidden="true"/>}<SumeruSword session={session} now={now} stoppedAt={battle.result==='running'?null:battle.elapsedMs}/></div>
          {battle.result==='running'?<GameButton skin="custom" className="sumeru-jade sumeru-strike" onClick={strike} disabled={busy||countdown>0}>{countdown>0?'凝神待战':'破绽出剑'} <small>{countdown>0?`${countdown} 秒后开战`:feedback?verdict:'空格 / 点击'}</small>{feedback&&<span key={feedback.at} className={`sumeru-button-pulse judge-${feedback.judge}`} aria-hidden="true"/>}</GameButton>:<GameButton skin="custom" className="sumeru-jade sumeru-strike sumeru-settle" onClick={()=>void finish()} disabled={busy}><span>{busy?'结算中…':'领取战报'}</span><small>{battle.result==='victory'?'镇压成功':'镇压结束'}</small></GameButton>}
          <KeyboardStrike enabled={battle.result==='running'&&!countdown&&!confirmLeave&&!rewardsOpen} strike={strike}/>
        </section>
      </>:<>
         {phone && <nav className="phone-dock" aria-label="镇压准备">
          <GameButton skin="custom" aria-pressed={prepare==='target'} onClick={()=>setPrepare('target')}>镇压对象</GameButton>
          <GameButton skin="custom" aria-pressed={prepare==='formation'} onClick={()=>setPrepare('formation')}>灵宠上阵 · {slots.filter(id=>id!==null).length}/9</GameButton>
        </nav>}
        <div className="sumeru-preparation" data-prepare={prepare}>
        <PhoneScrollArea label={prepare==='target'?'镇压对象':'灵宠上阵'}>
          <section className="sumeru-targets sumeru-panel"><h2>镇压对象</h2>{available.map(b=><GameButton skin="custom" key={b.id} className={`sumeru-target ${selected===b.id?'selected':''}`} aria-pressed={selected===b.id} onClick={()=>setSelected(b.id as SumeruBossId)}>
            <img src={art(b.art)} alt=""/><div className="sumeru-target-copy"><h3>{b.name}</h3><span className="sumeru-seal">{getRealmConfig(b.realmId as PlayerState['realm']['realmId']).name}</span>
            {selected===b.id&&<><p>{b.description}</p><ul><li>灵宠自动合击 · 抓住破绽出剑</li><li>每造成 10% 伤害，获得 1 张招募卷</li><li>每日仅可挑战一次 · 不可扫荡</li></ul><small>建议同境界大圆满修士携灵宠挑战</small></>}</div></GameButton>)}<p className="sumeru-compact-rules">每满 10% 伤害得 1 卷 · 每兽每日 1 次</p></section>
          <section className="sumeru-formation sumeru-panel"><div className="sumeru-section-title"><h2>灵宠上阵</h2><span>已上阵 <b>{slots.filter(id=>id!==null).length}</b> / 9</span></div>
            <div className="sumeru-slots">{slots.map((id,i)=>{const pet=eligibleSumeruPets(player).find(p=>p.petId===id);return <GameButton skin="custom" key={i} aria-label={`阵位${i+1}：${pet?pet.nickname||petForm(pet.speciesId,pet.bloodStage).formName:'选择灵宠'}`} className={pet?'filled':''} onClick={()=>setPicker(i)}>{pet?<><img src={petForm(pet.speciesId,pet.bloodStage).main} alt=""/><span>{pet.nickname||petForm(pet.speciesId,pet.bloodStage).formName}</span><small>更换</small></>:<><b>＋</b><span>选择灵宠</span></>}</GameButton>})}</div>
            <div className="sumeru-stats"><span>护阵气血 <strong>{number(formation.health)}</strong></span><span>灵宠秒伤 <strong>{number(formation.petDps)}</strong></span></div><p className="sumeru-helper">{formation.autoPerSecond?'镇荒兽瞳 · 停手后每秒自动出剑 '+formation.autoPerSecond+' 次':'点击空位选择灵宠，点击已上阵灵宠可更换或撤下'}</p>
          </section>
        </PhoneScrollArea></div>
        <footer className="sumeru-footer"><span>{used?'该异兽今日已挑战，明日再来。':`镇压奖励：${sumeruTicket(boss.rewardId)!.name} · 最多 10 张`}</span><GameButton skin="custom" className="sumeru-jade" disabled={busy||used||!available.length} onClick={()=>void act({type:'start',bossId:selected,petIds:slots.filter((id):id is number=>id!==null),serial:state.serial+1})}>{busy?'布阵中…':used?'今日已挑战':'开始镇压'}</GameButton></footer>
      </>}
      {(notice||storageWarning)&&<ActionStatus>{notice||'浏览器无法保存出剑记录，请在本页完成挑战。'}</ActionStatus>}
      {rewardsOpen&&<SumeruOverlay label="镇压奖励说明" onClose={()=>setRewardsOpen(false)}><section className="sumeru-picker sumeru-reward-panel"><header><h2>镇压奖励说明</h2><GameButton skin="custom" onClick={()=>setRewardsOpen(false)} aria-label="关闭奖励说明">×</GameButton></header><PhoneScrollArea label="镇压奖励说明"><p>按本次对异兽造成的累计伤害结算，每满 10% 获得 1 张对应招募卷。</p>{available.map(target=>{const reward=sumeruTicket(target.rewardId)!;return <article key={target.id}><img src={getItemConfig(reward.id)!.icon} alt=""/><div><h3>{target.name}</h3><p>对{target.name}造成 10% 伤害，奖励<span style={{color:reward.color}}>{reward.name} × 1</span>。</p><p>造成 50% 伤害奖励 5 张；击杀奖励共 10 张。</p></div></article>})}<ul><li>不足 10% 的部分不计奖，例：造成 29% 伤害获得 2 张。</li><li>每只异兽每日可挑战一次，开始即消耗次数；不可扫荡。</li><li>提前结束按已造成的伤害结算，奖励收入纳戒。</li><li>推荐同境界大圆满修士携灵宠挑战。</li></ul>{session&&<p className="sumeru-leave-hint">查看说明时战斗计时继续。</p>}</PhoneScrollArea><GameButton skin="secondary" fit className="sumeru-secondary" onClick={()=>setRewardsOpen(false)}>知道了</GameButton></section></SumeruOverlay>}
      {picker!==null&&<SumeruOverlay label="选择上阵灵宠" onClose={()=>setPicker(null)}><section className="sumeru-picker" aria-label="选择上阵灵宠"><header><h2>选择灵宠 · 阵位 {picker+1}</h2><GameButton skin="custom" onClick={()=>setPicker(null)} aria-label="关闭选择">×</GameButton></header><PhoneScrollArea label="选择上阵灵宠"><div className="sumeru-picker-grid">{eligibleSumeruPets(player).filter(p=>!slots.includes(p.petId)||slots[picker]===p.petId).map(p=><GameButton skin="custom" key={p.petId} onClick={()=>{setSlots(old=>old.map((id,i)=>i===picker?p.petId:id));setPicker(null);}}><img src={petForm(p.speciesId,p.bloodStage).thumb} alt=""/><span>{p.nickname||petForm(p.speciesId,p.bloodStage).formName}</span></GameButton>)}</div>{!eligibleSumeruPets(player).length&&<p>尚无可上阵的灵宠，可前往灵兽阁招募。</p>}<GameButton skin="custom" className="sumeru-secondary" onClick={()=>{setSlots(old=>old.map((id,i)=>i===picker?null:id));setPicker(null);}}>撤下此阵位灵宠</GameButton></PhoneScrollArea></section></SumeruOverlay>}
      {confirmLeave&&<SumeruOverlay label="提前结束镇压" onClose={()=>setConfirmLeave(false)}><section className="sumeru-picker"><h2>提前结束镇压？</h2><p>剩余出剑机会作废，今日无法再次挑战该异兽。仅按已造成的伤害结算奖励。</p><GameButton skin="custom" className="sumeru-secondary" onClick={()=>setConfirmLeave(false)}>继续镇压</GameButton><ConfirmButton risk="change" resetKey="finish" skin="custom" className="sumeru-jade" disabled={busy} onClick={()=>void finish()}>结算本次奖励</ConfirmButton><p className="sumeru-leave-hint">暂离会保留挑战与已记录的出剑，计时继续，今日次数不返还。</p><GameButton skin="custom" className="sumeru-secondary" onClick={onClose}>暂离须弥渡</GameButton></section></SumeruOverlay>}
    </div>
  </dialog>;
}
function KeyboardStrike({enabled,strike}:{enabled:boolean;strike:()=>void}) {
  useEffect(()=>{const press=(e:KeyboardEvent)=>{if(enabled&&e.code==='Space'&&!e.repeat&&!(e.target instanceof HTMLButtonElement)){e.preventDefault();strike();}};window.addEventListener('keydown',press);return()=>window.removeEventListener('keydown',press);},[enabled,strike]);return null;
}

function SumeruOverlay({label,onClose,children}:{label:string;onClose:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current;el?.showModal();return()=>el?.close();},[]);
  return <dialog ref={ref} className="sumeru-overlay" aria-label={label} onCancel={e=>{e.preventDefault();e.stopPropagation();onClose();}}>{children}</dialog>;
}

/** Render the sword each display frame, independently of the 20ms simulation and React HUD refresh. */
function SumeruSword({session,now,stoppedAt}:{session:SumeruSession;now:()=>number;stoppedAt:number|null}) {
  const ref=useRef<HTMLImageElement>(null);
  useEffect(()=>{
    const el=ref.current,track=el?.parentElement;if(!el||!track)return;
    let frame=0,width=track.clientWidth;
    const paint=()=>{
      const ms=stoppedAt??Math.min(sumeruBoss(session.bossId)!.durationMs,Math.max(0,now()-session.startedAtMs));
      const x=sumeruCursor(session.bossId,ms,session.rulesVersion??1)*width/100;
      el.style.transform=`translate3d(${x}px,-50%,0) translateX(-50%)`;
    };
    const observer=new ResizeObserver(()=>{width=track.clientWidth;paint();});observer.observe(track);
    const draw=()=>{paint();if(stoppedAt===null)frame=requestAnimationFrame(draw);};
    draw();return()=>{cancelAnimationFrame(frame);observer.disconnect();};
  },[session,now,stoppedAt]);
  return <img ref={ref} className="sumeru-sword" src={art('timing-sword')} alt="灵剑指针"/>;
}
