import { ConfirmDialog } from '../components/game/ConfirmButton';
import { GameButton } from '../components/game/GameButton';
import { ActionNotice } from '../components/game/ActionNotice';
import { ScrollArea } from '../components/phone/PhonePages';
import { useEffect, useState, type Ref } from 'react';
import {
  resourceUnits, SYSTEM_CONFIG, getSystemAttention, getSystemItem, getSystemActivity, type SystemCategoryId,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { GameBackButton, ScrollModal } from '../components/game';
import { Coin, CoinIcon, FretRule, systemArtVars, SpriteFigure, useSystem, useSystemSubmit } from '../components/system/systemBits';
import { SubsystemGrid } from '../components/system/SubsystemPanel';
import { DrawPanel } from '../components/system/DrawPanel';
import { RecyclePanel } from '../components/system/RecyclePanel';
import { TaskPanel, type SystemPanelId } from '../components/system/TaskPanel';
import { itemLabel, systemGuidance } from '../lib/systemPresentation';
import './system.css';
import { CheckinCalendar } from '../components/system/CheckinCalendar';

const PANELS: { id: SystemPanelId; name: string; sub: string }[] = [
  { id: 'subsystems', name: '子系统', sub: '资源 · 战斗 · 辅助 · 任务' },
  { id: 'draw', name: '天机抽奖', sub: '碎片 · 经验 · 物资' },
  { id: 'recycle', name: '系统回收', sub: '修为 · 灵石' },
];

/** 系统入口跳转意图：小精灵或任务可直接指定打开的面板。 */
let pendingPanel: { panel: SystemPanelId; category?: SystemCategoryId } | null = null;
export function openSystemAt(panel: SystemPanelId, category?: SystemCategoryId) {
  pendingPanel = { panel, category };
}

function Guidance({ onCheckin, busy }: { onCheckin: () => void; busy: boolean }) {
  const { player, sys } = useSystem();
  const guide = systemGuidance(player);
  const attention = getSystemAttention(player);
  const activity = getSystemActivity(player);
  const todo = [
    attention.free && '免费十连可用',
    attention.claims > 0 && `${attention.claims} 个子系统可领取`,
    attention.synth > 0 && `${attention.synth} 个子系统可合成`,
    attention.chests > 0 && `${attention.chests} 个活跃宝箱待开`,
  ].filter(Boolean) as string[];
  return (
    <section className="sys-guide" aria-label="系统指引">
      <div className="sys-guide-avatar" aria-hidden="true"><SpriteFigure talking /></div>
      <div className="sys-guide-bubble">
        <p className="sys-guide-realm"><b>{guide.realmName}</b> · 今日活跃 <b>{activity}</b>/{SYSTEM_CONFIG.activity.max}</p>
        <details className="sys-hints"><summary>修行建议</summary><ol className="sys-guide-steps">
          {guide.steps.map((s, i) => <li key={i}>{s}</li>)}
        </ol></details>
        {(guide.alerts.length > 0 || todo.length > 0) && (
          <p className="sys-guide-todo">
            {[...guide.alerts, ...todo].map((t) => <span key={t}>{t}</span>)}
          </p>
        )}
      </div>
      <GameButton skin="custom" type="button" className={`sys-btn is-gold sys-guide-checkin${sys.daily.checkin ? '' : ' is-pulse'}`} disabled={busy || sys.daily.day < 0} onClick={onCheckin}>
        {sys.daily.checkin ? '今日已签到' : '签到'}
      </GameButton>
    </section>
  );
}

function Wallet({ onOpenChest }: { onOpenChest: (item: 'bloodChest' | 'artifactChest') => void }) {
  const { sys, player } = useSystem();
  return (
    <div className="sys-wallet" aria-label="系统资产">
      <Coin kind="fate" value={player.immortalFate} label="仙缘" />
      <Coin kind="spiritStone" value={resourceUnits(player.resources.spiritStone)} label="灵石" />
      <Coin kind="gold" value={sys.points.gold} label="金色系统点" />
      <Coin kind="exp" value={sys.exp} label="系统经验" />
      <Coin kind="task" value={sys.taskPoints} label="任务点" />
      <Coin kind="card" value={sys.items.claimCard} label="领取次数卡" />
      {(['bloodChest', 'artifactChest'] as const).map((id) => sys.items[id] > 0 && (
        <GameButton skin="custom" key={id} type="button" className={`sys-coin is-${id} is-button`} onClick={() => onOpenChest(id)} title={`开启${getSystemItem(id)?.name}`}>
          <CoinIcon kind={id} /><span>{getSystemItem(id)?.name}</span><b>{sys.items[id]}</b>
        </GameButton>
      ))}
    </div>
  );
}

function ChestDialog({ item, onClose, submit, busy }: { busy: boolean; item: 'bloodChest' | 'artifactChest' | null; onClose: () => void; submit: ReturnType<typeof useSystemSubmit>['submit'] }) {
  const [pick, setPick] = useState<string | null>(null);
  const { sys } = useSystem();
  const cfg = item ? getSystemItem(item) : undefined;
  return (
    <ScrollModal open={!!item} title={cfg ? `开启${cfg.name}` : ''} onClose={onClose} className="sys-modal">
      {cfg && item && (
        <>
          <p className="sys-modal-tip">{cfg.brief}</p>
          <ul className="sys-pick-grid">
            {cfg.picks?.map((id) => (
              <li key={id}>
                <GameButton skin="custom" type="button" className="sys-pick" disabled={busy} onClick={() => setPick(id)}>
                  <span className="sys-pick-orb" aria-hidden="true" />{itemLabel(id)}
                </GameButton>
              </li>
            ))}
          </ul>
          {pick && <ConfirmDialog title="核对自选材料" label="确认开箱" risk="change" resetKey={item + pick}
            disabled={busy || !sys.items[item]} onCancel={() => setPick(null)}
            onConfirm={async () => {
              setPick(null);
              await submit({ type: 'openChest', item, pick });
              onClose();
            }}>
            <p>消耗 {cfg.name} ×1，获得 <strong>{itemLabel(pick)} ×{cfg.amount}</strong>。</p>
            <p>本箱只能选择一种材料。开启后无法改选，宝箱不返还。</p>
          </ConfirmDialog>}
        </>
      )}
    </ScrollModal>
  );
}

export function SystemPage({ backRef }: { backRef: Ref<HTMLButtonElement> }) {
  const setTab = useGameStore((s) => s.setActiveTab);
  const { submit, busy, notice, clearNotice } = useSystemSubmit();
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(clearNotice, 2600);
    return () => window.clearTimeout(t);
  }, [notice, clearNotice]);
  const [panel, setPanel] = useState<SystemPanelId>(pendingPanel?.panel ?? 'subsystems');
  const [category, setCategory] = useState<SystemCategoryId>(pendingPanel?.category ?? 'resource');
  const [calendar, setCalendar] = useState(false);
  const [chest, setChest] = useState<'bloodChest' | 'artifactChest' | null>(null);
  useEffect(() => { pendingPanel = null; }, []);
  const { player } = useSystem();
  const attention = getSystemAttention(player);
  const goPanel = (p: SystemPanelId | 'resource') => {
    if (p === 'resource') { setPanel('subsystems'); setCategory('resource'); }
    else setPanel(p);
  };
  return (
    <div className="sys-page" data-panel={panel} style={systemArtVars()}>
      <div className="sys-sky" aria-hidden="true">
        <span className="sys-sky-stars" />
        <span className="sys-sky-chart" />
      </div>
      <header className="sys-header">
        <GameBackButton ref={backRef} onClick={() => setTab('cultivate')} />
        <div className="sys-title">
          <span className="sys-title-seal" aria-hidden="true">天</span>
          <h2>天机系统</h2>
        </div>
        <Wallet onOpenChest={setChest} />
      </header>

      <Guidance busy={busy} onCheckin={() => setCalendar(true)} />

      <nav className="sys-tabs" role="tablist" aria-label="系统模块">
        {PANELS.map((p) => (
          <GameButton skin="custom" key={p.id} type="button" role="tab" aria-selected={panel === p.id}
            className={`sys-tab${panel === p.id ? ' is-active' : ''}`} onClick={() => setPanel(p.id)}>
            <b>{p.name}</b><small>{p.sub}</small>
            {p.id === 'draw' && attention.free && <i className="sys-dot" aria-label="有免费十连" />}
            {p.id === 'subsystems' && (attention.claims + attention.synth + attention.chests) > 0 && <i className="sys-dot" aria-label="有待处理项" />}
          </GameButton>
        ))}
      </nav>

      <div className="sys-body">
        {panel === 'subsystems' && (
          <div className="sys-subsystems">
            <nav className="sys-cats" aria-label="子系统分类">
              {SYSTEM_CONFIG.categories.map((c) => (
                <GameButton skin="custom" key={c.id} type="button" aria-pressed={category === c.id}
                  className={`sys-cat${category === c.id ? ' is-active' : ''}`} onClick={() => setCategory(c.id)}>
                  <b>{c.name}</b>
                  {c.id === 'special' && attention.chests > 0 && <i className="sys-dot" aria-label="有活跃宝箱可领取" />}
                </GameButton>
              ))}
            </nav>
            <div className="sys-cat-body">
              <FretRule>{SYSTEM_CONFIG.categories.find((c) => c.id === category)?.name}</FretRule>
              <ScrollArea label={SYSTEM_CONFIG.categories.find(c => c.id === category)!.name} key={category}>{category === 'special'
                ? <TaskPanel onCheckin={() => setCalendar(true)} submit={submit} busy={busy} goPanel={goPanel} />
                : <SubsystemGrid category={category} submit={submit} busy={busy} />}</ScrollArea>
            </div>
          </div>
        )}
        {panel === 'draw' && <ScrollArea label="天机抽奖"><DrawPanel submit={submit} busy={busy} /></ScrollArea>}
        {panel === 'recycle' && <ScrollArea label="系统回收"><RecyclePanel submit={submit} busy={busy} /></ScrollArea>}
      </div>

      <ActionNotice message={notice?.text} tone={notice?.ok ? 'jade' : 'cinnabar'} eventKey={notice ?? undefined}/>
      {calendar && <CheckinCalendar busy={busy} submit={submit} onClose={() => setCalendar(false)} />}
      <ChestDialog key={chest} busy={busy} item={chest} onClose={() => setChest(null)} submit={submit} />
    </div>
  );
}
