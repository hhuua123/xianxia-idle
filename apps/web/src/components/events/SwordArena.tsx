import { GameButton } from '../game/GameButton';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  TRIAL_CONFIG, battlePortraitPath, getArenaLadder, getItemConfig, getRealmConfig, getSectConfig, getSkillConfig,
  realmMeets, type PlayerState, type SectId, type TrialDetail,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { claimReceipt, currentBattleScene, isBackgroundReceipt, useBattleScene } from '../../services/receiptClaims';
import { BattleReportModal, GameBackButton, SealButton } from '../game';
import { useActionNotice } from '../game/ActionNotice';
import './sword-arena.css';

const { stages, projections } = TRIAL_CONFIG.arena;
function firstOpponent(p: PlayerState, index: number) {
  const wins = p.trials.arenaWins?.[stages[index].realmId];
  return projections.find(e => !wins?.includes(e.sectId)) ?? projections[0];
}

export function SwordArena({ onBack }: { onBack: () => void }) {
  const p = useGameStore(s => s.player);
  const epoch = useGameStore(s => s.inventorySaveEpoch);
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [index, setIndex] = useState(() => Math.max(0, stages.filter(s => realmMeets(p, s.realmId)).length - 1));
  // 本境六派都胜过后，首胜页已无事可做，直接进连破。
  const [ladderMode, setLadderMode] = useState(() => p.trials.arenaWins?.[stages[index].realmId]?.length === projections.length);
  const [selected, setSelected] = useState(() => firstOpponent(p, index));
  const [result, setResult] = useState<TrialDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [, notice] = useActionNotice('');
  const inFlight = useRef(false);
  const stage = stages[index];
  const { realmId, title, reward } = stage;
  const ladder = getArenaLadder(p, realmId);
  const { sectId, enemy } = ladderMode ? ladder.projection : selected;
  const goal = ladder.milestones.find(m => !m.claimed);
  const trial = result?.trial;
  const climb = trial?.type === 'arenaLadder' ? trial : null;
  const wins = p.trials.arenaWins?.[realmId] ?? [];
  const cleared = wins.includes(sectId);
  const locked = !realmMeets(p, realmId);
  const equipped = p.equippedTitleId === title;
  const earned = p.unlockedTitleIds.includes(title);
  const past = !locked && p.realm.realmId !== realmId;
  const disabled = busy || syncClient.hasBlockingWrite();
  const sectName = (id: SectId) => getSectConfig(id)!.name;
  // 连破时对手随战果更换，场景只认模式与境界，免得把刚收到的战报当成过期。
  useBattleScene(ladderMode ? `sword-ladder:${realmId}` : `sword:${realmId}:${sectId}`);
  useEffect(() => { setResult(null); }, [epoch, sync.generation]);

  async function challenge() {
    if (disabled || locked || (ladderMode ? ladder.complete : cleared) || inFlight.current) return;
    const scene = currentBattleScene();
    inFlight.current = true;
    setBusy(true);
    let receipt: TrialDetail | undefined;
    try {
      const { confirmed, feedback } = await confirmProgressionAction(
        () => useGameStore.getState().worldAction(ladderMode
          ? { type: 'arenaLadder', realmId, streak: ladder.streak } : { type: 'arena', realmId, sectId }),
        response => {
          if (isBackgroundReceipt(response)) return;
          const value = response.actionResults.at(-1) as TrialDetail | undefined;
          if (value?.trial?.type === (ladderMode ? 'arenaLadder' : 'arena') && value.trial.realmId === realmId && value.trial.sectId === sectId) {
            receipt = value;
            claimReceipt(value);
          }
        },
      );
      if (scene !== currentBattleScene() || epoch !== useGameStore.getState().inventorySaveEpoch ||
          sync.generation !== syncClient.getSnapshot().generation) return;
      if (confirmed && receipt?.report) setResult(receipt);
      else {
        const reason = syncClient.getSnapshot().message;
        notice(reason === 'inventory_full' ? '纳戒空间不足，整理后可再次挑战。'
          : reason === 'resource_overflow' ? '灵石或声望已达上限，未结算本场奖励。'
          : reason === 'arena_ladder_stale' ? '连破进度已更新，请重新挑战。'
          : reason === 'arena_first_win_claimed' ? '已领取本境该派的首胜奖励。'
          : feedback.message || '结果尚未确认，正在自动同步。', 'cinnabar');
      }
    } catch {
      if (scene === currentBattleScene()) notice('结果尚未确认，正在自动同步。', 'cinnabar');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <main className="sword-hall">
    <header className="sword-header">
      <GameBackButton label="返回山河图" onClick={onBack} />
      <h1>论剑台</h1>
      <span>不耗精力</span>
    </header>
    <div className="sword-inner">
      <section className="sword-court">
        <div className="sword-modes" role="group" aria-label="论剑方式">
          {[false, true].map(m => <GameButton skin="tab" fit key={String(m)} aria-pressed={ladderMode === m} disabled={busy}
            onClick={() => setLadderMode(m)}>{m ? '连破论剑' : '六派首胜'}<small>{m ? '不限次数' : '首胜有奖'}</small></GameButton>)}
        </div>
        <nav aria-label="论剑境界">{stages.map((s, i) =>
          <GameButton skin="tab" fit key={s.realmId} aria-pressed={i === index} disabled={busy}
            onClick={() => { setIndex(i); setSelected(firstOpponent(p, i)); }}>
            {getRealmConfig(s.realmId).name}
            <small>{!realmMeets(p, s.realmId) ? '未解锁' : ladderMode ? `最高 ${getArenaLadder(p, s.realmId).best}` : `${p.trials.arenaWins?.[s.realmId]?.length ?? 0}/${projections.length}`}</small>
          </GameButton>)}
        </nav>
        {ladderMode ? <div className="sword-honor">
          <div><small>第 {ladder.lap} 轮 · 败则退回本轮首位</small><h2>已连破 {ladder.streak} 人</h2></div>
          <span>最高纪录 <strong>{ladder.best}</strong></span>
        </div> : <div className="sword-honor">
          <div><small>{earned ? '六派尽破 · 已获称号' : past ? '跨境补战 · 不授称号' : '同境击败六派 · 获得称号'}</small>
            <h2>{title}</h2></div>
          {earned ?
            <SealButton variant="gold" disabled={equipped || disabled} onClick={async () => {
              const r = await settledLocalAction(useGameStore.getState().equipPlayerTitle(title));
              if (!r.ok) notice(r.message, 'cinnabar');
            }}>{equipped ? '已佩戴' : '佩戴称号'}</SealButton> : null}
          {past && !earned ? <span>仅可领取首胜奖励</span> : <span>佩戴后每轮修为 <strong>+{stage.perRound}</strong></span>}
        </div>}
        <div className="sword-roster" role="group" aria-label="六派投影">
          {projections.map((e, i) => {
            if (ladderMode) return <div key={e.sectId} aria-current={i === ladder.place ? 'step' : undefined}
              data-later={i > ladder.place || undefined}>
              <img src={battlePortraitPath(e.enemy.portrait)} alt={e.enemy.name} />
              <span>{sectName(e.sectId)}</span>
              {i < ladder.place && <b>胜</b>}
            </div>;
            const won = wins.includes(e.sectId);
            return <GameButton skin="custom" key={e.sectId} aria-pressed={e === selected} disabled={busy}
              onClick={() => setSelected(e)} aria-label={`查看${sectName(e.sectId)}投影${won ? '，已击败' : ''}`}>
              <img src={battlePortraitPath(e.enemy.portrait)} alt={e.enemy.name} />
              <span>{sectName(e.sectId)}</span>
              {won && <b>胜</b>}
            </GameButton>;
          })}
        </div>
      </section>
      <section className="sword-scroll" aria-label="投影详情">
        <div className="sword-scene">
          <img src={`/assets/battle/scenes/sword_arena_${sectId}.webp`} alt="" />
          <img src={battlePortraitPath(enemy.portrait)} alt="" />
        </div>
        <div className="sword-profile">
          <h2><img src={`/assets/sects/sect_${sectId}.png`} alt="" />{sectName(sectId)}<small>{ladderMode
            ? `第 ${ladder.streak + 1} 位 · 功力 ${ladder.powerBp / 100}%` : `${getRealmConfig(realmId).name}后期 · 投影`}</small></h2>
          <p>{enemy.intro}</p>
          <ol aria-label="出招顺序">{enemy.activeSkillIds.map(id => <li key={id}>{getSkillConfig(id)?.name}</li>)}</ol>
          {ladderMode ? <div className="sword-loot">
            <h3>{goal ? `首次连破 ${goal.wins} 人 · 还差 ${goal.wins - ladder.streak} 人` : '里程奖励已全部领取'}</h3>
            {goal ? <><span>灵石 <b>{goal.spiritStones}</b></span><span>声望 <b>{goal.reputation}</b></span></>
              : <span>继续挑战可刷新最高纪录</span>}
          </div> : <div className="sword-loot">
            <h3>{cleared ? '已获首胜奖励' : '首胜奖励'}</h3>
            <span>灵石 <b>{reward.spiritStones}</b></span><span>声望 <b>{stage.reputation}</b></span>
            {reward.items.map(item => {
              const def = getItemConfig(item.itemId)!;
              return <span key={item.itemId}><img src={def.icon} alt="" />{def.name} ×{item.quantity}</span>;
            })}
          </div>}
          <SealButton variant="jade" disabled={disabled || locked || (ladderMode ? ladder.complete : cleared)}
            aria-label={ladderMode ? `挑战第${ladder.streak + 1}位` : `论剑${sectName(sectId)}`} onClick={challenge}>
              {ladderMode && !locked ? ladder.complete ? '已登绝顶' : busy ? '交锋中…' : `挑战第 ${ladder.streak + 1} 位` : locked ? `达到${getRealmConfig(realmId).name}后解锁` : cleared ? '已击败' : busy ? '交锋中…' : '挑战投影'}
            </SealButton>
        </div>
      </section>
    </div>
    <BattleReportModal report={result?.report ?? null} title="论剑台战报"
      scene={{ id: `swordArena.${climb?.sectId ?? sectId}`, kind: 'trial' }} reward={result?.won ? result.reward : null}
      settlementNote={climb ? result!.won
        ? `已连破 ${climb.streak} 人${climb.record ? ' · 新纪录' : ''}${result!.reputation ? ` · 声望 +${result!.reputation}` : ''}`
        : `止步第 ${climb.rank} 位 · 退回第 ${climb.streak + 1} 位，可再战` : result?.won ? `声望 +${result.reputation}${result.title ? ' · 获得称号「' + result.title + '」' : ''}` : '未能取胜，可再战'}
      onClose={() => setResult(null)} />
  </main>;
}
