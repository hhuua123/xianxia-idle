import { GameButton } from '../components/game/GameButton';
import { useEffect, useMemo, useState } from 'react';
import {
  enableManualTribulation, getTribulationPlan, createInitialPlayerState, migrateCultivationV3, migrateCultivationRulesV2,
  getRealmConfig, getCultivationLayer, CULTIVATION_MICROS_PER_POINT, attemptRealmBreakthrough, addItem,
} from '@xianxia/shared';
import { TribulationSceneContent, type TribulationResult } from '../components/game/BreakthroughCelebrationOverlay';
import { useTribulationSequence } from '../components/game/useTribulationSequence';
import './tribulation-preview.css';

/** Explicit presentation fixture. Never imported by the normal game or written to storage. */
function sample(outcome: 'success' | 'fail', thunderCount: 3 | 6 | 9) {
  const at = 1800000000000;
  let before = enableManualTribulation(migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(), at), at));
  before.realm = { realmId:'qi',periodIndex:thunderCount === 9 ? 2 : 0,layer:thunderCount === 3 ? 1 : 10,cultivationMicro:'0' };
  before.lifespan.base = getRealmConfig(before.realm.realmId).baseLifespan;
  const cost = BigInt(getCultivationLayer(before.realm, 2).nextCostPoints!) * BigInt(CULTIVATION_MICROS_PER_POINT);
  before.realm.cultivationMicro = (cost * 12n / 10n).toString();
  before.cultivationV3!.ledger.openingMicro = before.realm.cultivationMicro;
  // 九雷为大境界关，须先胜心魔：夹具服满 10 颗心魔丹（强度 70%），成道/受挫只由雷劫判定区分。
  const demonPillId = getTribulationPlan(before)?.demonPillId, demonPillCount = demonPillId ? 10 : 0;
  if (demonPillId) before = addItem(before, demonPillId, demonPillCount).nextState;
  const settled = attemptRealmBreakthrough(before, { authoritativeRoll: outcome === 'success' ? 0 : .999, demonPillCount });
  if (!settled.ok || !settled.detail || !('success' in settled.detail)) throw new Error('渡劫预览夹具未通过真实引擎');
  const result: TribulationResult = settled.detail.success
    ? {before,after:settled.nextState,major:before.realm.realmId !== settled.nextState.realm.realmId,spentCultivationMicro:settled.detail.consumedCultivationMicro}
    : {after:settled.nextState,lostCultivationMicro:settled.detail.consumedCultivationMicro};
  return {before,result};
}
export default function TribulationPreview() {
  const [selectedThunder,setSelectedThunder] = useState<3 | 6 | 9>(() => {
    const value = new URLSearchParams(location.search).get('thunder');
    return value === '3' ? 3 : value === '6' ? 6 : 9;
  });
  const [choice,setChoice] = useState<'success'|'fail'|'waiting'>('success');
  const [run,setRun] = useState(0);
  const [dark,setDark] = useState(false);
  const samples = useMemo(()=>({success:sample('success',selectedThunder),fail:sample('fail',selectedThunder)}),[selectedThunder]);
  const thunderCount = getTribulationPlan(samples.success.before)!.thunderCount;
  const { beat, verseIndex, phase, sequenceComplete, delayed } = useTribulationSequence(true, thunderCount, run);
  useEffect(()=>{
    document.documentElement.classList.toggle('dark',dark);
    return ()=>document.documentElement.classList.remove('dark');
  },[dark]);
  const replay=(next=choice)=>{setChoice(next);setRun(n=>n+1);};
  const data=samples[choice==='fail'?'fail':'success'];
  const result=sequenceComplete && choice!=='waiting'?data.result:undefined;
  const mode=result?choice:'process';
  const clean=new URLSearchParams(location.search).has('clean');
  return <main className="tribulation-preview">
    <section className={`tribulation-overlay tribulation-preview-stage tribulation-${mode}`} aria-label="渡劫场景预览">
      <TribulationSceneContent result={result} before={data.before} beat={beat} verseIndex={verseIndex} phase={phase} canReturn={delayed} onClose={()=>replay()} />
    </section>
    {!clean && <nav className="tribulation-preview-tools" aria-label="演出预览控制">
      <span>演出预览 · 不影响存档</span>
      {([3,6,9] as const).map((count,i)=><GameButton skin="tab" fit key={count} aria-pressed={selectedThunder===count}
        onClick={()=>{setSelectedThunder(count);replay();}}>{['三雷 · 晋层','六雷 · 破境','九雷 · 渡劫'][i]}</GameButton>)}
      {(['success','fail','waiting'] as const).map((value,i)=><GameButton skin="tab" fit key={value} aria-pressed={choice===value}
        onClick={()=>replay(value)}>{['成道','受挫','等待回执'][i]}</GameButton>)}
      <GameButton skin="custom" onClick={()=>replay()}>重播</GameButton>
      <GameButton skin="custom" onClick={()=>setDark(d=>!d)}>{dark?'浅色':'深色'}</GameButton>
      <a href="/?game=1">返回游戏</a>
    </nav>}
  </main>;
}
