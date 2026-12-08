import { useEffect, useState, useSyncExternalStore } from 'react';
import { TRIAL_CONFIG, getWendingDailyFloor, countUnlockedItem, realmMeets, getRealmConfig, type TrialDetail, type SyncResponse, type BattleResult } from '@xianxia/shared';
import { useGameStore, settledLocalAction, type WorldCommand } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { BattleReportModal, GameBackButton, GameNumber, ScrollModal, SealButton } from '../game';
import { ItemName, RealmLabel } from '../game/RealmGrade';
import { useActionNotice } from '../game/ActionNotice';
import './wending-tower.css';

export function WendingTower({ onBack }: { onBack: () => void }) {
  const p = useGameStore(s => s.player), epoch = useGameStore(s => s.inventorySaveEpoch);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const today = getWendingDailyFloor(p), highest = p.trials.wendingMaxFloor;
  const [selected, setSelected] = useState(Math.min(today + 1, 99));
  const [chapter, setChapter] = useState(Math.floor(today / 9));
  const [busy, setBusy] = useState(false), [report, setReport] = useState<BattleResult | null>(null);
  const [sweep, setSweep] = useState(false), [notice, setNotice] = useActionNotice('');
  const [battleFloor, setBattleFloor] = useState(selected);
  const locked = !realmMeets(p, 'foundation'), disabled = busy || sync.pending > 0;
  const floor = TRIAL_CONFIG.tower.floors[selected - 1], enemy = floor.enemy;
  const tokens = countUnlockedItem(p, 'tower_token'), canSweep = Math.min(tokens, highest - today);
  const swept = p.trials.wendingSweepDay === p.stamina.lastResetDayKey;
  useEffect(() => { setReport(null); setSweep(false); setSelected(Math.min(today + 1, 99)); setChapter(Math.min(10, Math.floor(today / 9))); setBusy(false); }, [epoch, sync.generation]);
  async function run(command: WorldCommand) {
    if (disabled) return;
    const identity = { epoch, generation: sync.generation }; setBusy(true);
    let receipt:TrialDetail|undefined;
    const receive=(event:Event)=>{
      const value=(event as CustomEvent<SyncResponse>).detail.actionResults.find(r=>!!r&&typeof r==='object'&&'report' in r&&'won' in r);
      if(value&&typeof value==='object'&&'reward' in value)receipt=value as TrialDetail;
    };
    window.addEventListener('xianxia-sync-results',receive);
    try {
      const result = await settledLocalAction(useGameStore.getState().worldAction(command));
      if (result.pending) await syncClient.syncNow();
      if (identity.epoch !== useGameStore.getState().inventorySaveEpoch || identity.generation !== syncClient.getSnapshot().generation) return;
      setNotice(result.pending ? '已提交，请核对云籍回执。' : result.message);
      const detail=result.detail??receipt;
      if (detail?.report) { setBattleFloor(selected); setReport(detail.report); }
      if (result.ok) { const next = Math.min(getWendingDailyFloor(useGameStore.getState().player) + 1, 99); setSelected(next); setChapter(Math.floor((next - 1) / 9)); setSweep(false); }
    } catch { setNotice('结果尚未确认，请先核对原请求。'); } finally { window.removeEventListener('xianxia-sync-results',receive);setBusy(false); }
  }
  return <main className="trial-sanctuary trial-tower wending-tower">
    <header className="trial-sanctuary-top"><GameBackButton label="返回山河图" onClick={onBack} /><h1>问鼎碑</h1><span>九十九重 · 筑基至金丹</span></header>
    <div className="wending-layout">
      <section className="wending-ascent" aria-label="九十九层问鼎云阶">
        <img className="wending-landscape" src="/assets/sect-v3/wending-ascent-v4.webp" alt="沿山体盘旋、穿过云海的九十九重问鼎云阶" />
        <div className="wending-progress"><p>今日登临 <strong>{today}</strong> / 99 层</p><p>仙途留名 <strong>{highest}</strong> 层</p></div>
        <nav className="wending-chapters" aria-label="云阶分段"><label htmlFor="wending-chapter">所观云阶</label><select id="wending-chapter" value={Math.min(chapter, 10)} onChange={e => {const c = Number(e.target.value); setChapter(c); setSelected(c * 9 + 1);}}>{Array.from({ length: 11 }, (_, c) => <option key={c} value={c}>{c * 9 + 1}—{Math.min(99, (c + 1) * 9)} 层</option>)}</select></nav>
        <nav className="wending-steps" aria-label="选择试炼层数">{TRIAL_CONFIG.tower.floors.slice(chapter * 9, chapter * 9 + 9).map((f, i) => <button key={f.floor} style={{ bottom: `${9 + i * 8.5}%`, left: `${43 + Math.sin(i * 1.45) * 14}%` }} aria-pressed={selected === f.floor} aria-label={`第${f.floor}层${f.floor <= today ? '今日已通关' : f.floor === today + 1 ? '待挑战' : '未抵达'}`} data-cleared={f.floor <= today} data-next={f.floor === today + 1} onClick={() => setSelected(f.floor)}><strong>{f.floor}</strong><span>{f.floor <= today ? '已登临' : f.floor === today + 1 ? '待挑战' : f.floor <= highest ? '曾通关' : '未抵达'}</span></button>)}</nav>
        <p className="wending-scene-note">云阶每日重开，留名永不消散。</p>
      </section>
      <section className="wending-desk" aria-label="守关人与爬塔事务">
        <p className="wending-entry">筑基开放 · 每日子时重置</p>
        <div className="wending-guardian"><img src={`/assets/portraits/battle/${enemy.portrait}.webp`} alt={enemy.name} /><div><h2>第 {selected} 层守关</h2><h3>{enemy.name.split('·')[0]}</h3><p><RealmLabel realmId={enemy.realmId!} />{getRealmConfig(enemy.realmId!).periodNames[enemy.periodIndex!]} · {enemy.layer} 层</p></div></div>
        <p className="wending-lore">{enemy.intro}</p>
        <div className="wending-rewards"><h3>本层所得</h3><p>登临奖励 <GameNumber value={floor.dailyReward!.spiritStones} /> 灵石</p>{(floor.reward.spiritStones > 0 || floor.reward.items.length > 0) && <><p>{selected <= highest ? '首通珍藏已领取' : '首次登临另得'}{selected > highest && <> · <GameNumber value={floor.reward.spiritStones} /> 灵石</>}</p>{selected > highest && floor.reward.items.map(item => <p key={item.itemId}><ItemName itemId={item.itemId} /> ×{item.quantity}</p>)}</>}</div>
        <SealButton disabled={disabled || locked || selected !== today + 1} onClick={() => void run({ type: 'tower', floor: selected })}>{locked ? '筑基境界开放' : selected <= today ? '今日已通关' : selected > today + 1 ? '请逐层登临' : busy ? '守关结算中…' : '挑战守关'}</SealButton>
        <p className="wending-note">挑战不消耗精力。首通珍藏仅领一次；登临奖励每日可得。</p>
        <section className="wending-sweep" aria-label="问鼎每日扫荡"><h3>重循旧路</h3><div className="wending-token"><img src="/assets/icons/progression/tower_token.png" alt="" /><p>秘境扫荡令 <strong>{tokens}</strong><small>每层 1 枚 · 每日可扫荡 1 次</small></p></div><p>可扫荡今日尚未登临、历史已通关的 {Math.max(0, highest - today)} 层。</p><SealButton variant="ink" disabled={disabled || locked || swept || canSweep < 1} onClick={() => setSweep(true)}>{swept ? '今日已扫荡' : `扫荡 ${Math.max(0, canSweep)} 层`}</SealButton><small>宗门坊市：筑基每日限购 50 枚，金丹起 100 枚。</small></section>
        {sync.pending > 0 && <SealButton disabled={busy} onClick={() => void syncClient.syncNow().catch(() => setNotice('回执尚未确认，请稍后再次核对。'))}>核对原请求</SealButton>}
      </section>
    </div>
    <ScrollModal open={sweep} title="确认问鼎扫荡" onClose={() => setSweep(false)}><p>扫荡第 {today + 1}—{today + canSweep} 层，消耗秘境扫荡令 {canSweep} 枚，使用今日唯一一次扫荡机会。</p><p>领取对应层数登临奖励，随后可继续逐层挑战。</p><SealButton disabled={disabled || canSweep < 1 || swept} onClick={() => void run({ type: 'towerSweep', floors: canSweep })}>确认扫荡</SealButton></ScrollModal>
    <BattleReportModal report={report} scene={{ id: 'tower', kind: 'trial', subtitle: `第 ${battleFloor} 层` }} title="问鼎守关战报" settlementNote="结果已入档，回放不会重复发奖。" onClose={() => setReport(null)} />
  </main>;
}
