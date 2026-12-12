import { expect, it } from 'vitest';
import * as g from '../index';
const seed = {keyLow:7,keyHigh:19};
it('十关逐关结算、禁止越关和重复领奖、重读存档后可继续',()=>{
  let p = g.testSpiritRoots(g.createInitialPlayerState(), 7, 19).nextState;
  expect(g.nextLesson(p)).toBe('roots');
  expect(g.availableLessons(p)).not.toContain('sect');
  expect(g.availableLessons(p)).not.toContain('beasts');
  expect(g.availableLessons(p)).not.toContain('friends');
  expect(g.learnModule(p,'map').ok).toBe(false);
  expect(g.fightTianchuan(g.completeStory(p,'tianchuan','promise').nextState,1,seed).ok).toBe(false);
  for(const id of g.availableLessons(p)) p=g.learnModule(p,id).nextState;
  expect(g.fightTianchuan(p,1,seed).ok).toBe(false);
  p=g.completeStory(p,'tianchuan','promise').nextState;
  const before = p.resources.spiritStone;
  expect(g.TIANCHUAN.stages).toHaveLength(10);
  for(let stage=1;stage<=10;stage++){
    const action={kind:'map',command:{type:'streetFight',stage}} as const;
    expect(g.clientActionSchema.safeParse(action).success).toBe(true);
    expect(g.fightTianchuan(p,stage+1,seed).ok).toBe(false);
    const result=g.fightTianchuan(p,stage,seed);
    expect(result.detail?.battles[0].report.winner, 'stage '+stage).toBe('player');
    expect(g.replayAction(p,action,seed).nextState).toEqual(result.nextState);
    expect(result.nextState.mapProgress.tianchuanCleared).toBe(stage);
    expect(result.nextState.stamina).toEqual(p.stamina);
    p=JSON.parse(JSON.stringify(result.nextState));
    expect(g.validMapState(p)).toBe(true);
    expect(g.fightTianchuan(p,stage,seed).ok).toBe(false);
  }
  expect(p.resources.spiritStone-before).toBe(g.unitsToMicros(g.TIANCHUAN.stages.reduce((n,s)=>n+s.stones,0)));
  expect(g.nextLesson(p)).toBe('friends');
  p.realm.realmId='qi';
  expect(g.availableLessons(p)).toEqual(expect.arrayContaining(['sect','beasts']));
});
