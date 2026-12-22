import { ConfirmDialog } from '../game/ConfirmButton';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { PuzzleResult } from './PuzzleResult';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  TRAVEL as C,
  travelState,
  travelFate,
  travelChoices,
  currentEvent,
  canPlayTier,
  realmMeets,
  type SyncResponse,
  type TravelCommand,
  type Puzzle,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { ScrollModal } from '../game';
import { PuzzleArt, PuzzleBoard, Tiers, targetText } from './Puzzle';
import { RecordBoard, RecordLine } from './PuzzleRecords';
import { usePuzzleMotion } from './puzzleMotion';
import { useBattleScene } from '../../services/receiptClaims';
export function TravelEntry() {
  const [open, set] = useState(false);
  const player = useGameStore((s) => s.player);
  useBattleScene(open);
  if (!realmMeets(player, C.zones[0].realm)) return null;
  const active = !!player.travel?.active;
  const label = active ? '继续游历' : '云游四方';
  return (
    <>
      <dd className="atlas-travel">
        <GameButton skin="custom" type="button" className="ct-entry" aria-label={label} aria-haspopup="dialog"
          aria-expanded={open} title={label} onClick={() => set(true)}>
          <img src="/assets/cloud-travel/skiff.svg" alt="" />
          {active ? '续游' : '云游'}
        </GameButton>
      </dd>
      <ScrollModal
        scene
        className="ct-dialog"
        closePosition="top-right"
        open={open}
        title="云游四方"
        onClose={() => set(false)}
      >
        <Travel />
      </ScrollModal>
    </>
  );
}
function Travel() {
  const player = useGameStore((s) => s.player),
    t = travelState(player),
    a = t.active,
    q = a?.puzzle;
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [zone, setZone] = useState(a?.zone ?? t.recent[0]?.zone ?? 0),
    [tier, select] = useState(0),
    [history, log] = useState<'' | 'log' | 'records'>(''),
    [confirm, ask] = useState<'finish' | 'abandon' | null>(null),
    [error, warn] = useState(''),
    [now, tick] = useState(syncClient.now);
  const { motion, replay, reveal, stop } = usePuzzleMotion();
  const pending = useRef<{ puzzle: Puzzle; cell: number; requestId: string } | null>(null);
  const display = motion?.puzzle ?? q;
  const needsRetry = !status.busy && syncClient.hasUnsettledAction();
  const busy = status.busy || !status.authenticated || needsRetry;
  useEffect(() => {
    if (!q) return;
    tick(syncClient.now());
    const timer = setInterval(() => {
      const time = syncClient.now();
      tick(time);
      if (time >= q.deadline && !busy) {
        clearInterval(timer);
        void syncClient.syncNow();
      }
    }, 90);
    return () => clearInterval(timer);
  }, [q?.deadline, busy]);
  useEffect(() => {
    const listen = (e: Event) => {
      const response = (e as CustomEvent<SyncResponse>).detail;
      if (response.qiActionCommit?.requestId !== pending.current?.requestId) return;
      for (const r of response.actionResults)
        if (pending.current && r && typeof r === 'object' && 'waves' in r && Array.isArray(r.waves)) {
          const { puzzle, cell } = pending.current;
          pending.current = null;
          replay(puzzle, cell, r.waves);
        }
    };
    window.addEventListener('xianxia-sync-results', listen);
    return () => window.removeEventListener('xianxia-sync-results', listen);
  }, [replay]);
  function send(command: TravelCommand) {
    const r = syncClient.queue({ kind: 'travel', seq: t.seq, command });
    warn(r?.ok ? '' : (r?.message ?? '请先登录'));
    if (r?.ok) {
      ask(null);
      if (command.type === 'input' && q) {
        const requestId = syncClient.getPendingRequestId();
        if (q.game < 2 && requestId) pending.current = { puzzle: q, cell: command.cell, requestId };
        if (q.game === 2) reveal(q, command.cell);
      } else {
        select(0);
        pending.current = null;
        stop();
      }
    }
  }
  const z = C.zones[a?.zone ?? zone],
    e = a ? currentEvent(a) : -1,
    g = a?.game ?? null,
    st = player.stamina;
  return (
    <div className={display ? 'ct-travel ct-match' : 'ct-travel'}>
      {!display && a?.settlement && g !== null && (
        <PuzzleResult key={t.seq} game={g} {...a.settlement}
          playerKey={'travel:seen:' + status.playerNo} seq={t.seq} />
      )}
      {!display && (
        <>
          <PuzzleArt />
          <div
            className="ct-art"
            style={{
              backgroundImage:
                'linear-gradient(90deg,#112d31ee,transparent),url(/assets/battle/scenes/' + z.art + '.webp)',
            }}
          >
            <strong>{z.name}</strong>
            <span>
              精力 {st.current}/{st.dailyMax}　储蓄 {st.reserve}
            </span>
            <div className="ct-art-tabs">
              {history ? <GameButton skin="custom" onClick={() => log('')}>返回</GameButton> : <>
                <GameButton skin="custom" onClick={() => log('log')}>游历录</GameButton>
                <GameButton skin="custom" onClick={() => log('records')}>小游戏纪录</GameButton>
              </>}
            </div>
          </div>
          <div className="ct-daily">
            <span>
              追加 {t.extra}/{C.extraLimit}
            </span>
            <span>
              普通仙缘 {t.normal}/{C.normalLimit}
            </span>
            <span>高难仙缘 +{t.hard}</span>
          </div>
        </>
      )}
      {history === 'records' && !display ? <RecordBoard records={t.records} /> : history && !display ? (
        <>
          <h3>
            已游历 {t.trips} 趟 · 发现 {t.seen.length}/{C.events.length} 类奇遇
          </h3>
          {t.recent.map((r, i) => (
            <div className="ct-record" key={i}>
              {C.zones[r.zone].name} · {r.path.map((id) => C.events[id].name).join(' › ')}
              <p>
                {r.result}　{r.loot.join('、')}
              </p>
            </div>
          ))}
        </>
      ) : !a ? (
        <>
          <div className="ct-selector">
            {C.zones.map((v, i) => (
              <GameButton skin="custom"
                key={i}
                aria-pressed={i === zone}
                disabled={!realmMeets(player, v.realm)}
                onClick={() => setZone(i)}
              >
                {v.name}
                {!realmMeets(player, v.realm) && ' · 练气开放'}
              </GameButton>
            ))}
          </div>
          <p>{zone ? '循灵泉入谷，寻古修洞府与一品灵材。' : '穿林访友，采集灵材，或在溪边发现古修洞府。'}</p>
          <GameButton skin="primary" fit
            className="ct-primary"
            disabled={busy || st.current + st.reserve < C.cost}
            onClick={() => send({ type: 'start', zone })}
          >
            {st.current + st.reserve < C.cost ? '精力不足' : '出发 · ' + C.cost + ' 精力'}
          </GameButton>
        </>
      ) : (
        <>
          {display ? (
            <PuzzleBoard
              p={display}
              now={now}
              busy={busy}
              input={(cell) => send({ type: 'input', cell })}
              motion={motion}
            />
          ) : (
            <>
              <h3>
                第 {a.path.length} 段　{C.events[e].name}
                {e === 3 && !a.result && ' · 第 ' + (a.turn + 1) + ' 个岔口'}
              </h3>
              {e === 0 && !a.result ? (
                <div className="ct-foe">
                  <img src={z.portrait} alt={z.enemy} />
                  <div><strong>{z.enemy}</strong><p>{a.line}</p></div>
                </div>
              ) : <p>{a.result || a.line}</p>}
              {a.loot.length > 0 && <div className="ct-loot">本趟已得　{a.loot.join('、')}</div>}
              <fieldset disabled={busy}>
                {a.result ? (
                  <>
                    {a.next !== null && (
                      <GameButton skin="primary" fit className="ct-primary" onClick={() => send({ type: 'continue' })}>
                        循迹而去 · {C.events[a.next].name}（免费）
                      </GameButton>
                    )}
                    {a.next === null && st.current + st.reserve >= C.cost && (
                      <GameButton skin="primary" fit className="ct-primary" onClick={() => send({ type: 'again' })}>
                        再游历一次 · {C.cost} 精力
                      </GameButton>
                    )}
                    <GameButton skin="link" fit className="ct-link" onClick={() => a.next === null ? send({ type: 'finish' }) : ask('finish')}>
                      回程
                    </GameButton>
                  </>
                ) : g !== null ? (
                  <>
                    <h3>
                      {C.games[g].name} · {C.durationMs / 60000} 分钟
                    </h3>
                    <p>{C.games[g].rule}</p>
                    {g < 2 ? (
                      <Tiers game={g} tier={tier} select={select} locked={(i) => !canPlayTier(t, g, i)} />
                    ) : (
                      <p>{targetText(g, 0)}</p>
                    )}
                    <RecordLine records={t.records} game={g} tier={tier} />
                    <small>暂离后继续计时，可从「继续游历」返回。</small>
                    <GameButton skin="primary" fit className="ct-primary" onClick={() => send({ type: 'begin', tier })}>
                      开始挑战 ·{' '}
                      {travelFate(t, tier)
                        ? '通关随机得 ' + travelFate(t, tier) + ' 仙缘或 1小时闭关令'
                        : '普通仙缘已满，通关得 1小时闭关令'}
                    </GameButton>
                  </>
                ) : (
                  <div className="ct-selector">
                    {travelChoices(a).map((v, option) => (
                      <GameButton skin="custom" key={option} onClick={() => send({ type: 'choose', option })}>
                        {v}
                      </GameButton>
                    ))}
                  </div>
                )}
              </fieldset>
            </>
          )}
          {(!a.result || motion) && (
            <GameButton skin="link" fit className="ct-link" disabled={!!motion} onClick={() => ask('abandon')}>
              {display ? '放弃本局' : '放弃本趟'}
            </GameButton>
          )}
          {confirm && <ConfirmDialog title="提前回程" label="确认回程" risk="change"
            resetKey={t.seq} disabled={busy || (confirm === 'abandon' ? !!a.result : a.next === null)}
            onCancel={() => ask(null)} onConfirm={() => send({ type: confirm })}>
            {confirm === 'finish' && a.next !== null
              ? <p>回程将放弃免费奇遇「{C.events[a.next].name}」，本趟无法再续。</p>
              : <p>本段进度将丢失，无法继续挑战或领取未得奖励。{a.artifactEligible && '本趟不计入法宝游历进度。'}</p>}
            <p><strong>已花费的 {C.cost} 点精力不退还。</strong>本趟已获得的奖励保留。</p>
          </ConfirmDialog>}
        </>
      )}
      {(error || needsRetry || !status.authenticated || status.message.startsWith('travel_')) && (
        <ActionStatus role="alert">
          {error || (needsRetry ? '上次操作尚未确认，请重新同步。' : status.message.startsWith('travel_') ? '游历进度已更新，请重新选择。' : status.message)}
          <GameButton skin="link" fit
            className="ct-link"
            onClick={() => {
              warn('');
              void syncClient.syncNow();
            }}
          >
            重新同步
          </GameButton>
        </ActionStatus>
      )}
    </div>
  );
}
