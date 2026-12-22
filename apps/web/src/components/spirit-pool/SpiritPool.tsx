import { useId, useState } from 'react';
import {
  SPIRIT_POOL as pool, eyeIds, offeringPlan, spiritPoolState,
  type EyeId, type PlayerState, type PoolAction,
} from '@xianxia/shared';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { syncClient } from '../../services/syncClient';
import { useGameStore } from '../../stores/gameStore';
import { GameButton, ScrollModal, SealButton } from '../game';
import './pool.css';

const numerals = ['一','二','三','四','五','六'];
const colors = {tower:'#18cfbe',heart:'#aa85ff',beast:'#ff6e3a',auction:'#67bdff'};
function Iris({id}:{id:EyeId}) {
  const key = useId();
  return <svg className="sp-iris" viewBox="0 0 100 100" aria-hidden="true">
    <defs><radialGradient id={key}>
      <stop stopColor="#fff9cc"/><stop offset=".18" stopColor={colors[id]}/>
      <stop offset=".58" stopColor="#122f3c"/><stop offset="1" stopColor="#0b1925"/>
    </radialGradient></defs>
    <circle cx="50" cy="50" r="47" fill={'url(#'+key+')'} stroke="#c7a465" strokeWidth="2"/>
    <g stroke="#e5c68b" fill="none">
      {Array.from({length:8},(_,i)=><path key={i} transform={'rotate('+45*i+' 50 50)'} d="M35 13Q50 20 65 13L50 22Z M47 10L50 5 53 10 50 13Z"/>)}
      <path d="M7 50Q50 3 93 50Q50 97 7 50Z" strokeWidth="2"/>
      <circle cx="50" cy="50" r="21" stroke={colors[id]} strokeWidth="3"/>
    </g>
    <path fill="#081624" stroke="#fff0c3" strokeWidth="1.5" d={{
      tower:'M50 27L56 44 70 50 56 56 50 73 44 56 30 50 44 44Z',
      heart:'M55 28L36 54H49L44 72 65 45H52Z',
      beast:'M50 26Q69 50 50 74Q31 50 50 26Z',
      auction:'M58 32A19 19 0 1 0 67 58A17 17 0 0 1 58 32Z',
    }[id]}/>
    <circle cx="61" cy="39" r="3" fill="white"/>
  </svg>;
}
function EyeDetail({id,level}:{id:EyeId;level:number}) {
  const eye=pool.eyes[id], value=eye.values[level-1];
  const effect={
    tower:'四层妖塔每层开局锁定 '+value+' 处煞气，最多锁定本层全部煞气。',
    heart:'深度闭关时，心障的气血和攻击降低 '+value+'%。',
    beast:'镇压异兽时，停止出剑后每秒自动攻击 '+value+' 次，造成基础剑伤，不触发连击或会心。',
    auction:'拍卖对手的估值降低 '+value+'%，关注估价、竞拍价和一口价也降低 '+value+'%。',
  }[id];
  return <article className="sp-detail">
    <Iris id={id}/><div><h3>{eye.name} <small>{level} / {eye.values.length} 级{level===eye.values.length?' · 圆满':''}</small></h3>
      <p>{eye.verse}</p><strong>{effect}</strong></div>
  </article>;
}
export function EyeLedger({player}:{player:PlayerState}) {
  const [open,setOpen]=useState(false);
  const s=spiritPoolState(player), owned=eyeIds.filter(id=>s.levels[id]);
  if(!owned.length)return null;
  return <>
    <GameButton skin="tab" fit onClick={()=>setOpen(true)}>灵目</GameButton>
    <ScrollModal open={open} title="灵目" className="sp-modal" closePosition="top-right" scrollBody onClose={()=>setOpen(false)}>
      {owned.map(id=><EyeDetail key={id} id={id} level={s.levels[id]}/>)}
      <p className="sp-footnote">惜灵铭液 {s.drops} 滴 · 坊市「天地灵池」每日辨真可得</p>
    </ScrollModal>
  </>;
}

// 掌印上方的趾垫和水线以下的倒角均为独立图形，窄屏也能逐个数清。
function Traces({toes,horns}:{toes:number;horns:number}) {
  return <svg viewBox="0 0 112 48" role="img" aria-label={toes+' 趾足印，倒影 '+horns+' 角'}>
    <g fill="#8e5023">
      <path d="M12 36 Q13 29 21 24 Q28 18 35 24 Q49 36 41 40 Q38 43 28 40 Q15 45 12 36"/>
      {Array.from({length:toes},(_,i)=>{
        const x=i-(toes-1)/2;
        return <ellipse key={i} cx={28+x*10} cy={10+x*x*2} rx="4" ry="6"/>;
      })}
    </g>
    <g fill="#196c71">
      <path d="M60 7H108M66 4H93M85 44H103" stroke="#38878a" strokeWidth="2" strokeLinecap="round"/>
      <path d="M64 12H104L99 21 91 24 84 21 77 24 69 21Z"/>
      {Array.from({length:horns},(_,i)=><path key={i} transform={'translate('+(84+14*(i-(horns-1)/2))+' 20)'} d="M-6 0Q-5 12 0 21Q5 12 6 0Z"/>)}
    </g>
  </svg>;
}
export function SpiritPool({player,blocked,intro}:{player:PlayerState;blocked:boolean;intro:string}) {
  const s=spiritPoolState(player), {choices,cost,total}=offeringPlan(s);
  const [modal,show]=useState<'game'|'offer'|'provoke'|EyeId|null>(null);
  const [pick,select]=useState<number|null>(null);
  const [busy,wait]=useState(false), [message,notify]=useState('');
  const done=s.answers.length===pool.rounds.length, won=s.answers.filter(Boolean).length;
  const round=s.round, minutes=(s.provocations+1)*pool.injuryStepMs/60000;
  const disabled=busy||blocked;
  const close=()=>{if(!busy){show(null);select(null);notify('');}};
  async function run(command:PoolAction['command']){
    if(disabled)return;
    wait(true);notify('');
    const generation=syncClient.getSnapshot().generation;
    try{
      const result=await confirmProgressionAction(()=>syncClient.queue({
        kind:'spiritPool',day:s.day,serial:s.serial+1,command,
      } satisfies PoolAction)??{ok:false,message:'请先登录'});
      if(generation!==syncClient.getSnapshot().generation)return;
      if(!result.confirmed){notify(result.feedback.message);return;}
      select(null);
      if(command.type==='offer'){
        const after=spiritPoolState(useGameStore.getState().player);
        const id=eyeIds.find(k=>after.levels[k]>s.levels[k]);
        show(id??null);
      }else if(command.type!=='provoke')show('game');
    }catch{notify('暂未收到灵池回执，请稍候核对进度。');}
    finally{wait(false);}
  }
  const reward=modal && eyeIds.find(k=>k===modal);
  return <section className="sp-pool" aria-label="天地灵池">
    <div className="sp-landscape"><img src={pool.beast.portrait} alt="吞云兽踏浪镇守天地灵池"/>
      <span>仙界真灵投影</span><h2>吞云兽</h2>
      <p>{intro}</p></div>
    <div className="sp-ritual">
      <header><svg width="28" height="34" viewBox="0 0 28 34" aria-hidden="true"><path d="M14 2Q4 16 4 21A10 10 0 0 0 24 21Q24 16 14 2Z" fill="#358783" stroke="#ddb879" strokeWidth="2"/><path d="M9 23Q9 19 13 14" fill="none" stroke="#fff4cc" strokeWidth="3" strokeLinecap="round"/></svg>惜灵铭液 <b>{s.drops} 滴</b></header>
      <p>“吾有千幻，唯足印与水影不欺。辨得真身，便赠你一滴铭液。”</p>
      <SealButton disabled={disabled} onClick={()=>round||done?show('game'):run({type:'begin'})}>幻身辨真 · {done?'今日已毕':round?'继续第'+numerals[s.answers.length]+'轮':'每日三轮'}</SealButton>
      <SealButton variant="gold" disabled={disabled||!choices.length||s.drops<cost} onClick={()=>show('offer')}>{choices.length?'上供 · '+cost+' 滴':'灵目皆已圆满'}</SealButton>
      <small>{total?'随机觉醒或提升灵目，已圆满的灵目除外。':'首次上供可觉醒灵目，在内视中查看。'}</small>
      <GameButton skin="link" className="sp-provoke" disabled={disabled} onClick={()=>show('provoke')}>挑衅吞云兽</GameButton>
      {!modal && message && <p role="alert">{message}</p>}
    </div>
    {modal && <ScrollModal open title={modal==='game'?'幻身辨真':modal==='provoke'?'挑衅吞云兽':reward?(s.levels[reward]===1?'灵目初开':'灵目精进'):'上供惜灵铭液'}
      className="sp-modal" closePosition="top-right" scrollBody onClose={close}
      footer={<div className="sp-footer">
        {message && <p role="alert">{message}</p>}
        {modal==='game'&&round?<SealButton disabled={disabled||pick===null} onClick={()=>pick!==null&&run({type:'choose',pick})}>{pick===null?'请选出真身':'认定第'+numerals[pick]+'身'}</SealButton>:
        modal==='offer'?<SealButton variant="gold" disabled={disabled||s.drops<cost||!choices.length} onClick={()=>run({type:'offer'})}>确认上供 · {cost} 滴</SealButton>:
        modal==='provoke'?<SealButton variant="cinnabar" disabled={disabled} onClick={()=>run({type:'provoke'})}>仍要挑衅</SealButton>:
        <SealButton onClick={close}>返回灵池</SealButton>}
      </div>}>
      {modal==='game' && <div className="sp-game">
        <div className="sp-rounds" role="status">{pool.rounds.map((_,i)=><span key={i} data-active={s.answers.length===i}>第{numerals[i]}轮 {s.answers[i]===undefined?'':s.answers[i]?'+1 滴':'未中'}</span>)}</div>
        {round?<><h3>真身留下{numerals[round.clue.toes-1]}趾足印，水中倒影有{numerals[round.clue.horns-1]}角</h3>
          <p>看左侧趾印，数右侧倒角。两者都吻合才是真身。</p>
          <div className="sp-shapes" data-count={round.shapes.length}>
            {round.shapes.map((v,i)=><GameButton skin="custom" key={s.serial+'-'+i} aria-pressed={pick===i}
              disabled={disabled} onClick={()=>select(i)}>
              <span>第{numerals[i]}身</span><Traces {...v}/>
            </GameButton>)}
          </div>
          <p className="sp-footnote">每轮答对得 1 滴，答错可继续。当日退出后可续玩。</p>
        </>:<><h3>今日辨真结束 · 获得 {won} 滴</h3><p>惜灵铭液已入池，明日再来。</p></>}
      </div>}
      {modal==='offer' && <p className="sp-confirm">向吞云兽献上 {cost} 滴惜灵铭液，随机觉醒一种新灵目，或将已有灵目提升一级。已圆满的灵目不再出现。每次上供多用一滴，最多六滴。</p>}
      {modal==='provoke' && <div className="sp-confirm"><h3>真灵一击，全队必败</h3><p>今日第 {s.provocations+1} 次挑衅，战败后重伤 {minutes} 分钟。期间战斗属性降低 {pool.injuryPenalty}%，无法渡劫或重返坊市。同日每次挑衅多罚 {pool.injuryStepMs/60000} 分钟。</p></div>}
      {reward && <EyeDetail id={reward} level={s.levels[reward]}/>}
    </ScrollModal>}
  </section>;
}
