import { useState, useEffect, useRef, type ReactNode } from 'react';
import {
  SOUL_BOOK,
  SOUL_RULES as rules,
  escapeModes,
  getEstate,
  freshSoul,
  petForm,
  soulRelic,
  relicArt,
  soulArt,
  soulIntro,
  soulSlots,
  soulReds,
  soulRemaining,
  soulCount,
  soulFeed,
  soulOpen,
  soulFinished,
  soulUnlocked,
  type PlayerState,
  type SoulAction,
  type SoulState,
} from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { confirmProgressionAction } from '../../services/confirmedProgression';
import { syncClient } from '../../services/syncClient';
import { petPortrait } from '../../lib/petPresentation';
import { GameButton as Button, ScrollModal } from '../game';
import { GameSelect } from '../game/GameFields';
import { ConfirmDialog } from '../game/ConfirmButton';
import { useCabinetEcho } from './useCabinetEcho';
import './soul.css';

const { routes, volumes, pairs } = SOUL_BOOK;
const tabs = ['游历', '传书', '仙鉴', '陈列', '元婴'] as const;
type Tab = (typeof tabs)[number];
type Command = { action: SoulAction; message: string; confirm?: string };
type PageProps = {
  p: PlayerState;
  s: SoulState;
  i: number;
  go: (tab: Tab, i?: number) => void;
  send: (cmd: Command) => void;
};
const stamp = (n: number) => String(n).padStart(2, '0');
const time = (ms: number) => {
  const n = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(stamp).join(':');
};
const grades = ['绿', '蓝', '紫', '金', '红'];
const pending = (s: SoulState) =>
  s.archives.findIndex((a) => a.choice === null && a.visits >= rules.letterVisit);
const firstOpen = (s: SoulState) =>
  s.archives.findIndex((_, i) => soulOpen(s, i) && !soulFinished(s, i));
const paired = (s: SoulState, i: number) =>
  pairs.find(
    (pair) =>
      [pair.left, pair.right].includes(i) && soulFinished(s, pair.left) && soulFinished(s, pair.right),
  );
const lastVolume = (s: SoulState) =>
  s.archives.reduce(
    (prev, v, i) =>
      Math.max(-1, ...v.dates.map((d) => d ?? -1)) >
      Math.max(-1, ...s.archives[prev].dates.map((d) => d ?? -1))
        ? i
        : prev,
    0,
  );
function plan(s: SoulState, p: PlayerState) {
  const v = s.plan;
  return {
    ...v,
    wish: v.wish !== null && soulFinished(s, v.wish) ? null : v.wish,
    petId: p.pets?.owned.some((x) => x.petId === v.petId) ? v.petId : null,
  };
}
function Action({
  onClick,
  children,
  disabled = false,
  secondary = false,
}: {
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Button
      skin="custom"
      className={'wl-action' + (secondary ? ' wl-quiet' : '')}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}
function Leaf({ children, foot }: { children: ReactNode; foot?: ReactNode }) {
  return (
    <>
      <div className="wl-paper">{children}</div>
      {foot && <div className="wl-foot">{foot}</div>}
    </>
  );
}
function Volumes({
  s,
  i,
  choose,
  travel = false,
  letters = false,
}: {
  s: SoulState;
  i: number;
  choose: (index: number) => void;
  travel?: boolean;
  letters?: boolean;
}) {
  return (
    <div className="wl-volumes">
      {routes.map(([name, token, when], r) => (
        <section key={name}>
          <h4>
            {name}
            <small>{soulOpen(s, r * 2) ? token : when + '开启'}</small>
          </h4>
          <div>
            {[2 * r, 2 * r + 1].map((j) => {
              const v = volumes[j],
                a = s.archives[j],
                open = soulOpen(s, j);
              const awaiting = a.choice === null && a.visits >= rules.letterVisit;
              return (
                <Button
                  skin="custom"
                  key={j}
                  aria-pressed={i === j}
                  disabled={!open || (travel && soulFinished(s, j))}
                  onClick={() => choose(j)}
                >
                  <b>{v.site}</b>
                  <small>
                    {!open
                      ? '云深未至'
                      : letters
                        ? awaiting
                          ? '待回信'
                          : a.visits === 0
                            ? '未曾拜访'
                            : v.title
                        : v.focus + ' · ' + a.dates.filter((d) => d !== null).length + '/5'}
                  </small>
                </Button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
function Travel({ s, p, i, go, send }: PageProps) {
  const [choosing, choose] = useState(false);
  const [draft, change] = useState(() => plan(s, p));
  const t = s.trip,
    first = soulIntro(s),
    letters = pending(s);
  const grain = p.estate?.puppet?.stock[0][0] ?? 0;
  const ready = !draft.food || grain >= draft.steps;
  const open = firstOpen(s);
  const pets = p.pets?.owned ?? [];
  const title = t?.kind === 'intro' ? '初次下山' : t?.kind === 'revisit' ? '重游故地' : '化身在途';
  const [road, token, , saying] = routes[i >> 1];
  if (t) {
    const start = t.kind === 'intro',
      back = t.kind === 'revisit';
    return (
      <Leaf
        foot={
          <>
            {t.kind === 'journey' && (
              <Action
                secondary
                onClick={() =>
                  send({
                    action: { op: 'recall' },
                    message: '化身已经回府',
                    confirm:
                      '已走完的 ' +
                      t.done +
                      ' 访会立即入藏。未满一访的进度将散去。' +
                      (t.food
                        ? '未动用的百年灵谷将退回 ' +
                          (t.steps - t.done - Number(t.elapsed > 0)) +
                          ' 份。'
                        : ''),
                  })
                }
              >
                提前召回
              </Action>
            )}
            <Action disabled={start} onClick={() => go('传书', letters >= 0 ? letters : i)}>
              {start ? '静候初信' : letters >= 0 ? '有信待复' : '翻阅传书'}
            </Action>
          </>
        }
      >
        <div className="wl-count">
          <small>{title}　·　距归期</small>
          <strong>{time(soulRemaining(t))}</strong>
          <div className="wl-line">
            <i
              style={{
                width:
                  100 * (1 - soulRemaining(t) / (start ? rules.introMs : t.steps * rules.visitMs)) +
                  '%',
              }}
            />
          </div>
          <small>
            {start
              ? '第一程 · 翠微寒潭'
              : back
                ? '寻另一重留影'
                : t.done +
                  ' / ' +
                  t.steps +
                  ' 访　·　' +
                  (t.food ? '桂花糕' : '清水干粮') +
                  (t.pet
                    ? '　·　' + petForm(t.pet.speciesId, t.pet.bloodStage as 1 | 2 | 3 | 4).formName
                    : '')}
          </small>
        </div>
        <h3>沿途手札</h3>
        {t.log.length ? (
          t.log.map((line, j) => (
            <p className="wl-jot" key={j}>
              {stamp(j + 1)}　{line}
            </p>
          ))
        ) : (
          <blockquote>
            {start
              ? '这回出门，没带你的剑。我想看看，他们平日是怎么过河的。'
              : back
                ? volumes[i].verse
                : '山风过衣，一身轻。等我到了地方，再捎信回来。'}
          </blockquote>
        )}
        <p className="wl-muted">途中可读信。化身归来时，物件自动入藏，离线也会如期抵达。</p>
      </Leaf>
    );
  }
  if (first)
    return (
      <Leaf
        foot={
          <Action onClick={() => send({ action: { op: 'intro' }, message: '一念化身，踏水而去' })}>
            分念下山 · 十分钟
          </Action>
        }
      >
        <h3>一念入人间</h3>
        <blockquote>
          结婴那天，识海里多出一个与你一般模样的小人。你问他想去哪里，他想了很久，指着你初入仙途时走过的那条路。
        </blockquote>
        <div className="wl-gift">
          <img src={relicArt('001')} alt="" />
          <div>
            <small>初行所得</small>
            <b>缺口青瓷碗</b>
            <em>{volumes[0].items[0].effect}</em>
          </div>
        </div>
        <p className="wl-muted">初访翠微寒潭，带回一封序笺。本尊照常修行，化身不耗精力。</p>
      </Leaf>
    );
  if (open < 0) {
    const missing = s.archives.findIndex((a) => !a.alternate);
    return (
      <Leaf
        foot={
          <Action onClick={() => go('传书', missing >= 0 ? missing : 11)}>
            {letters >= 0 ? '补寄回信' : missing >= 0 ? '寻另一段留影' : '重读总卷'}
          </Action>
        }
      >
        <h3>总卷 · 第七个渡客</h3>
        <blockquote>如今我见过了你走过的山河。下次等你有空，换我带路吧。</blockquote>
        <p>渡口那只空碗里，多了一双筷子。</p>
        <p className="wl-good">万宝仙鉴已全 · 洞府渡灯长明</p>
        <Report s={s} />
      </Leaf>
    );
  }
  if (choosing)
    return (
      <Leaf
        foot={
          <Action secondary onClick={() => choose(false)}>
            返回行囊
          </Action>
        }
      >
        <Button
          skin="custom"
          className="wl-toggle"
          aria-pressed={draft.wish === null}
          onClick={() => {
            change({ ...draft, wish: null });
            go('游历', open);
            choose(false);
          }}
        >
          不带信物 · 随缘而行
        </Button>
        <Volumes
          i={draft.wish ?? -1}
          s={s}
          travel
          choose={(j) => {
            change({ ...draft, wish: j });
            go('游历', j);
            choose(false);
          }}
        />
      </Leaf>
    );
  return (
    <Leaf
      foot={
        <Action
          disabled={!ready}
          onClick={() => send({ action: { op: 'start', ...draft }, message: '化身已动身' })}
        >
          {ready ? '送行 · ' + 4 * draft.steps + ' 小时' : '百年灵谷不足'}
        </Action>
      }
    >
      <Report s={s} go={go} />
      <Button skin="custom" className="wl-route" onClick={() => choose(true)}>
        <small>所携信物　·　{draft.wish === null ? '无' : token}</small>
        <b>{draft.wish === null ? '随缘而行' : road + '　' + volumes[i].site}</b>
        <span>择路 ›</span>
      </Button>
      <div className="wl-forms">
        <h4>
          归期<small>每四小时一访　·　本次 {draft.steps} 访</small>
        </h4>
        <div className="wl-four">
          {([1, 2, 3, 6] as const).map((n, k) => (
            <Button
              key={n}
              skin="custom"
              aria-pressed={draft.steps === n}
              onClick={() => change({ ...draft, steps: n })}
            >
              {['踏青', '一宿', '行脚', '远游'][k]}
              <small>{rules.hours[k]} 小时</small>
            </Button>
          ))}
        </div>
        <h4>
          行粮<small>百年灵谷余 {grain}</small>
        </h4>
        <div className="wl-two">
          {['清水干粮', '桂花糕'].map((name, n) => (
            <Button
              skin="custom"
              key={name}
              aria-pressed={draft.food === !!n}
              onClick={() => change({ ...draft, food: !!n })}
            >
              {name}
              <small>{n ? '百年灵谷 ×' + draft.steps : '无需备粮'}</small>
            </Button>
          ))}
        </div>
        {pets.length > 0 && (
          <GameSelect
            aria-label="随行灵兽"
            value={draft.petId ?? ''}
            options={[
              { value: '', label: '独行 · 不携灵兽影身' },
              ...pets.map((pet) => ({
                value: pet.petId,
                label: '影身 · ' + (pet.nickname || petForm(pet.speciesId, pet.bloodStage).formName),
                icon: petPortrait(pet.speciesId, pet.bloodStage, 'thumb').src,
              })),
            ]}
            onChange={(v) => change({ ...draft, petId: v === '' ? null : Number(v) })}
          />
        )}
      </div>
      <details>
        <summary>寻访机缘 · {draft.wish === null ? '随缘择路' : saying}</summary>
        <p>
          寄愿一地，每访七成半往此地，余下顺路探访。随缘时随机挑路，两地各半。满卷自动转访，离线照常游历。
        </p>
        <p>
          绿、蓝、紫、金藏依次为 {rules.weights[Number(draft.food)].join('%、')}
          %。重复积墨，满三笔下次补最高缺件。每卷前四件齐全后，第五访起再访必得红藏。灵兽影身不影响出战。
        </p>
      </details>
    </Leaf>
  );
}
function Report({ s, go }: { s: SoulState; go?: PageProps['go'] }) {
  if (!s.report.length) return null;
  const volume = pending(s) >= 0 ? pending(s) : lastVolume(s);
  return (
    <div className="wl-report wl-return">
      <details>
        <summary>化身已归 · {s.report.length} 则手札</summary>
        {s.report.map((x, j) => (
          <p key={j}>{x}</p>
        ))}
        <small>所得已自动入藏</small>
      </details>
      {go && (
        <Button skin="custom" className="wl-text" onClick={() => go('传书', volume)}>
          {pending(s) >= 0 ? '有信待复' : '展信'}
        </Button>
      )}
    </div>
  );
}

const correspondents = [
  '小满',
  '守巢老鹤',
  '茶亭掌柜',
  '老石匠',
  '墨斗傀儡',
  '养砚先生',
  '卖炭婆婆',
  '抚琴人',
  '守潮鼋',
  '骑鹿女子',
  '负碑道人',
  '沉江船家',
];
function Archive({
  tab,
  ending,
  view,
  ...props
}: PageProps & { tab: Tab; ending?: number; view: (n?: number) => void }) {
  const { s, i, go, send } = props;
  const [list, setList] = useState(false);
  const [selected, select] = useState(0);
  const v = volumes[i],
    a = s.archives[i],
    choice = a.choice,
    full = soulFinished(s, i),
    mail = tab === '传书';
  const count = a.dates.filter((d) => d !== null).length,
    red = v.items[4],
    pair = paired(s, i);
  const received = full || !!s.trip?.bag.includes(i * 5 + 4);
  const item = v.items[selected],
    date = a.dates[selected];
  if (list)
    return (
      <Leaf
        foot={
          <Action secondary onClick={() => setList(false)}>
            收起卷目
          </Action>
        }
      >
        <Volumes
          s={s}
          i={i}
          letters={mail}
          choose={(j) => {
            setList(false);
            go(tab, j);
          }}
        />
      </Leaf>
    );
  const heading = (
    <Button skin="custom" className="wl-route" onClick={() => setList(true)}>
      <small>
        {mail ? '山河来信' : '万宝仙鉴'}　·　第 {stamp(i + 1)} 卷
      </small>
      <b>{v.title}</b>
      <span>十二卷目 ›</span>
    </Button>
  );
  if (!mail)
    return (
      <Leaf
        foot={
          <>
            <Action secondary onClick={() => go('传书', i)}>
              读此卷信
            </Action>
            <Action disabled={!full} onClick={() => go('陈列', i)}>
              {full ? '前往陈列' : '已集 ' + count + ' / 5 件'}
            </Action>
          </>
        }
      >
        {heading}
        <div className="wl-items">
          {v.items.map((thing, n) => (
            <Button
              skin="custom"
              key={n}
              aria-label={thing.name}
              data-grade={n}
              aria-pressed={selected === n}
              onClick={() => select(n)}
            >
              <img alt="" data-known={a.dates[n] !== null} src={relicArt(thing.no)} />
              <small>
                {a.dates[n] !== null
                  ? '已藏'
                  : s.trip?.bag.includes(i * 5 + n)
                    ? '归途'
                    : grades[n] + '藏'}
              </small>
            </Button>
          ))}
        </div>
        <div className="wl-gift" data-grade={selected}>
          <img src={relicArt(item.no)} alt={item.name} data-known={date !== null} />
          <div>
            <small>
              仙鉴 {item.no} · {grades[selected]}藏 · {soulRelic(item.no).no}
            </small>
            <b>{item.name}</b>
            <em>{item.effect}</em>
            {selected === 4 && <small>陈列 · {v.display}</small>}
          </div>
        </div>
        <p>{item.desc}</p>
        <p className="wl-muted">
          {date !== null
            ? '年届 ' + Math.floor(date) + ' 岁，访' + v.site + '，得自' + correspondents[i] + '。'
            : s.trip?.bag.includes(i * 5 + selected)
              ? '化身已寻得，归来时入藏。'
              : selected === 4
                ? '集齐前四件，第五访起再访获赠。'
                : '游历' + v.site + '有缘寻得。'}
        </p>
        <h4>
          成卷常驻
          <small>
            已访 {a.visits} 次　墨痕 {a.ink}/{rules.ink}
          </small>
        </h4>
        <div className="wl-rows">
          {v.extra.map((x, k) => (
            <div key={k} data-lit={count >= rules.tiers[k]}>
              <small>
                {rules.tiers[k]} 件　{count >= rules.tiers[k] ? '已成' : '未成'}
              </small>
              <b>{x}</b>
            </div>
          ))}
        </div>
        {pair && <p className="wl-good">旧物相认 · {pair.name}</p>}
      </Leaf>
    );
  const end = ending !== undefined && ending >= 0 ? ending : (choice ?? 0);
  const waiting = a.visits >= rules.letterVisit && choice === null;
  return (
    <Leaf
      foot={
        waiting ? (
          v.choice.map((name, k) => (
            <Action
              secondary={!k}
              key={k}
              onClick={() =>
                send({
                  action: { op: 'reply', volume: i, choice: k as 0 | 1 },
                  message: '回信已寄出',
                  confirm:
                    '写下「' +
                    name +
                    '」后，本命游记将依此落笔。两条因缘所得相同，重游可留存另一幅画。',
                })
              }
            >
              {name}
            </Action>
          ))
        ) : (
          <>
            <Action secondary onClick={() => go('仙鉴', i)}>
              翻看旧物
            </Action>
            {full && choice !== null && !a.alternate ? (
              <Action
                disabled={!!s.trip}
                onClick={() => send({ action: { op: 'revisit', volume: i }, message: '化身重游故地' })}
              >
                {s.trip ? '化身在外' : '重游 · 四小时'}
              </Action>
            ) : (
              <Action onClick={() => go('游历', i)}>回到行囊</Action>
            )}
          </>
        )
      }
    >
      {heading}
      {i === 0 && !soulIntro(s) && (
        <p className="wl-muted">序笺　那夜小满端来一碗鱼汤。她一直留着另一只碗。</p>
      )}
      {a.visits === 0 ? (
        <blockquote>待化身初访{v.site}，此处便会落下第一封信。</blockquote>
      ) : (
        <>
          <h4>
            初访
            <small>
              {correspondents[i]}　·　{v.site}
            </small>
          </h4>
          <p>{v.mail}</p>
          {a.visits < rules.letterVisit ? (
            <p className="wl-muted">第三访会捎来一封待复的信。</p>
          ) : (
            <>
              <h4>
                问心<small>{waiting ? '候一封回信' : '已复 · ' + v.choice[choice!]}</small>
              </h4>
              <p>{v.question}</p>
              {waiting && (
                <p className="wl-good">
                  {received ? '故人已留赠，回信后揭开尾笺。' : '两种回信只改变结局与画面。'}
                </p>
              )}
              {choice !== null && received && (
                <>
                  <h4>
                    尾笺
                    <small>
                      {red.name} · {full ? '已入藏' : '归途中'}
                    </small>
                  </h4>
                  <div className="wl-two">
                    {v.ending.map((label, k) => (
                      <Button
                        skin="custom"
                        key={k}
                        disabled={choice !== k && !a.alternate}
                        aria-pressed={end === k}
                        onClick={() => view(k)}
                      >
                        {choice !== k && !a.alternate ? '待重游' : label.split('｜')[0]}
                        <small>{choice === k ? '本命游记' : '故地留影'}</small>
                      </Button>
                    ))}
                  </div>
                  <blockquote>{v.ending[end].split('｜')[1]}</blockquote>
                  {i === 0 && (
                    <p>
                      我回渡口时，已认不出她了。她倒一眼认出了我手里的碗。那年她刻下两道线，是怕爹回来，拿错了她的那一只。
                    </p>
                  )}
                  <Button skin="custom" className="wl-text" onClick={() => view(-1)}>
                    再看初访风物
                  </Button>
                </>
              )}
            </>
          )}
        </>
      )}
      {pair && (
        <section className="wl-report">
          <h4>旧物相认 · {pair.name}</h4>
          <p>{pair.story}</p>
          <p>{pair.line}</p>
        </section>
      )}
    </Leaf>
  );
}
function Cabinet({ s, i, go, send }: PageProps) {
  const [slot, pick] = useState(() => {
    const current = s.slots.findIndex((x) => x?.volume === i);
    return current !== -1
      ? current
      : Math.max(
          0,
          s.slots.findIndex((x, j) => j < soulSlots(s) && !x?.lock),
        );
  });
  const count = soulReds(s),
    available = soulSlots(s),
    placed = s.slots[slot],
    v = volumes[i];
  const current = s.slots.some((x) => x?.volume === i),
    active = placed ? volumes[placed.volume] : null;
  const pair = paired(s, i);
  return (
    <Leaf
      foot={
        !available ? (
          <Action onClick={() => go('仙鉴', i)}>前往万宝仙鉴</Action>
        ) : (
          <Action
            disabled={current || !!placed?.lock}
            onClick={() =>
              send({
                action: { op: 'place', slot, volume: i },
                message: '旧物已安放',
                confirm:
                  (active ? '换下「' + active.items[4].name + '」，' : '') +
                  '将「' +
                  v.items[4].name +
                  '」安放于第 ' +
                  (slot + 1) +
                  ' 阁。' +
                  v.display +
                  '，此阁一日内不能更换。',
              })
            }
          >
            {current
              ? '已陈列'
              : placed?.lock
                ? '尚需 ' + time(placed.lock)
                : (placed ? '换入' : '安放') + ' · ' + v.items[4].name}
          </Action>
        )
      }
    >
      <h3>洞府藏珍阁</h3>
      <div className="wl-shelves">
        {s.slots.map((x, k) => (
          <Button
            skin="custom"
            key={k}
            disabled={k >= available}
            aria-pressed={slot === k}
            onClick={() => {
              pick(k);
              if (x) go('陈列', x.volume);
            }}
          >
            {x ? (
              <img src={relicArt(volumes[x.volume].items[4].no)} alt="" />
            ) : (
              <span>{k >= available ? '封' : '空'}</span>
            )}
            <small>
              {x
                ? volumes[x.volume].items[4].name
                : k >= available
                  ? rules.slots[k] + ' 件红藏开启'
                  : '待陈列'}
            </small>
          </Button>
        ))}
      </div>
      {active && (
        <p className="wl-good">
          {active.items[4].name}　{active.display}
          {!!placed?.lock && <small>　{time(placed.lock)} 后可换</small>}
        </p>
      )}
      {!count ? (
        <blockquote>
          每卷故人所赠的第五件旧物，皆可陈列。将它安放在阁中，窗外便会再现那一日的风景。
        </blockquote>
      ) : (
        <>
          <h4>
            择一旧物<small>免费摆放，每阁一日可换一次</small>
          </h4>
          <div className="wl-reds">
            {volumes.map(
              (v, j) =>
                soulFinished(s, j) && (
                  <Button skin="custom" key={j} aria-pressed={i === j} onClick={() => go('陈列', j)}>
                    <img src={relicArt(v.items[4].no)} alt="" />
                    <span>
                      <b>{v.items[4].name}</b>
                      <small>{v.display}</small>
                    </span>
                    {s.slots.some((x) => x?.volume === j) && <em>已置</em>}
                  </Button>
                ),
            )}
          </div>
          {pair && (
            <p>
              旧物相认 · {pair.name}　{pair.scene}
            </p>
          )}
        </>
      )}
    </Leaf>
  );
}
function Spirit({ s, p, send }: PageProps) {
  return (
    <Leaf>
      <div className="wl-gift wl-spirit">
        <img src="/assets/soul/escape.png" alt="莲台元婴" />
        <div>
          <small>元婴反哺</small>
          <b>基础修为 +{soulFeed(p)}%</b>
          <em>随境界自然精进</em>
        </div>
      </div>
      <div className="wl-phases">
        {rules.phases.map((n, k) => (
          <span key={n} data-lit={k === p.realm.periodIndex}>
            {['前期', '中期', '后期', '巅峰', '圆满'][k]}
            <b>{n}%</b>
          </span>
        ))}
      </div>
      <h3>
        元婴遁 <small>{p.tribulation?.escaped ? '本期已用' : '可用一次'}</small>
      </h3>
      <p>渡劫失败免扣修为、免去虚弱。丹药照常消耗，历劫悟道仍会累积。跨期恢复一次，不可叠加。</p>
      <div className="wl-two">
        {(Object.keys(escapeModes) as SoulState['policy'][]).map((policy) => (
          <Button
            skin="custom"
            key={policy}
            aria-pressed={policy === s.policy}
            onClick={() => {
              if (s.policy !== policy)
                send({ action: { op: 'protect', policy }, message: '元婴遁 · ' + escapeModes[policy] });
            }}
          >
            {escapeModes[policy]}
          </Button>
        ))}
      </div>
    </Leaf>
  );
}

function Scene({ s, i, tab, ending }: { s: SoulState; i: number; tab: Tab; ending?: number }) {
  const [large, zoom] = useState(false);
  const a = s.archives[i],
    v = volumes[i],
    t = s.trip;
  const pair = paired(s, i);
  const together =
    tab === '陈列' && pair && [pair.left, pair.right].every((j) => s.slots.some((q) => q?.volume === j))
      ? pair
      : null;
  useCabinetEcho(tab === '陈列' && i === 7 && s.slots.some((slot) => slot?.volume === 7), !!together);
  const hasEnding = a.choice !== null && (soulFinished(s, i) || s.trip?.bag.includes(i * 5 + 4));
  const end =
    tab === '陈列' && hasEnding
      ? a.choice!
      : tab === '传书' && hasEnding && ending !== -1
        ? (ending ?? a.choice!)
        : undefined;
  const picture = soulArt(i, end);
  const title = end === undefined ? v.site : v.ending[end].split('｜')[0];
  const line =
    together?.scene ??
    (end !== undefined || tab === '仙鉴'
      ? v.verse
      : tab === '元婴'
        ? '紫府结婴，一念游遍山河。'
        : routes[i >> 1][3]);
  return (
    <div className="wl-scene" data-art={end === undefined ? 'scene' : 'ending'}>
      <Button skin="custom" className="wl-land" onClick={() => zoom(true)} aria-label="展开画卷">
        <img key={picture} src={picture} alt={title} />
      </Button>
      <span className="wl-seal">{routes[i >> 1][0]}</span>
      <div className="wl-poem">
        <small>
          {tab === '陈列' ? '藏珍阁 · 窗前景' : v.title}　／　{stamp(i + 1)}
        </small>
        <h2>{title}</h2>
        <p>{line}</p>
      </div>
      {t?.pet && tab === '游历' && (
        <img
          className="wl-pet"
          src={petPortrait(t.pet.speciesId, t.pet.bloodStage as 1 | 2 | 3 | 4, 'thumb').src}
          alt="随行影身"
        />
      )}
      {tab === '元婴' && <img className="wl-child" src="/assets/soul/escape.png" alt="" />}
      {together && (
        <div className="wl-link" data-echo={pairs.indexOf(together)}>
          {Array.from({ length: 5 }, (_, k) => (
            <i key={'echo' + k} />
          ))}
          {[together.left, together.right].map((j) => (
            <img key={j} alt="" src={relicArt(volumes[j].items[4].no)} />
          ))}
        </div>
      )}
      {large && (
        <ScrollModal
          open
          scene
          title={title}
          className="wl-full"
          closePosition="top-right"
          onClose={() => zoom(false)}
        >
          <img src={picture} alt={title} />
          <p>
            {title}　·　{line}
          </p>
        </ScrollModal>
      )}
    </div>
  );
}
const reasons: Record<string, string> = {
  soul_away: '化身行程有变，请重选。',
  soul_letter: '这封信暂不可回复。',
  soul_grain: '百年灵谷不足，可改带清水干粮。',
  soul_display: '阁中陈设已变，请重选。',
  soul_route: '这处故地暂不可访。',
  soul_revisit: '暂不可重游。',
  soul_pet: '请重选灵兽。',
};
function Journey({ p, home, close }: { p: PlayerState; home: boolean; close: () => void }) {
  const s = p.estate?.soul ?? freshSoul();
  const first = firstOpen(s),
    letter = pending(s);
  const [tab, focus] = useState<Tab>(home ? '陈列' : '游历');
  const [volume, setVolume] = useState(() =>
    home
      ? (s.slots.find((x) => x)?.volume ?? s.archives.findIndex((a) => a.dates[4] !== null))
      : (plan(s, p).wish ?? s.trip?.target ?? (first >= 0 ? first : lastVolume(s))),
  );
  const [ending, view] = useState<number>();
  const [busy, wait] = useState(false),
    [note, tell] = useState('');
  const [ask, confirm] = useState<Command>();
  const sending = useRef(false);
  const i = Math.max(0, tab === '游历' && s.trip ? (s.trip.target ?? volume) : volume);
  const go: PageProps['go'] = (where, n) => {
    let target = n ?? (where === '传书' && letter !== -1 ? letter : i);
    if (where === '陈列' && !soulFinished(s, target))
      target = s.slots.find((x) => x)?.volume ?? s.archives.findIndex((a) => a.dates[4] !== null);
    if (where === '游历' && where !== tab) target = plan(s, p).wish ?? first;
    setVolume(Math.max(0, target));
    view(undefined);
    focus(where);
    tell('');
  };
  useEffect(() => {
    if (!note) return;
    const id = setTimeout(() => tell(''), 3200);
    return () => clearTimeout(id);
  }, [note]);
  async function apply({ action, message }: Command) {
    if (sending.current) return;
    sending.current = true;
    wait(true);
    tell('');
    confirm(undefined);
    const generation = syncClient.getSnapshot().generation;
    try {
      const result = await confirmProgressionAction(() =>
        useGameStore.getState().growthAction({
          type: 'estate',
          revision: getEstate(p).revision,
          intent: { type: 'soul', action },
        }),
      );
      if (syncClient.getSnapshot().generation !== generation) return;
      if (!result.confirmed) {
        tell(
          reasons[syncClient.getSnapshot().message] || result.feedback.message || '待进度同步后再试',
        );
        return;
      }
      if (action.op === 'revisit') go('游历', action.volume);
      tell(message);
    } catch {
      tell('暂未收到回音，正在同步进度。');
    } finally {
      sending.current = false;
      wait(false);
    }
  }
  const props: PageProps = {
    p,
    s,
    i,
    go,
    send: (cmd) => (cmd.confirm ? confirm(cmd) : void apply(cmd)),
  };
  const signed = s.archives.every((v) => v.alternate);
  const pics = s.archives.reduce(
    (n, v) =>
      n + Number(v.visits > 0) + Number(v.dates[4] !== null && v.choice !== null) + Number(v.alternate),
    0,
  );
  return (
    <>
      <ScrollModal
        open
        scene
        title="万里仙踪"
        closePosition="top-right"
        className="soul-dialog"
        onClose={close}
      >
        <div className="wl-world" data-tab={tab}>
          <Scene s={s} i={i} tab={tab} ending={ending} />
          <section className="wl-side" aria-busy={busy}>
            <header>
              <b>万里仙踪</b>
              <span>{signed ? '山河故人' : soulCount(s) + ' / 60 藏　' + pics + ' / 36 景'}</span>
            </header>
            <nav>
              {tabs.map((x) => (
                <Button key={x} skin="custom" aria-pressed={tab === x} onClick={() => go(x)}>
                  {x}
                  {x === '传书' && letter >= 0 && <i />}
                </Button>
              ))}
            </nav>
            {tab === '游历' ? (
              <Travel key={s.trip?.kind ?? 'idle'} {...props} />
            ) : tab === '陈列' ? (
              <Cabinet {...props} />
            ) : tab === '元婴' ? (
              <Spirit {...props} />
            ) : (
              <Archive key={tab + i} {...props} tab={tab} ending={ending} view={view} />
            )}
            {(busy || note) && (
              <div className="wl-toast" role="status">
                {busy ? '落笔中…' : note}
              </div>
            )}
          </section>
        </div>
      </ScrollModal>
      {ask && (
        <ConfirmDialog
          title={
            ask.action.op === 'reply' ? '雁去传书' : ask.action.op === 'recall' ? '提前召回' : '藏珍阁'
          }
          risk="none"
          resetKey={JSON.stringify(ask.action)}
          label={
            ask.action.op === 'reply'
              ? '寄出回信'
              : ask.action.op === 'recall'
                ? '唤回化身'
                : '确认陈列'
          }
          onConfirm={() => void apply(ask)}
          onCancel={() => confirm(undefined)}
        >
          {ask.confirm}
        </ConfirmDialog>
      )}
    </>
  );
}
export function SoulEntry({ p, home = false }: { p: PlayerState; home?: boolean }) {
  const [open, toggle] = useState(false);
  if (!soulUnlocked(p)) return null;
  const s = p.estate?.soul;
  return (
    <>
      <Button
        skin="custom"
        className={'wl-entry ' + (home ? 'wl-home' : 'wl-visit')}
        onClick={() => toggle(true)}
      >
        {home ? (
          <>
            <img alt="" src={relicArt('005')} />
            藏珍阁
          </>
        ) : (
          '万里仙踪'
        )}
        {!home && s && pending(s) >= 0 && <i />}
      </Button>

      {open && <Journey home={home} p={p} close={() => toggle(false)} />}
    </>
  );
}
