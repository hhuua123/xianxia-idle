import {RENOWN} from '@xianxia/shared';
import {ForbiddenGate} from '../gongfa/Mifa';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { PhonePanel } from '../phone/PhonePanel';
import { currentBattleScene, useBattleScene } from '../../services/receiptClaims';
import {WendingTower} from './WendingTower';
import { useActionNotice } from '../game/ActionNotice';
import {useState,useEffect,useSyncExternalStore} from 'react';
import {TRIAL_CONFIG,SECT_RANKS,realmMeets,getGongfaSource,getGongfaOfferQuote,getAlternateGongfa,getItemConfig,type BattleResult} from '@xianxia/shared';
import {useGameStore,settledLocalAction,type WorldCommand} from '../../stores/gameStore';
import {syncClient} from '../../services/syncClient';
import {GameBackButton,SealButton,GameNumber,BattleReportModal} from '../game';
import {ItemName,RealmLabel} from '../game/RealmGrade';
import type {BattleSceneRef} from '../../lib/battleScenes';
import './trial-sanctuary.css';
export function TrialSanctuary(props:{kind:'tower'|'forbidden';onBack:()=>void}) {
  const [inside,setInside]=useState(false);
  if(props.kind==='forbidden'&&!inside)return <ForbiddenGate onBack={props.onBack} inside={()=>setInside(true)}/>;
  return props.kind==='tower'?<WendingTower onBack={props.onBack}/>:<LegacyTrialSanctuary {...props} onBack={()=>setInside(false)}/>;
}
function LegacyTrialSanctuary({kind,onBack}:{kind:'tower'|'forbidden';onBack:()=>void}) {
  const p=useGameStore(s=>s.player),sync=useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot),cfg=TRIAL_CONFIG[kind];
  const progress=kind==='forbidden'?p.trials.sectForbiddenFloor:p.trials.wendingMaxFloor,name=kind==='forbidden'?'宗门禁地':'问鼎碑';
  const [inspect,setInspect]=useState(false);
  const [requested,setRequested]=useState(progress+1),[busy,setBusy]=useState(false),[notice,setNotice]=useActionNotice(''),[report,setReport]=useState<BattleResult|null>(null),[scene,setScene]=useState<BattleSceneRef>();
  const selected=Math.min(requested,cfg.floors.length),floor=cfg.floors[selected-1];
  useBattleScene(`${kind}:${inspect}:${selected}`);
  const locked=!realmMeets(p,cfg.requiredRealm)||(kind==='forbidden'&&(!p.sect.currentSectId||(p.sect.rank??-1)<TRIAL_CONFIG.forbidden.minRank));
  const epoch=useGameStore(s=>s.inventorySaveEpoch);
  useEffect(()=>{setReport(null);setNotice('');setRequested(progress+1);setBusy(false);},[sync.generation,epoch]);
  const disabled=busy||sync.pending>0;
  async function run(command:WorldCommand) {
    if(disabled)return;setBusy(true);const sceneId=currentBattleScene(),generation=sync.generation,epoch=useGameStore.getState().inventorySaveEpoch;
    try{const result=await settledLocalAction(useGameStore.getState().worldAction(command));
      if(sceneId!==currentBattleScene()||generation!==syncClient.getSnapshot().generation||epoch!==useGameStore.getState().inventorySaveEpoch)return;
      if (result.ok && result.detail?.report) setReport(result.detail.report);
      else setNotice(result.message);
    }catch{setNotice('挑战结果尚未确认，正在自动同步。');}finally{setBusy(false);}
  }
  function challenge() {
    setScene(kind==='forbidden'?{id:`forbidden.${selected}`,kind:'trial'}:{id:'tower',kind:'trial',subtitle:`第 ${selected} 层`});
    const source=floor.reward.items.find(i=>getGongfaSource(i.itemId));
    void run(kind==='forbidden'?{type:'forbidden',floor:selected,inheritance:source&&getGongfaOfferQuote(p,source.itemId)}:{type:'tower',floor:selected});
  }
  return <main className={`trial-sanctuary trial-${kind}`}>
    <header className="trial-sanctuary-top"><GameBackButton label={kind==='forbidden'?'返回禁地外围':'返回山河图'} onClick={onBack}/><h1>{name}</h1><span>最高通关 {progress} / {cfg.floors.length}</span></header>
    <div className="trial-sanctuary-layout"><section className="trial-sanctuary-scene" aria-label={`${name}全景`}><img src={`/assets/sect-v3/${kind==='forbidden'?'forbidden-sanctuary':'wending-tower'}.webp`} alt={kind==='forbidden'?'群山深处的封印石门':'云海之上的问鼎高塔'}/><div className="trial-scene-copy"><h2>{kind==='forbidden'?'一门深处，六重试心':'登临问鼎，步步向天'}</h2><p>{kind==='forbidden'?'守过一重禁制，承一份师门道藏。':'二十重云阶，铭刻每一步仙途。'}</p></div><nav className="trial-floor-path" aria-label="选择试炼层数">{cfg.floors.map(f=><GameButton skin="custom" key={f.floor} aria-label={`第${f.floor}层${f.floor<=progress?'已通关':f.floor===progress+1?'待挑战':'未抵达'}`} aria-pressed={selected===f.floor} data-cleared={f.floor<=progress} onClick={()=>{setRequested(f.floor);setInspect(true);}}><span>{f.floor}</span><small>{f.floor<=progress?'已通关':f.floor===progress+1?'待挑战':'未抵达'}</small></GameButton>)}</nav></section>
      <PhonePanel title={name} trigger={`第 ${selected} 层 · ${floor.enemy.name} · 挑战`} open={inspect} onOpenChange={setInspect}><section className="trial-sanctuary-desk"><div className="trial-requirement">需 <RealmLabel realmId={cfg.requiredRealm}/>{kind==='forbidden'&&` · ${SECT_RANKS[TRIAL_CONFIG.forbidden.minRank].name}`}</div><h2>第 {selected} 层</h2><h3>{floor.enemy.name}</h3><img className="trial-guardian" src={`/assets/portraits/battle/${floor.enemy.portrait}.webp`} alt={floor.enemy.name}/><h3>首通奖励</h3><div className="trial-prizes">{kind==='forbidden'&&<p>声望 +{RENOWN.forbidden[selected-1]}</p>}{floor.reward.spiritStones>0&&<p><GameNumber value={floor.reward.spiritStones}/> 灵石</p>}{floor.reward.items.map(i=>{const alt=getAlternateGongfa(p,i.itemId),id=alt?.itemId??i.itemId;return <p key={i.itemId}>{alt&&!alt.itemId?'拜入宗门后可见传承':<><img src={getItemConfig(id)?.icon} alt=""/><ItemName itemId={id}/> ×{i.quantity}</>}</p>;})}{!floor.reward.spiritStones&&!floor.reward.items.length&&<p>攀登进度与每日俸禄提升</p>}</div><SealButton disabled={disabled||locked||selected!==progress+1} onClick={challenge}>{selected<=progress?'已通关':selected>progress+1?'尚未抵达':locked?'尚未达到进入条件':busy?'挑战结算中…':'挑战守关'}</SealButton><p className="trial-desk-note">逐层挑战 · 不消耗精力<br/>首通记录永久保留</p>
      {sync.pending>0&&<ActionStatus waiting={busy}>结果尚未确认，正在自动同步…</ActionStatus>}</section></PhonePanel>
    </div><BattleReportModal report={report} scene={scene} title={`${name}战报`} settlementNote="结果已入档，回放不会重复发奖。" onClose={()=>{setReport(null);setRequested((kind==='forbidden'?useGameStore.getState().player.trials.sectForbiddenFloor:useGameStore.getState().player.trials.wendingMaxFloor)+1);}}/>
  </main>;
}
