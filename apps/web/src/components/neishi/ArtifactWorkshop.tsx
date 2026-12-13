import { ConfirmButton, ConfirmDialog } from '../game/ConfirmButton';
import { ArtifactUpgrade, isUpgrade } from './ArtifactUpgrade';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ART,
  artifactBody,
  artifactAbilityName,
  artifactStage,
  awakeningOptions,
  hasFirstInsight,
  insightSource,
  starterSkills,
  getRealmBaseAttributes,
  activeArtifact,
  artifactName,
  artifactRealm,
  artifactRefund,
  reshapeQuote,
  artifactUpgradeCost,
  computeCombatStats,
  executeArtifact,
  freeWashes,
  resourceUnits,
  runeValue,
  selectArtifactMaterials,
  warmStage,
  washCost,
  type ArtifactInstance,
  type ArtifactIntent,
  type ArtifactRune,
  type PlayerState,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { ScrollModal, GameButton, GameStepper } from '../game';
import { useActionNotice } from '../game/ActionNotice';
import { Designer, Vessel } from './ArtifactDesign';
import {
  path,
  fmt,
  item,
  description,
  trig,
  Materials,
  statKeys,
  statLabels,
  type Ask,
} from './ArtifactParts';
import {
  Plus,
  ArrowLeft,
  WandSparkles,
  LockKeyhole,
  LockKeyholeOpen,
  Hammer,
  TriangleAlert,
} from 'lucide-react';
import './artifacts.css';
import './artifactDesign.css';

const timer = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60].map((v) => String(v).padStart(2, '0')).join(':');
type Order = { intent: ArtifactIntent; title: string; info?: string; serial: number };
export interface ArtifactTrial {
  player: PlayerState;
  now: () => number;
  submit: (serial: number, action: ArtifactIntent) => PlayerState;
}
function useWorkshop(trial?: ArtifactTrial) {
  const current = useGameStore((s) => s.player),
    p = trial?.player ?? current,
    sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [pending, setPending] = useState<Order | null>(null),
    [busy, setBusy] = useState(false),
    [, notice] = useActionNotice('');
  const running = useRef(false);
  const ask: Ask = (intent, title, info) =>
    setPending({ intent, title, info, serial: p.artifacts.serial + 1 });
  const finish = async (done?: (action: ArtifactIntent, player: PlayerState) => void) => {
    if (!pending || running.current) return;
    running.current = true;
    setBusy(true);
    try {
      if (trial) {
        const after = trial.submit(pending.serial, pending.intent);
        if (after.artifacts.serial === pending.serial) done?.(pending.intent, after);
        return;
      }
      const result = await confirmProgressionAction(() =>
        useGameStore.getState().artifactAction(pending.serial, pending.intent),
      );
      if (!result.confirmed) {
        notice(result.feedback.message || '请核对最新法宝进度');
        return;
      }
      if (sync.generation !== syncClient.getSnapshot().generation) return;
      done?.(pending.intent, useGameStore.getState().player);
      const receipt = result.response?.actionResults.at(-1);
      if (receipt && typeof receipt === 'object' && 'rolls' in receipt && receipt.rolls)
        notice(`已洗炼 ${receipt.rolls} 次，请比较器纹`);
    } finally {
      setBusy(false);
      running.current = false;
      setPending(null);
    }
  };
  return {
    p,
    clock: trial?.now ?? syncClient.now,
    ask,
    pending,
    busy: busy || sync.busy || !!sync.pending,
    finish,
    cancel: () => !busy && setPending(null),
  };
}
function SalvageWarning({ x }: { x: ArtifactInstance }) {
  const refund = artifactRefund(x);
  const rows = [
    ...x.paid.map((n, i) => ({ label: item(i), paid: n, back: refund.raw[i] })),
    ...x.paidSpirit.map((n, i) => ({ label: ART.spirits[i], paid: n, back: refund.spirits[i] })),
  ].filter((r) => r.paid);
  return (
    <>
      <div className="fb-risk">
        <b>
          <TriangleAlert size={17} aria-hidden />
          永久销毁，无法找回
        </b>
        本件法宝的强化、温养、器纹和修炼等级将全部失去。角色已领悟的神通保留。
        {x.freeReshape && '本件剩余的免费重塑也会失效。'}
      </div>
      <table className="fb-loss">
        <thead>
          <tr>
            <th>投入材料</th>
            <th>返还</th>
            <th>损失</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row">{r.label}</th>
              <td>+{r.back}</td>
              <td>−{r.paid - r.back}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <small>炼制、强化和升华材料按每种 80% 向下取整返还。已消耗的灵石、灵气、玄铁和重塑材料不返还。</small>
    </>
  );
}

function ReshapeWarning({ x, c }: { x: ArtifactInstance; c: Extract<ArtifactIntent, { type: 'reshape' }> }) {
  const quote = reshapeQuote(x, c);
  const trigger = (v: typeof c | ArtifactInstance) =>
    v.skill >= 12 ? '随修行生效' : ART.triggers[v.trigger]?.name;
  const branch = (v: typeof c | ArtifactInstance) =>
    ART.skills[v.skill]?.branches[v.branch]?.split(' ')[0] ?? '未选';
  const changes = [
    ['名号', artifactName(x), artifactName(c)],
    ['神通', ART.skills[x.skill]?.name, ART.skills[c.skill]?.name],
    ['触发', trigger(x), trigger(c)],
    ['分支', branch(x), branch(c)],
    ['被动', ART.passives[x.passive]?.name, ART.passives[c.passive]?.name],
  ].filter(([, from, to]) => from !== to);
  if (!changes.length) return null;
  return (
    <>
      <div className="fb-risk">
        <b>
          <TriangleAlert size={17} aria-hidden />
          重塑后将覆盖原配置
        </b>
        无法撤销，改回原配置需再次重塑。
        {quote.free
          ? '将消耗本件唯一一次免费重塑机会。'
          : quote.stones
            ? '已付费用和材料不退还。'
            : '首次选择分支免费，之后更换需付费。'}
      </div>
      <div className="fb-changes">
        {changes.map(([name, from, to]) => (
          <div key={name}>
            <span>{name}</span>
            <span>{from}</span>
            <span>→</span>
            <b>{to}</b>
          </div>
        ))}
      </div>
      <small>保留强化、温养、器纹及神通和被动等级。</small>
    </>
  );
}

function OrderDialog({
  w,
  done,
}: {
  w: ReturnType<typeof useWorkshop>;
  done?: (c: ArtifactIntent, player: PlayerState) => void;
}) {
  const order = w.pending;
  if (!order) return null;
  const { intent: c, serial, title, info } = order;
  // The shared preflight runs on a clone. Random results are deliberately never rendered.
  const preview = executeArtifact(w.p, serial, c, { keyLow: 0, keyHigh: 0 }, w.clock());
  const cost = preview.ok ? preview.detail : null;
  const x = 'id' in c ? w.p.artifacts.list.find((v) => v.id === c.id) : undefined;
  const switched = preview.ok && preview.nextState.artifacts.nextSwitchAt !== w.p.artifacts.nextSwitchAt;
  const upgrade = isUpgrade(c);
  const delta = preview.ok && ['equip', 'reshape', 'accept', 'awaken'].includes(c.type);
  const projected = (p: PlayerState) =>
    computeCombatStats(x && c.type !== 'equip' ? { ...p, artifacts: { ...p.artifacts, equipped: x.id } } : p);
  const before = delta ? projected(w.p) : null,
    after = delta ? projected(preview.nextState) : null;
  const body =
    c.type === 'craft'
      ? artifactBody({ grade: 0, plus: 0, warmMs: 0 }, getRealmBaseAttributes(w.p.realm))
      : null;
  return (
    <ScrollModal
      open
      title={title}
      className={upgrade ? 'fu-dialog' : 'fb-dialog'}
      closePosition="top-right"
      onClose={w.cancel}
      footer={
        <div className="fb-confirm-actions">
          <GameButton disabled={w.busy} onClick={w.cancel}>
            取消
          </GameButton>
          <ConfirmButton
            resetKey={serial + JSON.stringify(c)}
            risk={c.type === 'salvage' ? 'permanent' :
              c.type === 'reshape' || c.type === 'accept' || c.type === 'discard' || c.type === 'awaken' ||
              (c.type === 'learn' && [0, 1, 3].includes(ART.skills[c.skill].source)) ||
              (c.type === 'wash' && c.count > 1) ? 'change' : 'none'}
            skin={c.type === 'salvage' ? 'danger' : 'primary'}
            className="fb-confirm"
            disabled={!preview.ok}
            busy={w.busy}
            onClick={() => void w.finish(done)}
          >
            确认{order.title}
          </ConfirmButton>
        </div>
      }
    >
      <div className="fb-order">
        {upgrade && x ? (
          <ArtifactUpgrade
            x={x}
            p={w.p}
            c={c}
            after={preview.ok ? preview.nextState : undefined}
            quote={cost}
          />
        ) : (
          <>
            {x && (
              <strong>
                {artifactName(x)} · {ART.grades[x.grade]}阶 +{x.plus}
                {(c.type === 'reshape' || c.type === 'salvage') && ' · #' + x.id}
              </strong>
            )}
            {x && c.type === 'salvage' && <SalvageWarning x={x} />}
            {x && c.type === 'reshape' && <ReshapeWarning x={x} c={c} />}
            {x?.candidate && (c.type === 'discard' || c.type === 'accept') && (
              <div className="fb-risk">
                <strong>{c.type === 'accept' ? '将被替换的原纹' : '将舍弃的候选器纹'}</strong>
                {(c.type === 'accept' ? x.runes : x.candidate).map((r, i) => <Rune key={i} r={r} />)}
              </div>
            )}
            {switched && <p>确认后 15 分钟内无法切换及重塑佩戴配置。</p>}
            {info && <p>{info}</p>}
            {'raw' in c && c.raw.some(Boolean) && (
              <p>
                {c.type === 'reshape' && '消耗 '}
                {c.raw
                  .map((n, i) => (n ? item(i) + ' ×' + n : ''))
                  .filter(Boolean)
                  .join('、')}
              </p>
            )}
            {cost && c.type !== 'wash' && !!(cost.stones || cost.qi || cost.iron) && (
              <p>
                {c.type === 'reshape' && '消耗 '}
                {[
                  cost.stones && fmt(cost.stones) + ' 灵石',
                  cost.qi && fmt(cost.qi) + ' 灵气',
                  cost.iron && fmt(cost.iron) + ' 玄铁',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            {body && (
              <>
                <strong>初炼本体 · 佩戴增益</strong>
                <div className="fb-deltas">
                  {statKeys.map(
                    (k) =>
                      body[k] !== undefined && (
                        <span key={k}>
                          {statLabels[k]} +{fmt(body[k]!)}
                        </span>
                      ),
                  )}
                </div>
              </>
            )}
            {before && after && statKeys.some((k) => before[k] !== after[k]) && (
              <strong>{c.type === 'equip' ? '人物属性变化' : '佩戴此件时的属性变化'}</strong>
            )}
            {before && after && (
              <div className="fb-deltas">
                {statKeys.map(
                  (k) =>
                    before[k] !== after[k] && (
                      <span key={k}>
                        {statLabels[k]} {fmt(before[k])} → {fmt(after[k])}
                      </span>
                    ),
                )}
              </div>
            )}
          </>
        )}
        {!preview.ok && <p role="alert">{preview.reason}</p>}
      </div>
    </ScrollModal>
  );
}
function WorkshopFire({ p, ask }: { p: PlayerState; ask: Ask }) {
  const a = p.artifacts,
    [count, setCount] = useState(1),
    g = 1;
  return (
    <div className="fb-fire">
      <div className="fb-line">
        <img src={path('fire', a.fire)} alt="" />
        <div>
          <b>{ART.grades[a.fire]}阶丹火</b>
          <small>全身法宝共用 · 升火后永久掌握</small>
        </div>
      </div>
      {a.fire === 0 ? (
        <>
          <Materials p={p} fire cost={ART.fuel.map(() => ART.fireSets[g])} />
          <p>元婴期可升紫火 · 每种火材各 5 份，取自四秘境第六层。</p>
          <GameButton
            skin="primary"
            disabled={artifactRealm(p) < 1}
            onClick={() => ask({ type: 'fire' }, '升火', '消耗四种火材各 5 份')}
          >
            升为紫火 · {fmt(ART.firePrices[g])} 灵石
          </GameButton>
        </>
      ) : (
        <>
          <div className="fb-line">
            <img src={path('spirit', g)} alt="" />
            <div>
              <b>
                {ART.spirits[g]} × {a.spirits[g]}
              </b>
              <small>二品炼器 · 每炉 5 秒 · 每次强化用一份</small>
            </div>
          </div>
          <Materials p={p} cost={ART.raw.map(() => count * ART.forgeSets[g])} />
          {a.job?.remainingMs === 0 ? (
            <>
              <p>原料或灵石不足，尚有 {a.job.left} 炉待炼制。</p>
              <div className="fb-row">
                <GameButton onClick={() => ask({ type: 'cancelForge' }, '取消排队', '未开炉部分没有扣费。')}>
                  取消排队
                </GameButton>
                <GameButton
                  skin="primary"
                  onClick={() =>
                    ask({ type: 'resumeForge' }, '继续炼制', '每炉消耗四种原料各 1 份及 200 灵石。')
                  }
                >
                  继续炼制
                </GameButton>
              </div>
            </>
          ) : (
            <div className="fb-row">
              {!a.job && <GameStepper name="炉数" value={count} max={99} change={setCount} />}
              <GameButton
                skin="primary"
                disabled={!!a.job || !!p.forging?.job}
                onClick={() =>
                  ask(
                    { type: 'forge', count, grade: g },
                    '炼制灵髓',
                    `共 ${count} 炉，每炉消耗四种原料各 1 份及 ${ART.forgePrices[g]} 灵石。材料不足时暂停。`,
                  )
                }
              >
                {a.job
                  ? `剩 ${a.job.left} 炉 · ${Math.ceil(a.job.remainingMs / 1000)} 秒`
                  : '开炉 · ' + fmt(count * ART.forgePrices[g]) + ' 灵石'}
              </GameButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function ArtifactForgeEntry() {
  const w = useWorkshop(),
    [open, setOpen] = useState(false);
  if (artifactRealm(w.p) < 0) return null;
  return (
    <>
      <GameButton className="fb-forge-entry" onClick={() => setOpen(true)}>
        法宝灵料
      </GameButton>
      <ScrollModal open={open && !w.pending} title="法宝灵料" onClose={() => setOpen(false)}>
        <WorkshopFire p={w.p} ask={w.ask} />
      </ScrollModal>
      <OrderDialog w={w} />
    </>
  );
}
function Glyph({ kind, id, title, desc }: { kind: string; id: number; title: string; desc: string }) {
  return (
    <span className="fb-line">
      <img src={path(kind, id)} alt="" />
      <span>
        <b>{title}</b>
        <small>{desc}</small>
      </span>
    </span>
  );
}
function Rune({ r }: { r: ArtifactRune }) {
  const t = ART.runes[r.id];
  return (
    <Glyph
      kind="rune"
      id={r.id}
      title={ART.grades[r.grade] + ' · ' + t.name}
      desc={
        t.desc.replace(/ %| pp/, '') +
        ' ' +
        runeValue(r) +
        (t.desc.includes('%') ? '%' : t.desc.includes('pp') ? ' 个百分点' : '')
      }
    />
  );
}
export function ArtifactSectEntry() {
  const w = useWorkshop(),
    [open, setOpen] = useState(false);
  if (artifactRealm(w.p) < 0) return null;
  return (
    <>
      <GameButton className="fb-sect-button" onClick={() => setOpen(true)}>
        法宝神通
      </GameButton>
      <ScrollModal open={open && !w.pending} title="法宝神通" onClose={() => setOpen(false)}>
        <div className="fb-fire">
          <small>宗门贡献 {fmt(w.p.sect.contribution)} · 领悟后所有法宝皆可选用</small>
          <Library p={w.p} ask={w.ask} sect />
        </div>
      </ScrollModal>
      <OrderDialog w={w} />
    </>
  );
}
function RunePanel({ p, x, ask }: { p: PlayerState; x: ArtifactInstance; ask: Ask }) {
  const [locks, setLocks] = useState<number[]>([]),
    [target, setTarget] = useState(-1),
    [minimum, setMin] = useState(0),
    [count, setCount] = useState(1);
  const [picking, pick] = useState(false);
  const n = target < 0 ? 1 : count,
    price = washCost(p, locks.length, n);
  return (
    <div className="fb-stack">
      <div className="fb-row">
        <b>当前器纹</b>
        <small>
          今日免费 {freeWashes(p)} / 12{x.grade > 0 ? ` · 保底 ${x.pity}/20` : ''}
        </small>
      </div>
      {x.runes.map((r, i) => (
        <div className="fb-row" key={i}>
          <Rune r={r} />
          {x.runes.length > 1 && !x.candidate && (
            <GameButton
              aria-pressed={locks.includes(i)}
              onClick={() => {
                if (!locks.includes(i) && target === r.id) {
                  setTarget(-1);
                  setMin(0);
                }
                setLocks(locks.includes(i) ? locks.filter((j) => j !== i) : [...locks, i]);
              }}
            >
              {locks.includes(i) ? '已锁定' : '锁定'}
            </GameButton>
          )}
        </div>
      ))}
      {x.candidate ? (
        <>
          <b>候选器纹</b>
          {x.candidate.map((r, i) => (
            <Rune key={i} r={r} />
          ))}
          <div className="fb-row">
            <GameButton onClick={() => ask({ type: 'discard', id: x.id }, '保留原纹', '将永久舍弃候选器纹，保留当前器纹。洗炼次数和灵石不返还。')}>
              保留原纹
            </GameButton>
            <GameButton
              skin="primary"
              className="fb-primary"
              onClick={() => ask({ type: 'accept', id: x.id }, '采用新纹', '候选器纹将覆盖整组原纹，无法还原。洗炼次数和灵石不返还。')}
            >
              采用新纹
            </GameButton>
          </div>
        </>
      ) : (
        <>
          <div className="fb-row">
            <GameButton className="fd-rune-target" aria-expanded={picking} onClick={() => pick(!picking)}>
              {target >= 0 && <img src={path('rune', target)} alt="" />}
              {target < 0 ? '任意器纹' : ART.runes[target].name} · {picking ? '收起' : '选择目标'}
            </GameButton>
            {target >= 0 && x.grade > 0 && (
              <div className="fb-row">
                {ART.grades.slice(0, x.grade + 1).map((grade, i) => (
                  <GameButton key={grade} aria-pressed={minimum === i} onClick={() => setMin(i)}>
                    {grade}阶起
                  </GameButton>
                ))}
              </div>
            )}
          </div>
          {picking && (
            <div className="fd-runes" aria-label="选择目标器纹">
              <GameButton
                aria-pressed={target < 0}
                onClick={() => {
                  setTarget(-1);
                  setMin(0);
                  pick(false);
                }}
              >
                任意器纹
              </GameButton>
              {ART.runes.slice(0, 18).map((r, i) => (
                <GameButton
                  key={i}
                  aria-pressed={i === target}
                  disabled={locks.some((j) => x.runes[j].id === i)}
                  onClick={() => {
                    setTarget(i);
                    pick(false);
                  }}
                >
                  <img src={path('rune', i)} alt="" />
                  {r.name}
                </GameButton>
              ))}
            </div>
          )}
          {target >= 0 && (
            <>
              <Rune r={{ id: target, grade: minimum }} />
              <GameStepper name="洗炼上限" value={count} change={setCount} max={30} />
            </>
          )}
          <small>
            锁定费每次 {ART.lockPrices[locks.length]} 灵石。
            {x.grade === 1 ? '蓝 70% · 紫 30%，连续 19 次未出紫，下次必出。' : '蓝阶只出蓝纹。'}
          </small>
          <GameButton
            skin="primary"
            className="fb-primary"
            disabled={locks.length === x.runes.length}
            onClick={() =>
              ask(
                { type: 'wash', id: x.id, locks, target, minimum, count: n, budget: price },
                '洗炼',
                `最多 ${n} 次，灵石预算 ${price}。遇目标即停，只保留最后一次候选。确定后次数和灵石不退。`,
              )
            }
          >
            洗炼 · {price ? '最多 ' + fmt(price) + ' 灵石' : '免费'}
          </GameButton>
        </>
      )}
    </div>
  );
}

function milestone(x: ArtifactInstance) {
  const g = ART.progression;
  if (!x.grade) {
    if (x.plus < g.runeAt) return '蓝 +' + g.runeAt + ' · 凝出第一条器纹';
    if (x.plus < g.passiveAt) return '蓝 +' + g.passiveAt + ' · 觉醒被动';
    if (x.plus < g.skillAt) return '蓝 +' + g.skillAt + ' · 觉醒神通';
    if (x.plus < g.masterAt) return '蓝 +10 · 双槽可修至三级，开放更多搭配';
    return '升紫 · 增添器纹，开放全部搭配';
  }
  if (x.plus < g.purpleTrainAt) return '紫 +5 · 双槽可修至四级';
  if (x.plus < g.masterAt) return '紫 +10 · 双槽可修至五级';
  return '';
}
function Training({
  x,
  p,
  ask,
  awaken,
}: {
  awaken: () => void;
  x: ArtifactInstance;
  p: PlayerState;
  ask: Ask;
}) {
  const gates = artifactStage(x);
  const pending = gates.skillCap && x.skill < 0 ? '神通' : gates.passiveCap && x.passive < 0 ? '被动' : null;
  const stage = warmStage(x.warmMs),
    max = x.plus === 10;
  const required = x.grade ? 0 : x.plus >= 5 ? 2 : 1;
  const [raw, setRaw] = useState(() => selectArtifactMaterials(p, required));
  const [cost] = artifactUpgradeCost(x, 'strength');
  const empty = { ...p, artifacts: { ...p.artifacts, equipped: null } };
  const plain = computeCombatStats(empty),
    withItem = computeCombatStats({ ...p, artifacts: { ...p.artifacts, equipped: x.id } });
  return (
    <div className="fb-stack">
      <div className="fb-row">
        <b>佩戴增益</b>
        <small>战力 +{fmt(withItem.power - plain.power)}</small>
      </div>
      <div className="fb-stats">
        {statKeys.map(
          (k) =>
            withItem[k] !== plain[k] && (
              <span key={k}>
                {statLabels[k]} <b>+{fmt(withItem[k] - plain[k])}</b>
              </span>
            ),
        )}
      </div>
      <div className="fb-progress">
        <b>{ART.warmNames[stage]}</b>
        <progress value={x.warmMs} max={432000000} />
        <small>温养 {Math.floor(x.warmMs / 3600000)} / 120 时</small>
      </div>
      {(milestone(x) || pending) && (
        <div className="fb-milestone">
          <span>{milestone(x)}</span>
          {pending && (
            <GameButton skin="link" onClick={awaken}>
              觉醒{pending} ›
            </GameButton>
          )}
        </div>
      )}
      {max ? (
        x.grade === 1 ? (
          <p>已达本阶上限</p>
        ) : (
          <>
            <Materials p={p} cost={ART.raw.map(() => 6)} />
            <small>需元婴、紫火和二品炼器。升华保留属性，新增一个器纹槽。</small>
            <GameButton
              skin="primary"
              className="fb-primary"
              onClick={() => ask({ type: 'ascend', id: x.id }, '升华')}
            >
              升华 · 12,000 灵石
            </GameButton>
          </>
        )
      ) : (
        <>
          {!x.grade ? (
            <>
              <small>
                已选 {raw.reduce((a, b) => a + b, 0)} / {required} 份 · 任意原料
              </small>
              <Materials p={p} cost={raw} change={setRaw} />
            </>
          ) : (
            <small>紫府灵髓 {p.artifacts.spirits[1]} / 1</small>
          )}
          <GameButton
            skin="primary"
            className="fb-primary"
            onClick={() => ask({ type: 'strength', id: x.id, raw }, '强化')}
          >
            强化至 +{x.plus + 1} · {fmt(cost)} 灵石
          </GameButton>
        </>
      )}
    </div>
  );
}
function Awaken({
  kind,
  p,
  x,
  ask,
}: {
  kind: 'skill' | 'passive';
  p: PlayerState;
  x: ArtifactInstance;
  ask: Ask;
}) {
  const skill = kind === 'skill';
  const first = skill && !hasFirstInsight(p.artifacts);
  const options = awakeningOptions(p.artifacts, x, kind);
  const [chosen, set] = useState<number>();
  const id = chosen !== undefined && options.includes(chosen) ? chosen : options[0];
  const entries = skill ? ART.skills : ART.passives;
  const title = skill ? '觉醒神通' : '觉醒被动';
  const hint = first
    ? '四选一，永久领悟，所有法宝共享。'
    : skill
      ? '从已领悟的神通中选取，本件从一级修炼。'
      : '选取一道常驻加成，日后可重塑。';
  const effect = description(entries[id].desc, 1);
  const trigger = skill ? (id < 12 ? ' · 先发制人' : ' · 随修行生效') : '';
  return (
    <section className="fb-awaken" aria-label={title}>
      <div className="fb-row">
        <b>{first ? '初悟神通' : title}</b>
        <small>本件初选免费</small>
      </div>
      <small>{hint}</small>
      <div className="fb-awaken-options">
        {options.map((i) => (
          <GameButton skin="custom" key={i} aria-pressed={id === i} onClick={() => set(i)}>
            <img src={path(kind, i)} alt="" />
            {entries[i].name}
          </GameButton>
        ))}
      </div>
      <div className="fb-awaken-result">
        <Glyph kind={kind} id={id} title={entries[id].name + trigger} desc={effect} />
        <GameButton
          skin="primary"
          onClick={() =>
            ask(
              { type: 'awaken', id: x.id, slot: kind, choice: id },
              title,
              entries[id].name +
                trigger +
                '。' +
                effect +
                '。' +
                (first ? '将用掉角色唯一的免费首悟机会，永久领悟此神通。其余三种各需 ' + fmt(ART.fees.learn) + ' 宗门贡献。' : '本件此槽的免费初选机会将用掉。') +
                '再次更换需要重塑。',
            )
          }
        >
          {title}
        </GameButton>
      </div>
    </section>
  );
}
function Techniques({ p, x, ask }: { p: PlayerState; x: ArtifactInstance; ask: Ask }) {
  return (
    <div className="fb-stack">
      {x.freeReshape && <div className="fb-milestone">升紫赠礼 · 下次更换能力可免费重塑</div>}
      {(['skill', 'passive'] as const).map((kind) => {
        const gate = artifactStage(x),
          cap = kind === 'skill' ? gate.skillCap : gate.passiveCap;
        if (!cap) return null;
        if (x[kind] < 0) return <Awaken key={kind} kind={kind} p={p} x={x} ask={ask} />;
        const id = x[kind],
          s = kind === 'skill',
          t = s ? ART.skills[id] : ART.passives[id],
          lv = s ? x.level : x.passiveLevel;
        return (
          <div key={kind} className="fb-learn">
            <Glyph kind={kind} id={id} title={t.name + ' · ' + lv + ' 级'} desc={description(t.desc, lv)} />
            {lv === cap && <small>{lv === 5 ? '已修至五级' : '本阶段已修满 · ' + milestone(x)}</small>}
            {lv < cap && (
              <GameButton
                skin="primary"
                onClick={() => ask({ type: kind, id: x.id }, s ? '修炼神通' : '修炼被动')}
              >
                升至 {lv + 1} 级
              </GameButton>
            )}
            {s && id < 12 && (
              <Glyph
                kind="trigger"
                id={x.trigger}
                title={ART.triggers[x.trigger].name}
                desc={trig(x.trigger)}
              />
            )}
            {s && (
              <small>
                {x.branch >= 0
                  ? ART.skills[id].branches[x.branch]
                  : lv === 5
                    ? '前往重塑，首次选择分支免费'
                    : '五级开启神通分支'}
              </small>
            )}
          </div>
        );
      })}
    </div>
  );
}
function Library({ p, ask, sect = false }: { p: PlayerState; ask: Ask; sect?: boolean }) {
  const a = p.artifacts;
  return (
    <div className="fb-library">
      {ART.skills.map((s, i) => {
        if (sect && s.source !== 1 && !(s.source === 0 && hasFirstInsight(a))) return null;
        const owned = a.learned.includes(i);
        const { label: source, ready } = insightSource(p, i);
        const can = !owned && ready;
        const need = starterSkills.includes(i)
          ? '蓝 +8'
          : ART.progression.extraSkills.includes(i)
            ? '蓝 +10'
            : '紫阶';
        return (
          <div key={i}>
            <Glyph kind="skill" id={i} title={s.name + ' · ' + need} desc={description(s.desc, 1)} />
            {can ? (
              <GameButton onClick={() => ask({ type: 'learn', skill: i }, '领悟', s.name + ' · ' + source +
                (s.source === 3 ? '。消耗一次游历自选机会，无法改选。' : s.source <= 1 ? '。扣除的贡献不返还。' : ''))}>
                {source}
              </GameButton>
            ) : (
              <small>{owned ? '已领悟' : source}</small>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ArtifactWorkshop({ trial }: { trial?: ArtifactTrial }) {
  const w = useWorkshop(trial),
    { p, ask } = w,
    a = p.artifacts,
    main = activeArtifact(p);
  const [selected, select] = useState(main?.id ?? a.list[0]?.id ?? 0);
  const [view, setView] = useState<'edit' | 'craft' | 'fire' | 'book' | 'detail'>(
    a.list.length ? 'detail' : 'craft',
  );
  const [tab, setTab] = useState(0),
    [now, setNow] = useState(w.clock);
  const x = a.list.find((i) => i.id === selected) ?? a.list[0];
  const [reshapeId, requestReshape] = useState<number | null>(null);
  useEffect(() => {
    if (!x || x.locked || selected !== x.id) {
      requestReshape(null);
      if (view === 'edit') setView('detail');
    }
  }, [x?.id, x?.locked, selected, view]);
  const cooldown = Math.max(0, Math.ceil((a.nextSwitchAt - (trial ? trial.now() : now)) / 1000));
  useEffect(() => {
    if (!cooldown || trial) return;
    const id = window.setInterval(() => setNow(syncClient.now()), 1000);
    return () => window.clearInterval(id);
  }, [a.nextSwitchAt, !!cooldown]);
  const [forged, celebrate] = useState<number | null>(null);
  const show = (id: number) => {
    celebrate(null);
    select(id);
    setView('detail');
    setTab(0);
  };
  const done = (intent: ArtifactIntent, updated: PlayerState) => {
    celebrate(null);
    const next = updated.artifacts;
    if (intent.type === 'craft') {
      const id = next.list.at(-1)!.id;
      show(id);
      celebrate(id);
    }
    if (
      intent.type === 'strength' &&
      x &&
      !x.runes.length &&
      next.list.find((v) => v.id === x.id)?.runes.length
    )
      celebrate(x.id);
    if (intent.type === 'salvage') next.list.length ? show(next.list[0].id) : setView('craft');
    if (intent.type === 'reshape') setView('detail');
    setNow(w.clock());
  };
  const worn = x && x.id === a.equipped;
  const designing = view === 'craft' || view === 'edit';
  const [guide, openGuide] = useState<'book' | 'fire' | null>(null);
  const browse = (kind: 'book' | 'fire') => (designing ? openGuide(kind) : setView(kind));
  return (
    <section
      className="fb-workshop"
      data-designing={designing}
      data-detail={view === 'detail'}
      aria-label="法宝阁"
    >
      {x && reshapeId === x.id && !x.locked && (
        <ConfirmDialog title="重塑法宝" label="进入重塑" risk="none" resetKey={x.id}
          onCancel={() => requestReshape(null)}
          onConfirm={() => { requestReshape(null); select(x.id); setView('edit'); }}>
          <strong>{artifactName(x)} · #{x.id}</strong>
          <p>提交后将覆盖原配置，无法撤销。改回原配置需要再次重塑。</p>
          <p>进入编辑不扣费。提交时需核对灵石、材料与免费次数，等待 3 秒后才能确认。</p>
          {worn && <p>更换佩戴中的能力会触发 15 分钟切换冷却。</p>}
        </ConfirmDialog>
      )}
      <div className="fb-top">
        <h2>
          {designing && x ? (
            <GameButton skin="link" className="fd-back" onClick={() => show(x.id)}>
              <ArrowLeft size={17} />
              法宝阁
            </GameButton>
          ) : (
            '法宝阁'
          )}{' '}
          <small>{a.list.length} / 6</small>
        </h2>
        <div className="fb-row">
          <GameButton skin="link" aria-pressed={view === 'book'} onClick={() => browse('book')}>
            神通录
          </GameButton>
          <GameButton skin="link" aria-pressed={view === 'fire'} onClick={() => browse('fire')}>
            <img src={path('fire', a.fire)} alt="" />
            丹火与灵料
          </GameButton>
        </div>
        <small>灵石 {fmt(resourceUnits(p.resources.spiritStone))}</small>
      </div>
      <div className="fb-body">
        {!designing && (
          <aside aria-label="我的法宝">
            {a.list.map((v) => (
              <GameButton
                skin="custom"
                key={v.id}
                aria-pressed={v === x && view === 'detail'}
                onClick={() => show(v.id)}
              >
                <img src={path('form', v.form)} alt="" />
                <span>
                  {artifactName(v)}
                  <small>
                    #{v.id} · {ART.grades[v.grade]}阶 +{v.plus} ·{' '}
                    {v === main ? '佩戴中' : artifactAbilityName(v)}
                  </small>
                </span>
              </GameButton>
            ))}
            {a.list.length < 6 && (
              <GameButton onClick={() => setView('craft')}>
                <Plus size={16} />
                炼制法宝
              </GameButton>
            )}
            <p>
              同一时间仅一件生效。
              <br />
              切换后需等待一刻钟。
            </p>
          </aside>
        )}
        <div className="fb-content">
          {view === 'fire' ? (
            <WorkshopFire p={p} ask={ask} />
          ) : view === 'book' ? (
            <Library p={p} ask={ask} />
          ) : view === 'craft' || view === 'edit' || !x ? (
            <Designer key={view + selected} x={view === 'edit' ? x : undefined} p={p} ask={ask} />
          ) : (
            <div className="fb-designer">
              <div className="fb-art" data-grade={x.grade}>
                <Vessel form={x.form} />
                <div className="fb-art-tools" role="group" aria-label="法宝操作">
                  <GameButton aria-label="重塑法宝" title={x.locked ? '请先解锁法宝再重塑' : '重塑法宝'} disabled={x.locked} onClick={() => requestReshape(x.id)}>
                    <WandSparkles size={15} aria-hidden />
                    重塑
                  </GameButton>
                  <GameButton
                    aria-pressed={x.locked}
                    onClick={() =>
                      ask(
                        { type: 'lock', id: x.id },
                        x.locked ? '解锁' : '锁定',
                        x.locked ? '解锁后可以重塑，未佩戴时也可分解。' : '锁定后无法分解或重塑，仍可培养。',
                      )
                    }
                  >
                    {x.locked ? (
                      <LockKeyhole size={15} aria-hidden />
                    ) : (
                      <LockKeyholeOpen size={15} aria-hidden />
                    )}
                    {x.locked ? '解锁' : '锁定'}
                  </GameButton>
                  <GameButton
                    skin="danger"
                    disabled={worn || x.locked || !!x.candidate}
                    title={
                      worn
                        ? '请先卸下法宝'
                        : x.locked
                          ? '请先解锁'
                          : x.candidate
                            ? '请先处理候选器纹'
                            : undefined
                    }
                    onClick={() => ask({ type: 'salvage', id: x.id }, '分解')}
                  >
                    <Hammer size={15} aria-hidden />
                    分解
                  </GameButton>
                </div>
                <span>{worn ? '佩 戴' : '珍 藏'}</span>
                <h2>{artifactName(x)}</h2>
                <small>
                  {ART.grades[x.grade]}阶 +{x.plus} · {artifactAbilityName(x)}
                </small>
                <GameButton
                  skin="primary"
                  disabled={!!cooldown}
                  className="fb-primary"
                  onClick={() =>
                    ask(
                      { type: 'equip', id: x.id },
                      worn ? '卸下' : '佩戴',
                      !worn && main ? '将卸下' + artifactName(main) : '只有佩戴中的法宝会积累温养。',
                    )
                  }
                >
                  {cooldown ? '切换冷却 ' + timer(cooldown) : worn ? '卸下法宝' : '佩戴法宝'}
                </GameButton>
              </div>
              <div className="fb-settings">
                <nav className="fb-row" aria-label="法宝养成">
                  {['培养', '神通与被动', '器纹'].map(
                    (t, i) =>
                      (i === 0 ||
                        (i === 1 && !!artifactStage(x).passiveCap) ||
                        (i === 2 && !!x.runes.length)) && (
                        <GameButton
                          skin="tab"
                          key={i}
                          aria-pressed={tab === i}
                          onClick={() => {
                            celebrate(null);
                            setTab(i);
                          }}
                        >
                          {t}
                          {i === 2 && x.candidate ? ' · 待选' : ''}
                        </GameButton>
                      ),
                  )}
                </nav>
                <div key={x.id + '-' + tab} className="fb-tab-pane">
                  {forged === x.id && x.plus === (x.runes.length ? ART.progression.runeAt : 0) && (
                    <div className="fd-success" role="status">
                      {x.runes.length ? (
                        <>
                          <img src={path('rune', x.runes[0].id)} alt="" />
                          初得器纹 · {ART.runes[x.runes[0].id].name}
                          <GameButton
                            skin="link"
                            onClick={() => {
                              celebrate(null);
                              setTab(2);
                            }}
                          >
                            查看器纹 ›
                          </GameButton>
                        </>
                      ) : (
                        '炼制成功'
                      )}
                    </div>
                  )}
                  {tab === 0 ? (
                    <Training awaken={() => setTab(1)} key={x.id + '-' + x.plus} p={p} x={x} ask={ask} />
                  ) : tab === 1 ? (
                    <Techniques p={p} x={x} ask={ask} />
                  ) : (
                    <RunePanel x={x} key={x.id} ask={ask} p={p} />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {guide && (
        <ScrollModal
          open={!w.pending}
          title={guide === 'book' ? '神通录' : '丹火与灵料'}
          closePosition="top-right"
          onClose={() => openGuide(null)}
        >
          <div className="fb-fire fd-guide">
            {guide === 'book' ? <Library p={p} ask={ask} /> : <WorkshopFire p={p} ask={ask} />}
          </div>
        </ScrollModal>
      )}
      <OrderDialog w={w} done={done} />
    </section>
  );
}
