/**
 * 通用剧情（视觉小说式对白）——剧本格式、加载校验与推进纯函数。
 *
 * - 剧本是静态 JSON 配置（config/story/*.json），加载时整体校验，写错直接抛错。
 * - 推进是确定性纯函数：同一剧本 + 同一串选择，必得同一画面与结局。
 * - 第一版剧情只决定走向与完成记录，不发奖励、不改数值；完成记录由服务端写入存档。
 */
import { z } from 'zod';
import tianchuan from '../config/story/tianchuan.json';
import tianchuanJiuqu from '../config/story/tianchuan_jiuqu.json';
import prologue from '../config/story/prologue.json';
import { deepFreeze } from './configValidate';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction } from './action';
import type { PlayerState } from '../types/player';

export const STORY_SLOTS = ['left', 'center', 'right'] as const;
export type StorySlot = (typeof STORY_SLOTS)[number];
/** 玩家自己说话时的 who。台词中的 {道号} 由界面替换成玩家道号。 */
export const STORY_PLAYER = 'player';
export const STORY_NAME_TOKEN = '{道号}';

const id = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/);
const text = z.string().min(1).max(240);
const slot = z.enum(STORY_SLOTS);

const stepSchema = z.discriminatedUnion('t', [
  z.strictObject({ t: z.literal('label'), id }),
  z.strictObject({ t: z.literal('scene'), scene: id }),
  z.strictObject({ t: z.literal('show'), slot, character: id, expression: id.optional() }),
  z.strictObject({ t: z.literal('hide'), slot }),
  z.strictObject({ t: z.literal('say'), who: id, text }),
  z.strictObject({ t: z.literal('narrate'), text }),
  z.strictObject({
    t: z.literal('choice'),
    options: z.array(z.strictObject({ text: z.string().min(1).max(40), goto: id })).min(2).max(4),
  }),
  z.strictObject({ t: z.literal('goto'), label: id }),
  z.strictObject({ t: z.literal('end'), ending: id }),
]);

const characterSchema = z.strictObject({
  name: z.string().min(1).max(12),
  title: z.string().max(20).optional(),
  /** 表情 → 立绘路径；必须有 default。第一版用现有 NPC 半身像。 */
  portraits: z.record(id, z.string().regex(/^\/assets\/[\w/.-]+\.(webp|png)$/)).refine((p) => 'default' in p, '缺少 default 立绘'),
});

const sceneSchema = z.strictObject({
  name: z.string().min(1).max(20),
  image: z.string().regex(/^\/assets\/[\w/.-]+\.(webp|png)$/),
  /** 竖屏手机用的背景，缺省用 image。 */
  portraitImage: z.string().regex(/^\/assets\/[\w/.-]+\.(webp|png)$/).optional(),
});

const scriptSchema = z.strictObject({
  id,
  title: z.string().min(1).max(20),
  endings: z.record(id, z.string().min(1).max(20)),
  scenes: z.record(id, sceneSchema),
  characters: z.record(id, characterSchema),
  steps: z.array(stepSchema).min(1).max(2000),
});

export type StoryStep = z.infer<typeof stepSchema>;
export type StoryScript = z.infer<typeof scriptSchema>;
export type StoryCharacter = z.infer<typeof characterSchema>;

/** 结构校验之外的引用与流程检查；返回问题列表，空数组表示通过。 */
export function storyScriptProblems(script: StoryScript): string[] {
  const problems: string[] = [];
  const labels = new Map<string, number>();
  script.steps.forEach((step, index) => {
    if (step.t !== 'label') return;
    if (labels.has(step.id)) problems.push(`标签重复：${step.id}`);
    labels.set(step.id, index);
  });
  const shown = new Set<string>();
  script.steps.forEach((step, index) => {
    const at = `第 ${index + 1} 步`;
    if (step.t === 'scene' && !script.scenes[step.scene]) problems.push(`${at} 场景不存在：${step.scene}`);
    if (step.t === 'show') {
      const character = script.characters[step.character];
      if (!character) problems.push(`${at} 人物不存在：${step.character}`);
      else if (step.expression && !character.portraits[step.expression]) problems.push(`${at} ${step.character} 没有表情 ${step.expression}`);
      shown.add(step.character);
    }
    if (step.t === 'say' && step.who !== STORY_PLAYER && !script.characters[step.who]) problems.push(`${at} 说话人不存在：${step.who}`);
    if (step.t === 'goto' && !labels.has(step.label)) problems.push(`${at} 跳转目标不存在：${step.label}`);
    if (step.t === 'choice') for (const option of step.options)
      if (!labels.has(option.goto)) problems.push(`${at} 选项跳转目标不存在：${option.goto}`);
    if (step.t === 'end' && !script.endings[step.ending]) problems.push(`${at} 结局未声明：${step.ending}`);
  });
  const last = script.steps.at(-1)!;
  if (!['end', 'goto', 'choice'].includes(last.t)) problems.push('剧本末尾必须是 end、goto 或 choice，不能直接落空');
  // 每个声明的结局都应可达，避免写了结局却永远走不到。
  const reachable = reachableEndings(script, labels);
  for (const ending of Object.keys(script.endings))
    if (!reachable.has(ending)) problems.push(`结局不可达：${ending}`);
  return problems;
}

function reachableEndings(script: StoryScript, labels: Map<string, number>) {
  const endings = new Set<string>();
  const seen = new Set<number>();
  const queue = [0];
  while (queue.length) {
    let index = queue.pop()!;
    while (index < script.steps.length && !seen.has(index)) {
      seen.add(index);
      const step = script.steps[index];
      if (step.t === 'end') { endings.add(step.ending); break; }
      if (step.t === 'goto') { index = labels.get(step.label) ?? script.steps.length; continue; }
      if (step.t === 'choice') { for (const o of step.options) queue.push(labels.get(o.goto)!); break; }
      index++;
    }
  }
  return endings;
}

export function parseStoryScript(raw: unknown): StoryScript {
  const script = scriptSchema.parse(raw);
  const problems = storyScriptProblems(script);
  if (problems.length) throw new Error(`剧本 ${script.id} 有误：\n${problems.join('\n')}`);
  return deepFreeze(script);
}

export const STORY_SCRIPTS: Readonly<Record<string, StoryScript>> = deepFreeze(
  Object.fromEntries([prologue, tianchuan, tianchuanJiuqu].map((raw) => {
    const script = parseStoryScript(raw);
    return [script.id, script];
  })),
);
export const getStoryScript = (storyId: string): StoryScript | undefined =>
  Object.hasOwn(STORY_SCRIPTS, storyId) ? STORY_SCRIPTS[storyId] : undefined;

// ---------- 推进 ----------

export interface StoryLine {
  /** 'narrator' 为旁白，'player' 为玩家，其余为人物 id。 */
  who: string;
  text: string;
}
export interface StoryFrame {
  /** 下一次推进从这里继续（指向当前停住步骤的下一步）。 */
  cursor: number;
  scene: string | null;
  slots: Partial<Record<StorySlot, { character: string; expression: string }>>;
  line: StoryLine | null;
  choices: readonly { text: string; goto: string }[] | null;
  ending: string | null;
  /** 至今说过的话，用于回看；选项以「> 选择」形式记入。 */
  log: readonly StoryLine[];
}

const labelIndex = (script: StoryScript, label: string) =>
  script.steps.findIndex((step) => step.t === 'label' && step.id === label);

/** 从 cursor 开始执行到下一个需要玩家操作的步骤（台词、旁白、选项或结局）。 */
function run(script: StoryScript, from: Omit<StoryFrame, 'line' | 'choices'>): StoryFrame {
  let { cursor, scene, ending } = from;
  const slots = { ...from.slots };
  const log = [...from.log];
  // 防御：校验已保证无死循环落空，但纯 goto 环仍可能存在。
  for (let guard = 0; guard < script.steps.length * 4 + 8; guard++) {
    if (ending !== null || cursor >= script.steps.length)
      return { cursor, scene, slots, line: null, choices: null, ending: ending ?? null, log };
    const step = script.steps[cursor++];
    switch (step.t) {
      case 'label': break;
      case 'scene': scene = step.scene; break;
      case 'show': slots[step.slot] = { character: step.character, expression: step.expression ?? 'default' }; break;
      case 'hide': delete slots[step.slot]; break;
      case 'goto': cursor = labelIndex(script, step.label); break;
      case 'end': ending = step.ending; break;
      case 'say':
      case 'narrate': {
        const line = { who: step.t === 'say' ? step.who : 'narrator', text: step.text };
        return { cursor, scene, slots, line, choices: null, ending: null, log: [...log, line] };
      }
      case 'choice':
        return { cursor, scene, slots, line: null, choices: step.options, ending: null, log };
    }
  }
  throw new Error(`剧本 ${script.id} 出现无台词的死循环`);
}

export function startStory(script: StoryScript): StoryFrame {
  return run(script, { cursor: 0, scene: null, slots: {}, ending: null, log: [] });
}

/** 推进一步。停在选项上时必须给 choiceIndex；已结束时原样返回。 */
export function advanceStory(script: StoryScript, frame: StoryFrame, choiceIndex?: number): StoryFrame {
  if (frame.ending !== null) return frame;
  if (frame.choices) {
    const option = choiceIndex === undefined ? undefined : frame.choices[choiceIndex];
    if (!option) return frame;
    return run(script, {
      ...frame,
      cursor: labelIndex(script, option.goto),
      log: [...frame.log, { who: STORY_PLAYER, text: `> ${option.text}` }],
    });
  }
  return run(script, frame);
}

/** 跳过：一直推进到下一个选项或结局为止（选项仍要玩家亲自选）。 */
export function skipStory(script: StoryScript, frame: StoryFrame): StoryFrame {
  let next = frame;
  while (next.ending === null && !next.choices) next = advanceStory(script, next);
  return next;
}

export const renderStoryText = (text: string, displayName: string) => text.split(STORY_NAME_TOKEN).join(displayName);

// ---------- 完成记录（服务端权威） ----------

export interface StoryState {
  version: 1;
  /** 剧本 id → 最近一次达成的结局 id。 */
  completed: Record<string, string>;
}

export const isStoryCompleted = (state: Pick<PlayerState, 'story'>, storyId: string) =>
  !!state.story && Object.hasOwn(state.story.completed, storyId);

export function validStoryState(raw: unknown): boolean {
  if (raw === undefined) return true;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const value = raw as Record<string, unknown>;
  if (Object.keys(value).sort().join('/') !== 'completed/version' || value.version !== 1) return false;
  const completed = value.completed;
  if (!completed || typeof completed !== 'object' || Array.isArray(completed)) return false;
  return Object.entries(completed as Record<string, unknown>).every(([storyId, ending]) => {
    const script = getStoryScript(storyId);
    return !!script && typeof ending === 'string' && Object.hasOwn(script.endings, ending);
  });
}

/** 记录剧情完成。重看同一剧情会覆盖为最新结局；不发奖励。 */
export function completeStory(state: PlayerState, storyId: string, endingId: string) {
  const script = getStoryScript(storyId);
  if (!script) return rejectAction(state, 'unknown_story');
  if (!Object.hasOwn(script.endings, endingId)) return rejectAction(state, 'unknown_story_ending');
  const next = clonePlayerState(state);
  next.story = { version: 1, completed: { ...(state.story?.completed ?? {}), [storyId]: endingId } };
  return succeedAction(next, { storyId, endingId });
}
