import {describe,it,expect} from 'vitest';
import * as g from '../index';
import {deepFreeze} from './deepFreeze';
const old=()=>{const p=g.createInitialPlayerState();delete p.bestiary;return p;};
describe('历史图鉴补录',()=>{
  it('未开荒、只进入、未过首段都不推测遇敌；新角色不追溯补偿',()=>{
    const p=old();p.mapProgress.visitedRealmIds=['qingshilin'];p.mapProgress.realms.qingshilin.exploration=g.MAP_CONFIG.milestones[0]-1;
    deepFreeze(p);expect(g.backfillBestiaryHistory(p).bestiary).toEqual({version:1,seenIds:[],historyVersion:1});
    const fresh=g.createInitialPlayerState();fresh.mapProgress.realms.qingshilin={exploration:g.MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};
    expect(g.backfillBestiaryHistory(fresh)).toBe(fresh);
  });
  it('段落与已领里程碑恢复旧小怪；已通关再补原首领，保留已有见闻',()=>{
    const p=old();p.bestiary={version:1,seenIds:['CGM_001']};
    p.mapProgress.realms.qingshilin.exploration=g.MAP_CONFIG.milestones[0];
    p.mapProgress.realms.baiyushan={exploration:g.MAP_CONFIG.milestones[0],bossDefeated:false,claimedMilestones:[g.MAP_CONFIG.milestones[0]]};
    p.mapProgress.realms.cuiweihantan={exploration:g.MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};deepFreeze(p);
    const next=g.backfillBestiaryHistory(p),rows=g.BESTIARY_HISTORY.realms;
    expect(next.bestiary?.seenIds).toEqual([...new Set(['CGM_001',...rows[0].enemies,...rows[1].enemies,...rows[2].enemies,rows[2].boss])].sort());
    expect(p.bestiary?.seenIds).toEqual(['CGM_001']);expect(next.resources).toBe(p.resources);expect(next.mapProgress).toBe(p.mapProgress);expect(next.inventory).toBe(p.inventory);
    expect(g.backfillBestiaryHistory(next)).toBe(next);expect(g.clonePlayerState(next).bestiary).toEqual(next.bestiary);
  });
  it('全通旧档仅补33个冻结物种，不补扩展整池或后续禁忌',()=>{
    const p=old();for(const progress of Object.values(p.mapProgress.realms)){progress.exploration=g.MAP_CONFIG.explorationMax;progress.bossDefeated=true;}
    const next=g.backfillBestiaryHistory(p);expect(next.bestiary?.seenIds).toHaveLength(33);
    expect(next.bestiary?.seenIds).not.toContain('CGM_001');
    for(const id of ['CGM_058','CGM_072','CGM_119'])expect(next.bestiary?.seenIds).not.toContain(id);
    expect(g.validPlayerSaveState(next)).toBe(true);
  });
  it('历史回执只读取敌方真实ID，含战败及随从、巡猎，忽略无关和非法字段',()=>{
    const roster=[{side:'enemy',monsterId:'CGM_001'},{side:'enemy',monsterId:'CGM_002'},{side:'ally',monsterId:'CGM_003'},{side:'enemy',monsterId:'CGM_999'}];
    expect(g.getHistoricalBestiaryIds({battles:[{report:{winner:null,roster}}],report:{roster:[roster[0]]},seenIds:['CGM_120']})).toEqual(['CGM_001','CGM_002']);
    for(const result of [null,[],{battles:[null,{report:{roster:[null]}}]},{seenIds:['CGM_001']}])expect(g.getHistoricalBestiaryIds(result)).toEqual([]);
  });
  it('读档补录缺字段与已有空图鉴；非法图鉴不被迁移修好',()=>{
    for(const empty of [undefined,{version:1 as const,seenIds:[]}]){
      const p=old();p.bestiary=empty;p.mapProgress.realms.qingshilin={exploration:g.MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};
      expect(g.prepareCloudPlayerSave(p).state.bestiary).toEqual({version:1,historyVersion:1,seenIds:[...g.BESTIARY_HISTORY.realms[0].enemies,g.BESTIARY_HISTORY.realms[0].boss].sort()});
    }
    const p=old();p.bestiary={version:1,seenIds:['CGM_999']};expect(()=>g.prepareCloudPlayerSave(p)).toThrow();
  });
  it('历史标记校验严格；旧结构仍可读取',()=>{
    expect(g.validBestiaryProgress({version:1,seenIds:[]})).toBe(true);
    expect(g.validBestiaryProgress({version:1,seenIds:[],historyVersion:1})).toBe(true);
    for(const historyVersion of [0,2,'1',null,undefined])expect(g.validBestiaryProgress({version:1,seenIds:[],historyVersion})).toBe(false);
  });
  it('旧50步与新30步使用各自首段门槛；旧进度换算后仍能补录',()=>{
    const p=old();delete p.mapProgress.expeditionRulesVersion;p.mapProgress.realms.qingshilin.exploration=14;
    expect(g.backfillBestiaryHistory(p).bestiary?.seenIds).toEqual([]);
    p.mapProgress.realms.qingshilin.exploration=15;
    expect(g.backfillBestiaryHistory(p).bestiary?.seenIds).toEqual([...g.BESTIARY_HISTORY.realms[0].enemies].sort());
    p.mapProgress.realms.qingshilin={exploration:50,bossDefeated:true,claimedMilestones:[15,30,50]};
    const next=g.prepareCloudPlayerSave(p).state;
    expect(next.mapProgress.realms.qingshilin.exploration).toBe(g.MAP_CONFIG.explorationMax);
    expect(next.bestiary?.seenIds).toEqual([...g.BESTIARY_HISTORY.realms[0].enemies,g.BESTIARY_HISTORY.realms[0].boss].sort());
  });
});
