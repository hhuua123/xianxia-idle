import {ScrollModal} from './ScrollModal';
import { BattleReportModal } from './BattleReportModal';
import { getBreakthroughStatus, getTribulationPlan } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { RealmLabel } from './RealmGrade';
import { AttributeNumber } from './AttributeNumber';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  computeCombatStats,
  getRealmConfig,
  getCultivationTutorial,
  getRealmNodeStatus,
  getVisibleRealmNodes,
  TRIAL_CONFIG,
  SECT_CONFIG,
  TRIBULATION,
} from '@xianxia/shared';
import {
  CONTINUE_BREAKTHROUGH_EVENT,
  BREAKTHROUGH_EVENT,
  TRIBULATION_FAILURE_EVENT,
  TRIBULATION_PROCESS_EVENT,
  TRIBULATION_UNRESOLVED_EVENT,
  type BreakthroughPresentation,
  type TribulationFailure,
} from '../../services/breakthroughPresentation';
import { fmtPercent } from '../../lib/format';
import { SealButton } from './SealButton';
import { GameBackButton } from './GameBackButton';
import { formatRealmNode } from '../../lib/realmPresentation';
import { TribulationBackdrop } from './TribulationBackdrop';
import { exactCultivationMicro, formatCultivationMicro } from '../../lib/cultivationPresentation';
import { TRIBULATION_VERSES } from './tribulationRitual';
import { useTribulationSequence, type TribulationPhase } from './useTribulationSequence';
import './tribulation.css';

export type TribulationResult = BreakthroughPresentation | TribulationFailure;
interface Ceremony {
  process: boolean;
  result?: TribulationResult;
  before?: BreakthroughPresentation['before'];
  run?: number;
  unresolved?: string;
  demonReviewed?: boolean;
}

function newPaths(event:BreakthroughPresentation){
  const realm=event.after.realm.realmId;
  return [
    ...getVisibleRealmNodes(event.after).filter(r=>r.status==='unlocked'&&getRealmNodeStatus(event.before,r.id)!=='unlocked').map(r=>r.name+'历练'),
    realm===SECT_CONFIG.ranks[0].realmId?'宗门拜师':null,
    realm==='qi'?'灵兽苑 · 完成见闻后可收服灵兽':null,
    realm==='foundation'?'天川拍卖会 · 沈掌柜的请柬已寄入邮箱':null,
    realm==='foundation'?'修仙百艺 · 可在宗门研习炼丹、炼器':null,
    realm==='foundation'?'洞府晋品 · 清幽小院可竞拍聚灵地母石':null,
    realm==='jindan'?'本命法宝 · 可凝炼丹火、锻造法宝':null,
    realm==='yuanying'?'内视 · 万里仙踪、元婴反哺与元婴遁':null,
    realm==='yuanying'?'宗门百艺 · 可研习元婴丹方':null,
    realm===TRIAL_CONFIG.forbidden.requiredRealm?'宗门禁地':null,
    realm===TRIAL_CONFIG.portal.requiredRealm?'大晋古阵筹备':null
  ].filter((x):x is string=>!!x);
}
function Success({ event }: { event: BreakthroughPresentation }) {
  const old = computeCombatStats(event.before);
  const next = computeCombatStats(event.after);
  const oldLife = event.before.lifespan.base + event.before.lifespan.bonusYears;
  const newLife = event.after.lifespan.base + event.after.lifespan.bonusYears;
  const unlocks = newPaths(event);
  const tribulation =
    event.major && !getCultivationTutorial(event.before) && !!getRealmConfig(event.before.realm.realmId).tribulation;
  const remaining = event.after.realm.cultivationMicro;
  return (
    <>
      <span className="tribulation-seal" aria-hidden="true">
        {tribulation ? '渡' : '成'}
      </span>
      <h1>{tribulation ? '渡劫成道' : event.major ? '境界晋升' : '破境成功'}</h1>
      <p className="tribulation-path">
        <RealmLabel realmId={event.before.realm.realmId}>{formatRealmNode(event.before.realm)}</RealmLabel> <span aria-hidden>→</span>{' '}
        <strong><RealmLabel realmId={event.after.realm.realmId}>{formatRealmNode(event.after.realm)}</RealmLabel></strong>
      </p>
      <p>
        寿元上限{' '}
        <strong>
          {oldLife} → {newLife} 岁
        </strong>
        {newLife > oldLife && <> · +{newLife - oldLife} 岁</>}
      </p>
      {event.after.numericVersion === 3 && event.spentCultivationMicro !== undefined && (
        <p>
          本关扣除{' '}
          <span title={exactCultivationMicro(event.spentCultivationMicro)}>
            {formatCultivationMicro(event.spentCultivationMicro)}
          </span>
          {' · 结余 '}
          <strong title={exactCultivationMicro(remaining)}>
            {formatCultivationMicro(remaining)}
          </strong>
        </p>
      )}
      <dl className="tribulation-stats">
        {(['health', 'attack', 'spirit', 'speed'] as const).map((id, i) => (
          <div key={id}>
            <dt>{['生命', '攻击', '神识', '速度'][i]}</dt>
            <dd>
              <AttributeNumber value={old[id]} /> →{' '}
              <strong>
                <AttributeNumber value={next[id]} />
              </strong>
            </dd>
          </div>
        ))}
      </dl>
      <p className="tribulation-note">
        {event.major && unlocks.length
          ? `新境界开启 · ${unlocks.join('、')}`
          : event.major
            ? '气机渐稳，且以此境继续锤炼道基。'
            : '气机渐稳，下一大境尚待天劫开启。'}
      </p>
    </>
  );
}


function usedEscape(result?:TribulationFailure) {
  return result?.after.tribulation?.escaped===true && String(result.lostCultivationMicro)==='0';
}
function SoulEscape({gained}:{gained:boolean}){
 return <>
  <div className="escape-apparition" aria-hidden="true">
   <div className="escape-wheel"/><div className="escape-wheel reverse"/>
   <div className="escape-spray">{Array.from({length:24},(_,k)=><i key={k} style={{rotate:k*15+'deg',animationDelay:(k%5)*.075+'s'}}/>)}</div>
   <img src="/assets/soul/escape.png" alt=""/>
  </div>
  <h1>元婴遁 · 一念归真</h1>
  <p>此劫未过。元婴遁出，护住一身修为。</p>
  <p className="tribulation-note">未受虚弱，可再次渡劫。已用丹药不返还。</p>
  <p className="tribulation-pity">{gained?'历劫悟道 · 下次成功率 +'+fmtPercent(TRIBULATION.failBonusPerFail):'历劫悟道已圆满'}　·　本期遁法已用</p>
 </>
}
function Failure({ result }: { result: TribulationFailure }) {
  const plan = getTribulationPlan(result.after);
  const gained = result.after.breakthroughFailCount <= TRIBULATION.maxFailBonusStacks;
  if(usedEscape(result))return <SoulEscape gained={gained}/>;
  const remaining = result.after.realm.cultivationMicro;
  return (
    <>
      <span className="tribulation-seal" aria-hidden="true">
        伤
      </span>
      <h1>{result.after.tribulation?.demonBattle && getTribulationPlan(result.after)?.gate==='realm' && result.after.tribulation.demonBattle.winner!=='player' ? '心魔未破 · 道体受损' : '渡劫受挫 · 道体受损'}</h1>
      <p>
        修为扣除{' '}
        <strong title={exactCultivationMicro(result.lostCultivationMicro)}>
          {formatCultivationMicro(result.lostCultivationMicro)}
        </strong>
      </p>
      {result.after.numericVersion === 3 && (
        <p>
          剩余修为{' '}
          <strong title={exactCultivationMicro(remaining)}>
            {formatCultivationMicro(remaining)}
          </strong>
        </p>
      )}
      <p className="tribulation-note">{plan ? "气息虚弱，静养10分钟后可再次渡劫。" : "已陷入重伤，静养期间修炼速度减半。"}</p>
      <p className="tribulation-pity">
        {gained
          ? `历劫悟道：下次渡劫成功率 +${fmtPercent(TRIBULATION.failBonusPerFail)}`
          : `历劫悟道已圆满，下次渡劫保留 +${fmtPercent(TRIBULATION.failBonusPerFail * TRIBULATION.maxFailBonusStacks)} 保底。`}
      </p>
    </>
  );
}

export function BreakthroughCelebrationOverlay() {
  const player = useGameStore(s => s.player);
  const sequenceId = useRef(0);
  const [ceremony, setCeremony] = useState<Ceremony | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const needsDemon = !!ceremony?.before && getTribulationPlan(ceremony.before)?.gate==='realm';
  const demonReport = needsDemon ? ceremony?.result?.after.tribulation?.demonBattle : undefined;
  const viewingDemon = !!demonReport && !ceremony?.demonReviewed;
  const active = ceremony !== null && !viewingDemon;
  const process = ceremony?.process === true;
  const thunderCount = (ceremony?.before && getTribulationPlan(ceremony.before)?.thunderCount) ?? 3;
  const { beat, verseIndex, phase, sequenceComplete, delayed } = useTribulationSequence(process && (!needsDemon || !!ceremony?.demonReviewed), thunderCount, ceremony?.run);
  const result =
    ceremony && (!process || sequenceComplete || (ceremony.demonReviewed && demonReport?.winner!=='player')) ? ceremony.result : undefined;
  const failure = result && 'lostCultivationMicro' in result ? result : undefined;
  const success = result && 'major' in result ? result : undefined;
  const canReturn = process && sequenceComplete && (!!ceremony?.unresolved || delayed);
  const [arrival,showArrival]=useState<BreakthroughPresentation|null>(null);
  const close=()=>{
    if(success?.major){
      useGameStore.getState().setActiveTab('cultivate');
      showArrival(success);
    }
    setCeremony(null);
  };

  useEffect(() => {
    const start = (e: Event) => {
      setCeremony({ process: true, before: (e as CustomEvent<{ before?: BreakthroughPresentation['before'] }>).detail?.before, run: ++sequenceId.current });
    };
    const receive = (e: Event) => {
      const detail = (e as CustomEvent<TribulationResult>).detail;
      setCeremony((current) => ({ ...current, process: current?.process ?? false, result: detail }));
    };
    const unresolved = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setCeremony((current) =>
        current?.process && !current.result ? { ...current, unresolved: detail } : current,
      );
    };
    window.addEventListener(TRIBULATION_PROCESS_EVENT, start);
    window.addEventListener(TRIBULATION_UNRESOLVED_EVENT, unresolved);
    window.addEventListener(BREAKTHROUGH_EVENT, receive);
    window.addEventListener(TRIBULATION_FAILURE_EVENT, receive);
    return () => {
      window.removeEventListener(TRIBULATION_PROCESS_EVENT, start);
      window.removeEventListener(TRIBULATION_UNRESOLVED_EVENT, unresolved);
      window.removeEventListener(BREAKTHROUGH_EVENT, receive);
      window.removeEventListener(TRIBULATION_FAILURE_EVENT, receive);
    };
  }, []);
  useEffect(() => {
    const node = dialog.current;
    if (active && !node?.open) node?.showModal();
    if (!active && node?.open) node.close();
  }, [active]);
  const mode = success ? 'success' : failure ? 'fail' : 'process';
  const label = success
    ? success.major
      ? '境界晋升'
      : '破境成功'
    : failure
      ? '渡劫受挫'
      : '渡劫天雷';
  return createPortal(
    <><BattleReportModal report={viewingDemon?demonReport??null:null} title="心魔试炼" scene={{id:'inner_demon',kind:'trial',subtitle:'照见本心'}} settlementNote="本次突破已权威结算，回放不重复消耗丹药。" onClose={()=>setCeremony(c=>c?{...c,demonReviewed:true}:c)}/><dialog
      ref={dialog}
      className={`tribulation-overlay tribulation-${mode}`}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        if (result || canReturn) close();
      }}
    >
      {active && needsDemon && !ceremony.demonReviewed && !result ? <><TribulationBackdrop mode="process" beat={0}/><article className="tribulation-content"><h1>照见本心</h1><p>凝神入定，静候心魔试炼回执。</p>{ceremony.unresolved&&<><p>{ceremony.unresolved}</p><GameBackButton onClick={close}/></>}</article></> : active && <TribulationSceneContent result={result} beat={beat} verseIndex={verseIndex} phase={phase} before={ceremony.before}
        unresolved={ceremony.unresolved} canReturn={canReturn} onClose={close}
        onContinue={success && !success.major && getBreakthroughStatus(player).ready ? () => {
          close();
          window.dispatchEvent(new Event(CONTINUE_BREAKTHROUGH_EVENT));
        } : undefined} />}

    </dialog>
    {arrival&&<ScrollModal scene open title="大道新境" className="realm-arrival" closePosition="top-right" onClose={()=>showArrival(null)}>
      <article>
        <img className="arrival-art" alt="" src="/assets/ui/market_gate_bg.webp"/>
        <h2>恭喜道友，{getRealmConfig(arrival.after.realm.realmId).name}成功</h2>
        <p>寿元上限提升至 <strong>{arrival.after.lifespan.base+arrival.after.lifespan.bonusYears}</strong> 载</p>
        {newPaths(arrival).map(path=>{
          const [name,description]=path.split(' · ');
          return <p key={path}><b>{name}</b>{description&&<span>{description}</span>}</p>;
        })}
        <SealButton variant="jade" onClick={()=>showArrival(null)}>继续修行</SealButton>
      </article>
    </ScrollModal>}</>,
    document.body,
  );
}

export function TribulationSceneContent({ result, beat, verseIndex, phase, before, unresolved, canReturn, onClose, onContinue }: {
  result?: TribulationResult; beat: number; verseIndex: number; phase: TribulationPhase; before?: BreakthroughPresentation['before'];
  unresolved?: string; canReturn: boolean; onClose: () => void; onContinue?: () => void;
}) {
  const failure = result && 'lostCultivationMicro' in result ? result : undefined;
  const success = result && 'major' in result ? result : undefined;
  const mode = success ? 'success' : failure ? 'fail' : 'process';
  const from = before && getRealmConfig(before.realm.realmId);
  const plan = before && getTribulationPlan(before);
  const thunderCount = plan?.thunderCount ?? 3;
  const verse = TRIBULATION_VERSES[verseIndex];
  const waiting = phase === 'waiting';
  return <>
    <TribulationBackdrop mode={mode} beat={beat} />
    <article className="tribulation-content" data-escape={usedEscape(failure)||undefined} key={mode}>
      {success && <Success event={success} />}
      {failure && <Failure result={failure} />}
      {result ? <div className="tribulation-result-actions"><SealButton variant="jade" autoFocus onClick={onClose}>
        {usedEscape(failure)?'收归紫府':failure ? '静心疗伤' : '稳固道心'}
      </SealButton>{success && onContinue && <SealButton variant="jade" onClick={onContinue}>继续突破</SealButton>}</div> : <>
        <span className="tribulation-process-kicker">{thunderCount === 3 ? '三雷炼身' : thunderCount === 6 ? '六雷炼神' : '九雷问道'}</span>
        {before && from && <p className="tribulation-process-path">{formatRealmNode(before.realm)}
          {plan ? <> <span>→</span> {formatRealmNode(plan.target)}</> : from.nextRealmId && <> <span>→</span> {getRealmConfig(from.nextRealmId).name}</>}
        </p>}
        <section className="tribulation-verse" key={verseIndex} aria-live="polite" aria-atomic="true" data-phase={phase}>
          <div className="tribulation-verse-caption">
            <span>第{verse.ordinal}道</span><span>{verse.theme}</span>
          </div>
          <h1>{verse.name}</h1>
          <p className="tribulation-lore">{verse.lore}</p>
          <div className="tribulation-breath" aria-hidden="true"><i /></div>
        </section>
        <div className="tribulation-marks" aria-label={`已承受 ${beat} 道天雷`}>
          {TRIBULATION_VERSES.slice(0,thunderCount).map((v,i) => <span key={v.name}
            title={`第${v.ordinal}道 · ${v.name}`} aria-label={`第${v.ordinal}道 ${v.name}${i < beat ? '，已承受' : '，未至'}`}
            className={`${i < beat ? 'is-lit' : ''} ${!waiting && i === verseIndex ? 'is-current' : ''}`}>
            <b>{v.ordinal}</b>
          </span>)}
        </div>
        <p className="tribulation-broadcast" role="status"><span key={`${verseIndex}-${phase}`}>
          {waiting ? (unresolved || '凝神聚气…') : phase === 'gathering' ? '凝神守一，静迎此雷。' : '雷意入身，抱元守心。'}
        </span></p>
        {canReturn && <GameBackButton onClick={onClose} />}
      </>}
    </article>
  </>;
}
