import {
  applyCultivationTime, assignServants, createInitialPlayerState, getCaveV2Forecast, getServantRecruitPlan,
  migrateCultivationRulesV2, migrateCultivationV3, migrateQiEconomyV2, PET_CONFIG, PET_QI_V2_PRICES,
  QI_V2_ARRAY, REFINEMENT_CONFIG, refineRawOre, resourceUnits, recruitCaveServant,
  type CaveFacilityId, type PlayerState,
} from '../packages/shared/index';

const start = 1796356800000;
const old = migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(),start),start);
const born=migrateQiEconomyV2(old,start,true);
let people=born;
const assign=(state:PlayerState,id:CaveFacilityId,target:number) => {
  const result=assignServants(state,id,target);
  if (!result.ok) throw new Error(`Cannot assign ${id}=${target}: ${result.reason}`);
  return result.nextState;
};
for(const id of ['forest','mine','garden'] as const) people=assign(people,id,0);
people=assign(people,'farm',10);
people=applyCultivationTime(people,20000).nextState;
const recruit=getServantRecruitPlan(people);
const recruited=recruitCaveServant(people);
if(!recruited.ok) throw new Error(recruited.reason);
const mine=assign(recruited.nextState,'vein',1);
const staffing={assignments:mine.caveServants,owned:11,recruitCost:recruit.cost,firstHireMs:20000,
  oreEta:getCaveV2Forecast(mine,'vein').eta};
const collections=[1,2,3].map(visits=>{
  let player=mine;
  let ores=0, floor=0, marrow=0, lostOre=0, nonce=1;
  for(let i=0;i<visits;i++) {
    const tick=applyCultivationTime(player,86400000/visits);
    const amount=Math.floor(resourceUnits(tick.nextState.resources.rawOre));
    const refine=refineRawOre(tick.nextState,amount,35,77,nonce);
    if(!refine.ok || !refine.detail) throw new Error('Refinement failed in guaranteed route');
    nonce+=amount;
    ores+=amount;
    floor+=refine.detail.spiritStonesFromOre;
    marrow+=refine.detail.spiritStonesFromMarrow;
    lostOre+=resourceUnits(tick.summary.materialsLostMicro?.rawOre??0);
    player=refine.nextState;
  }
  return {visits,ores,lostOre,floor,marrowOptional:marrow,
    baselineComparisons:PET_CONFIG.stonePricing.route.map(row=>({
      realmId:row.realmId,oldD:row.D,
      comparableD:floor+row.wandererGiftFloor+row.sectSalary-row.mandatoryDailyStone,
      condition:'Same salary and wanderer values and same workforce, earned independently of realm. Gift and salary are not part of this simulation.',
    }))};
});
const oneWorkerHours=(target:number)=>target/(360*5);
const late=QI_V2_ARRAY[218].upgradeCost!;
process.stdout.write(JSON.stringify({
  priceVersion:PET_CONFIG.stonePricing.version,qiPriceVersion:'pet-qi-cost-v3',station:'level 1 vein',
  staffing,collections,qiPrices:PET_QI_V2_PRICES,
  theoreticalOneWorkerOreHourly:5*360,baseStonePerOre:REFINEMENT_CONFIG.rawOreToSpiritStone,
  cap220MaterialHoursAtOneFullyPaidWorker:{iron:oneWorkerHours(late.iron),wood:oneWorkerHours(late.wood),herb:oneWorkerHours(late.herb)},
},null,2)+'\n');
