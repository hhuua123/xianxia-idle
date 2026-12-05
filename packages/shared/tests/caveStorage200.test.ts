import { describe,it,expect } from 'vitest';
import * as g from '../index';
const stamp=1800000000000;
const create = () => {
 const p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),stamp),stamp),stamp,true);
 delete p.qiV2!.balanceVersion;delete p.qiV2!.poolEscrow;delete p.qiV2!.balanceMigration;
 return p;
};
const facilities=['forest','mine','garden','vein'] as const;
const keys=['wood','iron','herb','rawOre'] as const;
const base={forest:240,mine:120,garden:120,vein:960};
const ceil=(a:bigint,b:bigint)=>Number((a+b-1n)/b);

describe('历史200级阶段仓储及向联合方案迁移',()=>{
 it('全部200级对照独立有理数向量，九个节点精确翻倍且匹配审定方案',()=>{
  expect(g.CAVE_V2_LEVELS).toHaveLength(200);
  for(let level=1;level<=200;level++) {
   const stage=Math.floor((level-1)/20), offset=(level-1)%20;
   for(const id of facilities) {
    const row=g.CAVE_V2_LEVELS[level-1][id];
    expect(row.capacity).toBe(ceil(BigInt(base[id])*3n**BigInt(stage)*BigInt(38+offset),38n));
    expect(Number.isSafeInteger(g.unitsToMicros(row.capacity))).toBe(true);
    if(level>1) expect(row.capacity).toBeGreaterThan(g.CAVE_V2_LEVELS[level-2][id].capacity);
    if(level>1&&offset===0) expect(row.capacity).toBe(g.CAVE_V2_LEVELS[level-2][id].capacity*2);
   }
  }
  expect([21,41,61,81,101,121,141,161,181].map(l=>g.CAVE_V2_LEVELS[l-1].forest.capacity))
   .toEqual([720,2160,6480,19440,58320,174960,524880,1574640,4723920]);
  expect(g.CAVE_V2_LEVELS[199].vein.capacity).toBe(28343520);
 });
 it('全部199次升级同级同价，先林场后其他设施可达；200级拒绝且粮田独立',()=>{
  for(let level=1;level<200;level++) {
   const stage=Math.floor((level-1)/20),offset=(level-1)%20,anchor=240n*3n**BigInt(stage);
   const cost=offset===19?ceil(anchor*9n,10n):ceil(anchor*BigInt(54+2*offset),180n);
   for(const id of facilities) {
    const p=create(); p.caveFacilityLevels.forest=level;p.caveFacilityLevels[id]=level;
    p.resources.wood=g.unitsToMicros(cost);
    const frozen=JSON.stringify(p);
    const plan=g.getCaveV2Upgrade(p,id);
    expect(plan).toMatchObject({affordable:true,capacityBlocked:false,upgrade:{cost:{wood:cost}}});
    const result=g.upgradeCaveFacility(p,id);
    expect(result.ok).toBe(true);expect(result.nextState.resources.wood).toBe(0);
    expect(result.nextState.caveFacilityLevels[id]).toBe(level+1);
    expect(g.validPlayerSaveState(result.nextState)).toBe(true);
    expect(JSON.stringify(p)).toBe(frozen);
    const short={...p,resources:{...p.resources,wood:p.resources.wood-1}};
    expect(g.upgradeCaveFacility(short,id).nextState).toBe(short);
   }
  }
  const p=create(); for(const id of facilities) {p.caveFacilityLevels[id]=200;expect(g.upgradeCaveFacility(p,id)).toMatchObject({ok:false,reason:'max_level'});}
  expect(g.validPlayerSaveState(p)).toBe(true);
  p.caveFacilityLevels.forest=201;expect(g.validPlayerSaveState(p)).toBe(false);
  for(let level=1;level<=55;level++) expect(g.CAVE_V2_LEVELS[level-1].farm).toEqual(g.LEGACY_CAVE_V2_LEVELS[level-1].farm);
  expect(g.caveV2LevelCap(create(),'farm')).toBe(15);
  expect(g.caveV2LevelCap({...create(),worldLayer:'dajin'},'farm')).toBe(55);
 });
 it('旧档微单位资产完整转暂存，本地/云端共用幂等迁移，粮食灵气均不变',()=>{
  const p=create();delete p.qiV2!.warehouseRulesVersion;
  for(const id of facilities) p.caveFacilityLevels[id]=15;
  for(const key of keys) {p.resources[key]=g.caveV2Capacity(p,key)-17;p.qiV2!.warehouseEscrow[key]=123;}
  p.resources.food=37;const frozen=JSON.stringify(p);
  expect(g.validPlayerSaveState(p)).toBe(true);
  const migrated=g.prepareCloudPlayerSave(p).state;
  expect(g.validPlayerSaveState(migrated)).toBe(true);
  for(const key of keys) {
   expect(migrated.resources[key]+migrated.qiV2!.warehouseEscrow[key]).toBe(p.resources[key]+123);
   // Version 1 moved the overflow; version 2 capacity at level 15 is larger and keeps it.
   expect(migrated.resources[key]).toBe(g.unitsToMicros(g.JOINT_CAVE_LEVELS[14][facilities[keys.indexOf(key)]].capacity));
  }
  expect(migrated.resources.food).toBe(37);expect(migrated.spiritQi).toBe(p.spiritQi);
  expect(migrated.caveFacilityLevels).toEqual(p.caveFacilityLevels);
  expect(g.migrateCaveStorage(migrated)).toBe(migrated);
  const reload=JSON.parse(JSON.stringify(migrated));expect(g.migrateCaveStorage(reload)).toEqual(migrated);
  expect(JSON.stringify(p)).toBe(frozen);
  const upgraded=g.upgradeCaveFacility(migrated,'forest').nextState;
  const room=g.caveV2Capacity(upgraded,'wood')-upgraded.resources.wood;
  const restored=g.withdrawQiEconomy(upgraded,'escrow','wood',room);
  expect(restored.ok).toBe(true);
  expect(restored.nextState.resources.wood).toBe(g.caveV2Capacity(upgraded,'wood'));
  expect(restored.nextState.qiV2!.warehouseEscrow.wood).toBe(upgraded.qiV2!.warehouseEscrow.wood-room);
 });
 it('非法版本/数据不修复，暂存加法溢出整笔拒绝，旧报价不得按新价格扣费',()=>{
  const old=create();delete old.qiV2!.warehouseRulesVersion;old.caveFacilityLevels.forest=15;
  old.resources.wood=g.caveV2Capacity(old,'wood');
  const quote=g.withQiActionQuote(old,{kind:'upgradeFacility',facility:'forest'});
  const modern=g.migrateCaveStorage(old);
  expect(g.replayAction(modern,quote,{keyLow:1,keyHigh:2})).toMatchObject({ok:false,reason:'stale_qi_quote',nextState:modern});
  const huge=structuredClone(old);huge.qiV2!.warehouseEscrow.wood=Number.MAX_SAFE_INTEGER;
  const before=JSON.stringify(huge);expect(()=>g.migrateCaveStorage(huge)).toThrow('safe range');expect(JSON.stringify(huge)).toBe(before);
  const bad=JSON.parse(JSON.stringify(modern));bad.qiV2.warehouseRulesVersion=2;expect(g.validPlayerSaveState(bad)).toBe(false);
  const level=structuredClone(old);level.caveFacilityLevels.forest=56;expect(()=>g.migrateCaveStorage(level)).toThrow();
 });
 it('20→21仓容翻倍仅改上限，不凭空发资源；每人产量未翻倍且整轮结算一致',()=>{
  const p=create();p.caveFacilityLevels.forest=20;p.resources.wood=g.unitsToMicros(216);
  const result=g.upgradeCaveFacility(p,'forest');expect(result.ok).toBe(true);
  expect(g.caveV2Capacity(result.nextState,'wood')).toBe(g.unitsToMicros(720));
  expect(result.nextState.resources.wood).toBe(0);
  expect(g.getCaveV2Forecast(result.nextState,'forest').output).toBe(g.getCaveV2Forecast(p,'forest').output);
  const a=g.applyCultivationTime(result.nextState,100000).nextState;
  let b=result.nextState;for(let i=0;i<10;i++) b=g.applyCultivationTime(b,10000).nextState;
  expect(a.resources).toEqual(b.resources);
 });
});
