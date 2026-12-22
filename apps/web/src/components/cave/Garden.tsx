import { refinedItem, puppetRules } from '@xianxia/shared';
import { useEffect, useState, type ReactNode } from 'react';
import {
  GARDEN as cfg,
  HOUR,
  trees,
  goods,
  baths,
  blends,
  crops,
  treeLevel,
  cropEffect,
  cropTime,
  soulTimeRemaining,
  firstTrees,
  immortalHerbs,
  getEstate,
  getGarden,
  gardenRank,
  gardenKeeper,
  gardenSeedKnown,
  gardenPlotCost,
  gardenBathCost,
  gardenCanPay,
  gardenHarvestCount,
  gardenMifaRate,
  getPuppet,
  resourceUnits,
  type PlayerState,
  type EstateIntent,
  type GardenAction,
  type Tree,
  type Herb,
  type Bath,
  type Blend,
  type GardenGood,
  type GardenCost,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { syncClient } from '../../services/syncClient';
import { GameButton as Button, ScrollModal } from '../game';
import { usePhone } from '../phone/PhonePages';
import './garden.css';

const ids = <T extends object>(record: T) => Object.keys(record) as (keyof T & string)[];
const art = (id: string) => '/assets/garden/' + id + '.webp';
const years = (age: number) => Math.floor((age * cfg.yearsPerHour) / HOUR);
const nameOf = (slot: number) => (slot >= 12 ? '仙田' : '药田') + ((slot % 12) + 1);
function time(ms: number) {
  const n = Math.max(0, Math.ceil(ms / 1000)),
    h = Math.floor(n / 3600),
    m = Math.floor(n / 60) % 60;
  return h ? h + '时' + m + '分' : m ? m + '分' + (n % 60) + '秒' : n + '秒';
}
const rooms = {
  tree: '镇府仙植',
  bath: '洗髓灵池',
  tea: '松风茶亭',
  keeper: '傀儡照料',
  store: '百草药藏',
  plot: '药田',
};
type Room = keyof typeof rooms;
type Action = (action: GardenAction, label: string, back?: boolean) => void;
type Props = { p: PlayerState; act: Action };
const reasons: Record<string, string> = {
  garden_changed: '药圃有变化，请重新选择。',
  garden_materials: '材料不足',
  garden_limit: '已到上限',
  garden_pet: '请先让灵兽出战',
  inventory_full: '纳戒已满',
  estate_unripe: '尚未成熟',
  garden_seed: '还未获得这株仙苗',
};
const labelOf = (n: number) => cfg.grades[n];
function Pick<T extends string>({
  list,
  value,
  onPick,
  icon,
  title,
  sub,
}: {
  list: T[];
  value: T;
  onPick: (id: T) => void;
  icon: (id: T) => string;
  title: (id: T) => string;
  sub?: (id: T) => ReactNode;
}) {
  return (
    <div className="gr-picks" data-size={list.length}>
      {list.map((id) => (
        <Button skin="custom" key={id} aria-pressed={id === value} onClick={() => onPick(id)}>
          <img src={art(icon(id))} alt="" />
          {title(id)}
          {sub && <small>{sub(id)}</small>}
        </Button>
      ))}
    </div>
  );
}
function Do({
  children,
  click,
  off,
  minor = false,
}: {
  children: ReactNode;
  click: () => void;
  off?: boolean;
  minor?: boolean;
}) {
  return (
    <Button
      skin="custom"
      disabled={off}
      className={minor ? 'gr-secondary' : 'gr-primary'}
      onClick={click}
    >
      {children}
    </Button>
  );
}
function Cost({ p, cost, extra }: { p: PlayerState; cost: GardenCost; extra?: ReactNode }) {
  const { stock } = getGarden(p);
  return (
    <div className="gr-cost">
      {ids(cost).map((id) => (
        <span key={id} data-short={(stock[id] ?? 0) < cost[id]!}>
          <img src={art(id)} alt="" />
          {goods[id].name} {stock[id] ?? 0}/{cost[id]}
        </span>
      ))}
      {extra}
    </div>
  );
}
export function Garden({ p, close }: { p: PlayerState; close: () => void }) {
  const [room, view] = useState<Room | null>(null),
    [slot, focus] = useState(0),
    [offset, scroll] = useState(0);
  const [busy, wait] = useState(false),
    [note, tell] = useState(''),
    phone = usePhone();
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => tell(''), 3200);
    return () => clearTimeout(id);
  }, [note]);
  const g = getGarden(p),
    rank = gardenRank(p),
    keeper = gardenKeeper(p),
    ready = gardenHarvestCount(p);
  const active = g.active,
    t = active ? g.trees[active] : null,
    lv = t ? treeLevel(years(t.age)) : 0;
  const fields = Array.from({ length: cfg.normal[rank] }, (_, i) => i).concat(
    Array.from({ length: cfg.immortal[rank] }, (_, i) => i + 12),
  );
  const width = phone ? 3 : 6,
    pages = Math.ceil(fields.length / width),
    page = Math.floor(offset / width),
    slots = fields.slice(page * width, (page + 1) * width);
  const unbuilt = fields.find((i) => !g.plots[i]);
  const open = (where: Room | null) => {
    tell('');
    view(where);
  };
  const select = (i: number) => {
    focus(i);
    open('plot');
  };
  async function send(intent: EstateIntent, label: string, back = false) {
    if (busy) return;
    wait(true);
    tell('');
    const generation = syncClient.getSnapshot().generation;
    try {
      const result = await confirmProgressionAction(() =>
        useGameStore
          .getState()
          .growthAction({ type: 'estate', revision: getEstate(p).revision, intent }),
      );
      if (generation !== syncClient.getSnapshot().generation) return;
      if (!result.confirmed) {
        tell(
          reasons[syncClient.getSnapshot().message] || result.feedback.message || '请核对药圃后再试。',
        );
        return;
      }
      if (back) view(null);
      tell(label);
    } catch {
      tell('尚未确认，请核对药圃后再试。');
    } finally {
      wait(false);
    }
  }
  const act: Action = (action, label, back) => void send({ type: 'garden', action }, label, back);
  const props = { p, act };
  const toast = (note || busy) && (
    <div className="gr-toast" role="status">
      {note || '稍候…'}
    </div>
  );
  const fruitReady = active && t && t.fruitMs >= trees[active].hours * HOUR;
  const n = fields.filter((i) => g.plots[i]).length;
  return (
    <>
      <ScrollModal
        scene
        open
        title="后山药圃"
        titleContent={
          <>
            百草仙园<i>后山</i>
          </>
        }
        className="garden-scene"
        closePosition="top-right"
        onClose={close}
      >
        <div className="gr-world">
          <div className="gr-haze" aria-hidden="true" />
          <div className="gr-info">
            药田 {n} / {fields.length}　{keeper ? '傀儡照料中' : '亲自照料'}
          </div>
          <Button skin="custom" className="gr-store" onClick={() => open('store')}>
            <img src={art('basket')} alt="" />
            药藏
          </Button>
          <Button
            skin="custom"
            className="gr-site gr-tree"
            data-young={(active && lv < 2) || undefined}
            onClick={() => open('tree')}
          >
            <img src={art(active ? active + '-' + lv : 'wisdom-5')} alt="" />
            <span>
              {active ? trees[active].name : '择一仙植镇府'}
              {active && <small>{fruitReady ? '可摘取' : labelOf(lv)}</small>}
            </span>
          </Button>
          <Button skin="custom" className="gr-site gr-pool" onClick={() => open('bath')}>
            <img src={art('spring')} alt="" />
            <span>洗髓灵池</span>
          </Button>
          <Button skin="custom" className="gr-site gr-house" onClick={() => open('tea')}>
            <img src={art('pavilion')} alt="" />
            <span>松风茶亭</span>
          </Button>
          <div aria-hidden="true" className="gr-dust">
            {Array.from({ length: 23 }, (_, i) => (
              <i
                key={i}
                style={{
                  left: ((i * 37) % 96) + 2 + '%',
                  top: ((i * 23) % 45) + 17 + '%',
                  animationDelay: -i * 0.41 + 's',
                }}
              />
            ))}
          </div>
          <div className="gr-terrace">
            {slots.map((i) => {
              const field = g.plots[i],
                id = field?.crop,
                progress = id ? field.elapsed / cropTime(id) : 0;
              const text = !field
                ? '开垦'
                : !id
                  ? '播种'
                  : progress >= 1
                    ? '可采收'
                    : time(i<12?soulTimeRemaining(p,cropTime(id)-field.elapsed,'plot'):cropTime(id)-field.elapsed);
              return (
                <Button
                  skin="custom"
                  key={i}
                  aria-label={nameOf(i) + ' ' + (id ? crops[id].name + ' ' : '') + text}
                  className="gr-field"
                  data-ripe={progress === 1}
                  onClick={() => select(i)}
                >
                  <img
                    className="gr-soil"
                    data-spirit={i >= 12}
                    src={art(!field ? 'wild' : 'soil')}
                    alt=""
                  />
                  {id ? (
                    <img
                      className="gr-stem"
                      style={{ width: (progress >= 1 ? 64 : 39 + progress * 22) + '%' }}
                      src={art(progress < 0.23 ? 'sprout' : id)}
                      alt=""
                    />
                  ) : (
                    <i>{!field ? <img src={art('hoe')} alt="" /> : '＋'}</i>
                  )}
                  <span>
                    {field?.repeat && keeper ? '↻ ' : ''}
                    {i >= 12 && !id ? '仙田 · ' : ''}
                    {text}
                  </span>
                </Button>
              );
            })}
          </div>
          <div className="gr-bank">
            {pages > 1 && (
              <Button
                skin="custom"
                aria-label="上一片药田"
                onClick={() => scroll(((page + pages - 1) % pages) * width)}
              >
                ‹
              </Button>
            )}
            {['云畦', '松畦', '月畦', '星畦', '仙畦'][page]}
            {pages > 1 && (
              <>
                　{page + 1} / {pages}
                <Button
                  skin="custom"
                  aria-label="下一片药田"
                  onClick={() => scroll(((page + 1) % pages) * width)}
                >
                  ›
                </Button>
              </>
            )}
          </div>
          <nav className="gr-dock">
            <Button skin="custom" onClick={() => open('keeper')}>
              <img src={art('keeper')} alt="" />
              傀儡
            </Button>
            <Button
              skin="custom"
              disabled={!ready || busy}
              onClick={() => act({ op: 'harvest' }, '已收入药藏 · ' + ready + ' 株', true)}
            >
              <img src={art('harvest')} alt="" />
              一键采收{ready > 0 ? ' · ' + ready : ''}
            </Button>
            <Button
              skin="custom"
              onClick={() => {
                const i = unbuilt ?? fields.find((i) => !g.plots[i]?.crop) ?? fields[0];
                scroll(fields.indexOf(i));
                select(i);
              }}
            >
              <img src={art('hoe')} alt="" />
              {unbuilt !== undefined ? '开田' : '理田'}
            </Button>
          </nav>
          {(g.incense || g.tea > 0) && (
            <Button skin="custom" className="gr-buffs" onClick={() => open('tea')}>
              {g.incense && <img src={art(g.incense.id)} alt={blends[g.incense.id].name} />}
              {g.tea > 0 && <img src={art('tea')} alt="悟道茶" />}
            </Button>
          )}
          {!room && toast}
        </div>
      </ScrollModal>
      {room && (
        <ScrollModal
          scene
          open
          title={room === 'plot' ? nameOf(slot) : rooms[room]}
          closePosition="top-right"
          className={'garden-sheet gr-' + room + '-sheet'}
          onClose={() => open(null)}
        >
          <fieldset disabled={busy}>
            {room === 'plot' ? (
              <Field {...props} slot={slot} keeper={keeper} hire={() => open('keeper')} />
            ) : room === 'store' ? (
              <Store {...props} visit={open} />
            ) : room === 'tree' ? (
              <TreeHouse {...props} />
            ) : room === 'bath' ? (
              <Spring {...props} />
            ) : room === 'tea' ? (
              <Tea {...props} />
            ) : (
              <Keeper
                p={p}
                keeper={keeper}
                assign={(i) =>
                  send(
                    {
                      type: 'puppet',
                      action: { op: 'assign', slot: i, duty: { kind: keeper ? 'idle' : 'garden' } },
                    },
                    keeper ? '已召回傀儡' : '已派往药圃',
                  )
                }
              />
            )}
          </fieldset>
          {toast}
        </ScrollModal>
      )}
    </>
  );
}

function Field({
  p,
  slot,
  keeper,
  act,
  hire,
}: Props & { slot: number; keeper: number; hire: () => void }) {
  const g = getGarden(p),
    field = g.plots[slot],
    c = gardenPlotCost(slot),
    stock = getPuppet(p).stock;
  const [seed, pick] = useState<Herb>(c.immortal ? 'lotus' : 'lingzhi');
  const crop = field?.crop || seed,
    info = crops[crop],
    known = gardenSeedKnown(p, crop);
  const free = !p.estate?.planted && (crop === 'lingzhi' || crop === 'sunflower');
  if (!field) {
    const ok =
      resourceUnits(p.resources.spiritStone) >= c.stones &&
      stock[1][c.tier] >= c.amount &&
      stock[3][c.tier] >= c.amount;
    return (
      <>
        <img className="gr-feature" src={art('soil')} alt="" />
        <h3>{c.immortal ? '仙田 · 培育天心莲与九叶玄参' : '灵壤 · 可植八味灵药'}</h3>
        <p>
          消耗 {c.stones} 灵石 · {labelOf(c.tier + 1)}玄木、灵草各 {c.amount} 份
        </p>
        <p>
          持有灵石 {Math.floor(resourceUnits(p.resources.spiritStone))} · 玄木 {stock[1][c.tier]} · 灵草{' '}
          {stock[3][c.tier]}
        </p>
        <Do off={!ok} click={() => act({ op: 'open', slot }, '已开垦' + nameOf(slot))}>
          {ok ? '开垦药田' : '材料不足 · 可在精炼工坊提纯'}
        </Do>
      </>
    );
  }
  const work=cropTime(crop)-field.elapsed;
  const left=slot<12?soulTimeRemaining(p,work,'plot'):work;
  const manage = (repeat: boolean, fertilize: boolean) =>
    act({ op: 'manage', slot, repeat, fertilize }, repeat ? '傀儡会在采收后补种' : '已改为亲自采收');
  return (
    <>
      {!field.crop ? (
        <Pick
          list={ids(crops).filter((id) => immortalHerbs.includes(id) === c.immortal)}
          value={seed}
          onPick={pick}
          icon={(id) => id}
          title={(id) => crops[id].name}
          sub={(id) => (gardenSeedKnown(p, id) ? crops[id].hours + ' 小时' : '未得种')}
        />
      ) : (
        <img className="gr-feature" src={art(crop)} alt="" />
      )}
      <h3>
        {info.name} ·{' '}
        {field.crop
          ? left
            ? time(left) + '后成熟'
            : '已成熟'
          : known
            ? free
              ? '首株即熟'
              : info.hours + ' 小时成熟'
            : info.source}
      </h3>
      <p>{info.desc}</p>
      <p>
        炼丹可省{cropEffect(crop)}
        {crop === 'blood' ? '，炼灵兽丹可省妖肉 ' + cfg.beastMeatSaved + ' 份' : ''}
      </p>
      {!field.crop ? (
        <Do
          off={!known}
          click={() =>
            act(
              { op: 'plant', slot, crop },
              free ? '地母石滋养，灵药已成熟' : '已种下' + info.name,
              !free,
            )
          }
        >
          种下{info.name}
        </Do>
      ) : left ? (
        <>
          <progress value={field.elapsed} max={cropTime(crop)} />
          <Do off={field.fed || !stock[3][0]} click={() => act({ op: 'fertilize', slot }, '施肥完成')}>
            {field.fed ? '本茬已施肥' : '百年灵草 ×1 · 催长 ' + cfg.fertilizer + '%'}
          </Do>
        </>
      ) : (
        <Do click={() => act({ op: 'harvest', slot }, info.name + ' · 已采收', true)}>采收灵药</Do>
      )}
      {keeper ? (
        <div>
          <Do minor click={() => manage(!field.repeat, false)}>
            {field.repeat ? '停止自动补种' : '自动采收并补种'}
          </Do>
          {field.repeat && (
            <Do minor click={() => manage(true, !field.fertilize)}>
              {field.fertilize ? '关闭施肥' : '每茬施肥 · 耗百年灵草 ×1'}
            </Do>
          )}
        </div>
      ) : (
        <Do minor click={hire}>
          派傀儡照料
        </Do>
      )}
    </>
  );
}

function Spring({ p, act }: Props) {
  const g = getGarden(p),
    level = gardenRank(p);
  const [rank, choose] = useState(level),
    [id, pick] = useState<Bath>('jade');
  const b = baths[id],
    cost = gardenBathCost(id, rank),
    limit = cfg.bathCaps[rank],
    used = g.baths[rank][id] ?? 0;
  const iron = getPuppet(p).stock[2][0],
    enough = gardenCanPay(g, cost) && (id !== 'gold' || !!iron);
  const gain = b.label + ' +' + b.gain[rank];
  return (
    <>
      <div className="gr-ranks">
        {cfg.names.slice(0, level + 1).map((name, i) => (
          <Button key={name} skin="custom" aria-pressed={i === rank} onClick={() => choose(i)}>
            {name}
          </Button>
        ))}
      </div>
      <Pick
        list={ids(baths)}
        value={id}
        onPick={pick}
        icon={(i) => i}
        title={(i) => baths[i].name}
        sub={(i) => baths[i].label + ' +' + baths[i].gain[rank]}
      />
      <h3>
        {b.name} · {used} / {limit} 次
      </h3>
      <progress value={used} max={limit} />
      <p>每次永久提升{gain}，突破后仍可补浴。</p>
      <Cost
        p={p}
        cost={cost}
        extra={id === 'gold' && <span data-short={!iron}>百年玄铁 {iron}/1</span>}
      />
      <Do
        off={used >= limit || !enough}
        click={() => act({ op: 'bath', id, rank }, b.name + ' · ' + gain)}
      >
        {used >= limit ? '本境已圆满' : enough ? '入池沐浴' : '药材不足'}
      </Do>
      {g.stock.nine > 0 && used < limit && (
        <Do minor click={() => act({ op: 'bath', id, rank, substitute: true }, b.name + ' · ' + gain)}>
          以九叶玄参 ×1 代替全方
        </Do>
      )}
    </>
  );
}
function Tea({ p, act }: Props) {
  const g = getGarden(p),
    s = g.incense;
  const [id, pick] = useState<Blend>(s?.id ?? 'focus'),
    [confirm, ask] = useState(false);
  const b = blends[id],
    tea = id === 'tea',
    held = g.stock[id] ?? 0,
    lit = tea ? g.tea > 0 : s?.id === id;
  const replacing = !tea && s && !lit;
  const max = Math.min(
    cfg.batchLimit,
    ...ids(b.cost).map((k) => Math.floor((g.stock[k] ?? 0) / (b.cost as GardenCost)[k]!)),
  );
  return (
    <>
      <p>
        {s ? blends[s.id].name + ' · ' + (s.left ? time(s.left) : '待渡劫') : '炉香未燃'} · 
        {g.tea ? '悟道茶 · ' + time(g.tea) : '茶盏空置'}
      </p>
      <Pick
        list={ids(blends)}
        value={id}
        onPick={(i) => {
          pick(i);
          ask(false);
        }}
        icon={(i) => i}
        title={(i) => blends[i].name}
        sub={(i) => '余 ' + (g.stock[i] ?? 0)}
      />
      <h3>
        {b.effect}
        {b.hours ? ' · ' + b.hours + ' 小时' : ''}
      </h3>
      <p className="gr-tea-note">{id === 'thought' || tea
        ? '茶与凝神香取较高一项 · 当前秘法加速 ' + (gardenMifaRate(p)-100) + '%'
        : b.desc}</p>
      <Cost p={p} cost={b.cost} />
      <div>
        <Do minor off={!max} click={() => act({ op: 'make', id, count: 1 }, b.name + ' ×1 已入药藏')}>
          {tea ? '烹茶' : '制香'} ×1
        </Do>
        <Do minor off={max<2} click={() => act({ op: 'make', id, count: max }, b.name + ' ×' + max + ' 已入药藏')}>
          {max>1 ? '制作 ×'+max : '批量制作'}
        </Do>
      </div>
      {lit && !tea && b.hours ? (
        <Do
          click={() =>
            act({ op: 'auto', enabled: !g.auto }, g.auto ? '已停止续香' : '香尽后自动续燃，直至用完')
          }
        >
          {g.auto ? '停止续香' : '自动续香'}
        </Do>
      ) : (
        <Do
          off={!held || lit}
          click={() => {
            if (replacing && !confirm) {
              ask(true);
              return;
            }
            act({ op: 'use', id, ...(replacing ? { replace: s.id } : {}) }, b.name + ' · ' + b.effect);
            ask(false);
          }}
        >
          {lit
            ? '已生效'
            : tea
              ? '品茶'
              : replacing
                ? confirm
                  ? '确认熄灭' + blends[s.id].name
                  : '替换' + blends[s.id].name
                : '燃香'}
        </Do>
      )}
    </>
  );
}
function TreeHouse({ p, act }: Props) {
  const g = getGarden(p),
    stock = getPuppet(p).stock[3];
  const [id, pick] = useState<Tree>(g.active ?? 'wisdom'),
    [tier, stage] = useState(
      Math.max(
        0,
        stock.findIndex((n) => n > 0),
      ),
    ),
    [confirm, ask] = useState(false);
  const tree = trees[id],
    t = g.trees[id],
    age = years(t?.age ?? 0),
    lv = treeLevel(age),
    limit = cfg.growthYears[lv + 1];
  const active = g.active === id,
    canChoose = !t && !g.chosen && firstTrees.includes(id),
    fruit = goods[tree.fruit],
    left = soulTimeRemaining(p,tree.hours * HOUR - (t?.fruitMs ?? 0),'fruit');
  return (
    <>
      <Pick
        list={ids(trees)}
        value={id}
        onPick={(i) => {
          pick(i);
          ask(false);
        }}
        icon={(i) => i + '-5'}
        title={(i) => trees[i].name}
        sub={(i) =>
          i === g.active
            ? '镇府中'
            : g.trees[i]
              ? '已拥有'
              : !g.chosen && firstTrees.includes(i)
                ? '可初选'
                : '未获得'
        }
      />
      <div className="gr-specimen">
        <img src={art(id + '-' + (t ? lv : 5))} alt="" />
        <div>
          <h3>
            {tree.name} · {t ? labelOf(lv) : '仙苗'}
          </h3>
          <p>
            {tree.effect} +{tree.bonus[lv]}%
          </p>
          <p>
            {fruit.name} · {tree.hours} 小时一熟
          </p>
          {t ? (
            <>
              <progress value={age} max={limit ?? age} />
              <p>
                {age} 年{limit ? ' / ' + limit + ' 年 · 下阶 +' + tree.bonus[lv + 1] + '%' : ' · 已圆满'}
              </p>
            </>
          ) : (
            <p>{tree.desc}</p>
          )}
        </div>
      </div>
      {!active && (
        <>
          <p>
            {!canChoose && !t
              ? '来源 · ' + tree.source
              : g.cooldown
                ? '还需 ' + time(g.cooldown) + ' 可换植'
                : (canChoose ? '初选免费，限一株。' : '') +
                  '仅镇府仙植生长并生效，换植间隔 ' +
                  cfg.switchHours +
                  ' 小时。'}
          </p>
          {(t || canChoose) && (
            <Do
              off={!!g.cooldown}
              click={() => {
                if (!confirm) {
                  ask(true);
                  return;
                }
                act({ op: 'tree', id }, tree.name + ' 已镇府', true);
              }}
            >
              {confirm ? '确认镇府 · ' + tree.name : canChoose ? '选为初始仙植' : '换植镇府'}
            </Do>
          )}
        </>
      )}
      {t && (
        <>
          {active || !left ? (
            <Do off={!!left} click={() => act({ op: 'pick', id }, fruit.name + ' 已入药藏')}>
              {left ? time(left) + '后成熟' : '摘取' + fruit.name}
            </Do>
          ) : null}
          {limit && (
            <>
              <div className="gr-feed">
                {stock.map((n, i) => (
                  <Button key={i} skin="custom" aria-pressed={i === tier} onClick={() => stage(i)}>
                    <img src={refinedItem(puppetRules.resources.findIndex(r=>r.id==='herb'),i).icon} alt="" />
                    {labelOf(i + 1)} ×{n}
                  </Button>
                ))}
              </div>
              <Do
                minor
                off={!stock[tier]}
                click={() =>
                  act(
                    { op: 'feed', id, tier },
                    '培育完成 · 树龄 +' +
                      Math.min(cfg.feedYears[tier], cfg.growthYears[5] - age) +
                      ' 年',
                  )
                }
              >
                用{labelOf(tier + 1)}灵草 ×1　培育 +{cfg.feedYears[tier]} 年
              </Do>
            </>
          )}
        </>
      )}
    </>
  );
}

function Store({ p, act, visit }: Props & { visit: (r: Room) => void }) {
  const g = getGarden(p),
    owned = ids(goods).filter((i) => g.stock[i] > 0);
  const group = (key: GardenGood) => (key in crops ? '灵药' : key in blends ? '香茶' : '仙植所出');
  const groups = [...new Set(owned.map(group))];
  const [tab, show] = useState<string>();
  const current = groups.find((label) => label === tab) ?? groups[0];
  const items = owned.filter((i) => group(i) === current);
  const [chosen, pick] = useState<GardenGood>();
  const id = chosen && items.includes(chosen) ? chosen : items[0];
  if (!id)
    return (
      <>
        <img className="gr-feature" src={art('basket')} alt="" />
        <h3>药藏尚空</h3>
        <p>采收的灵药、仙果与制成的香茶都存放在此。</p>
      </>
    );
  return (
    <>
      {groups.length > 1 && (
        <div className="gr-ranks">
          {groups.map((label) => (
            <Button
              skin="custom"
              key={label}
              aria-pressed={current === label}
              onClick={() => show(label)}
            >
              {label}
            </Button>
          ))}
        </div>
      )}
      <Pick
        list={items}
        value={id}
        onPick={pick}
        icon={(i) => i}
        title={(i) => goods[i].name}
        sub={(i) => '×' + g.stock[i]}
      />
      <h3>
        {goods[id].name} · {g.stock[id]}
      </h3>
      <p>{goods[id].desc}</p>
      {id in crops ? (
        <>
          <p>
            炼丹可省{cropEffect(id as Herb)}
            {id === 'blood' ? '，灵兽丹可省妖肉 ' + cfg.beastMeatSaved + ' 份' : ''}
          </p>
          <p>
            {[
              ...(id === 'nine'
                ? ['可替代任一药浴全方']
                : ids(baths)
                    .filter((i) => g.baths.some((_, r) => id in gardenBathCost(i, r)))
                    .map((i) => baths[i].name)),
              ...ids(blends)
                .filter((i) => id in blends[i].cost)
                .map((i) => blends[i].name),
            ].join(' · ')}
          </p>
          <Do minor click={() => visit('bath')}>
            前往灵池
          </Do>
          <Do minor click={() => visit('tea')}>
            前往茶亭
          </Do>
        </>
      ) : id === 'lifeFruit' || id === 'fireSeed' || id === 'dragonFruit' || id === 'qiFruit' ? (
        <>
          <p>
            {id === 'lifeFruit'
              ? '寿元 +' + cfg.fruitLife + ' 年 · 已服 ' + g.life + '/' + cfg.lifeLimit
              : id === 'dragonFruit'
                ? '凝聚出战灵兽的精血碎片 ×' + cfg.bloodWisps
                : id === 'fireSeed'
                  ? '制成百炼香 ×' + cfg.fruitIncense
                  : '制成聚灵香 ×' + cfg.fruitIncense}
          </p>
          <Do
            off={
              (id === 'lifeFruit' && g.life >= cfg.lifeLimit) ||
              (id === 'dragonFruit' && !p.pets?.activePetId)
            }
            click={() => act({ op: 'fruit', id }, '已使用' + goods[id].name)}
          >
            使用一枚
          </Do>
        </>
      ) : (
        <Do click={() => visit('tea')}>前往茶亭</Do>
      )}
    </>
  );
}
function Keeper({ p, keeper, assign }: { p: PlayerState; keeper: number; assign: (i: number) => void }) {
  const units = getPuppet(p).units;
  return (
    <>
      <img className="gr-feature" src={art('keeper')} alt="" />
      <h3>{keeper ? keeper + ' 号傀儡正在照料' : '派遣营造傀儡'}</h3>
      <p>驻守后，点选药田开启自动采收、补种和施肥。每次施肥消耗一份百年灵草，缺料时照常补种。</p>
      <p>离线照料与药圃生长共用修为收益时限。</p>
      {keeper ? (
        <Do click={() => assign(keeper)}>召回傀儡</Do>
      ) : units.some((u) => u.grade && u.duty.kind === 'idle') ? (
        units.map((u, i) =>
          u.grade && u.duty.kind === 'idle' ? (
            <Do key={i} click={() => assign(i + 1)}>
              派遣 {i + 1} 号傀儡
            </Do>
          ) : null,
        )
      ) : (
        <p>暂无空闲傀儡，可在道友中激活或召回。</p>
      )}
    </>
  );
}
