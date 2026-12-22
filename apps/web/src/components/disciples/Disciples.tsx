import { syncClient } from '../../services/syncClient';
import { useEffect, useState } from 'react';
import {
  DISCIPLE_GIFTS,
  DISCIPLE_RULES as R,
  DISCIPLE_TIERS,
  PROGRESSION,
  SECRET_REALMS,
  canStationDisciple,
  countUnlockedItem,
  discipleStats,
  getItemConfig,
  getRemainingRealmSweeps,
  getSecretRealmConfig,
  playerAvatarPath,
  unitsToMicros,
  validateDisplayName,
  type Disciple,
  type PlayerState,
} from '@xianxia/shared';
import { GameInput, GameSelect } from '../game/GameFields';
import { SealButton, ScrollModal } from '../game';
import { useDiscipleAction, type Desk } from './useDiscipleAction';
import { DiscipleTournament } from './DiscipleTournament';
import './disciples.css';

const item = (id: string) => getItemConfig(id)!;
const ticket = (tier: Disciple['tier']) => 'disciple_recruit_' + tier;
type Page = '名册' | '纳徒' | '大比';
export function Disciples({ p }: { p: PlayerState }) {
  const all = p.disciples?.units ?? [],
    desk = useDiscipleAction(p);
  const [page, show] = useState<Page>(all.length ? '名册' : '纳徒'),
    [id, select] = useState(0),
    [read, open] = useState(false);
  const u = all.find((v) => v.id === id) ?? all[0],
    i = all.indexOf(u),
    first = Math.floor(i / 3) * 3;
  const note = desk.busy
    ? '飞书传信中…'
    : desk.note ||
      (page === '大比' ? '每组每日最多 ' + R.teamSize + ' 人 · 不占本人参赛次数' : p.disciples?.notice);
  return (
    <section className="dt-shell" aria-label="修真道徒">
      <nav className="dt-nav" aria-label="门下事务">
        {(['名册', '纳徒', '大比'] as const).map((t) => (
          <button
            key={t}
            disabled={desk.busy}
            aria-pressed={page === t}
            onClick={() => {
              desk.tell('');
              show(t);
            }}
          >
            {t === '名册' ? '门下名册' : t === '纳徒' ? '山门纳徒' : '道徒大比'}
          </button>
        ))}
      </nav>
      {page === '纳徒' ? (
        <Recruit {...desk} />
      ) : page === '大比' ? (
        <DiscipleTournament {...desk} />
      ) : !u ? (
        <div className="dt-empty">
          <strong>山门初开，静候有缘人</strong>
          <SealButton onClick={() => show('纳徒')}>前往纳徒</SealButton>
        </div>
      ) : (
        <div className="dt-hall">
          <aside>
            <button
              aria-label="上一位道徒"
              disabled={desk.busy || i === 0}
              onClick={() => select(all[i - 1].id)}
            >
              ‹
            </button>
            {all.slice(first, first + 3).map((v) => (
              <button
                key={v.id}
                disabled={desk.busy}
                data-tier={v.tier}
                aria-pressed={v.id === u.id}
                onClick={() => {
                  select(v.id);
                  desk.tell('');
                }}
              >
                <img alt="" src={playerAvatarPath(v.avatar)} />
                <span>
                  {v.title || v.name}
                  <small>
                    {v.pending ? v.pending + ' 轮待收' : v.station ? '驻守中' : discipleStats(v).stage.name}
                  </small>
                </span>
              </button>
            ))}
            <button
              aria-label="下一位道徒"
              disabled={desk.busy || i === all.length - 1}
              onClick={() => select(all[i + 1].id)}
            >
              ›
            </button>
          </aside>
          <Profile key={u.id} u={u} index={i + 1} {...desk} />
        </div>
      )}
      <button
        className="dt-note"
        disabled={!note || desk.busy}
        onClick={() => open(true)}
        aria-label="查看门下纪事"
      >
        {note || '须弥渡镇压异兽，可得同品招募卷'}
      </button>
      {read && (
        <ScrollModal title="门下纪事" open onClose={() => open(false)}>
          <p>{note}</p>
        </ScrollModal>
      )}
    </section>
  );
}

function Recruit({ p, busy, send }: Desk) {
  const [tier, set] = useState<Disciple['tier']>(
    () => DISCIPLE_TIERS.find((t) => countUnlockedItem(p, ticket(t))) ?? 'blue',
  );
  const left = countUnlockedItem(p, ticket(tier)),
    seats = p.disciples?.units.filter((v) => v.tier === tier).length ?? 0;
  return (
    <div className="dt-recruit" data-tier={tier}>
      <header>
        <h3>山门纳徒</h3>
        <p>须弥渡 · 镇压异兽结师缘</p>
      </header>
      <div className="dt-scrolls">
        {DISCIPLE_TIERS.map((t) => (
          <button key={t} data-tier={t} aria-pressed={tier === t} disabled={busy} onClick={() => set(t)}>
            <img alt="" src={item(ticket(t)).icon} />
            <strong>{R.tiers[t].name}</strong>
            <span>× {countUnlockedItem(p, ticket(t))}</span>
          </button>
        ))}
      </div>
      <div className="dt-paper">
        <strong>
          {item(ticket(tier)).name}　{seats} / {R.seats} 席
        </strong>
        <p>
          {seats === R.seats
            ? '门下已满，本品只得物资，保底不变'
            : '至多再用 ' + (R.pity - (p.disciples?.pity[tier] ?? 0)) + ' 卷必得同品道徒'}
        </p>
        <div className="dt-row">
          {R.loot
            .filter((l) => l.itemId)
            .map((l) => (
              <img
                key={l.itemId}
                width="32"
                height="32"
                alt={item(l.itemId).name}
                title={item(l.itemId).name}
                src={item(l.itemId).icon}
              />
            ))}
          <small>或灵石</small>
        </div>
        <div className="dt-row">
          {([1, 10] as const).map((count) => (
            <SealButton
              key={count}
              disabled={busy || left < count}
              variant={count === 1 ? 'jade' : 'gold'}
              onClick={() => void send({ type: 'recruit', tier, count })}
            >
              {count === 1 ? '单招' : '十招'}
            </SealButton>
          ))}
        </div>
      </div>
    </div>
  );
}

type UnitDesk = Desk & { u: Disciple };
function Profile(props: UnitDesk & { index: number }) {
  const { u, p, busy, index } = props,
    s = discipleStats(u);
  const [tab, choose] = useState('修行');
  return (
    <article className="dt-unit" data-tier={u.tier}>
      <header className="dt-hero">
        <img src={playerAvatarPath(u.avatar)} alt="" />
        <div>
          <small>
            {R.tiers[u.tier].name} · {u.gender === 'male' ? '男修' : '女修'}　{index}/
            {p.disciples!.units.length}
          </small>
          <h3>{u.title || u.name}</h3>
          <p>
            {s.label} · 战力 {s.power.toLocaleString()}
          </p>
          <div className="dt-meter">
            <i style={{ width: s.progress + '%' }} />
          </div>
          <small>
            修行 {s.progress}%　速度 {s.speed}%
          </small>
        </div>
      </header>
      <nav className="dt-nav">
        {['修行', '赏赐', '驻守', '赐名', '师缘'].map((t) => (
          <button
            key={t}
            disabled={busy}
            aria-pressed={t === tab}
            onClick={() => {
              props.tell('');
              choose(t);
            }}
          >
            {t}
          </button>
        ))}
      </nav>
      <div className="dt-body">
        {tab === '修行' ? (
          <Cultivate {...props} />
        ) : tab === '赏赐' ? (
          <Gift {...props} />
        ) : tab === '驻守' ? (
          <Station {...props} />
        ) : tab === '赐名' ? (
          <Rename {...props} />
        ) : (
          <Depart {...props} />
        )}
      </div>
    </article>
  );
}
function Cultivate({ u, p, busy, send }: UnitDesk) {
  const rules = R.tiers[u.tier],
    fate = R.fates[u.fate];
  return (
    <>
      <p>
        <b>命格 · {fate[0]}</b>　{fate[1]}
      </p>
      {(['apt', 'root'] as const).map((field) => {
        const root = field === 'root',
          id = root ? 'disciple_jade' : 'disciple_marrow',
          n = countUnlockedItem(p, id),
          max = root ? u.root === R.roots.length - 1 : u.apt === rules.max;
        return (
          <div key={field} className="dt-wash">
            <img src={item(id).icon} alt="" />
            <div>
              <b>{root ? R.roots[u.root] : '资质 ' + u.apt + ' / ' + rules.max}</b>
              <small>
                {item(id).name} {n} / 1 ·{' '}
                {max ? '已圆满' : R.washPity - (root ? u.rootMiss : u.aptMiss) + '次内提升'}
              </small>
            </div>
            <SealButton
              disabled={busy || max || !n || p.resources.spiritStone < unitsToMicros(rules.cost)}
              onClick={() => void send({ type: 'wash', id: u.id, field })}
            >
              {root ? '洗灵根' : '淬资质'}
            </SealButton>
          </div>
        );
      })}
      <small>每次另耗 {rules.cost} 灵石 · 只升不降 · 自行突破随师境</small>
    </>
  );
}
function Gift({ u, p, busy, send }: UnitDesk) {
  const [id, set] = useState(
    () =>
      DISCIPLE_GIFTS.find((g) => countUnlockedItem(p, g.itemId) >= g.quantity)?.itemId ??
      DISCIPLE_GIFTS[0].itemId,
  );
  const gift = DISCIPLE_GIFTS.find((g) => g.itemId === id)!;
  return (
    <>
      <p>
        今日已赏 {u.gifts} / {R.dailyGifts} 次
      </p>
      <GameSelect
        value={id}
        aria-label="赏赐物品"
        onChange={set}
        options={DISCIPLE_GIFTS.map((g) => ({
          value: g.itemId,
          icon: item(g.itemId).icon,
          label: item(g.itemId).name + '　' + countUnlockedItem(p, g.itemId) + ' / ' + g.quantity,
        }))}
      />
      <small>
        赐下 {gift.quantity} 份，抵修行 {gift.minutes} 分钟
      </small>
      <SealButton
        disabled={
          busy ||
          u.gifts >= R.dailyGifts ||
          countUnlockedItem(p, id) < gift.quantity ||
          discipleStats(u).progress >= 100
        }
        onClick={() => void send({ type: 'gift', id: u.id, itemId: id })}
      >
        赐予道徒
      </SealButton>
    </>
  );
}
function Station({ p, u, busy, send }: UnitDesk) {
  const options = SECRET_REALMS.filter((r) => canStationDisciple(p, u, r.id)).map((r) => ({
    value: r.id,
    label: r.name + ' · 余 ' + getRemainingRealmSweeps(p, r.id) + ' 次',
  }));
  const [target, set] = useState<string>(u.station || options[0]?.value || '');
  const cfg = getSecretRealmConfig(u.station);
  const [view, open] = useState(false);
  const [clock, setClock] = useState(syncClient.now);
  const running =
    !!cfg && u.pending < PROGRESSION.mapSweepDailyLimit && getRemainingRealmSweeps(p, cfg.id) > 0;
  const due = p.disciples!.lastMs + R.roundMs - u.carry;
  const seconds = Math.max(0, Math.ceil((due - Math.max(clock, p.disciples!.lastMs)) / 1000));
  useEffect(() => {
    if (!running) return;
    const tick = window.setInterval(() => setClock(syncClient.now()), 1000);
    const alarm = window.setTimeout(
      () => void syncClient.syncNow(),
      Math.max(0, due - syncClient.now()) + 200,
    );
    return () => {
      clearInterval(tick);
      clearTimeout(alarm);
    };
  }, [running, due]);
  return (
    <>
      <p>{R.roundMs / 60000} 分钟一轮 · 只占副本次数</p>
      {cfg ? (
        <b>
          {cfg.name}　今日余 {getRemainingRealmSweeps(p, cfg.id)} 次
        </b>
      ) : options.length ? (
        <GameSelect aria-label="驻守副本" options={options} value={target} onChange={set} />
      ) : (
        <b>尚无空闲的同境或低境通关副本</b>
      )}
      <div className="dt-row">
        <button className="dt-depot" disabled={!u.pending} onClick={() => open(true)}>
          待收 {u.pending} / {PROGRESSION.mapSweepDailyLimit} 轮{u.pending ? ' ›' : ''}
        </button>
        <small>
          {running
            ? '下轮 ' + Math.floor(seconds / 60) + '分' + (seconds % 60) + '秒'
            : cfg
              ? '已暂停'
              : '每图一人，存满暂停'}
        </small>
      </div>
      {view && (
        <ScrollModal open title="驻守所得" onClose={() => open(false)}>
          <p>灵石 ×{u.depot.spiritStones}</p>
          {u.depot.items.map((i) => (
            <p key={i.itemId}>
              {item(i.itemId).name} ×{i.quantity}
            </p>
          ))}
        </ScrollModal>
      )}
      <div className="dt-row">
        {cfg ? (
          <>
            <SealButton
              disabled={busy || !!u.pending}
              variant="ink"
              onClick={() => void send({ type: 'station', id: u.id, realmId: '' })}
            >
              召回
            </SealButton>
            <SealButton disabled={busy || !u.pending} onClick={() => void send({ type: 'claim', id: u.id })}>
              收取所得
            </SealButton>
          </>
        ) : (
          <SealButton
            disabled={busy || !target}
            onClick={() => void send({ type: 'station', id: u.id, realmId: target })}
          >
            派往驻守
          </SealButton>
        )}
      </div>
    </>
  );
}
function Rename({ u, busy, send }: UnitDesk) {
  const [name, setName] = useState(u.name),
    [title, setTitle] = useState(u.title);
  const n = validateDisplayName(name),
    t = title.trim() && validateDisplayName(title);
  const reason = !n.ok ? n.reason : t && !t.ok ? t.reason : '姓名与道号各 2 至 8 字，道号可留空';
  return (
    <>
      <label>
        姓名
        <GameInput
          aria-label="道徒姓名"
          value={name}
          maxLength={8}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        道号
        <GameInput
          aria-label="道徒道号"
          value={title}
          maxLength={8}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <small>{reason}</small>
      <SealButton
        disabled={busy || !n.ok || (!!t && !t.ok)}
        onClick={() => void send({ type: 'rename', id: u.id, name, title })}
      >
        记入门籍
      </SealButton>
    </>
  );
}
function Depart({ u, busy, send }: UnitDesk) {
  const [furnace, ask] = useState<boolean>();
  if (u.station) return <p>弟子尚在驻守，请先收取所得并召回。</p>;
  if (furnace === undefined)
    return (
      <>
        <b>{u.name}叩首听命</b>
        <p>“师尊今日唤我，可有吩咐？”</p>
        <div className="dt-row">
          <SealButton variant="ink" onClick={() => ask(false)}>
            逐出师门
          </SealButton>
          <SealButton variant="cinnabar" onClick={() => ask(true)}>
            化为炉鼎
          </SealButton>
        </div>
      </>
    );
  return (
    <>
      <p>{furnace ? '你封住石室，催动丹火。' : '你将山门玉牌放回案上。'}</p>
      <b>{furnace ? '“师尊，原来我才是那一味药……”' : '“弟子谨记教诲，就此拜别。”'}</b>
      <small>
        {furnace ? '炼化约抵 ' + discipleStats(u).stage.ritual / 60 + ' 分钟基础修为，溢出舍去' : '斩断师缘'}
        ，永久失去此人
      </small>
      <div className="dt-row">
        <SealButton disabled={busy} variant="ink" onClick={() => ask(undefined)}>
          作罢
        </SealButton>
        <SealButton
          disabled={busy}
          variant="cinnabar"
          onClick={() => void send({ type: 'end', id: u.id, furnace })}
        >
          {furnace ? '确认炼化' : '确认逐出'}
        </SealButton>
      </div>
    </>
  );
}
