import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { MAP_CONFIG, type ExploreDetail, type SyncResponse, type BattleResult, type MapReward } from '@xianxia/shared';
import { useGameStore, settledLocalAction } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { BattleReportModal, SealButton } from '../game';
import { claimReceipt, isBackgroundReceipt, leaveBattleScene } from '../../services/receiptClaims';

export function AutoExpedition({ realmId }: { realmId: string }) {
  const p = useGameStore(s => s.player), epoch = useGameStore(s => s.inventorySaveEpoch);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [inFlight,setInFlight]=useState(false);
  const [active, setActive] = useState(false), [count, setCount] = useState(0), [notice, setNotice] = useState('');
  const [report, setReport] = useState<BattleResult | null>(null), [viewReport, setViewReport] = useState(false);
  const [reward,setReward]=useState<MapReward|null>(null);
  const continueAfterPlayback=useRef<(() => void)|null>(null);
  const playbackComplete=useCallback(()=>{const next=continueAfterPlayback.current;continueAfterPlayback.current=null;next?.();},[]);
  const runIdentity=useRef<{realmId:string;epoch:number;generation:number}|null>(null);
  const running = useRef(false), stopped = useRef(true);
  useEffect(() => { runIdentity.current=null; setActive(false); setReport(null); setViewReport(false); setReward(null); setCount(0); stopped.current = true; }, [realmId, epoch, sync.generation]);
  useEffect(() => {
    const identity=runIdentity.current;
    if (!active || !identity || identity.realmId!==realmId || identity.epoch!==epoch || identity.generation!==sync.generation) return;
    const startEpoch=identity.epoch;
    let cancelled = false, timer: ReturnType<typeof setTimeout> | undefined;
    stopped.current = false;
    async function step() {
      if (cancelled || stopped.current || running.current) return;
      const snapshot = syncClient.getSnapshot(), before = useGameStore.getState().player;
      if (snapshot.pending || before.mapProgress.currentMapNodeId !== realmId || before.stamina.current + before.stamina.reserve < MAP_CONFIG.exploreCost) {
        setActive(false); setNotice('精力不足或尚有待核对事务，自动历练已停止。'); return;
      }
      running.current = true;setInFlight(true);
      let receipt: ExploreDetail | undefined;
      const receive = (event: Event) => {
        const response = (event as CustomEvent<SyncResponse>).detail;
        if (cancelled || stopped.current || isBackgroundReceipt(response)) return;
        const value = response.actionResults.find(r => !!r && typeof r === 'object' && 'kind' in r && r.kind === 'autoRun');
        if (value && typeof value === 'object' && 'battles' in value && Array.isArray(value.battles)) { receipt = value as ExploreDetail; claimReceipt(value); }
      };
      window.addEventListener('xianxia-sync-results', receive);
      try {
        const result = await settledLocalAction(useGameStore.getState().mapAction({ type: 'autoRun', realmId }));
        if (result.pending) await syncClient.syncNow();
        if (cancelled || startEpoch !== useGameStore.getState().inventorySaveEpoch || snapshot.generation !== syncClient.getSnapshot().generation) return;
        const detail = result.detail ?? receipt, battle = detail?.battles[0]?.report;
        if (!detail || !battle) { setActive(false); setNotice(result.pending ? '结果尚未确认，自动历练已停止，请核对原请求。' : result.message); return; }
        setReport(battle); setReward(detail.reward); setViewReport(true); setCount(n => n + 1); setNotice(detail.text);
        if (battle.winnerSide ? battle.winnerSide !== 'ally' : battle.winner !== 'player') { setActive(false); stopped.current = true; return; }
        continueAfterPlayback.current=()=>{
          if (!cancelled && !stopped.current) timer=setTimeout(()=>void step(),1200);
        };
      } catch { if (!cancelled) { setActive(false); setNotice('结果尚未确认，自动历练已停止。'); } }
      finally { running.current = false;setInFlight(false); window.removeEventListener('xianxia-sync-results', receive); }
    }
    void step();
    return () => { if (running.current) leaveBattleScene(); cancelled = true; stopped.current = true; continueAfterPlayback.current=null; if(timer)clearTimeout(timer); };
  }, [active, realmId, epoch, sync.generation]);
  return <section className="auto-expedition" aria-label="自动历练">
    <SealButton variant={active ? 'ink' : 'jade'} disabled={!active && (inFlight || sync.pending > 0 || p.stamina.current + p.stamina.reserve < MAP_CONFIG.exploreCost)} onClick={() => { if (active) { stopped.current = true; setActive(false); } else { runIdentity.current={realmId,epoch,generation:sync.generation};setViewReport(false); setActive(true); } }}>{active ? '停止自动历练' : '开启自动历练'}</SealButton>
    <p>每场消耗 {MAP_CONFIG.exploreCost} 精力，不消耗扫荡令。每场战斗播放结束后自动迎战下一场，失利或精力不足时停止。</p>
    {(active || count > 0) && <p role="status">已历练 {count} 场 · {notice || '正在迎战…'}</p>}
    {report && !active && <SealButton variant="ink" onClick={() => setViewReport(true)}>查看最近战报</SealButton>}
    <BattleReportModal key={count} reward={reward} onPlaybackComplete={playbackComplete} closeLabel={active?'停止自动历练并关闭':'关闭'} report={viewReport ? report : null} scene={{id:`map.${realmId}`,kind:'battle'}} title="自动历练战报" settlementNote={active?'播放结束后自动继续；关闭可停止自动历练。':'战斗已结算，回放不会重复发奖。'} onClose={()=>{stopped.current=true;continueAfterPlayback.current=null;setActive(false);setViewReport(false);}} />
  </section>;
}
