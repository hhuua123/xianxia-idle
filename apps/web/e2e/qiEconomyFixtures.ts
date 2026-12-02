import * as sharedModule from '@xianxia/shared';
const g = ('default' in sharedModule ? sharedModule.default : sharedModule) as typeof sharedModule;

export const qiFixtureClock = Date.parse('2026-12-01T05:00:00Z');

function old(index?: number) {
  let p = g.createInitialPlayerState();
  p = g.testSpiritRoots(p, 5, 2).nextState;
  if (index !== undefined) {
    const {realmId,periodIndex,layer} = g.CULTIVATION_CURVE_V12[index];
    p.realm = {realmId,periodIndex,layer,cultivationMicro:0};
    p.lifespan.base = g.getRealmConfig(realmId).baseLifespan;
  }
  const start = Date.parse('2020-01-01T00:00:00Z');
  return g.migrateCultivationRulesV2(g.migrateCultivationV3(p, start), start+86400000);
}

export function qiBrowserFixtures() {
  const effectiveAt = Date.parse('2020-01-03T00:00:00Z');
  const historic = old();
  historic.spiritQi = 199990;
  historic.spiritRoots.stages.metal = 20;
  historic.resources.wood = g.unitsToMicros(1200)+1;
  const archive = g.migrateQiEconomyV1(historic,effectiveAt);
  archive.spiritQi = 900;
  archive.resources.wood -= 1;
  const reserve = g.migrateQiEconomyV1(old(60), effectiveAt);
  reserve.spiritArrayLevel=35;
  reserve.spiritQi=10000;
  reserve.qiEconomy!.reserve=200000;
  for (const element of g.SPIRIT_ELEMENTS) reserve.spiritRoots.stages[element.id]=10;
  reserve.spiritRoots.stages.water=20;

  const warehouse = g.migrateQiEconomyV1(old(60),effectiveAt);
  warehouse.spiritArrayLevel=30;
  warehouse.caveFacilityLevels={farm:1,forest:3,mine:3,garden:3,vein:1};
  warehouse.caveServants={farm:4,forest:2,mine:1,garden:2,vein:1};
  for (const id of g.WAREHOUSE_MATERIALS) warehouse.resources[id] = g.unitsToMicros(4200);

  const skill = g.joinSect(g.migrateQiEconomyV1(old(30),effectiveAt),'qingyun').nextState;
  g.grantGongfa(skill,'gf_qingyun_attack_green');
  skill.spiritQi=1000;

  const offline = g.migrateQiEconomyV1(old(120),effectiveAt);
  offline.spiritArrayLevel=60;
  return {
    archive:{player:archive,awayMs:0},
    reserve:{player:reserve,awayMs:0},
    warehouse:{player:warehouse,awayMs:0},
    skill:{player:skill,awayMs:0},
    offline:{player:offline,awayMs:48*3600000},
  };
}
