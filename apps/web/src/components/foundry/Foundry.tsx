import { useState } from 'react';
import {
  foundry,
  foundryState,
  foundryAccess,
  recastPlan,
  vesselTier,
  vessels,
  vesselPlan,
  refinedItem,
  getItemConfig,
  getXuanluState,
  elixirBoard,
  smithBoard,
  gardenWorkshopRemaining,
  type Workshop,
  type BattleResult,
} from '@xianxia/shared';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { claimReceipt, isBackgroundReceipt } from '../../services/receiptClaims';
import { useGameStore, type WorldCommand } from '../../stores/gameStore';
import { BattleReportModal, SealButton, ScrollModal } from '../game';
import { GameButton as Button } from '../game/GameButton';
import { ConfirmDialog } from '../game/ConfirmButton';
import './foundry.css';

type Op = Extract<WorldCommand, { type: 'foundry' }>['op'];
const item = (id: string) => getItemConfig(id)!;
const title = { alchemy: '丹道遗府', forging: '铸天遗府' };
const keeper = { alchemy: '守炉丹灵', forging: '镇鼎神将' };
const typeName = { alchemy: '炼丹炉', forging: '炼器鼎' };
const kinds = ['alchemy', 'forging'] as const;
const grades = ['一阶', '二阶', '三阶', '四阶'];
const materials = { wood: '灵木', herb: '灵草', iron: '玄铁', spiritStone: '灵石' };
const elements = '金木水火土';

export function Foundry({ vault = false, close }: { vault?: boolean; close: () => void }) {
  const p = useGameStore((s) => s.player),
    state = foundryState(p),
    job = state.job;
  const [kind, choose] = useState<Workshop>(vault ? 'alchemy' : (job?.kind ?? 'forging'));
  const [stage, level] = useState<0 | 1>(vault ? 0 : (job?.stage ?? (vesselTier(p, 'forging') >= 3 ? 1 : 0)));
  const [play, start] = useState(false),
    [confirm, ask] = useState(false),
    [busy, wait] = useState(false);
  const [notice, say] = useState(''),
    [report, show] = useState<BattleResult | null>(null);
  const row = foundry.stages[stage],
    plan = recastPlan(p, kind, stage),
    id = vesselPlan(kind, stage);
  const tier = vesselTier(p, kind),
    target = item(vessels[kind][stage + 2]);
  const has = state.learned.includes(id),
    held = p.inventory.some((e) => e.itemId === id);
  const gate = state.gates.includes(id),
    block = foundryAccess(p, stage);
  const floor = getXuanluState(p).maxFloor;
  const seconds = Math.ceil(gardenWorkshopRemaining(p, job?.remainingMs ?? 0) / 1000);
  const active = job?.kind === kind && job.stage === stage;
  const cost = [
    ...plan.basic.map((x) => ({ ...x, name: materials[x.id] })),
    ...plan.rare.map((x) => ({ ...x, name: refinedItem(x.i, x.j).name })),
    { ...plan.heart, name: item(foundry.heart).name },
  ];
  function reset() {
    start(false);
    say('');
    ask(false);
  }
  async function send(op: Op, moves?: number[]) {
    if (busy) return;
    wait(true);
    say('');
    ask(false);
    try {
      const serial = state.serial + 1;
      let battle: BattleResult | undefined;
      const result = await confirmProgressionAction(
        () =>
          useGameStore.getState().worldAction({
            type: 'foundry',
            kind,
            stage,
            serial,
            op,
            ...(moves && { moves }),
          }),
        (response) => {
          if (op !== 'guard' || isBackgroundReceipt(response)) return;
          const receipt = response.actionResults.at(-1) as { report?: BattleResult } | undefined;
          if (receipt?.report) {
            claimReceipt(receipt);
            battle = receipt.report;
          }
        },
      );
      if (!result.confirmed) {
        say(result.feedback.message);
        return;
      }
      if (battle) show(battle);
      if (op === 'solve') start(false);
      say(
        op === 'guard'
          ? ''
          : op === 'gift'
            ? '已领取地火精魄 ×' + row.gift
            : op === 'claim'
              ? target.name + '重铸完成'
              : op === 'start'
                ? '地火已燃，离线亦可重铸。'
                : '图纸已收入纳戒，请在「图纸」中学习。',
      );
    } catch {
      say('同步中断，请稍后查看炉鼎进度。');
    } finally {
      wait(false);
    }
  }
  return (
    <ScrollModal
      open
      scene
      title={vault ? '上古炉藏' : '本命炉鼎 · 重铸'}
      className="fd-shell"
      closePosition="top-right"
      onClose={close}
    >
      <fieldset disabled={busy || !!report}>
        {play ? (
          <Trial stage={stage} kind={kind} back={reset} solve={(moves) => send('solve', moves)} />
        ) : (
          <>
            <nav className="fd-tabs">
              {kinds.map((k) => (
                <Button
                  key={k}
                  skin="tab"
                  fit
                  aria-pressed={kind === k}
                  onClick={() => {
                    reset();
                    choose(k);
                    if (!vault) level(job?.kind === k ? job.stage : vesselTier(p, k) >= 3 ? 1 : 0);
                  }}
                >
                  {vault ? title[k] : typeName[k]}
                </Button>
              ))}
            </nav>
            <div className="fd-columns">
              <section className={'fd-art ' + kind}>
                <span>
                  {vault
                    ? title[kind] + ' · ' + ['第一重', '第二重'][stage]
                    : grades[stage + 2] + (tier === stage + 3 ? ' · 已认主' : ' · 重铸预览')}
                </span>
                <img src={target.icon} alt={target.name} />
                <h3>{target.name}</h3>
                <small>{target.description}</small>
              </section>
              <section className="fd-ledger">
                <div className="fd-tiers">
                  {([0, 1] as const).map((i) => (
                    <button
                      key={i}
                      aria-pressed={i === stage}
                      onClick={() => {
                        reset();
                        level(i);
                      }}
                    >
                      {vault ? ['第一重', '第二重'][i] : ['二阶升三阶', '三阶升四阶'][i]} ·{' '}
                      {['金丹', '元婴'][i]}
                    </button>
                  ))}
                </div>
                {vault ? (
                  <>
                    <div
                      className="fd-guardian"
                      style={{ backgroundImage: 'url(/assets/foundry/guard-' + kind + '.png)' }}
                    >
                      <b>{keeper[kind]}</b>
                      <span>{gate ? '已让路' : '守关战'}</span>
                    </div>
                    <strong>
                      {kind === 'alchemy' ? '五行归元' : '百炼成器'} · {stage ? '元婴期' : '金丹期'} · 玄炉
                      {row.floor}层
                    </strong>
                    <div className="fd-scroll">
                      <img src={item(id).icon} alt="" />
                      <div>
                        {item(id).name}
                        <small>首次破阵必得 · 失败不损失材料</small>
                      </div>
                    </div>
                    <SealButton
                      disabled={!!block || has || held}
                      onClick={() => {
                        say('');
                        if (gate) start(true);
                        else void send('guard');
                      }}
                    >
                      {has
                        ? '传承已习得'
                        : held
                          ? '已在纳戒中'
                          : block || (gate ? '进入试炼' : '挑战' + keeper[kind])}
                    </SealButton>
                    <div className="fd-gift">
                      {floor >= row.floor && !state.gifts.includes(stage) ? (
                        <Button skin="link" onClick={() => send('gift')}>
                          补领第{row.floor}层首通礼 · 地火精魄 ×{row.gift}
                        </Button>
                      ) : (
                        <small>
                          玄炉第七层起可得地火精魄 · 第{row.floor}层首通另赠 {row.gift} 枚
                        </small>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="fd-scroll">
                      <img src={tier ? item(vessels[kind][tier - 1]).icon : item(id).icon} alt="" />
                      <div>
                        {tier
                          ? grades[tier - 1] + ' · ' + item(vessels[kind][tier - 1]).name
                          : '向宗门长老购置二阶' + typeName[kind]}
                        <small>
                          {has
                            ? '重铸图纸已学会'
                            : held
                              ? '图纸已入纳戒，待学习'
                              : '图纸 · 玄炉秘境 › 上古炉藏 › ' + title[kind]}
                        </small>
                      </div>
                    </div>
                    <ul>
                      {cost.map((x) => (
                        <li key={x.name}>
                          <span>{x.name}</span>
                          <b data-short={!active && x.held < x.need}>
                            {active ? '已投入 ' : x.held.toLocaleString('zh-CN') + ' / '}
                            {x.need.toLocaleString('zh-CN')}
                          </b>
                        </li>
                      ))}
                    </ul>
                    <small>地火阵重铸 · {row.minutes} 分钟 · 必定成功</small>
                    {job && !active ? (
                      <SealButton
                        onClick={() => {
                          reset();
                          choose(job.kind);
                          level(job.stage);
                        }}
                      >
                        查看{typeName[job.kind]}重铸进度
                      </SealButton>
                    ) : active ? (
                      <SealButton disabled={seconds > 0} onClick={() => send('claim')}>
                        {seconds
                          ? '重铸中 · ' +
                            Math.floor(seconds / 60) +
                            ':' +
                            String(seconds % 60).padStart(2, '0')
                          : '取回' + target.name}
                      </SealButton>
                    ) : (
                      <SealButton disabled={!!plan.reason} onClick={() => ask(true)}>
                        {tier >= stage + 3 ? '已完成重铸' : plan.reason || '重铸' + target.name}
                      </SealButton>
                    )}
                  </>
                )}
              </section>
            </div>
          </>
        )}
      </fieldset>
      <p className="fd-notice" role="status">
        {report ? '' : busy ? '正在结算…' : notice}
      </p>
      {confirm && (
        <ConfirmDialog
          resetKey={id}
          title="地火重铸"
          label="确认重铸"
          risk="none"
          disabled={!!plan.reason || busy}
          onCancel={() => ask(false)}
          onConfirm={() => send('start')}
        >
          <p>
            消耗所列灵材，将{item(vessels[kind][stage + 1]).name}重铸为{target.name}
            。重铸期间不可使用，完成后请在此取回。
          </p>
        </ConfirmDialog>
      )}
      <BattleReportModal
        title="炉藏守关战"
        report={report}
        settlementNote={notice}
        onClose={() => show(null)}
      />
    </ScrollModal>
  );
}

function Trial({
  stage,
  kind,
  back,
  solve,
}: {
  stage: 0 | 1;
  kind: Workshop;
  back: () => void;
  solve: (moves: number[]) => void;
}) {
  const [moves, set] = useState<number[]>([]),
    [selected, pick] = useState(-1),
    [hint, tip] = useState('');
  const a = kind === 'alchemy',
    b = elixirBoard(stage, a ? moves : [])!,
    s = smithBoard(stage, a ? [] : moves)!;
  const { won, lost } = a ? b : s,
    limit = foundry.stages[stage].steps;
  function tap(i: number) {
    if (selected === i) {
      pick(-1);
      return;
    }
    if (selected < 0) {
      pick(i);
      return;
    }
    const next = [...moves, selected * 25 + i];
    if (!elixirBoard(stage, next)) {
      pick(i);
      tip('请交换上下或左右相邻的两格');
      return;
    }
    tip('');
    set(next);
    pick(-1);
  }
  return (
    <section className="fd-trial">
      <header>
        <Button skin="link" onClick={back}>
          ‹ 返回传承
        </Button>
        <h3>{a ? '五行归元' : '百炼成器'}</h3>
        <b>余 {limit - moves.length} 步</b>
      </header>
      {a ? (
        <>
          <div className="fd-order">
            {b.order.map((v, i) => (
              <span key={i} data-done={i < b.done} data-now={i === b.done}>
                {elements[v]}
              </span>
            ))}
            　炉温 {b.temp}
          </div>
          <p>点选相邻两格交换，按上方次序凑横竖三连。相生降温，相克升温，炉温达百则炸炉。</p>
          <div className="fd-board">
            {b.cells.map((v, i) => (
              <button
                key={i}
                disabled={won || lost}
                aria-pressed={selected === i}
                aria-label={'灵格' + (i + 1)}
                data-v={v}
                onClick={() => tap(i)}
              >
                {elements[v] ?? '·'}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <p>硬度、杂质、炉温与稳定均达标后，选择凝器。炉温达百或稳定归零则铸造失败。</p>
          <div className="fd-bars">
            {['炉温', '硬度', '杂质', '稳定'].map((label, i) => {
              const goal = [s.goal.heat, s.goal.hard, s.goal.dirt, s.goal.stable][i];
              return (
                <div key={label}>
                  {label}
                  <meter min={0} max={100} value={s.values[i]} />
                  <b>{s.values[i]}</b>
                  <span>
                    目标 {i % 2 ? '≥' : '≤'}
                    {goal}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="fd-actions">
            {foundry.forge.actions.map(({ name, hint }, i) => (
              <button
                key={i}
                disabled={won || lost || !smithBoard(stage, [...moves, i])}
                onClick={() => set([...moves, i])}
              >
                <b>{name}</b>
                <span>{hint}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <p>
        {won
          ? '传承已解，可取图纸。'
          : lost
            ? '炉火已散，可重新试炼。'
            : a
              ? hint || b.log
              : '先鼓风升温，再锤炼去杂。'}
      </p>
      <footer>
        <Button
          skin="secondary"
          onClick={() => {
            set([]);
            pick(-1);
            tip('');
          }}
        >
          重新试炼
        </Button>
        <SealButton disabled={!won} onClick={() => solve(moves)}>
          领取图纸
        </SealButton>
      </footer>
    </section>
  );
}
