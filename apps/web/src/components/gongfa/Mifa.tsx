import { usePhoneList } from '../phone/PhonePages';
import {gardenMifaRate} from '@xianxia/shared';
import { useState } from 'react';
import {
  MIFA,
  mifaStat, mifaRoundXp, mifaPrice, mifaTitle, lianshenGain,
  mifaCover,
  mifaBlock,
  mifaItem,
  mifaPuzzle,
  mifaFixed,
  mifaBonus,
  realmMeets,
  type PlayerState,
  type BattleResult,
  type MifaBook,
} from '@xianxia/shared';
import { useGameStore, settledLocalAction, type WorldCommand } from '../../stores/gameStore';
import { GameBackButton, BattleReportModal, SealButton } from '../game';
import { ConfirmDialog } from '../game/ConfirmButton';
import './mifa.css';
const label = (b: MifaBook) => '一二三四五'[b.tier - 1] + '层 ' + b.level + ' 级';
const time = (b: MifaBook, rate:number, xp:number) => {
  const n = Math.ceil((Math.ceil((mifaStat(b).cost - b.xp) / xp) * MIFA.interval - b.ms) / (rate*10));
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .map((x) => String(x).padStart(2, '0'))
    .join(':');
};
function useCommand() {
  const [busy, setBusy] = useState(false),
    [notice, say] = useState(''),
    [report, setReport] = useState<BattleResult | null>(null);
  async function send(command: WorldCommand, text: string) {
    if (busy) return;
    setBusy(true);
    say('');
    try {
      const r = await settledLocalAction(useGameStore.getState().worldAction(command));
      if (r.ok && r.detail?.report) {
        setReport(r.detail.report);
        say(r.detail.won ? '守门人已让路' : '未能破关，可再次挑战');
      } else say(r.ok ? text : r.message);
    } catch {
      say('请核对同步结果');
    } finally {
      setBusy(false);
    }
  }
  return { busy, notice, send, report, setReport };
}
export function MifaStudy({ player: p }: { player: PlayerState }) {
  const [selected, pick] = useState(''),
    { busy, notice, send } = useCommand();
  const rate=gardenMifaRate(p), xp=mifaRoundXp(p);
  const tier = p.mifa?.lianshenTier ?? 0;
  const passive = tier > 0 && (
    <div className="mf-passive">
      <img src={mifaCover(MIFA.lianshen.id,tier)} alt="" />
      <div><strong>{mifaTitle(MIFA.lianshen, tier)}</strong><small>常驻生效 · 不占修炼位</small></div>
      <b>每轮秘法经验 +{lianshenGain(tier)}</b>
    </div>
  );
  const books = p.mifa?.books ?? [],
    active = books.find((b) => b.id === p.mifa?.active),
    b = books.find((x) => x.id === selected) ?? active ?? books[0];
  if (!b)
    return (
      <section className="mf">
        {passive}
        <div className="mf-empty">
          <h2>{tier ? '尚无可修炼的秘法' : '尚未获得秘法'}</h2>
          <p>在纳戒中学习卷册后，可在此修炼。</p>
        </div>
      </section>
    );
  const r = mifaStat(b);
  const study = (id: string | null) => send({ type: 'mifaStudy', id }, id ? '开始修炼' : '已暂停修炼');
  return (
    <section className="mf">
      {active ? (
        <div className="mf-current">
          <img src={mifaCover(active.id, active.tier)} alt="" />
          <div>
            <small>修炼中　{label(active)}</small>
            <h2>{mifaStat(active).book.name}</h2>
            <small>
              每轮{mifaStat(active).book.kind} +{mifaStat(active).gain}
            </small>
            <br />
            <progress max={mifaStat(active).cost} value={active.xp} />
            <div>
              {active.xp} / {mifaStat(active).cost} 经验
            </div>
          </div>
          <div className="mf-clock">
            距下一级<strong>{time(active,rate,xp)}</strong>本轮剩余 {Math.ceil((MIFA.interval - active.ms) / (rate*10))} 秒
          </div>
          <button disabled={busy} onClick={() => study(null)}>
            暂停修炼
          </button>
        </div>
      ) : (
        <h2>选择一门秘法修炼</h2>
      )}
      {passive}
      <div className="mf-layout">
        <div>
          {['修为', '灵气'].map((kind) => {
            const group = books.filter((v) => mifaStat(v).book.kind === kind);
            return (
              group.length > 0 && (
                <section key={kind}>
                  <h3>
                    {kind}秘法　<small>每轮共 +{mifaBonus(p, kind) / 10}</small>
                  </h3>
                  <div className="mf-shelf">
                    {group.map((v) => (
                      <button
                        key={v.id}
                        aria-pressed={b === v}
                        data-active={v === active}
                        onClick={() => pick(v.id)}
                      >
                        <img alt="" src={mifaCover(v.id, v.tier)} />
                        <span>
                          <b>{mifaStat(v).book.name}</b>
                          <small>{label(v)}</small>每轮 +{mifaStat(v).gain}
                        </span>
                        {active === v && <em>修炼中</em>}
                      </button>
                    ))}
                  </div>
                </section>
              )
            );
          })}
        </div>
        <aside>
          <h2>{r.book.name}</h2>
          <p>{r.book.description}</p>
          <hr />
          <h3>
            {label(b)}　每轮{r.book.kind} +{r.gain}
          </h3>
          {b.level === 100 ? (
            <p>本层圆满</p>
          ) : (
            <>
              <p>下一级收益　+{mifaStat({ ...b, level: b.level + 1 }).gain} / 轮</p>
              <p>
                修炼经验　{b.xp} / {r.cost}
              </p>
              <p>修至下一级还需　{time(b,rate,xp)}</p>
              {b !== active && (
                <button disabled={busy} onClick={() => study(b.id)}>
                  {active ? '换修' : '开始修炼'}《{r.book.name}》
                </button>
              )}
            </>
          )}
          <p role="status">{notice}</p>
        </aside>
      </div>
      <p>每轮基础时长 {MIFA.interval/1000} 秒，修得 {xp} 点经验。{rate>100&&<>药圃加速 +{rate-100}%，倒计时按当前速度估算。</>}换修保留进度，已学秘法持续生效。</p>
    </section>
  );
}
export function MifaShop({ player: p }: { player: PlayerState }) {
  const { send, busy, notice } = useCommand();
  const list = usePhoneList(['sun', 'moon', 'lianshen'] as const, 2, '秘法货架');
  const [pending, set] = useState<{ id: 'sun' | 'moon' | 'lianshen'; tier: number; name: string } | null>(null);
  return (
    <>
      <p>持有 {p.immortalFate} 仙缘 · 购入后在纳戒学习</p>
      <ul>
        {list.visible.map((id) => {
          const passive = id === MIFA.lianshen.id;
          const b = passive ? MIFA.lianshen : MIFA.books.find(book => book.id === id)!;
          const current = passive ? p.mifa?.lianshenTier : p.mifa?.books.find(book => book.id === id)?.tier;
          const tier = Math.min(passive ? MIFA.lianshen.tiers.length : 2, (current ?? 0) + 1);
          const cost = mifaPrice(id,tier);
          const blocked = passive && current === MIFA.lianshen.tiers.length ? '已学至第五层' : mifaBlock(p,id,tier);
          const name = mifaTitle(b,tier);
          return (
            <li key={id}>
              <div className="commerce-product">
                <img src={mifaCover(id, tier)} alt="" />
                <div>
                  <strong>{name}</strong>
                  <p>{b.description}</p>
                  <p>
                    {'ends' in b ? <>每轮{b.kind} +{mifaStat({ id, tier, level: 1, xp: 0, ms: 0 }).gain} 至 +{b.ends[tier - 1]}</>
                      : <>常驻 · 每轮秘法经验 +{lianshenGain(tier)}{tier > 1 && '（本层新增 +' + b.tiers[tier-1].extra + '）'}</>}
                  </p>
                  <p>{blocked}</p>
                </div>
              </div>
              <SealButton
                disabled={busy || !!blocked || p.immortalFate < cost}
                onClick={() => set({ id, tier, name })}
              >
                {cost} 仙缘购入
              </SealButton>
            </li>
          );
        })}
      </ul>
      {list.controls}
      <p role="status">{notice}</p>
      {pending && (
        <ConfirmDialog
          title="购买秘法"
          label="确认购入"
          resetKey={pending.name}
          risk="none"
          onCancel={() => set(null)}
          onConfirm={() => {
            void send({ type: 'mifaBuy', id: pending.id, tier: pending.tier }, '卷册已收入纳戒');
            set(null);
          }}
        >
          花费 {mifaPrice(pending.id,pending.tier)} 仙缘购入《{pending.name}》？
        </ConfirmDialog>
      )}
    </>
  );
}
const paths = [
  {
    id: 'pine',
    title: '回峰照夜',
    keeper: '负松真人 · 闻岳',
    image: 'm4',
    law: '每三回合凝起松罡，抵挡下一击。',
  },
  {
    id: 'lotus',
    title: '曲水流觞',
    keeper: '听泉真人 · 涵真',
    image: 'f2',
    law: '每四回合以莲露回复一成气血。',
  },
] as const;
export function ForbiddenGate({ onBack, inside }: { onBack: () => void; inside: () => void }) {
  const p = useGameStore((s) => s.player);
  const [route, set] = useState<(typeof paths)[number] | null>(null);
  const open = realmMeets(p, 'jindan') && (p.sect.rank ?? 0) >= 3;
  return (
    <main className="mf mf-gate">
      <div className="mf-wrap">
        <div className="mf-top">
          <GameBackButton
            label={route ? '返回禁地外围' : '返回宗门'}
            onClick={() => (route ? set(null) : onBack())}
          />
          <h2>宗门禁地</h2>
        </div>
        {!route ? (
          <>
            <div className="mf-vista">
              <span>禁地外围</span>
              <h1>叩玄双阙</h1>先胜守门人，再破传承阵。
            </div>
            <h3>
              外围试炼　<small>练气后期 · 内门弟子</small>
            </h3>
            <div className="mf-paths">
              {paths.map((r) => (
                <button key={r.id} onClick={() => set(r)}>
                  <img src={'/assets/npc/npc_elder_' + r.image + '.webp'} alt="" />
                  <span>
                    <strong>{r.title}</strong>
                    {r.keeper}
                    <small>传承 · {MIFA.books.find((b) => b.id === r.id)?.name}</small>叩门试炼　›
                  </span>
                </button>
              ))}
            </div>
            <button className="mf-inner" disabled={!open} onClick={inside}>
              禁地内境 · 六重试心　{open ? '进入内境　›' : '金丹期 · 宗门执事'}
            </button>
          </>
        ) : (
          <Route route={route} player={p} />
        )}
      </div>
    </main>
  );
}
function Route({ route, player: p }: { route: (typeof paths)[number]; player: PlayerState }) {
  const { id } = route,
    book = MIFA.books.find((b) => b.id === id)!;
  const learned = p.mifa?.books.find((b) => b.id === id)?.tier ?? 0;
  const [tier, setTier] = useState(learned === 1 && !mifaBlock(p, id, 2) ? 2 : 1);
  const [replay, setReplay] = useState(false);
  const obtained = learned >= tier || p.inventory.some((i) => i.itemId === mifaItem(id, tier));
  const { send, notice, busy, report, setReport } = useCommand();
  const item = mifaItem(id, tier),
    block = mifaBlock(p, id, tier),
    won = p.mifa?.gates.includes(item);
  return (
    <>
      <div className="mf-switch">
        {[1, 2].map((t) => (
          <button
            key={t}
            disabled={busy}
            aria-pressed={tier === t}
            onClick={() => {
              setTier(t);
              setReplay(false);
            }}
          >
            {t === 1 ? '初卷 · 练气后期' : '续卷 · 元婴'}
          </button>
        ))}
      </div>
      <div className="mf-layout">
        <aside>
          <h2>{route.title}</h2>
          <h3>{route.keeper}</h3>
          <p>十二回合内取胜。{route.law}</p>
          <div className="mf-prize">
            <img src={mifaCover(id, tier)} alt="" />
            <b>
              {book.name} · {tier === 1 ? '初卷' : '续卷'}
            </b>
          </div>
          <p role="status">{report ? '' : notice}</p>
        </aside>
        {obtained && replay ? (
          <Puzzle
            key={'again' + item}
            id={id}
            tier={tier}
            busy={false}
            replay
            claim={() => setReplay(false)}
          />
        ) : obtained ? (
          <aside>
            <h3>{learned >= tier ? '此卷已学会' : '卷册已收入纳戒，请前往学习'}</h3>
            <button onClick={() => setReplay(true)}>重演此阵</button>
          </aside>
        ) : block ? (
          <h3>{block}</h3>
        ) : !won ? (
          <div className="mf-fight">
            <img src={'/assets/npc/npc_elder_' + route.image + '.webp'} alt="" />
            <button disabled={busy} onClick={() => send({ type: 'mifaGuard', id, tier }, '')}>
              挑战守门人
            </button>
          </div>
        ) : (
          <Puzzle
            key={item}
            id={id}
            tier={tier}
            busy={busy}
            claim={(moves) => send({ type: 'mifaSolve', id, tier, moves }, '卷册已收入纳戒，请前往学习')}
          />
        )}
      </div>
      <BattleReportModal report={report} settlementNote={notice} title="守门战" onClose={() => setReport(null)} />
    </>
  );
}
function Puzzle({
  replay = false,
  id,
  tier,
  claim,
  busy,
}: {
  id: string;
  tier: number;
  replay?: boolean;
  claim: (moves: number[]) => void;
  busy: boolean;
}) {
  const [moves, change] = useState<number[]>([]),
    [tips, useTip] = useState(2),
    [hint, show] = useState<number | null>(null);
  const board = mifaPuzzle(id, tier, moves)!;
  const { water, wet, cells, n, won, left, leaks } = board;
  function update(next: number[]) {
    change(next);
    show(null);
  }
  return (
    <section className="mf-puzzle">
      <p>
        {water
          ? '顺时针转动水道，连通泉眼与全部莲台。所有格子须通水，消除橙色断口。'
          : '点击山印，同时翻转自身和上下左右四邻。让所有山印亮起。'}
      </p>
      <div className="mf-board" style={{ gridTemplateColumns: 'repeat(' + n + ',1fr)' }}>
        {cells.map((v, i) => (
          <button
            key={i}
            aria-label={'第' + (i + 1) + '格'}
            disabled={busy || !left || won || (water && mifaFixed(v))}
            className={hint === i ? 'mf-hint' : ''}
            aria-pressed={water ? wet.has(i) : !!v}
            onClick={() => update([...moves, i])}
          >
            {water ? (
              <svg viewBox="0 0 100 100">
                {[0, 1, 2, 3].map((d) =>
                  v & (1 << d) ? (
                    <g key={d} transform={'rotate(' + d * 90 + ' 50 50)'}>
                      <path d="M50 51V0" stroke="currentColor" strokeWidth="11" />
                      {leaks.has(i * 4 + d) && <circle cx="50" cy="7" r="6" fill="coral" />}
                    </g>
                  ) : null,
                )}
                {mifaFixed(v) && (
                  <>
                    <circle cx="50" cy="50" r="31" fill="#153c37" />
                    <text x="50" y="64" textAnchor="middle" fontSize="40" fill="currentColor">
                      {i ? '莲' : '泉'}
                    </text>
                  </>
                )}
              </svg>
            ) : (
              <svg viewBox="0 0 100 100">
                <path
                  d="M9 75L30 43L39 51L55 20L86 75Z M25 84H74"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="5"
                />
              </svg>
            )}
          </button>
        ))}
      </div>
      <p>{won ? '破阵成功' : hint === -1 ? '余步不足，请悔步' : '剩余 ' + left + ' 步'}</p>
      {won ? (
        <button disabled={busy} onClick={() => claim(moves)}>
          {replay ? '完成重演' : '领取传承'}
        </button>
      ) : (
        <div className="mf-switch">
          <button disabled={!moves.length} onClick={() => update(moves.slice(0, -1))}>
            悔步
          </button>
          <button
            onClick={() => {
              update([]);
              useTip(2);
            }}
          >
            重开
          </button>
          <button
            disabled={!tips || hint !== null || !left}
            onClick={() => {
              show(board.hint() ?? -1);
              useTip(tips - 1);
            }}
          >
            提示 {tips}
          </button>
        </div>
      )}
    </section>
  );
}
