import { useEffect, useMemo, useState } from 'react';
import {
  createInitialPlayerState, migrateCultivationV3, migrateCultivationRulesV2,
  getCultivationLayer, CULTIVATION_MICROS_PER_POINT, attemptRealmBreakthrough,
} from '@xianxia/shared';
import { TRIBULATION_BEATS, TribulationSceneContent, type TribulationResult } from '../components/game/BreakthroughCelebrationOverlay';
import './tribulation-preview.css';

/** Explicit presentation fixture. Never imported by the normal game or written to storage. */
function sample(outcome: 'success' | 'fail') {
  const at = 1800000000000;
  const before = migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(), at), at);
  before.realm = { realmId:'qi',periodIndex:2,layer:10,cultivationMicro:'0' };
  before.lifespan.base = 130;
  const cost = BigInt(getCultivationLayer(before.realm, 2).nextCostPoints!) * BigInt(CULTIVATION_MICROS_PER_POINT);
  before.realm.cultivationMicro = (cost * 12n / 10n).toString();
  before.cultivationV3!.ledger.openingMicro = before.realm.cultivationMicro;
  const settled = attemptRealmBreakthrough(before, { authoritativeRoll: outcome === 'success' ? 0 : .999 });
  if (!settled.ok || !settled.detail || !('success' in settled.detail)) throw new Error('渡劫预览夹具未通过真实引擎');
  const result: TribulationResult = settled.detail.success
    ? {before,after:settled.nextState,major:true,spentCultivationMicro:settled.detail.consumedCultivationMicro}
    : {after:settled.nextState,lostCultivationMicro:settled.detail.consumedCultivationMicro};
  return {before,result};
}
export default function TribulationPreview() {
  const [choice,setChoice] = useState<'success'|'fail'|'waiting'>('success');
  const [run,setRun] = useState(0);
  const [beat,setBeat] = useState(0);
  const [delayed,setDelayed] = useState(false);
  const [dark,setDark] = useState(false);
  const samples = useMemo(()=>({success:sample('success'),fail:sample('fail')}),[]);
  useEffect(()=>{
    document.documentElement.classList.toggle('dark',dark);
    return ()=>document.documentElement.classList.remove('dark');
  },[dark]);
  useEffect(()=>{
    const timers=TRIBULATION_BEATS.map((ms,i)=>setTimeout(()=>setBeat(i+1),ms));
    timers.push(setTimeout(()=>setDelayed(true),12000));
    return ()=>timers.forEach(clearTimeout);
  },[run]);
  const replay=(next=choice)=>{setChoice(next);setBeat(0);setDelayed(false);setRun(n=>n+1);};
  const data=samples[choice==='fail'?'fail':'success'];
  const result=beat===3 && choice!=='waiting'?data.result:undefined;
  const mode=result?choice:'process';
  const clean=new URLSearchParams(location.search).has('clean');
  return <main className="tribulation-preview">
    <section className={`tribulation-overlay tribulation-preview-stage tribulation-${mode}`} aria-label="渡劫场景预览">
      <TribulationSceneContent result={result} before={data.before} beat={beat} canReturn={delayed} onClose={()=>replay()} />
    </section>
    {!clean && <nav className="tribulation-preview-tools" aria-label="演出预览控制">
      <span>演出预览 · 不影响存档</span>
      {(['success','fail','waiting'] as const).map((value,i)=><button key={value} aria-pressed={choice===value}
        onClick={()=>replay(value)}>{['成道','受挫','等待回执'][i]}</button>)}
      <button onClick={()=>replay()}>重播</button>
      <button onClick={()=>setDark(d=>!d)}>{dark?'浅色':'深色'}</button>
      <a href="/?game=1">返回游戏</a>
    </nav>}
  </main>;
}
