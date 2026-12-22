import { DesktopScrollArea } from '../phone/PhonePages';
import { GameButton } from '../game/GameButton';
import { moduleUnlocked } from '@xianxia/shared';
import { useState } from 'react';
import {
  SYSTEM_CONFIG, getActivityChestReward, getSystemActivity, getSystemTasks, type SystemCommand,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { Emblem, FretRule, Stepper, useSystem } from './systemBits';
import { systemArt, taskDestination } from '../../lib/systemPresentation';

type Submit = (command: SystemCommand) => Promise<unknown>;
export type SystemPanelId = 'subsystems' | 'draw' | 'recycle';

function ActivityTrack({ submit, busy }: { submit: Submit; busy: boolean }) {
  const { player, sys } = useSystem();
  const activity = getSystemActivity(player);
  const max = SYSTEM_CONFIG.activity.max;
  const chestArt = systemArt('chestClosed'), openArt = systemArt('chestOpen');
  return (
    <div className="sys-activity" aria-label={`今日活跃 ${activity}/${max}`}>
      <div className="sys-activity-head">
        <span>今日活跃</span>
        <b>{activity}</b><small>/ {max}</small>
      </div>
      <div className="sys-activity-track">
        <span className="sys-activity-fill" style={{ width: `${activity / max * 100}%` }} />
        {SYSTEM_CONFIG.activity.chests.map((chest, i) => {
          const reward = getActivityChestReward(player, i)!;
          const claimed = sys.daily.chests.includes(i);
          const ready = activity >= chest.threshold && !claimed;
          return (
            <GameButton skin="custom" key={i} type="button" style={{ left: `${chest.threshold / max * 100}%` }}
              className={`sys-chest${ready ? ' is-ready' : ''}${claimed ? ' is-claimed' : ''}`}
              disabled={busy || !ready}
              title={`灵石 ${reward.spiritStones} · 任务点 ${reward.taskPoints}`}
              onClick={() => void submit({ type: 'activityChest', index: i })}>
              {(claimed ? openArt : chestArt) ? <img src={(claimed ? openArt : chestArt)!} alt="" /> : <span className="sys-chest-box" aria-hidden="true" />}
              {ready && <i className="sys-dot" aria-hidden="true" />}
              <span className="sys-chest-label">{chest.threshold}</span>
              <span className="sr-only">{claimed ? '已领取' : ready ? '可领取' : '未达成'}：灵石 {reward.spiritStones}，任务点 {reward.taskPoints}</span>
            </GameButton>
          );
        })}
      </div>
    </div>
  );
}

export function TaskPanel({ submit, busy, goPanel, onCheckin }: { onCheckin: () => void; submit: Submit; busy: boolean; goPanel: (p: SystemPanelId | 'resource') => void }) {
  const { player, sys } = useSystem();
  const setTab = useGameStore((s) => s.setActiveTab);
  const tasks = getSystemTasks(player);
  const [qty, setQty] = useState(10);
  const shop = SYSTEM_CONFIG.shop[0];
  const buy = Math.max(1, Math.min(qty, sys.taskPoints || 1));
  return (
    <div className="sys-special">
      <article className="sys-board">
        <header className="sys-board-head">
          <Emblem id="tasks" tier="gold" />
          <div><h4>系统任务</h4></div>
        </header>
        <ActivityTrack submit={submit} busy={busy} />
        <FretRule>今日任务</FretRule>
        <DesktopScrollArea label="今日任务"><ul className="sys-tasks">
          {tasks.map(({ task, lock, progress, done, points, focus }) => {
            const dest = taskDestination(task);
            return (
              <li key={task.id} className={`${done ? 'is-done' : ''}${lock ? ' is-locked' : ''}`}>
                <span className="sys-task-seal" aria-hidden="true">{done ? '成' : points}</span>
                <div className="sys-task-body">
                  <h5>{task.name}{focus && <em className="sys-tag">本境新开</em>}</h5>
                  <p>{lock ?? task.desc}</p>
                </div>
                <span className="sys-task-progress">{Math.min(progress, task.target)}/{task.target}</span>
                <span className="sys-task-points">+{points}</span>
                {task.kind === 'checkin' ? (
                  <GameButton skin="custom" type="button" className="sys-btn is-gold" disabled={busy} onClick={onCheckin}>{done ? '月历' : '签到'}</GameButton>
                ) : !done && !lock && dest && (!dest.tab || moduleUnlocked(player, dest.tab)) ? (
                  <GameButton skin="custom" type="button" className="sys-btn is-ghost" onClick={() => dest.tab ? setTab(dest.tab) : dest.panel && goPanel(dest.panel)}>前往</GameButton>
                ) : <span className="sys-task-gap" />}
              </li>
            );
          })}
        </ul></DesktopScrollArea>
      </article>
      <article className="sys-board is-shop">
        <header className="sys-board-head">
          <Emblem id="shop" tier="gold" />
          <div><h4>任务商店</h4><p>1 任务点兑 1 仙缘</p></div>
        </header>
        <div className="sys-shop-item">
          <span className="sys-fate-orb" aria-hidden="true">缘</span>
          <div>
            <h5>{shop.name}</h5>
            <p>{shop.brief}</p>
            <p className="sys-muted">持有任务点 {sys.taskPoints} · 持有仙缘 {player.immortalFate}</p>
          </div>
          <div className="sys-shop-buy">
            <Stepper label="兑换数量" value={buy} max={Math.floor(sys.taskPoints / shop.price)} onChange={setQty} />
            <GameButton skin="custom" type="button" className="sys-chip" onClick={() => setQty(Math.max(1, sys.taskPoints))}>全部</GameButton>
            <GameButton skin="custom" type="button" className="sys-btn is-gold" disabled={busy || sys.taskPoints < buy * shop.price}
              onClick={() => void submit({ type: 'shop', item: 'immortalFate', quantity: buy })}>
              兑换 {buy}
            </GameButton>
          </div>
        </div>
      </article>
    </div>
  );
}
