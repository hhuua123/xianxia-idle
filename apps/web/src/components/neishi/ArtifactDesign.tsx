import { GameButton } from '../game/GameButton';
import { useState, useRef, useLayoutEffect } from 'react';
import {
  ART,
  artifactName,
  artifactStage,
  reshapeQuote,
  selectArtifactMaterials,
  type ArtifactInstance,
  type ArtifactIntent,
  type PlayerState,
} from '@xianxia/shared';
import { ChevronLeft, ChevronRight, Dices, LockKeyhole, LockKeyholeOpen, Check } from 'lucide-react';
import { path, fmt, description, trig, Materials, type Ask } from './ArtifactParts';
type Design = Omit<Extract<ArtifactIntent, { type: 'reshape' }>, 'type' | 'raw' | 'id'>;
const makeDesign = (x?: ArtifactInstance): Design => ({
  form: x?.form ?? 0,
  prefix: x?.prefix ?? 0,
  middle: x?.middle ?? 21,
  skill: x?.skill ?? -1,
  passive: x?.passive ?? -1,
  trigger: x?.trigger ?? -1,
  branch: x?.branch ?? -1,
});

type Update = (patch: Partial<Design>) => void;
const words = ['prefix', 'middle', 'form'] as const;
const labels = { prefix: '前缀', middle: '中缀', form: '器型' };
type Part = (typeof words)[number];
const wordPool = { prefix: ART.prefix, middle: ART.middle, form: ART.forms };
const pageSize = 25;
const pageOf = (v: number, field: Part) =>
  Math.max(0, Math.floor((v - Number(field === 'middle')) / pageSize));

function Naming({
  d,
  update,
  locks,
  toggle,
  goForm,
  lastMiddle,
}: {
  d: Design;
  lastMiddle: number;
  update: Update;
  locks: Part[];
  toggle: (field: Part) => void;
  goForm: () => void;
}) {
  const [part, pick] = useState<'prefix' | 'middle'>('prefix');
  const [page, turn] = useState(() => pageOf(d.prefix, 'prefix'));
  const start = Number(part === 'middle') + pageSize * page;
  const total = Math.ceil((wordPool[part].length - Number(part === 'middle')) / pageSize);
  const randomize = () => {
    const roll = crypto.getRandomValues(new Uint32Array(3));
    const next = { ...d };
    words.forEach((key, i) => {
      if (locks.includes(key) || (key === 'middle' && !d.middle)) return;
      const min = Number(key === 'middle');
      next[key] = min + (roll[i] % (wordPool[key].length - min));
    });
    update(next);
    turn(pageOf(next[part], part));
  };
  return (
    <>
      <div className="fd-title-parts">
        {words.map((key) => (
          <div key={key}>
            <GameButton
              skin="custom"
              aria-label={labels[key] + ' · ' + (wordPool[key][d[key]] || '无')}
              aria-pressed={key === part}
              onClick={() => {
                if (key === 'form') return goForm();
                pick(key);
                turn(pageOf(d[key], key));
              }}
            >
              {wordPool[key][d[key]] || '留白'}
            </GameButton>
            <GameButton
              skin="custom"
              aria-label={'锁定' + labels[key]}
              aria-pressed={locks.includes(key)}
              title="随机取名时保留此段"
              onClick={() => toggle(key)}
            >
              {labels[key]}
              {locks.includes(key) ? <LockKeyhole size={13} /> : <LockKeyholeOpen size={13} />}
            </GameButton>
          </div>
        ))}
      </div>
      <div className="fd-words" aria-label={labels[part] + '词库'}>
        {wordPool[part].slice(start, start + pageSize).map((word, i) => (
          <GameButton
            skin="custom"
            key={word}
            aria-pressed={start + i === d[part]}
            onClick={() => update({ [part]: start + i })}
          >
            {word}
          </GameButton>
        ))}
      </div>
      <div className="fd-word-footer">
        <GameButton
          skin="link"
          aria-pressed={!d.middle}
          onClick={() => {
            pick('middle');
            turn(pageOf(d.middle || lastMiddle, 'middle'));
            update({ middle: d.middle ? 0 : lastMiddle });
          }}
        >
          {!d.middle ? '补上中缀' : '省去中缀'}
        </GameButton>
        <div>
          <GameButton skin="icon" aria-label="上一页" onClick={() => turn((page + total - 1) % total)}>
            <ChevronLeft size={18} />
          </GameButton>
          <small>
            {page + 1} / {total}
          </small>
          <GameButton skin="icon" aria-label="下一页" onClick={() => turn((page + 1) % total)}>
            <ChevronRight size={18} />
          </GameButton>
        </div>
        <GameButton
          skin="link"
          onClick={randomize}
          disabled={
            locks.includes('prefix') && locks.includes('form') && (!d.middle || locks.includes('middle'))
          }
        >
          <Dices size={17} />
          随机取名
        </GameButton>
      </div>
    </>
  );
}

type Kind = 'skill' | 'passive' | 'trigger';
const catalogs = { skill: ART.skills, passive: ART.passives, trigger: ART.triggers };
const titles = {
  form: '选器',
  name: '题名',
  skill: '神通',
  trigger: '触发',
  branch: '分支',
  passive: '被动',
  review: '炼制',
};
type Step = keyof typeof titles;
const headings = {
  form: '选择法宝器型',
  name: '为法宝题名',
  skill: '择一神通',
  trigger: '何时发动神通',
  branch: '选定神通分支',
  passive: '择一被动',
  review: '开炉前核对',
};
const groupOf = (kind: Kind, i: number) =>
  kind === 'trigger' ? 0 : kind === 'skill' ? Number(i >= 12) : Math.floor(i / 8);
function Inscription({
  kind,
  p,
  x,
  d,
  choose,
}: {
  kind: Kind;
  p: PlayerState;
  x?: ArtifactInstance;
  d: Design;
  choose: (id: number) => void;
}) {
  const selected = d[kind];
  const entries = catalogs[kind];
  const groups = kind === 'skill' ? ['斗法', '修行'] : kind === 'passive' ? ['根基', '斗法', '修行'] : [];
  const [group, browse] = useState(() => groupOf(kind, selected));
  const level = kind === 'skill' ? x?.level : x?.passiveLevel;
  const needsPet =
    (kind === 'skill' && selected === 10) || (kind === 'trigger' && (selected === 6 || d.skill === 10));
  const stage = artifactStage(x ?? { grade: 0, plus: 0 });
  const choices =
    kind === 'skill'
      ? stage.skills.filter((i) => p.artifacts.learned.includes(i))
      : kind === 'trigger'
        ? stage.triggers
        : stage.passives;
  const ids = choices.filter((id) => groupOf(kind, id) === group);
  const hasGroup = (i: number) => choices.some((id) => groupOf(kind, id) === i);
  return (
    <>
      {groups.filter((_, i) => hasGroup(i)).length > 1 && (
        <div className="fd-groups">
          {groups.map(
            (label, i) =>
              hasGroup(i) && (
                <GameButton skin="custom" key={label} aria-pressed={i === group} onClick={() => browse(i)}>
                  {label}
                </GameButton>
              ),
          )}
        </div>
      )}
      {kind === 'trigger' && (
        <div className="fd-linked">
          <img src={path('skill', d.skill)} alt="" />
          {ART.skills[d.skill].name}
        </div>
      )}
      <div className="fd-gallery" aria-label={titles[kind] + '选择'}>
        {ids.map((i) => (
          <GameButton skin="custom" key={i} aria-pressed={selected === i} onClick={() => choose(i)}>
            <img src={path(kind, i)} alt="" />
            {entries[i].name}
          </GameButton>
        ))}
      </div>
      <div className="fd-effect" aria-live="polite">
        <img src={path(kind, selected)} alt="" />
        <div>
          <b>{entries[selected].name}</b>
          <small>
            已选{titles[kind]}
            {kind !== 'trigger' && ' · ' + (level ?? 1) + ' 级'}
          </small>
          <p>{kind === 'trigger' ? trig(selected) : description(entries[selected].desc, level ?? 1)}</p>
          {needsPet && <em>需要有灵兽出战</em>}
        </div>
      </div>
    </>
  );
}

export function Vessel({ form }: { form: number }) {
  return (
    <div className="fd-vessel">
      <div className="fd-orbit" aria-hidden="true" />
      <img key={form} src={`/assets/artifacts/form-${form}.webp`} alt={ART.forms[form]} />
      <span aria-hidden="true">{ART.forms[form]}</span>
    </div>
  );
}
export function Designer({ x, p, ask }: { x?: ArtifactInstance; p: PlayerState; ask: Ask }) {
  const [d, set] = useState(() => makeDesign(x));
  const [locks, setLocks] = useState<Part[]>(['form']);
  const [raw, setRaw] = useState(() => selectArtifactMaterials(p, 2));
  const [step, go] = useState<Step>('form');
  const root = useRef<HTMLDivElement>(null);
  const [branches, remember] = useState(() => x?.branches.slice() ?? ART.skills.map(() => -1));
  const [lastMiddle, saveMiddle] = useState(d.middle || 21);
  const update: Update = (patch) => {
    if (patch.middle) saveMiddle(patch.middle);
    set((v) => ({ ...v, ...patch }));
  };
  const skill = ART.skills[d.skill],
    battle = d.skill >= 0 && d.skill < 12;
  const steps: Step[] = ['form', 'name'];
  if (d.skill >= 0) steps.push('skill');
  if (battle && x && artifactStage(x).triggers.length > 1) steps.push('trigger');
  if (x?.level === 5) steps.push('branch');
  if (d.passive >= 0) steps.push('passive');
  steps.push('review');
  const index = steps.indexOf(step);
  const prev = steps[index - 1],
    next = steps[index + 1];
  const label = (s: Step) => (s === 'review' && x ? '重塑' : titles[s]);
  const name = artifactName(d);
  const action = x ? '重塑' : '炼制';
  const config = { ...d, trigger: battle ? d.trigger : (x?.trigger ?? -1) };
  const quote = x ? reshapeQuote(x, config) : null;
  const reshape = {
    ...config,
    type: 'reshape' as const,
    id: x?.id ?? 0,
    raw: quote?.raw ? raw : [0, 0, 0, 0],
  };
  const price = quote?.stones ?? ART.craftPrice;
  const order = () =>
    ask(
      x ? reshape : { type: 'craft', form: d.form, prefix: d.prefix, middle: d.middle },
      action,
      x ? undefined : name + '。四种原料各三份，强化至 +3 获得首条器纹。',
    );
  const selections = steps.filter((v): v is Kind => v === 'skill' || v === 'passive' || v === 'trigger');
  useLayoutEffect(() => {
    const el = root.current?.closest('.fb-workshop');
    if (el) el.scrollTop = 0;
  }, [step]);
  return (
    <div className="fd-ritual" ref={root} data-step={step}>
      <nav aria-label="炼制步骤" className="fd-path">
        {steps.map((s, i) => (
          <GameButton
            skin="custom"
            key={s}
            aria-current={step === s ? 'step' : undefined}
            data-past={i < index}
            onClick={() => go(s)}
          >
            <span>{label(s)}</span>
          </GameButton>
        ))}
      </nav>
      <div className="fd-showcase">
        <Vessel form={d.form} />
        <h2 aria-live="polite">{step === 'form' ? headings.form : name}</h2>
        <small>
          {step === 'form'
            ? '器型只定形貌，神通随心搭配'
            : ART.grades[x?.grade ?? 0] + '阶 · 强化 +' + (x?.plus ?? 0)}
        </small>
      </div>
      <div className="fd-page" key={step}>
        <h3>{step === 'review' && x ? '重塑前核对' : headings[step]}</h3>
        {step === 'form' && (
          <div className="fd-gallery fb-forms">
            {ART.forms.map((name, i) => (
              <GameButton
                skin="custom"
                key={i}
                aria-pressed={i === d.form}
                onClick={() => update({ form: i })}
              >
                <img src={path('form', i)} alt="" />
                {name}
              </GameButton>
            ))}
          </div>
        )}
        {step === 'name' && (
          <Naming
            d={d}
            lastMiddle={lastMiddle}
            update={update}
            locks={locks}
            toggle={(key) => setLocks((a) => (a.includes(key) ? a.filter((k) => k !== key) : [...a, key]))}
            goForm={() => go('form')}
          />
        )}
        {(step === 'skill' || step === 'passive' || step === 'trigger') && (
          <Inscription
            kind={step}
            p={p}
            x={x}
            d={d}
            choose={(id) =>
              update(
                step === 'skill'
                  ? { skill: id, branch: branches[id], trigger: d.trigger < 0 ? 0 : d.trigger }
                  : { [step]: id },
              )
            }
          />
        )}
        {step === 'branch' && (
          <div className="fd-branches">
            {skill.branches.map((branch, i) => (
              <GameButton
                skin="custom"
                key={i}
                aria-pressed={d.branch === i}
                onClick={() => {
                  remember((a) => a.map((b, j) => (j === d.skill ? i : b)));
                  update({ branch: i });
                }}
              >
                <b>{branch.split(' ')[0]}</b>
                {description(branch.slice(branch.indexOf(' ')), 5)}
                {d.branch === i && <Check size={16} />}
              </GameButton>
            ))}
            {x && x.branches[d.skill] < 0 && (
              <GameButton
                skin="custom"
                aria-pressed={d.branch === -1}
                onClick={() => {
                  update({ branch: -1 });
                  remember((a) => a.map((b, j) => (j === d.skill ? -1 : b)));
                }}
              >
                暂不选择
              </GameButton>
            )}
          </div>
        )}
        {step === 'review' && (
          <>
            <div className="fd-review">
              <GameButton skin="custom" onClick={() => go('name')}>
                <img src={path('form', d.form)} alt="" />
                名号<b>{name}</b>
                <ChevronRight size={15} />
              </GameButton>
              {selections.map((kind) => (
                <GameButton skin="custom" key={kind} onClick={() => go(kind)}>
                  <img src={path(kind, d[kind])} alt="" />
                  {titles[kind]}
                  <b>{catalogs[kind][d[kind]].name}</b>
                  <ChevronRight size={15} />
                </GameButton>
              ))}
              {x?.level === 5 && (
                <GameButton skin="custom" onClick={() => go('branch')}>
                  分支<b>{d.branch >= 0 ? skill.branches[d.branch].split(' ')[0] : '暂不选择'}</b>
                  <ChevronRight size={15} />
                </GameButton>
              )}
            </div>
            {!x && (
              <>
                <small>四境第三层 · 持有 / 所需</small>
                <Materials p={p} cost={ART.raw.map(() => ART.craftSets)} />
              </>
            )}
            {!!quote?.raw && (
              <>
                <small>改换神通 · 已选 {raw.reduce((a, b) => a + b, 0)} / 2 份原料</small>
                <Materials p={p} cost={raw} change={setRaw} />
              </>
            )}
            <small>
              {x
                ? quote?.free
                  ? '升紫赠礼 · 本次重塑免灵石与原料'
                  : '保留强化、温养、器纹与修炼等级'
                : '初炼仅得本体，强化至 +3 凝出第一条器纹'}
            </small>
          </>
        )}
      </div>
      <div className="fd-controls">
        {prev && (
          <GameButton skin="secondary" onClick={() => go(prev)}>
            上一步
          </GameButton>
        )}
        <GameButton skin="primary" className="fb-primary" onClick={() => (next ? go(next) : order())}>
          {next ? '下一步 · ' + label(next) : action + ' · ' + fmt(price) + ' 灵石'}
        </GameButton>
      </div>
    </div>
  );
}
