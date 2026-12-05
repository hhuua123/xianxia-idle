import { describe,it,expect } from 'vitest';
import * as g from '../index';
// Frozen from the separately calculated, user-approved proposal, not regenerated from runtime config.
import vectors from './fixtures/cave-array-approved.json';
const now=1800000000000;
const micro=g.unitsToMicros;
// These frozen vectors pin balance version 1; version 2 (灵粮约束版) is covered by caveBalanceV2.test.ts.
const create=()=>{
 const p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true);
 p.qiV2!.balanceVersion=1;delete p.qiV2!.balanceV2Migration;return p;
};
const legacy=()=>{const p=create();delete p.qiV2!.balanceVersion;delete p.qiV2!.balanceMigration;delete p.qiV2!.poolEscrow;return p;};
const setCave=(p:g.PlayerState,level:number)=>{for(const id of g.CAVE_V2_IDS)p.caveFacilityLevels[id]=level;};
const fundArray=(p:g.PlayerState)=>{
 const plan=g.getSpiritArrayUpgradePlan(p);
 for(const k of ['wood','iron','herb','spiritStone'] as const) p.resources[k]=micro(plan.cost![k] ?? 0);
 return plan;
};

describe('Approved joint cave/array economy',()=>{
 it('200 levels match frozen proposal: 995 real upgrades fit prior forest capacity; 36 exact doubling transitions',()=>{
  let upgrades=0,doubles=0;
  for(const row of vectors.buildings) {
   const p=create();setCave(p,row.level);
   for(const key of g.CAVE_WAREHOUSES)expect(g.caveV2Capacity(p,key)).toBe(micro(row[key]));
   for(const id of g.CAVE_V2_IDS) {
    const plan=g.getCaveV2Upgrade(p,id),cost=id==='farm'?row.farmCost:row.cost;
    expect(g.caveV2StaffCap(p,id)).toBe(row.staff[id]);
    if(row.level===200){expect(g.upgradeCaveFacility(p,id)).toMatchObject({ok:false,reason:'max_level'});continue;}
    if(cost===null)throw new Error('Missing approved upgrade price');
    expect(plan.upgrade?.cost.wood).toBe(cost);
    expect(cost).toBeLessThanOrEqual(row.wood);
    p.resources.wood=micro(cost);
    const before=JSON.stringify(p),result=g.upgradeCaveFacility(p,id);
    expect(result.ok).toBe(true);expect(result.nextState.resources.wood).toBe(0);
    expect(result.nextState.caveFacilityLevels[id]).toBe(row.level+1);
    expect(g.validPlayerSaveState(result.nextState)).toBe(true);expect(JSON.stringify(p)).toBe(before);
    const short={...p,resources:{...p.resources,wood:p.resources.wood-1}};
    expect(g.upgradeCaveFacility(short,id)).toMatchObject({ok:false,nextState:short});
    if(id!=='farm'&&row.level%20===0){expect(plan.nextCapacity).toBe(plan.capacity*2);doubles++;}
    upgrades++;
   }
  }
  expect([upgrades,doubles]).toEqual([995,36]);
  const p=create();setCave(p,11);
  expect(g.getCaveV2Upgrade(p,'farm').upgrade?.cost.wood).toBe(67);
  expect(g.caveV2Capacity(p,'wood')).toBe(micro(266));
 });
 it('reduced output preserves payroll, unpaid rounds, exact resources and no free workers',()=>{
  for(const row of vectors.buildings) {
   const p=create();setCave(p,row.level);p.caveServants={...row.staff};
   p.qiV2!.recruited=7*row.level+11-10;
   const gross=10*row.level+30,wages=row.wage,paid=gross>=wages?1:0;
   expect(g.getCavePayroll(p)).toMatchObject({gross,wages,canPay:paid===1});
   expect(gross-wages).toBe(15-5*row.level);
   expect(g.validPlayerSaveState(p)).toBe(true);
   const result=g.applyCultivationTime(p,10000);
   expect(result.summary.cavePaidRounds).toBe(paid);
   expect(result.nextState.resources.food).toBe(micro(gross-wages*paid));
   expect(result.nextState.resources.wood).toBe(micro(Math.min(row.wood,row.staff.forest*3*paid)));
  }
  const all=create();all.caveServants={farm:6,forest:1,mine:1,garden:1,vein:1};
  expect(g.applyCultivationTime(all,10000).nextState.resources).toMatchObject({food:micro(17),wood:micro(3),iron:micro(2),herb:micro(2),rawOre:micro(1)});
  const p=create();expect(g.getCaveServantTotal(p)).toBe(10);
  expect(g.applyCultivationTime(p,9999).nextState.resources.food).toBe(0);
  const a=g.applyCultivationTime(p,10000).nextState;
  expect(a.resources.food).toBe(micro(27));expect(a.resources.wood).toBe(micro(3));
  const ready={...a,resources:{...a.resources,wood:micro(96)}};
  const upgraded=g.upgradeCaveFacility(ready,'forest').nextState;
  expect(g.getCaveServantTotal(upgraded)).toBe(10);expect(upgraded.caveServants).toEqual(p.caveServants);
  const batch=g.applyCultivationTime(upgraded,122345).nextState;
  let stepped=upgraded;for(let i=0;i<122;i++)stepped=g.applyCultivationTime(stepped,1000).nextState;
  stepped=g.applyCultivationTime(stepped,345).nextState;
  expect(batch.resources).toEqual(stepped.resources);expect(batch.qiV2?.cavePhaseMs).toBe(stepped.qiV2?.cavePhaseMs);
  expect(g.recruitCaveServant({...p,resources:{...p.resources,food:micro(300)}},2)).toMatchObject({ok:true,detail:{cost:300,quantity:2,owned:12}});
 });
 it('all 219 array costs fit target housing, output/capacity unchanged, all current unlocks charge atomically',()=>{
  for(const row of vectors.array) {
   const actual=g.qiV2Array(row.level);
   expect([actual.capacity,actual.perRound]).toEqual([row.capacity,row.perRound]);
   if(row.level===1)continue;
   expect(g.jointArrayUpgradeCost(row.level-1)).toEqual(row.costToEnter);
   const p=create();setCave(p,row.caveLevel);p.spiritArrayLevel=row.level-1;
   p.realm={...p.realm,realmId:'yuanying',periodIndex:1,layer:1};p.lifespan.base=700;
   const plan=fundArray(p);
   for(const material of plan.materials)expect(material.capacityShortage).toBe(0);
   expect(row.costToEnter!.spiritStone/5).toBeLessThanOrEqual(g.caveV2Capacity(p,'rawOre')/micro(1));
   if(row.level>60) {expect(g.upgradeSpiritArray(p)).toMatchObject({ok:false,reason:'realm_cap'});continue;}
   const before=JSON.stringify(p),short={...p,resources:{...p.resources,spiritStone:p.resources.spiritStone-1}};
   expect(g.upgradeSpiritArray(short)).toMatchObject({ok:false,nextState:short,reason:'insufficient_materials'});
   const upgraded=g.upgradeSpiritArray(p);
   expect(upgraded).toMatchObject({ok:true,detail:{cost:row.costToEnter}});
   expect(upgraded.nextState.spiritArrayLevel).toBe(row.level);
   expect(upgraded.nextState.resources).toMatchObject({wood:0,iron:0,herb:0,spiritStone:0});
   expect(g.validPlayerSaveState(upgraded.nextState)).toBe(true);expect(JSON.stringify(p)).toBe(before);
  }
  const p=create();fundArray(p);expect(g.upgradeSpiritArray(p)).toMatchObject({ok:false,reason:'realm_cap'});
  p.realm={...p.realm,realmId:'qi',periodIndex:0,layer:1};p.lifespan.base=130;p.spiritArrayLevel=15;
  fundArray(p);expect(g.upgradeSpiritArray(p)).toMatchObject({ok:false,reason:'realm_cap'});
 });
 it('legacy warehouses, staff, inventory and huge historical qi are conserved through JSON reload exactly once',()=>{
  for(const staged of [false,true]) {
   const p=legacy();if(!staged)delete p.qiV2!.warehouseRulesVersion;
   setCave(p,15);p.caveServants={farm:50,forest:4,mine:2,garden:2,vein:2};p.qiV2!.recruited=50;
   p.spiritArrayLevel=40;p.realm={...p.realm,realmId:'jindan',periodIndex:0,layer:1};p.lifespan.base=450;
   p.qiV2!.frozen='1000000000000000000';
   for(const key of g.CAVE_WAREHOUSES){p.resources[key]=g.caveV2Capacity(p,key)-17;p.qiV2!.warehouseEscrow[key]=123;}
   p.inventory=[{instanceId:1,itemId:'healing_pill',quantity:3,locked:true,enhanceLevel:0}];p.inventoryNextId=2;
   expect(g.validPlayerSaveState(p)).toBe(true);
   const before=JSON.stringify(p),cloud=g.prepareCloudPlayerSave(p).state,result=g.migrateCaveArrayBalanceV1(p);
   expect(cloud.qiV2?.balanceVersion).toBe(2);expect(g.migrateCaveBalanceV2(result)).toEqual(cloud);
   for(const key of g.CAVE_WAREHOUSES)expect(result.resources[key]+result.qiV2!.warehouseEscrow[key]).toBe(p.resources[key]+123);
   expect(result.caveServants.farm).toBe(36);expect(result.qiV2?.balanceMigration?.returnedToIdle.farm).toBe(14);
   expect(g.getCaveServantTotal(result)).toBe(60);
   expect(BigInt(result.qiV2!.pool)+BigInt(result.qiV2!.poolEscrow!)+BigInt(result.qiV2!.frozen)).toBe(1000000000000000000n);
   expect(result.inventory).toEqual(p.inventory);expect(result.realm).toEqual(p.realm);
   expect(g.validPlayerSaveState(result)).toBe(true);expect(JSON.stringify(p)).toBe(before);
   expect(g.migrateCaveArrayBalanceV1(result)).toBe(result);
   expect(g.migrateCaveArrayBalance(cloud)).toBe(cloud);
   expect(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(cloud))).state).toEqual(cloud);
   const recovered=g.withdrawQiEconomy(result,'escrow','qi',g.qiV2Array(40).capacity);
   expect(recovered.ok).toBe(true);
   expect(BigInt(recovered.nextState.qiV2!.poolEscrow!)+BigInt(recovered.nextState.spiritQi)).toBe(BigInt(result.qiV2!.poolEscrow!));
  }
  const open=legacy();open.worldLayer='dajin';open.spiritArrayLevel=88;open.qiV2!.pool='9999999';
  const p=g.migrateCaveArrayBalanceV1(open);expect(BigInt(p.qiV2!.pool)+BigInt(p.qiV2!.poolEscrow!)).toBe(9999999n);
 });
 it('invalid versions and escrow overflow refuse without mutating, all historical quotes expire',()=>{
  const old=legacy();setCave(old,15);old.resources.food=g.caveV2Capacity(old,'food');
  old.qiV2!.warehouseEscrow.food=Number.MAX_SAFE_INTEGER;
  const before=JSON.stringify(old);expect(()=>g.migrateCaveArrayBalance(old)).toThrow('safe range');expect(JSON.stringify(old)).toBe(before);
  for(const version of [0,3,null]){const bad=JSON.parse(JSON.stringify(create()));bad.qiV2.balanceVersion=version;expect(g.validPlayerSaveState(bad)).toBe(false);}
  const oldValid=legacy(),current=g.migrateCaveArrayBalance(oldValid);
  for(const a of [{kind:'upgradeArray'},{kind:'upgradeFacility',facility:'farm'},{kind:'recruitServant',quantity:1},
   {kind:'withdrawQi',from:'pool',resource:'qi',amount:1}] satisfies g.ClientAction[])
   expect(g.replayAction(current,g.withQiActionQuote(oldValid,a),{keyLow:1,keyHigh:2})).toMatchObject({ok:false,reason:'stale_qi_quote',nextState:current});
 });
 it('pool unlocks at 20, stores precisely eight hours, caps overflow and permits only manual exact transfers',()=>{
  const p=create();p.spiritArrayLevel=19;p.realm={...p.realm,realmId:'foundation',periodIndex:0,layer:1};p.lifespan.base=220;
  p.spiritQi=g.qiV2Array(19).capacity;
  expect(g.applyCultivationTime(p,5000).summary.qiIncome).toEqual({base:0,reserve:0,lost:9,produced:9});
  expect(g.withdrawQiEconomy(p,'pool','qi',1)).toMatchObject({ok:false,reason:'pool_locked'});
  p.spiritArrayLevel=20;p.spiritQi=g.qiV2Array(20).capacity;
  expect(g.qiV2PoolCapacity(p)).toBe(69120);
  const eight=g.applyCultivationTime(p,8*3600000).nextState;
  expect(eight.qiV2?.pool).toBe('69120');expect(eight.qiV2?.lost).toBe('0');
  expect(g.applyCultivationTime(eight,5000).summary.qiIncome).toEqual({base:0,reserve:0,lost:12,produced:12});
  let split=p;for(let i=0;i<8;i++)split=g.applyCultivationTime(split,3600000).nextState;
  expect(split.qiV2?.pool).toBe(eight.qiV2?.pool);expect(split.qiV2?.lost).toBe(eight.qiV2?.lost);
  const full=JSON.stringify(eight);expect(g.withdrawQiEconomy(eight,'pool','qi',1).ok).toBe(false);expect(JSON.stringify(eight)).toBe(full);
  eight.spiritQi=4;
  const result=g.withdrawQiEconomy(eight,'pool','qi',450);
  expect(result).toMatchObject({ok:true,detail:{transferred:450}});
  expect(result.nextState.spiritQi).toBe(454);expect(result.nextState.qiV2?.pool).toBe('68670');
  for(const amount of [0,-1,0.5,451,Number.MAX_SAFE_INTEGER,NaN]) expect(g.withdrawQiEconomy(eight,'pool','qi',amount)).toMatchObject({ok:false,nextState:eight});
  eight.qiV2!.rootTested=true;eight.spiritQi=0;
  const root=g.upgradeSpiritRoot(eight,'metal');expect(root.ok).toBe(false);expect(root.nextState).toBe(eight);
 });
 it('19 to 20 releases frozen balance once; too much qi stays recoverable, not credited on every upgrade',()=>{
  const p=create();p.spiritArrayLevel=19;p.realm={...p.realm,realmId:'foundation',periodIndex:0,layer:1};p.lifespan.base=220;
  p.qiV2!.frozen='100000';setCave(p,20);fundArray(p);
  const first=g.upgradeSpiritArray(p).nextState;
  expect(first.qiV2).toMatchObject({frozen:'0',pool:'69120',poolEscrow:'30880',migration:{transferredHistorical:'100000'}});
  fundArray(first);const second=g.upgradeSpiritArray(first).nextState;
  expect(second.qiV2?.pool).toBe('69120');expect(second.qiV2?.poolEscrow).toBe('30880');
  expect(g.validPlayerSaveState(second)).toBe(true);
 });
});
