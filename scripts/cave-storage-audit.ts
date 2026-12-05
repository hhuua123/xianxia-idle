/** Historical warehouse-v1 audit only; current joint rules: cave-array-balance-audit.ts. */
import * as g from '../packages/shared/index';
const at=1800000000000;
const p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),at),at),at,true);
delete p.qiV2!.balanceVersion;delete p.qiV2!.poolEscrow;delete p.qiV2!.balanceMigration;
const legacy=(base:number,level:number)=>{
 const denominator=10n**BigInt(level-1);
 return ((BigInt(base)*14n**BigInt(level-1)+denominator-1n)/denominator).toString();
};
const ids=['forest','mine','garden','vein'] as const;
const levels=g.CAVE_V2_LEVELS.map((row,i)=>({level:i+1,
 capacity:Object.fromEntries(ids.map(id=>[id,row[id].capacity])),
 upgradeWood:i===199?null:row.forest.upgrade}));
const milestones=levels.filter(row=>row.level>1&&(row.level-1)%20===0).map(row=>({
 ...row,previousCapacity:levels[row.level-2].capacity,
 old40Percent:Object.fromEntries(ids.map(id=>[id,legacy(g.QI_V2.cave.facilities[id].capacity,row.level)])),
 oldPlayable:row.level<=g.QI_V2.cave.futureLevelCap,
}));
for(const id of ids) p.caveFacilityLevels[id]=200;
p.worldLayer='dajin';
const array=g.QI_V2_ARRAY.filter(row=>row.upgradeCost).map(row=>({from:row.level,to:row.level+1,
 gaps:g.materialCostPlan(p,row.upgradeCost!).filter(entry=>entry.capacityShortage>0)
  .map(entry=>({material:entry.material,required:g.resourceUnits(entry.required),capacity:g.resourceUnits(entry.capacity!),minimumLevel:entry.minimumLevel}))}));
const food=[];
for(let level=1;level<55;level++) {
 p.caveFacilityLevels.farm=level;
 const plan=g.getCaveV2Upgrade(p,'farm');
 if(plan.capacityBlocked) food.push({from:level,to:level+1,wood:plan.upgrade!.cost.wood,maximumWood:g.resourceUnits(g.caveV2Capacity(p,'wood'))});
}
console.log(JSON.stringify({version:g.CAVE_STORAGE.version,levels,milestones,
 firstBlockedArrayAtMaximumStorage:array.find(row=>row.gaps.length),
 firstBlockedFoodAtMaximumStorage:food[0]??null,
 note:'Old 40% values above level 55 are theoretical extrapolation, never previously playable. Food and array costs are unchanged.'},null,2));
