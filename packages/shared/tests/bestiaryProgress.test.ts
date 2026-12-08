import {describe,it,expect} from 'vitest';
import * as g from '../index';
import {deepFreeze} from './deepFreeze';
const seed={keyLow:17,keyHigh:29};
function ready(){
  const p=g.createInitialPlayerState();p.realm.realmId='yuanying';p.lifespan.base=g.getRealmConfig('yuanying').baseLifespan;
  p.mapProgress.currentMapNodeId='qingshilin';return g.addItem(g.applyDailyStaminaReset(p,100),'map_token',6).nextState;
}
function boss(){const p=ready();p.realm.realmId='qi';p.realm.periodIndex=2;p.realm.layer=10;p.lifespan.base=g.getRealmConfig('qi').baseLifespan;p.mapProgress.realms.qingshilin.exploration=g.MAP_CONFIG.explorationMax-1;return p;}
describe('图鉴见闻与存档',()=>{
  it('新档空白、旧档缺省为空；坏版本、重复和非法编号拒绝',()=>{
    const p=ready();expect(g.getSeenBestiaryIds(p)).toEqual([]);delete p.bestiary;
    expect(g.validPlayerSaveState(p)).toBe(true);expect(g.getSeenBestiaryIds(p)).toEqual([]);
    for(const raw of [null,{version:2,seenIds:[]},{version:1,seenIds:['CGM_001','CGM_001']},{version:1,seenIds:['CGM_121']},{version:1,seenIds:[],extra:true}])expect(g.validBestiaryProgress(raw)).toBe(false);
  });
  it('无原地修改、重复遇见不重复收录，clone与JSON持久化保留',()=>{
    const p=ready();deepFreeze(p);const next=g.recordBestiarySightings(p,['CGM_006','CGM_001','CGM_001']);
    expect(p.bestiary?.seenIds).toEqual([]);expect(next.bestiary?.seenIds).toEqual(['CGM_001','CGM_006']);
    expect(g.recordBestiarySightings(next,['CGM_001'])).toBe(next);
    const copy=g.clonePlayerState(next);copy.bestiary!.seenIds.push('CGM_002');expect(next.bestiary!.seenIds).toHaveLength(2);
    expect(g.validPlayerSaveState(JSON.parse(JSON.stringify(next)))).toBe(true);
  });
  it('正式守关战解锁首领与全部随从，重放和重载一致',()=>{
    const p=boss();deepFreeze(p);const r=g.exploreSecretRealm(p,'qingshilin',seed);expect(r.ok).toBe(true);
    const ids=g.getBattleMonsterIds(r.detail!.battles[0].report);expect(ids).toHaveLength(3);expect(r.nextState.bestiary?.seenIds).toEqual(ids);
    expect(r.detail!.bestiarySightings).toEqual({seenIds:ids,newIds:ids});expect(p.bestiary?.seenIds).toEqual([]);
    expect(g.replayAction(JSON.parse(JSON.stringify(p)),{kind:'map',command:{type:'explore',realmId:'qingshilin'}},seed)).toEqual(r);
  });
  it('战败也解锁实际敌方，执法弟子和我方物种不误记',()=>{
    const p=boss();p.realm.realmId='qi';p.realm.layer=1;p.lifespan.base=g.getRealmConfig('qi').baseLifespan;p.skills.passiveSkillIds=[];
    p.mapProgress.realms.qingshilin.condition={healthBp:1,spiritBp:0};
    const r=g.exploreSecretRealm(p,'qingshilin',seed);expect(r.ok).toBe(true);expect(r.detail!.battles[0].report.winner).not.toBe('player');
    expect(r.nextState.bestiary?.seenIds).toEqual(g.getBattleMonsterIds(r.detail!.battles[0].report));
    const report={...r.detail!.battles[0].report,roster:[{...r.detail!.battles[0].report.roster![0],side:'ally' as const,monsterId:'CGM_120'}]};
    expect(g.getBattleMonsterIds(report)).toEqual([]);
  });
  it('满包导致奖励拒绝时原子回滚，不能提前解锁',()=>{
    const full=g.addItem(boss(),'gift_sword',499).nextState;deepFreeze(full);
    const r=g.exploreSecretRealm(full,'qingshilin',seed);expect(r.ok).toBe(false);expect(r.nextState).toBe(full);expect(r.nextState.bestiary?.seenIds).toEqual([]);
  });
  it('通关历练只录本次权威抽到的见闻，不点亮整池，奖励和精力正常',()=>{
    const p=ready();p.mapProgress.realms.qingshilin={exploration:g.MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};deepFreeze(p);
    const r=g.sweepSecretRealm(p,'qingshilin',5,seed);expect(r.ok).toBe(true);
    expect(r.detail!.bestiarySightings!.seenIds.length).toBeGreaterThan(0);expect(r.detail!.bestiarySightings!.seenIds.length).toBeLessThanOrEqual(5);
    const cfg=g.SECRET_REALMS[0],pool=new Set([...cfg.enemies,...cfg.bossPool!].map(m=>m.monsterId));
    expect(r.nextState.bestiary!.seenIds.every(id=>pool.has(id))).toBe(true);expect(r.nextState.stamina.current).toBe(p.stamina.current);
    expect(r.detail!.reward.spiritStones).toBeGreaterThan(0);expect(g.sweepSecretRealm(JSON.parse(JSON.stringify(p)),'qingshilin',5,seed)).toEqual(r);
  });
  it('历练中途满包拒绝整批回滚；非法次数无解锁',()=>{
    const p=ready();p.mapProgress.realms.qingshilin={exploration:g.MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};
    const full=g.addItem(p,'gift_sword',500-p.inventory.length).nextState;
    expect(g.sweepSecretRealm(full,'qingshilin',5,seed)).toMatchObject({ok:false,nextState:full});
    expect(g.sweepSecretRealm(p,'qingshilin',0,seed)).toMatchObject({ok:false,nextState:p});
  });
  it('灵兽巡猎解锁实际兽群，重复领功不制造图鉴记录',()=>{
    let p=g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),0),1),2);
    p.realm.realmId='qi';p.lifespan.base=g.getRealmConfig('qi').baseLifespan;p=g.applyDailyStaminaReset(p,100);
    p=g.joinSect(p,'qingyun').nextState;
    const r=g.executePetAction(p,g.createPetAction(p,{type:'hunt'}),{},seed);expect(r.ok).toBe(true);expect(r.detail!.report).toBeDefined();
    expect(r.nextState.bestiary?.seenIds).toEqual(g.getBattleMonsterIds(r.detail!.report!));expect(p.bestiary?.seenIds).toEqual([]);
  });
});

describe('真实掉落来源',()=>{
  it('川国117种均可读到权威来源，3种预留无虚构掉落',()=>{
    expect(g.CHUANGUO_BESTIARY_IDS).toHaveLength(117);
    for(const id of g.CHUANGUO_BESTIARY_IDS){
      const sources=g.getBestiaryDropSources(id);expect(sources.length).toBeGreaterThan(0);
      for(const s of sources){
        const cfg=g.getSecretRealmConfig(s.realmId)!;
        if(s.kind==='ordinary'){expect(s.items).toEqual(cfg.drops.items);expect(s.equipment).toEqual(cfg.drops.equipment);expect(s.spiritStoneMin).toBe(cfg.drops.spiritStoneMin);}
        else {expect(s.spiritStoneMin).toBe(cfg.bossReward.spiritStones);expect(s.items.map(i=>({itemId:i.itemId,quantity:i.min}))).toEqual(cfg.bossReward.items);expect(s.items.every(i=>i.min===i.max&&i.chanceBp===10000)).toBe(true);}
        expect(s.items.every(i=>!!g.getItemConfig(i.itemId))).toBe(true);
      }
    }
    for(const id of ['CGM_058','CGM_072','CGM_119','CGM_999'])expect(g.getBestiaryDropSources(id)).toEqual([]);
  });
});
