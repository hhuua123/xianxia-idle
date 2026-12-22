import { getItemConfig } from '@xianxia/shared';
import {towerRenown} from '@xianxia/shared';
import { GameSelect } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { PhonePanel } from '../phone/PhonePanel';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { TRIAL_CONFIG, getWendingDailyFloor, countUnlockedItem, realmMeets, getRealmConfig, type TrialDetail } from '@xianxia/shared';
import { useGameStore, type WorldCommand } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { BattleReportModal, GameBackButton, GameNumber, ScrollModal, SealButton } from '../game';
import { ItemName, RealmLabel } from '../game/RealmGrade';
import { useActionNotice } from '../game/ActionNotice';
import './wending-tower.css';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { claimReceipt, currentBattleScene, isBackgroundReceipt, useAutoBattle, useBattleScene } from '../../services/receiptClaims';

export function WendingTower({ onBack }: { onBack: () => void }) {
  const p = useGameStore(s => s.player), epoch = useGameStore(s => s.inventorySaveEpoch);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const today = getWendingDailyFloor(p), highest = p.trials.wendingMaxFloor;
  const [selected, setSelected] = useState(Math.min(today + 1, 99));
  const [inspect, setInspect] = useState(false);
  useBattleScene(`${inspect}:${selected}`);
  const [chapter, setChapter] = useState(Math.min(10, Math.floor(today / 9)));
  const [busy, setBusy] = useState(false), [report, setReport] = useState<TrialDetail | null>(null);
  const [stopAtBest, setStopAtBest] = useState(false);
  const [auto, setAuto] = useState<{floor:number; target:number; day:number} | null>(null);
  const [playbackDone, setPlaybackDone] = useState(false);
  const finishPlayback = useCallback(() => setPlaybackDone(true), []);
  useAutoBattle(!!auto);
  const [sweep, setSweep] = useState<{target:number;start:number;highest:number;day:number}|null>(null), [notice, setNotice] = useActionNotice('');
  const inFlight = useRef(false);
  const [battleFloor, setBattleFloor] = useState(selected);
  const locked = !realmMeets(p, 'foundation'), disabled = busy || syncClient.hasBlockingWrite();
  const floor = TRIAL_CONFIG.tower.floors[selected - 1], enemy = floor.enemy;
  const tokens = countUnlockedItem(p, 'tower_token'), day = p.stamina.lastResetDayKey;
  const swept = p.trials.wendingSweepDay === day;
  const sweepStale = !!sweep && (sweep.start !== today || sweep.highest !== highest || sweep.day !== day);
  const sweepCost = sweep ? sweep.target - sweep.start : 0;
  const sweepUnaffordable = sweepCost > tokens;
  const canChallenge = !disabled && !locked && selected === today + 1;
  useEffect(() => { setAuto(null); setStopAtBest(false); setReport(null); setSweep(null); setSelected(Math.min(today + 1, 99)); setChapter(Math.min(10, Math.floor(today / 9))); setBusy(false); }, [epoch, sync.generation, day]);

  // 锁定开战前的留名层数。每层都要经过确认和战报播放，不能根据本地预演连续发请求。
  useEffect(() => {
    if (!auto || busy) return;
    if (day !== auto.day || locked) { setAuto(null); return; }
    if (report) {
      if (!playbackDone) return;
      if (!report.won || auto.floor >= auto.target || today !== auto.floor) {
        setAuto(null);
        return;
      }
      const timer = window.setTimeout(() => {
        setReport(null);
        setAuto({ ...auto, floor: auto.floor + 1 });
      }, 1200);
      return () => window.clearTimeout(timer);
    }
    if (selected !== auto.floor || today + 1 !== auto.floor || auto.floor > auto.target) {
      setAuto(null);
      return;
    }
    if (disabled) return;
    const timer = window.setTimeout(() => {
      const live = useGameStore.getState();
      if (live.inventorySaveEpoch !== epoch || syncClient.getSnapshot().generation !== sync.generation ||
          live.player.stamina.lastResetDayKey !== auto.day || getWendingDailyFloor(live.player) + 1 !== auto.floor) {
        setAuto(null);
        return;
      }
      void run({ type: 'tower', floor: auto.floor });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [auto, busy, day, disabled, epoch, locked, playbackDone, report, selected, sync.generation, today]);

  async function run(command: WorldCommand) {
    if (disabled || inFlight.current) return;
    inFlight.current = true;
    const identity = { epoch, generation: sync.generation }; setBusy(true);
    const scene = currentBattleScene();
    let receipt: TrialDetail | undefined;
    try {
      const { confirmed, feedback } = await confirmProgressionAction(
        () => useGameStore.getState().worldAction(command),
        response => {
          if (isBackgroundReceipt(response)) return;
          const value = response.actionResults.at(-1);
          if (value && typeof value === 'object' && 'won' in value && 'reward' in value) {
            receipt = value as TrialDetail;
            claimReceipt(value);
          }
        },
      );
      if (identity.epoch !== useGameStore.getState().inventorySaveEpoch ||
          identity.generation !== syncClient.getSnapshot().generation || scene !== currentBattleScene() ||
          day !== useGameStore.getState().player.stamina.lastResetDayKey) {
        setAuto(null);
        return;
      }
      if (!confirmed || !receipt || (command.type === 'tower' &&
          (!receipt.report || receipt.trial?.type !== 'tower' || receipt.trial.floor !== command.floor))) {
        setAuto(null);
        setNotice(feedback.message || '结果尚未确认，正在自动同步。', 'cinnabar');
        return;
      }
      if (receipt.report) { setPlaybackDone(false); setBattleFloor(selected); setReport(receipt); }
      const next = Math.min(getWendingDailyFloor(useGameStore.getState().player) + 1, 99);
      setSelected(next);
      setChapter(Math.floor((next - 1) / 9));
      setSweep(null);
    } catch { setAuto(null); setNotice('结果尚未确认，正在自动同步。'); }
    finally { inFlight.current=false;setBusy(false); }
  }
  return <main className="trial-sanctuary trial-tower wending-tower">
    <header className="trial-sanctuary-top"><GameBackButton label="返回山河图" onClick={onBack} /><h1>问鼎碑</h1><span>九十九重 · 筑基至金丹</span></header>
    <div className="wending-layout">
      <section className="wending-ascent" aria-label="九十九层问鼎云阶">
        <img className="wending-landscape" src="/assets/sect-v3/wending-ascent-v4.webp" alt="沿山体盘旋、穿过云海的九十九重问鼎云阶" />
        <div className="wending-progress"><p>今日登临 <strong>{today}</strong> / 99 层</p><p>仙途留名 <strong>{highest}</strong> 层</p></div>
        <nav className="wending-chapters" aria-label="云阶分段"><label htmlFor="wending-chapter">所观云阶</label><GameSelect id="wending-chapter" aria-label="所观云阶" value={Math.min(chapter, 10)}
          onChange={v => { setAuto(null); const c = Number(v); setChapter(c); setSelected(c * 9 + 1); }}
          options={Array.from({length:11}, (_,c)=>({value:c, label:c*9+1+'—'+Math.min(99,(c+1)*9)+' 层'}))} /></nav>
        <nav className="wending-steps" aria-label="选择试炼层数">{TRIAL_CONFIG.tower.floors.slice(chapter * 9, chapter * 9 + 9).map((f, i) => <GameButton skin="custom" key={f.floor} style={{ bottom: `${9 + i * 8.5}%`, left: `${43 + Math.sin(i * 1.45) * 14}%` }} aria-pressed={selected === f.floor} aria-label={`第${f.floor}层${f.floor <= today ? '今日已通关' : f.floor === today + 1 ? '待挑战' : '未抵达'}`} data-cleared={f.floor <= today} data-next={f.floor === today + 1} onClick={() => {setAuto(null);setSelected(f.floor);setInspect(true);}}><strong>{f.floor}</strong><span>{f.floor <= today ? '已登临' : f.floor === today + 1 ? '待挑战' : f.floor <= highest ? '曾通关' : '未抵达'}</span></GameButton>)}</nav>
        <p className="wending-scene-note">云阶每日重开，留名永不消散。</p>
      </section>
      <PhonePanel title="问鼎碑" trigger={`第 ${selected} 层 · 挑战与扫荡`} open={inspect} onOpenChange={open => { if (!open) setAuto(null); setInspect(open); }}>
      <section className="wending-desk" aria-label="守关人与爬塔事务">
        <p className="wending-entry">筑基开放 · 每日子时重置</p>
        <div className="wending-guardian"><img src={`/assets/portraits/battle/${enemy.portrait}.webp`} alt={enemy.name} /><div><h2>第 {selected} 层守关</h2><h3>{enemy.name.split('·')[0]}</h3><p><RealmLabel realmId={enemy.realmId!} />{getRealmConfig(enemy.realmId!).periodNames[enemy.periodIndex!]} · {enemy.layer} 层</p></div></div>
        <p className="wending-lore">{enemy.intro}</p>
        <div className="wending-rewards"><h3>本层所得</h3>{selected>highest&&towerRenown(selected)>0&&<p>首通声望 +{towerRenown(selected)}</p>}<p>登临奖励 <GameNumber value={floor.dailyReward!.spiritStones} /> 灵石</p>{(floor.reward.spiritStones > 0 || floor.reward.items.length > 0) && <><p>{selected <= highest ? '首通珍藏已领取' : '首次登临另得'}{selected > highest && <> · <GameNumber value={floor.reward.spiritStones} /> 灵石</>}</p>{selected > highest && floor.reward.items.map(item => <p key={item.itemId}><ItemName itemId={item.itemId} /> ×{item.quantity}</p>)}</>}</div>
        <div className="wending-challenge">
          <SealButton disabled={!canChallenge || !!auto} onClick={() => void run({ type: 'tower', floor: selected })}>{locked ? '筑基境界开放' : selected <= today ? '今日已通关' : selected > today + 1 ? '请逐层登临' : busy ? '守关结算中…' : '挑战守关'}</SealButton>
          <SealButton variant="gold" disabled={!auto && (!canChallenge || (stopAtBest && today >= highest))}
            onClick={() => setAuto(auto ? null : { floor: selected, target: stopAtBest ? highest : 99, day })}>
            {auto ? '停止自动挑战' : '自动挑战'}
          </SealButton>
          <label className="wending-stop">
            <input type="checkbox" checked={stopAtBest} disabled={!!auto || !highest}
              onChange={event => setStopAtBest(event.currentTarget.checked)} />
            到历史最高层自动停止{highest > 0 ? ` · 第 ${highest} 层` : ' · 暂无记录'}
          </label>
        </div>
        <p className="wending-note">{stopAtBest && today >= highest && today < 99
          ? '已到历史最高层，取消勾选可继续自动挑战。'
          : '挑战不耗精力和秘境令，战败即停。首通珍藏限领一次。'}</p>
        <section className="wending-sweep" aria-label="问鼎每日扫荡"><h3>重循旧路</h3><div className="wending-token"><img src={getItemConfig('tower_token')!.icon} alt="" /><p>秘境扫荡令 <strong>{tokens}</strong><small>每层 1 枚 · 每日可扫荡 1 次</small></p></div><p>可扫荡今日尚未登临、历史已通关的 {Math.max(0, highest - today)} 层。</p><SealButton variant="ink" disabled={!!auto || disabled || locked || swept || highest <= today || day < 0} onClick={() => setSweep({target:highest,start:today,highest,day})}>{swept ? '今日已扫荡' : highest <= today ? '暂无可扫荡层' : '扫荡已通关层'}</SealButton><small>宗门坊市：筑基每日限购 50 枚，金丹起 100 枚。</small></section>
        {syncClient.hasBlockingWrite() && <ActionStatus waiting={busy}>结果尚未确认，正在自动同步…</ActionStatus>}
      </section></PhonePanel>
    </div>
    <ScrollModal open={!!sweep} title="确认问鼎扫荡" closeLabel="关闭扫荡确认" closePosition="top-right" className="wending-confirm" onClose={() => {if(!busy)setSweep(null);}}>
      <p>选择扫荡到第几层，最高可至第 {sweep?.highest} 层。</p>
      <div className="wending-sweep-stepper" role="group" aria-label="扫荡层数选择">
        <GameButton skin="icon" fit type="button" aria-label="减少扫荡层数" disabled={disabled || sweepStale || !sweep || sweep.target <= sweep.start+1} onClick={() => setSweep(s => s ? {...s,target:Math.max(s.start+1,s.target-1)} : null)}>−</GameButton>
        <output aria-label="扫荡目标层数" aria-live="polite">第 {sweep?.target} 层</output>
        <GameButton skin="icon" fit type="button" aria-label="增加扫荡层数" disabled={disabled || sweepStale || !sweep || sweep.target >= sweep.highest} onClick={() => setSweep(s => s ? {...s,target:Math.min(s.highest,s.target+1)} : null)}>＋</GameButton>
      </div>
      <p>扫荡第 {(sweep?.start ?? today)+1}–{sweep?.target} 层，消耗 <strong>{sweepCost}</strong> 枚秘境令，使用今日唯一一次扫荡机会。</p>
      <p className="wending-confirm-balance">当前拥有 {tokens} 枚秘境令。领取登临奖励后可继续逐层挑战。</p>
      {sweepStale && <p role="alert">进度或日期已变化，请取消后重新确认。</p>}
      {sweepUnaffordable && <p role="alert">秘境令不足，可减少扫荡层数或前往宗门坊市购买。</p>}
      <div className="wending-confirm-actions"><SealButton variant="ink" disabled={busy} onClick={() => setSweep(null)}>取消</SealButton><SealButton disabled={disabled || sweepStale || sweepUnaffordable || sweepCost<1 || swept} onClick={() => {if(sweep && !sweepStale && !sweepUnaffordable)void run({type:'towerSweep',floors:sweepCost});}}>确认扫荡</SealButton></div>
    </ScrollModal>
    <BattleReportModal report={report?.report ?? null} reward={report?.reward}
      continueInBackground={!!auto} onPlaybackComplete={finishPlayback}
      closeLabel={auto ? '停止自动挑战并关闭' : '关闭'} scene={{ id: 'tower', kind: 'trial', subtitle: `第 ${battleFloor} 层` }} title="问鼎守关战报" settlementNote={report?.won && battleFloor === 99 ? '已登临九十九层。'
        : report?.won && stopAtBest && battleFloor === highest ? '已到历史最高层。'
        : auto && report?.won ? '自动挑战下一层…' : '结果已入档，回放不会重复发奖。'}
      onClose={() => { setAuto(null); setReport(null); }} />
  </main>;
}
