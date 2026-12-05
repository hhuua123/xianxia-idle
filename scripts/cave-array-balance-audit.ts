/** Live-engine audit and reproducible CSV export for the approved joint rules. */
import {writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import * as g from '../packages/shared/index';
import vectors from '../packages/shared/tests/fixtures/cave-array-approved.json';
const at=1800000000000;
const create=()=>g.enableManualTribulation(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),at),at),at,true));
const keys=['food','wood','iron','herb','rawOre','spiritStone'] as const;
const rows=vectors.buildings.map(row=>{
 const p=create();for(const id of g.CAVE_V2_IDS)p.caveFacilityLevels[id]=row.level;
 return {level:row.level,...Object.fromEntries(g.CAVE_WAREHOUSES.map(key=>[key,g.resourceUnits(g.caveV2Capacity(p,key))])),
  resourceUpgrade:g.getCaveV2Upgrade(p,'forest').upgrade?.cost.wood ?? null,
  farmUpgrade:g.getCaveV2Upgrade(p,'farm').upgrade?.cost.wood ?? null,
  staff:Object.fromEntries(g.CAVE_V2_IDS.map(id=>[id,g.caveV2StaffCap(p,id)]))};
});
const arrays=g.QI_V2_ARRAY.map(row=>({level:row.level,capacity:row.capacity,perRound:row.perRound,
 poolCapacity:row.level<g.CAVE_ARRAY_BALANCE.array.poolUnlock?0:row.perRound*g.CAVE_ARRAY_BALANCE.array.poolRounds,
 caveBudgetLevel:1+Math.floor((row.level-1)*199/219),costToEnter:row.level===1?null:g.jointArrayUpgradeCost(row.level-1)}));
assert.deepEqual(arrays.map(x=>x.costToEnter),vectors.array.map(x=>x.costToEnter));
// End-to-end construction route: real initial ten workers, real recruitment/assignment, ticks and upgrades.
// No test stones, level assignment, debug speed or external income. This is a construction proof, not a character/array realm timing claim.
let p=create(),seconds=0,recruits=0;
let woodSpent=0,foodRecruitment=0,foodWages=0;
const produced=Object.fromEntries(keys.map(k=>[k,0])) as typeof p.resources;
const lost={...produced};
const checkpoints:object[]=[];
function dispatch(){
 const desired={farm:0,forest:0,mine:0,garden:0,vein:0};let left=g.getCaveServantTotal(p);
 desired.farm=Math.min(g.caveV2StaffCap(p,'farm'),Math.ceil(left/2));left-=desired.farm;
 while(left>0){let added=false;for(const id of ['forest','mine','garden','vein','forest','farm'] as const){
  if(left && desired[id]<g.caveV2StaffCap(p,id)){desired[id]++;left--;added=true;}
 }if(!added)break;}
 // Release positions first; then use the same actual assignment API as UI/replay.
 for(const id of g.CAVE_V2_IDS){const n=Math.min(p.caveServants[id],desired[id]);if(n!==p.caveServants[id]){const r=g.assignServants(p,id,n);assert(r.ok);p=r.nextState;}}
 for(const id of g.CAVE_V2_IDS){if(p.caveServants[id]!==desired[id]){const r=g.assignServants(p,id,desired[id]);assert(r.ok);p=r.nextState;}}
}
function tick(){
 dispatch();const before=p,forecast=g.getCavePayroll(p);
 const r=g.applyCultivationTime(p,10000);p=r.nextState;seconds+=10;
 const paid=r.summary.cavePaidRounds ?? 0;
 foodWages+=g.unitsToMicros(forecast.wages*paid);
 for(const k of keys){const spill=r.summary.materialsLostMicro?.[k] ?? 0;lost[k]+=spill;
  produced[k]+=p.resources[k]-before.resources[k]+spill+(k==='food'?g.unitsToMicros(forecast.wages*paid):0);
 }
 const positions=g.CAVE_V2_IDS.reduce((s,id)=>s+g.caveV2StaffCap(p,id),0);
 while(g.getCaveServantTotal(p)<positions){
  const r=g.recruitCaveServant(p);if(!r.ok)break;
  foodRecruitment+=g.unitsToMicros(r.detail!.cost);recruits++;p=r.nextState;
 }
 assert(g.validPlayerSaveState(p));assert(seconds<86400,'construction route stalled');
}
for(let target=2;target<=21;target++) {
 for(const id of ['forest','farm','mine','garden','vein'] as const){
  let plan=g.getCaveV2Upgrade(p,id);assert(!plan.capacityBlocked);
  while(!plan.affordable){tick();plan=g.getCaveV2Upgrade(p,id);}
  const result=g.upgradeCaveFacility(p,id);assert(result.ok);
  woodSpent+=g.unitsToMicros(plan.upgrade!.cost.wood);p=result.nextState;
 }
 if([11,20,21].includes(target))checkpoints.push({allBuildingsAt:target,seconds,workers:g.getCaveServantTotal(p),woodSpent:g.resourceUnits(woodSpent),foodRecruitment:g.resourceUnits(foodRecruitment)});
}
for(const k of keys)assert.equal(produced[k],p.resources[k]+lost[k]+(k==='wood'?woodSpent:k==='food'?foodRecruitment+foodWages:0),`${k} conservation`);
let affordabilityChecks=0,doublingChecks=0;
for(const row of rows){
 const reference=vectors.buildings[row.level-1];
 for(const key of g.CAVE_WAREHOUSES)assert.equal(row[key as keyof typeof row],reference[key]);
 if(row.level<200)for(const id of g.CAVE_V2_IDS){
  assert.equal(id==='farm'?row.farmUpgrade:row.resourceUpgrade,id==='farm'?reference.farmCost:reference.cost);
  assert((id==='farm'?row.farmUpgrade!:row.resourceUpgrade!)<=reference.wood);affordabilityChecks++;
 }
 if(row.level>1&&(row.level-1)%20===0)for(const key of ['wood','iron','herb','rawOre'] as const){
  assert.equal(reference[key],vectors.buildings[row.level-2][key]*2);doublingChecks++;
 }
}
const report={balanceVersion:g.CAVE_ARRAY_RULES_VERSION,qiSyncProtocol:g.QI_SYNC_PROTOCOL,
 checks:{buildingLevels:rows.length,buildingTransitions:affordabilityChecks,exactDoubleTransitions:doublingChecks,arrayPrices:arrays.length-1},
 route:{description:'1x speed, zero starting resources, initial 10 workers; decisions every 10 seconds; no array or character progression claim',
 checkpoints,seconds,recruits,balances:p.resources,produced,lost,woodSpent,foodRecruitment,foodWages,conserved:true},rows,arrays};
const directory=process.argv[2];
if(directory){
 mkdirSync(directory,{recursive:true});writeFileSync(join(directory,'cave-array-audit.json'),JSON.stringify(report,null,2)+'\n');
 const csv=(head:string[],data:(number|null)[][])=>[head.join(','),...data.map(row=>row.map(x=>x??'').join(','))].join('\n')+'\n';
 writeFileSync(join(directory,'cave-array-buildings.csv'),csv(['level','foodCapacity','woodCapacity','ironCapacity','herbCapacity','oreCapacity','resourceUpgradeWood','farmUpgradeWood','farmStaff','forestStaff','mineStaff','gardenStaff','veinStaff'],rows.map(x=>[x.level,...(['food','wood','iron','herb','rawOre'] as const).map(k=>x[k as keyof typeof x] as number),x.resourceUpgrade,x.farmUpgrade,...(['farm','forest','mine','garden','vein'] as const).map(k=>x.staff[k])])));
 writeFileSync(join(directory,'cave-array-levels.csv'),csv(['arrayLevel','caveBudgetLevel','mainCapacity','qiPer5Seconds','reserveCapacity','enterWood','enterIron','enterHerb','enterStones'],arrays.map(x=>[x.level,x.caveBudgetLevel,x.capacity,x.perRound,x.poolCapacity,x.costToEnter?.wood??null,x.costToEnter?.iron??null,x.costToEnter?.herb??null,x.costToEnter?.spiritStone??null])));
}
console.log(JSON.stringify({...report,rows:undefined,arrays:undefined},null,2));
