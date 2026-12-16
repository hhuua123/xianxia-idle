import { describe, expect, it } from 'vitest';
import {
  advanceStory,
  clientActionSchema,
  completeStory,
  createInitialPlayerState,
  getStoryScript,
  isStoryCompleted,
  parseStoryScript,
  renderStoryText,
  replayAction,
  requiresImmediateSync,
  skipStory,
  startStory,
  STORY_SCRIPTS,
  storyScriptProblems,
  validPlayerSaveState,
  validStoryState,
  type StoryFrame,
  type StoryScript,
} from '../index';

const prologue = getStoryScript('prologue')!;

const base = (steps: unknown[], extra: Record<string, unknown> = {}) => ({
  id: 'sample',
  title: '样例',
  endings: { done: '完' },
  scenes: { dawn: { name: '拂晓', image: '/assets/lobby/scene_dawn.webp' } },
  characters: { elder: { name: '老人', portraits: { default: '/assets/npc/npc_elder_m2.webp' } } },
  steps,
  ...extra,
});

/** 一路推进到结局，遇到选项按 picks 依次选择。 */
function playThrough(script: StoryScript, picks: number[]) {
  let frame: StoryFrame = startStory(script);
  const queue = [...picks];
  for (let i = 0; i < 500 && frame.ending === null; i++)
    frame = advanceStory(script, frame, frame.choices ? queue.shift() : undefined);
  return frame;
}

describe('剧本校验', () => {
  it('内置剧本全部通过加载校验', () => {
    expect(Object.keys(STORY_SCRIPTS)).toContain('prologue');
    for (const script of Object.values(STORY_SCRIPTS)) expect(storyScriptProblems(script)).toEqual([]);
  });

  it('引用错误逐条列出：跳转、人物、场景、结局与重复标签', () => {
    const raw = base([
      { t: 'label', id: 'a' }, { t: 'label', id: 'a' },
      { t: 'scene', scene: 'nowhere' },
      { t: 'show', slot: 'left', character: 'ghost' },
      { t: 'say', who: 'ghost', text: '……' },
      { t: 'choice', options: [{ text: '甲', goto: 'missing' }, { text: '乙', goto: 'a' }] },
      { t: 'end', ending: 'undeclared' },
    ]);
    expect(() => parseStoryScript(raw)).toThrow(/标签重复：a[\s\S]*场景不存在[\s\S]*人物不存在[\s\S]*说话人不存在[\s\S]*跳转目标不存在：missing[\s\S]*结局未声明/);
  });

  it('剧本末尾落空、结局不可达都会被拒绝', () => {
    expect(() => parseStoryScript(base([{ t: 'narrate', text: '没有结尾' }]))).toThrow(/末尾必须是/);
    expect(() => parseStoryScript(base([{ t: 'end', ending: 'done' }], { endings: { done: '完', never: '不会到' } })))
      .toThrow(/结局不可达：never/);
  });

  it('字段格式不合法时由结构校验拒绝', () => {
    expect(() => parseStoryScript(base([{ t: 'say', who: 'elder', text: '' }, { t: 'end', ending: 'done' }]))).toThrow();
    expect(() => parseStoryScript(base([{ t: 'end', ending: 'done' }], {
      characters: { elder: { name: '老人', portraits: { smile: '/assets/npc/a.webp' } } },
    }))).toThrow(/default/);
    expect(() => parseStoryScript(base([{ t: 'end', ending: 'done' }], {
      scenes: { dawn: { name: '拂晓', image: 'https://evil.example/a.webp' } },
    }))).toThrow();
  });
});

describe('推进', () => {
  it('开场停在第一句台词，场景已切好', () => {
    const frame = startStory(prologue);
    expect(frame.scene).toBe('dawn');
    expect(frame.line).toMatchObject({ who: 'player' });
    expect(frame.choices).toBeNull();
    expect(frame.ending).toBeNull();
  });

  it('立绘登场与退场、说话人与回看记录随推进更新', () => {
    let frame = startStory(prologue);
    while (frame.line?.who !== 'disciple') frame = advanceStory(prologue, frame);
    expect(frame.slots.right).toEqual({ character: 'disciple', expression: 'default' });
    expect(frame.log.length).toBeGreaterThanOrEqual(3);
    expect(frame.log.at(-1)).toEqual(frame.line);
  });

  it('选项分支：不同选择到达不同结局，且同样的选择结果确定', () => {
    expect(playThrough(prologue, [0]).ending).toBe('humble');
    const proud = playThrough(prologue, [1]);
    expect(proud.ending).toBe('proud');
    expect(proud.scene).toBe('dusk');
    expect(proud.slots.right).toBeUndefined();
    expect(proud.log).toContainEqual({ who: 'player', text: '> 让我自己试试。' });
    expect(playThrough(prologue, [1])).toEqual(proud);
  });

  it('碗里有条川：可以直走主线、从任一支线回到主线，或用支线发现的水路渡劫', () => {
    const script = getStoryScript('tianchuan_jiuqu')!;
    for (const picks of [[0], [1, 2], [2, 1], [1, 1, 1]])
      expect(playThrough(script, picks).ending).toBe('meridians');
    expect(playThrough(script, [1, 0]).ending).toBe('households');
    expect(playThrough(script, [2, 0]).ending).toBe('bells');
    expect(playThrough(script, [1, 1, 0]).ending).toBe('bells');
  });

  it('停在选项上不选或选越界时原地不动；结局后推进无变化', () => {
    let frame = startStory(prologue);
    while (!frame.choices) frame = advanceStory(prologue, frame);
    expect(advanceStory(prologue, frame)).toBe(frame);
    expect(advanceStory(prologue, frame, 9)).toBe(frame);
    const end = playThrough(prologue, [0]);
    expect(advanceStory(prologue, end)).toBe(end);
  });

  it('跳过一直推进到下一个选项，选项仍需玩家亲选；之后再跳过直达结局', () => {
    const atChoice = skipStory(prologue, startStory(prologue));
    expect(atChoice.choices).toHaveLength(2);
    expect(skipStory(prologue, atChoice)).toBe(atChoice);
    const afterPick = advanceStory(prologue, atChoice, 0);
    expect(skipStory(prologue, afterPick).ending).toBe('humble');
  });

  it('{道号} 替换成玩家道号', () => {
    expect(renderStoryText('在下{道号}，见过{道号}', '青云子')).toBe('在下青云子，见过青云子');
  });
});

describe('完成记录', () => {
  it('记录结局、重看覆盖为最新结局，并通过存档校验', () => {
    const fresh = createInitialPlayerState();
    expect(isStoryCompleted(fresh, 'prologue')).toBe(false);
    const first = completeStory(fresh, 'prologue', 'humble');
    expect(first.ok).toBe(true);
    expect(first.nextState.story).toEqual({ version: 1, completed: { prologue: 'humble' } });
    expect(fresh.story).toBeUndefined();
    expect(isStoryCompleted(first.nextState, 'prologue')).toBe(true);
    const again = completeStory(first.nextState, 'prologue', 'proud');
    expect(again.nextState.story!.completed.prologue).toBe('proud');
    expect(first.nextState.story!.completed.prologue).toBe('humble');
    expect(validPlayerSaveState(again.nextState)).toBe(true);
  });

  it('未知剧情或结局被拒绝，存档不变', () => {
    const fresh = createInitialPlayerState();
    expect(completeStory(fresh, 'nope', 'humble')).toMatchObject({ ok: false, reason: 'unknown_story', nextState: fresh });
    expect(completeStory(fresh, 'prologue', 'nope')).toMatchObject({ ok: false, reason: 'unknown_story_ending' });
  });

  it('存档里的剧情字段严格校验', () => {
    expect(validStoryState(undefined)).toBe(true);
    expect(validStoryState({ version: 1, completed: {} })).toBe(true);
    expect(validStoryState({ version: 1, completed: { prologue: 'humble' } })).toBe(true);
    expect(validStoryState({ version: 2, completed: {} })).toBe(false);
    expect(validStoryState({ version: 1, completed: { prologue: 'fake' } })).toBe(false);
    expect(validStoryState({ version: 1, completed: { fake: 'humble' } })).toBe(false);
    expect(validStoryState({ version: 1, completed: {}, extra: 1 })).toBe(false);
    expect(validStoryState({ version: 1, completed: [] })).toBe(false);
  });

  it('同步动作：协议校验、服务端重放结算，且不需要立即同步', () => {
    const action = clientActionSchema.parse({ kind: 'story', command: { type: 'complete', storyId: 'prologue', endingId: 'proud' } });
    expect(requiresImmediateSync(action)).toBe(false);
    expect(() => clientActionSchema.parse({ kind: 'story', command: { type: 'complete', storyId: 'prologue' } })).toThrow();
    const result = replayAction(createInitialPlayerState(), action, { keyLow: 4, keyHigh: 9 });
    expect(result.ok).toBe(true);
    expect(result.nextState.story?.completed.prologue).toBe('proud');
  });
});
