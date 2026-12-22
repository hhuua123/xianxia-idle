import { Disciples } from '../disciples/Disciples';
import { useState } from 'react';
import {
  CAVE_FACILITIES, validateDisplayName, unitsToMicros,
  SPIRIT_ELEMENTS,
  TIME,
  puppetBreakthroughCost,
  puppetPartTarget,
  puppetStage,
  puppetCapacity,
  puppetConflict,
  type PuppetUnit,
  caveV2LevelCap,
  fusionCandidates,
  getCombatPower,
  getPuppet,
  getItemConfig,
  getCaveV2Upgrade,
  getSpiritArrayUpgradePlan,
  getSpiritRootUpgradePlan,
  hasFirstFriend,
  partCost,
  petForm,
  puppetCombatUnit,
  puppetRules as rules,
  refinedItem,
  type CaveFacilityId,
  type ElementId,
  type PlayerState,
  type PuppetDuty,
  type PuppetState,
} from '@xianxia/shared';
import { petPortrait } from '../../lib/petPresentation';
import { formatCompactNumber } from '../../utils/formatNumber';
import { useGameStore } from '../../stores/gameStore';
import { GameButton as Button, ScrollModal } from '../game';
import { GameInput, GameSelect } from '../game/GameFields';
import { ConfirmDialog } from '../game/ConfirmButton';
import { EstateEntry } from '../cave/Estate';
import { Purification, usePuppetAction } from './Materials';

const duties = {
  idle: '待命',
  battle: '随行出战',
  build: '洞府营造',
  refine: '工坊精炼',
  garden: '照料药圃',
  array: '聚灵阵',
  root: '灵根',
};
const elements = SPIRIT_ELEMENTS;
const elementName = (id: ElementId | 'all') => id === 'all' ? '全部灵根' : elements.find((e) => e.id === id)!.name;
const facilityName = (id: CaveFacilityId) => CAVE_FACILITIES.find((f) => f.id === id)!.name;
type Panel = {
  p: PlayerState;
  s: PuppetState;
  u: PuppetUnit;
  slot: number;
  send: ReturnType<typeof usePuppetAction>['send'];
};
export function Friends() {
  const p = useGameStore((s) => s.player),
    met = hasFirstFriend(p),
    open = puppetCapacity(p.realm.realmId) > 0;
  const [tab, select] = useState(open || !met ? 0 : 2);
  return (
    <div className="pu-friends">
      <nav className="pu-row" aria-label="道友分类">
        {['营造傀儡', '修真道徒', '宇内道友'].map((name, i) => (
          <Button skin="custom" key={i} aria-pressed={tab === i} onClick={() => select(i)}>
            {name}
          </Button>
        ))}
      </nav>
      {!tab ? (
        <Artisan p={p} />
      ) : tab === 1 ? <Disciples p={p}/> : met ? (
        <article className="friends-destinations">
          <img width="128" src="/assets/npc/npc_youth_f5.webp" alt="苏若竹" />
          <h3>苏若竹 · 采药弟子</h3>
          <p>天川南门，赠药之交</p>
          <p>“药送到了。阿婆说，下回路过街口，记得来吃碗热面。”</p>
        </article>
      ) : (
        <div className="pu-empty">
          <img src="/assets/ui/manual_scroll.png" alt="" />
          尚未结识宇内道友
        </div>
      )}
    </div>
  );
}

type Route = { p: PlayerState; select: (slot: number) => void };
function Artisan({ p }: { p: PlayerState }) {
  const [slot, setSlot] = useState(0);
  const [dispatch, setDispatch] = useState(false);
  const limit = puppetCapacity(p.realm.realmId),
    count = getPuppet(p).units.length;
  function select(n: number) {
    if (!n || !getPuppet(p).units[n - 1]?.grade) setDispatch(false);
    setSlot(n);
    document.querySelector('.lobby-subview-content:has(.pu-friends)')?.scrollTo(0, 0);
  }
  return slot > 0 && slot <= Math.min(count + 1, limit) ? (
    <Detail key={slot} p={p} slot={slot} select={select} dispatch={dispatch} setDispatch={setDispatch} />
  ) : (
    <Roster p={p} select={select} />
  );
}
function Roster({ p, select }: Route) {
  const { units, drawing } = getPuppet(p),
    limit = puppetCapacity(p.realm.realmId),
    count = units.length;
  const battle = units.filter((u) => u.duty.kind === 'battle').length;
  const working = units.filter((u) => u.duty.kind !== 'idle' && u.duty.kind !== 'battle').length;
  const next = rules.seats[count];
  return (
    <section className="pu-roster" aria-label="傀儡列表">
      <header>
        <h3>
          傀儡列表{' '}
          <span>
            {count} / {limit}
          </span>
        </h3>
        <span>{count ? '随行 ' + battle + '　驻守 ' + working : '营建洞府 · 精炼灵材 · 随行出战'}</span>
      </header>
      <div className="pu-cards">
        {units.map(({ grade, parts, duty, name }, i) => {
          const seat = rules.seats[i],
            quality = rules.grades[grade - 1],
            goal = puppetPartTarget(grade);
          const full = parts.filter((level) => level >= goal.level).length;
          const state = quality
            ? quality.name + ' · ' + puppetStage(grade, parts).name
            : full === parts.length
              ? '待融灵'
              : '模具';
          const job = duty.kind === 'root' ? elementName(duty.element) : duties[duty.kind];
          return (
            <Button
              className="pu-card"
              key={seat.id}
              skin="custom"
              aria-label={(name ?? seat.name) + '傀儡详情'}
              onClick={() => select(i + 1)}
            >
              <img src={'/assets/puppet/grade-' + grade + '.svg'} alt="" />
              <span>
                <strong>
                  {name ?? seat.name} <em>{state}</em>
                </strong>
                <b>{grade ? job : full === parts.length ? '九窍已成' : '部件锻造中'}</b>
                <small>
                  {full === parts.length && grade
                    ? grade === rules.grades.length
                      ? '九件圆满'
                      : '九件齐备 · 可突破'
                    : goal.level + ' 级部件　' + full + ' / ' + parts.length}
                </small>
                <span className="pu-marks" aria-hidden>
                  {parts.map((n, index) => (
                    <i key={index} data-lit={n >= goal.level} />
                  ))}
                </span>
              </span>
              <span aria-hidden>›</span>
            </Button>
          );
        })}
        {count < limit && (
          <Button
            className="pu-card pu-new"
            skin="custom"
            aria-label={'筹备' + next.name + '傀儡'}
            onClick={() => select(count + 1)}
          >
            <img src={getItemConfig(rules.drawing.itemId)!.icon} alt="" />
            <span>
              <strong>{next.name}傀儡</strong>
              <small>
                {drawing === 'missing'
                  ? '天川拍卖会 · 傀儡设计图'
                  : drawing === 'owned'
                    ? '已拍得傀儡设计图'
                    : '四种百年灵材各 ' + rules.mold.each + ' 份'}
              </small>
              <b>{drawing === 'learned' ? '前往铸造' : drawing === 'owned' ? '查看学习方式' : '查看图谱'}</b>
            </span>
            <span aria-hidden>›</span>
          </Button>
        )}
        {!limit && (
          <div className="pu-locked">
            <img src={getItemConfig(rules.drawing.itemId)!.icon} alt="" />
            <span>
              <strong>筑基期开启</strong>可在天川拍卖会竞拍傀儡设计图。
            </span>
          </div>
        )}
        {limit < rules.seats.length && (
          <section className="pu-seals">
            <h4>境界名额</h4>
            <div>
              {rules.seats.map(({ id, realm }, i) => (
                <span key={id} data-open={i < limit}>
                  <b>{i + 1}</b>
                  {realm}
                </span>
              ))}
            </div>
            <small>
              晋入{rules.seats[limit].realm}期，可铸造{rules.seats[limit].name}傀儡。
            </small>
          </section>
        )}
      </div>
    </section>
  );
}
function Detail({
  p,
  slot,
  select,
  dispatch,
  setDispatch,
}: Route & {
  slot: number;
  dispatch: boolean;
  setDispatch: (active: boolean) => void;
}) {
  const s = getPuppet(p),
    u = s.units[slot - 1],
    grade = rules.grades[u?.grade - 1],
    goal = puppetPartTarget(u?.grade);
  const [workshop, show] = useState(false);
  const [draft, rename] = useState<string | null>(null);
  const checked = validateDisplayName(draft);
  const currentName = u?.name ?? rules.seats[slot-1].name;
  const error = !checked.ok ? checked.reason.replace('道号','名字') :
    checked.value === currentName ? '名字未改变' :
    p.resources.spiritStone < unitsToMicros(rules.renameCost) ? '灵石不足' : '';
  const { busy, note, send, clear } = usePuppetAction(p);
  const ready = goal && u?.parts.every((n) => n >= goal.level),
    title = grade ? '营造傀儡' : ready ? '待融灵' : u ? rules.mold.name : '营造傀儡';
  const props = { p, s, u, slot, send },
    stats = grade && puppetCombatUnit(u.grade, slot, p.realm.realmId, u.parts).stats;
  const job = u?.duty.kind === 'root' ? elementName(u.duty.element) : u && duties[u.duty.kind];
  const tabs = rules.seats.slice(0, Math.min(s.units.length + 1, puppetCapacity(p.realm.realmId)));
  return (
    <>
      <nav className="pu-detail-nav" aria-label="傀儡详情">
        <Button skin="link" disabled={busy} onClick={() => select(0)}>
          ‹ 返回列表
        </Button>
        <div className="pu-row">
          {tabs.map(({ name }, i) => (
            <Button
              skin="custom"
              key={name}
              disabled={busy}
              aria-label={'切换至' + (s.units[i]?.name ?? name)} title={s.units[i]?.name}
              aria-pressed={i + 1 === slot}
              onClick={() => select(i + 1)}
            >
              {i >= s.units.length ? '＋' : null}
              {name}
            </Button>
          ))}
        </div>
      </nav>
      <div className="pu-desk">
        <section className="pu-stage">
          <img src={'/assets/puppet/grade-' + (u?.grade ?? 0) + '.svg'} alt={title} />
          {stats && u.grade > puppetCapacity(p.realm.realmId) && (
            <span className="pu-limit">驾驭受境界限制</span>
          )}
          <div>
            <h3>
              {u?.name || (rules.seats[slot - 1].name + ' · ' + title)}
            </h3>
            <p>
              {grade
                ? grade.name + ' · ' + puppetStage(u.grade, u.parts).name + '　' + job
                : u
                  ? ready
                    ? '九窍已成'
                    : '部件成形　' + u.parts.filter((n) => n >= goal.level).length + ' / ' + u.parts.length
                  : '天川商盟 · 机关图谱'}
            </p>
            {stats && (
              <small className="pu-stats">
                <span>
                  战力 <b>{getCombatPower(stats)}</b>
                </span>
                <span>
                  气血 <b>{Math.round(stats.health)}</b>
                </span>
                <span>
                  攻击 <b>{Math.round(stats.attack)}</b>
                </span>
              </small>
            )}
          </div>
        </section>
        <fieldset disabled={busy} className={u ? 'pu-book pu-console' : 'pu-book'}>
          {u && (
            <nav className="pu-row pu-tabs" aria-label="傀儡操控">
              {['部件', '差遣'].map((n, i) => (
                <Button
                  skin="custom"
                  key={n}
                  disabled={i === 1 && !grade}
                  aria-pressed={dispatch === !!i}
                  onClick={() => {
                    setDispatch(!!i);
                    clear();
                  }}
                >
                  {n}
                </Button>
              ))}
            </nav>
          )}
          {!u ? <Prepare {...props} /> : grade && dispatch ? <Dispatch {...props} /> : <Parts {...props} />}
          <div className="pu-foot">
            {grade && <Button skin="link" onClick={() => rename(currentName)}>改名</Button>}
            <span role="status">{note}</span>
            {s.drawing === 'learned' && !dispatch && (
              <Button skin="link" onClick={() => show(true)}>
                灵材提纯 ›
              </Button>
            )}
          </div>
        </fieldset>
        {draft !== null && <ConfirmDialog title="傀儡改名" label="确认改名" risk="none" resetKey={slot}
          disabled={busy || !!error} onCancel={() => rename(null)} onConfirm={async () => {
            if (!checked.ok || error) return;
            rename(null);
            await send({slot,op:'rename',name:checked.value}, '已改名为' + checked.value);
          }}>
          <p>{currentName} · 每次改名消耗 {rules.renameCost} 灵石</p>
          <GameInput type="text" className="game-input-framed" aria-label="傀儡新名" value={draft} maxLength={16} placeholder="输入新名" onChange={e=>rename(e.target.value)} />
          <p role="status">{error || '可使用 2–8 个汉字、字母或数字'}</p>
        </ConfirmDialog>}
        {workshop && (
          <ScrollModal
            scene
            open
            title="精炼工坊 · 灵材提纯"
            className="pu-vault"
            onClose={() => show(false)}
            closePosition="top-right"
          >
            <Purification />
          </ScrollModal>
        )}
      </div>
    </>
  );
}
function Cost({ s, tier, cost }: { s: PuppetState; tier: number; cost?: number[] }) {
  return (
    <div className="pu-cost" aria-label={cost ? '持有与所需灵材' : '持有灵材'}>
      {rules.resources.map((r, i) => {
        const m = refinedItem(i, tier),
          owned = s.stock[i][tier];
        return (
          <div key={r.id} title={m.description}>
            <img src={m.icon} alt="" />
            {m.name}
            <b data-short={cost && owned < cost[i]} data-compact={owned >= 10000} title={'持有 ' + owned}>
              {owned >= 10000 ? formatCompactNumber(owned) : owned}
              {cost && (owned >= 10000 ? '/' : ' / ') + cost[i]}
            </b>
          </div>
        );
      })}
    </div>
  );
}
function Prepare({ p, s, slot, send }: Omit<Panel, 'u'>) {
  const learned = s.drawing === 'learned';
  const drawing = p.inventory.find((i) => i.itemId === rules.drawing.itemId);
  return (
    <>
      <div className="pu-scroll">
        <img src={getItemConfig(rules.drawing.itemId)!.icon} alt="" />
        <div>
          <h3>{rules.drawing.name}</h3>
          <p>{rules.drawing.description}</p>
        </div>
      </div>
      {learned ? (
        <>
          <h3>铸造模具</h3>
          <p>{rules.mold.description}</p>
          <Cost s={s} tier={0} cost={rules.resources.map(() => rules.mold.each)} />
          <Button
            skin="primary"
            disabled={s.stock.some((row) => row[0] < rules.mold.each)}
            onClick={() => send({ slot, op: 'cast' }, '模具铸成')}
          >
            铸造营造傀儡模具
          </Button>
        </>
      ) : (
        <>
          <ol className="pu-steps">
            <li>在天川拍卖会拍得设计图，前往纳戒学习。</li>
            <li>各备 {rules.mold.each} 份百年灵材，铸造模具。</li>
            <li>九个部件升至 {rules.grades[0].level} 级，融入一只绿色灵兽。</li>
          </ol>
          {s.drawing === 'owned' ? (
            <>
              <p>{drawing ? '设计图已收入纳戒 · 图纸' : '纳戒已满，腾出一格后重新登录可收取图纸。'}</p>
              <Button
                skin="primary"
                onClick={() =>
                  drawing
                    ? useGameStore.getState().visitGongfaDestination(drawing.instanceId)
                    : useGameStore.getState().setActiveTab('bag')
                }
              >
                前往纳戒
              </Button>
            </>
          ) : (
            <EstateEntry start="专拍" label="前往拍卖会" />
          )}
        </>
      )}
    </>
  );
}
function Parts(props: Panel) {
  const { s, u, slot, send } = props;
  const [part, select] = useState(1),
    [bulk, setBulk] = useState(false);
  const goal = puppetPartTarget(u.grade);
  const next = rules.grades[u.grade];
  const levels = u.parts;
  const left = Math.max(0, goal.level - levels[part]);
  const n = bulk ? left : 1;
  const bill = partCost(u, part, n);
  const breakthrough = puppetBreakthroughCost(u);
  const full = levels.every((level) => level >= goal.level);
  const fusion = !u.grade && full;
  const rank = rules.grades[u.grade - 1];
  const milestones = rank
    ? rules.periods
        .slice(1)
        .map((period) => `${(u.grade === 1 ? 0 : rank.level) + period.start} 级${period.name}`)
        .join(' · ')
    : '';
  return (
    <>
      <section className="pu-work pu-forge">
        <h3>
          {fusion
            ? '九窍已成 · 融灵启枢'
            : !u.grade
              ? `九件齐 ${goal.level} 级 · 可融入绿色灵兽`
              : full
                ? next
                  ? `九件齐备 · 突破${next.realm}`
                  : '金色 · 九件圆满'
                : `${milestones} · ${goal.level} 级${next ? '突破' : '圆满'}`}
        </h3>
        <div className="pu-parts">
          {rules.parts.map((name, i) => (
            <Button
              key={name}
              skin="custom"
              data-complete={levels[i] >= goal.level}
              aria-pressed={part === i}
              onClick={() => select(i)}
            >
              <img src={'/assets/puppet/part-' + i + '.svg'} alt="" />
              <span>
                {name}
                <small>{levels[i]} 级</small>
              </span>
            </Button>
          ))}
        </div>
        <p className="pu-description">
          {breakthrough
            ? '九个部件均已达标，耗用下列灵材突破。'
            : full && !fusion
              ? rules.awakened
              : rules.descriptions[part]}
        </p>
        {fusion ? (
          <div className="pu-fusion">
            <img src="/assets/puppet/seal.svg" alt="" />
            <p>
              融入一只未锁定、未上阵的绿色灵兽，
              <br />
              即可激活筑基初期傀儡。
            </p>
          </div>
        ) : (
          <Cost s={s} tier={breakthrough?.tier ?? goal.material} cost={(breakthrough ?? bill)?.cost} />
        )}
      </section>
      {fusion ? (
        <Fusion {...props} />
      ) : (
        <div className="pu-command">
          {breakthrough && next ? (
            <>
              <span>
                {rank.realm}后期 → {next.realm}初期
              </span>
              <Button
                skin="primary"
                disabled={breakthrough.cost.some((v, i) => s.stock[i][breakthrough.tier] < v)}
                onClick={() => send({ slot, op: 'advance' }, '已突破至' + next.realm + '初期')}
              >
                突破至{next.name} · {next.realm}
              </Button>
            </>
          ) : (
            <>
              {u.grade > 0 && !full ? (
                <Button
                  skin="custom"
                  aria-pressed={bulk}
                  disabled={!left || (left === 1 && !bulk)}
                  onClick={() => setBulk(!bulk)}
                >
                  {bulk ? '改为单级' : '升至 ' + goal.level + ' 级'}
                </Button>
              ) : (
                <span>
                  {full
                    ? '九件圆满'
                    : '已成形 ' + levels.filter((n) => n >= goal.level).length + ' / ' + levels.length}
                </span>
              )}
              <Button
                skin="primary"
                disabled={!bill || bill.cost.some((v, i) => s.stock[i][bill.tier] < v)}
                onClick={() =>
                  bill &&
                  send(
                    { slot, op: 'upgrade', part, levels: n },
                    rules.parts[part] + '已升至 ' + (levels[part] + n) + ' 级',
                  )
                }
              >
                {bill ? '升级' + rules.parts[part] + ' ＋' + n : rules.parts[part] + '已达上限'}
              </Button>
            </>
          )}
        </div>
      )}
    </>
  );
}
function Fusion({ p, slot, send }: Panel) {
  const candidates = fusionCandidates(p);
  const [id, select] = useState<number>(),
    [ask, confirm] = useState(false);
  const pet = candidates.find((x) => x.petId === id);
  return (
    <div className="pu-command">
      {!candidates.length ? (
        <>
          <span>暂无可融入的灵兽，可前往万宝主阁一层购买，在纳戒中认主。</span>
          <Button skin="primary" disabled>
            融灵激活
          </Button>
        </>
      ) : (
        <>
          <GameSelect
            aria-label="融灵灵兽"
            value={pet?.petId ?? ''}
            onChange={(v) => select(Number(v))}
            options={[
              { value: '', label: '选择绿色灵兽' },
              ...candidates.map((x) => ({
                value: x.petId,
                label: (x.nickname || petForm(x.speciesId, 1).formName) + ' #' + x.petId,
                icon: petPortrait(x.speciesId, 1, 'thumb').src,
              })),
            ]}
          />
          <Button skin="primary" disabled={!pet} onClick={() => confirm(true)}>
            融灵激活
          </Button>
          {ask && pet && (
            <ConfirmDialog
              title="融灵确认"
              risk="permanent"
              label="确认融灵"
              resetKey={pet.petId}
              onCancel={() => confirm(false)}
              onConfirm={() => {
                confirm(false);
                void send({ slot, op: 'activate', petId: pet.petId }, '傀儡已激活');
              }}
            >
              绿色灵兽 {pet.nickname || petForm(pet.speciesId, 1).formName} #{pet.petId} 将永久融入
              {rules.seats[slot - 1].name}傀儡，培养投入不返还。图鉴记录保留。
            </ConfirmDialog>
          )}
        </>
      )}
    </div>
  );
}
function Dispatch({ p, u, slot, send }: Panel) {
  const current = u.duty;
  const [kind, set] = useState<PuppetDuty['kind']>(current.kind);
  const [element, choose] = useState<ElementId | 'all'>(current.kind === 'root' ? current.element : elements[0].id);
  const [draft, edit] = useState<Partial<Record<CaveFacilityId, string>>>({});
  const targets = CAVE_FACILITIES.filter((f) => draft[f.id] !== undefined).map(({ id }) => ({
    id,
    target: p.caveFacilityLevels[id] + Number(draft[id]),
  }));
  const valid =
    targets.length > 0 &&
    targets.every(
      ({ id, target }) =>
        Number.isSafeInteger(target) && target > p.caveFacilityLevels[id] && target <= caveV2LevelCap(p, id),
    );
  const duty: PuppetDuty =
    kind === 'build' ? { kind, targets } : kind === 'root' ? { kind, element } : { kind };
  const plan = getSpiritArrayUpgradePlan(p),
    root = element === 'all' ? null : getSpiritRootUpgradePlan(p, element);
  const occupied = puppetConflict(p, slot, duty);
  const blocked =
    current.kind === 'build' &&
    current.targets.some(
      (t) => p.caveFacilityLevels[t.id] < t.target && getCaveV2Upgrade(p, t.id).capacityBlocked,
    );
  const last =
    current.kind === 'build'
      ? current.targets.map((t) => (
          <span key={t.id}>
            {facilityName(t.id)} {p.caveFacilityLevels[t.id]}/{t.target}
          </span>
        ))
      : current.kind === 'root'
        ? current.element === 'all' ? '全部灵根 · 低阶优先' : elementName(current.element) + ' ' + p.spiritRoots.stages[current.element] + ' 阶'
        : '';
  return (
    <>
      <section className="pu-work pu-orders">
        <header className="pu-current">
          <strong>当前 · {duties[current.kind]}</strong>
          <span className="pu-progress">{last || '每具仅执行一项差遣'}</span>
        </header>
        <div className="pu-jobs">
          {(Object.keys(duties) as PuppetDuty['kind'][]).map((k) => (
            <Button key={k} skin="custom" aria-pressed={kind === k} onClick={() => set(k)}>
              {duties[k]}
            </Button>
          ))}
        </div>
        <div className="pu-order-detail">
          {kind === 'build' ? (
            <>
              <p>分别设置增加等级，优先扩建耗木少的设施。</p>
              <div className="pu-build">
                {CAVE_FACILITIES.map(({ id, name }) => {
                  const level = p.caveFacilityLevels[id],
                    limit = caveV2LevelCap(p, id) - level,
                    active = draft[id] !== undefined;
                  return (
                    <div key={id} data-active={active}>
                      <Button
                        skin="custom"
                        aria-pressed={active}
                        disabled={!limit || (!active && targets.length >= rules.buildSlots)}
                        onClick={() => edit({ ...draft, [id]: active ? undefined : '1' })}
                      >
                        {name} {level}级
                      </Button>
                      <label>
                        ＋
                        <GameInput
                          disabled={!active}
                          inputMode="numeric"
                          placeholder="0"
                          type="number"
                          min={1}
                          max={limit}
                          aria-label={name + '增加等级'}
                          value={draft[id] ?? ''}
                          onChange={(e) => edit({ ...draft, [id]: e.target.value })}
                        />
                      </label>
                    </div>
                  );
                })}
                <span>
                  已选 {targets.length} / {rules.buildSlots} 处
                </span>
              </div>
            </>
          ) : kind === 'array' ? (
            <>
              <img src="/assets/ui/spirit_gathering_array.webp" alt="" />
              <p>
                自动提升聚灵阵 · 当前 {plan.level} / {plan.realmCap} 重。
                {plan.cost && plan.level < plan.realmCap
                  ? '下次消耗灵木 ' +
                    plan.cost.wood +
                    '、玄铁 ' +
                    plan.cost.iron +
                    '、灵草 ' +
                    plan.cost.herb +
                    '、灵石 ' +
                    plan.spiritStoneCost +
                    '。'
                  : ''}
                {plan.reason === 'insufficient_capacity' ? '仓容不足，请先扩建。' : ''}
              </p>
            </>
          ) : kind === 'root' ? (
            <>
              <div className="pu-row">
                <Button skin="custom" aria-pressed={element === 'all'} aria-label="全部灵根" onClick={() => choose('all')}>全部</Button>
                {elements.map(({ id, name }) => (
                  <Button
                    skin="custom"
                    key={id}
                    aria-pressed={id === element}
                    aria-label={name}
                    onClick={() => choose(id)}
                  >
                    {name.slice(0, 1)}
                  </Button>
                ))}
              </div>
              {!root ? <p>消耗主阵灵气，优先提升可升级的低阶灵根，五行各自计价。</p> : <p>
                消耗主阵灵气自动培养所选灵根 · 当前 {root.stage} / {root.maxStage} 阶。
                {root.insufficientReason === 'insufficient_capacity'
                  ? '请先提升聚灵阵。'
                  : root.stage < root.maxStage
                    ? '下次需要 ' + root.qiCost + ' 灵气。'
                    : ''}
              </p>}
            </>
          ) : kind === 'garden' ? (
            <>
              <img src="/assets/garden/basket.webp" alt="" />
              <p>
                {p.estate?.rank === 2
                  ? '前往药圃，选择药田开启自动采收、补种与施肥。离线照料时长与修为收益相同。'
                  : '建成山庄后可派遣傀儡照料药圃。'}
              </p>
            </>
          ) : kind === 'refine' ? (
            <>
              <div className="pu-order-icons">
                {rules.resources.map((r, i) => (
                  <img key={r.id} src={refinedItem(i, 0).icon} alt="" />
                ))}
              </div>
              <p>将仓满后溢出的灵粮、灵木、玄铁和灵草提纯为百年灵材。余量累积到下一次。</p>
              <p>
                粮、木各 {rules.resources[0].base} 份出一份，铁、草各 {rules.resources[2].base} 份出一份。
              </p>
            </>
          ) : kind === 'battle' ? (
            <>
              <img src="/assets/ui/manual_sword_manual.png" alt="" />
              <p>与主人及出战灵兽一同迎敌，单人渡劫和宗门单挑除外。</p>
            </>
          ) : (
            <>
              <img src="/assets/puppet/seal.svg" alt="" />
              <p>收回傀儡，停止驻守和随行出战。</p>
            </>
          )}
        </div>
      </section>
      <div className="pu-command">
        <span
          role="status"
          data-warn={!!occupied || blocked || (kind === 'build' && !!targets.length && !valid)}
        >
          {occupied ? (
            '此处已有' + (getPuppet(p).units[occupied-1]?.name ?? rules.seats[occupied - 1].name + '傀儡') + '驻守。'
          ) : kind === 'build' && targets.length ? (
            valid ? (
              <span className="pu-preview">
                {targets.map((t) => (
                  <span key={t.id}>
                    {facilityName(t.id)}→{t.target}级
                  </span>
                ))}
              </span>
            ) : (
              '请输入有效的增加等级。'
            )
          ) : blocked ? (
            '灵木仓容不足，需先扩建林场。'
          ) : (
            '离线工作上限 ' + TIME.maxOfflineSeconds / 3600 + ' 小时'
          )}
        </span>
        <Button
          skin="primary"
          disabled={
            occupied > 0 ||
            (kind === 'build'
              ? !valid
              : kind === 'root'
                ? !p.qiV2?.rootTested || (current.kind === 'root' && current.element === element)
                : (kind === 'garden' && p.estate?.rank !== 2) || kind === current.kind)
          }
          onClick={async () => {
            const ok = await send({ slot, op: 'assign', duty }, '已下令 · ' + duties[kind]);
            if (ok && kind === 'build') edit({});
          }}
        >
          {kind === 'idle' ? '召回傀儡' : kind === 'battle' ? '上阵' : '确认驻守'}
        </Button>
      </div>
    </>
  );
}
