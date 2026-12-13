import assert from 'node:assert/strict';
import * as g from '../../packages/shared';
import manifest from './enemy_overrides_v1.json';

const seeds = Array.from({length:200}, (_, i) => ({keyLow:i+1,keyHigh:0x00a771b}));
const seed = seeds[0];
function value<T>(result: g.GameActionResult<T>) {
  if (!result.ok) throw new Error(result.reason);
  return result;
}
function player(realmId: g.RealmId, periodIndex=0, layer=1) {
  const p = g.createInitialPlayerState();
  p.realm = {realmId,periodIndex,layer,cultivationMicro:0};
  p.lifespan.base = g.getRealmConfig(realmId).baseLifespan;
  return p;
}
function armed(p: g.PlayerState) {
  p = value(g.joinSect(p,'qingyun')).nextState;
  // One patrol normally earns the 12-contribution cost of the outer-disciple manual.
  p = value(g.startSectDuty(p,'patrol')).nextState;
  p = g.settleSectDutyTick(p,600);
  const book = value(g.buySectShopItem(p,'qingyun','book_heavy_cut'));
  p = value(g.learnSkillFromManual(book.nextState,book.detail.instanceId)).nextState;
  return value(g.setActiveSkillOrder(p,['heavy_cut'])).nextState;
}
function equipped(p: g.PlayerState, shop: string, tier: string, enhance: number) {
  // Fixture grants existing currencies only. All purchases, equips and enhancement costs use real actions.
  p.resources.spiritStone = g.unitsToMicros(1_000_000);
  p.resources.iron = g.unitsToMicros(1_000_000);
  for (const slot of g.EQUIPMENT_SLOT_IDS) {
    const itemId = `commerce_${tier}_${slot}`;
    assert(g.getCommerceOffer(p,shop,itemId)?.affordable, itemId);
    const purchase = value(g.buyCommerceItem(p,shop,itemId));
    const item = purchase.nextState.inventory.find((i) => i.itemId === itemId)!;
    p = value(g.equipGear(purchase.nextState,item.instanceId)).nextState;
    for (let i=0;i<enhance;i++) p = value(g.enhanceEquipment(p,slot)).nextState;
  }
  return p;
}
function enemy(id: string, name: string, stats: g.CombatStats, skills: string[]): g.CombatUnit {
  return {id,name,stats:{...stats}, health:stats.health, spirit:stats.spirit, shield:0,buffs:[],skillCursor:0,
    skills:skills.map((skillId)=>({skillId, level:1}))};
}
const map = new Map<string,g.CombatUnit>();
for (const row of manifest.rows) {
  const c = row.context;
  const id = row.existingEntityId;
  if (row.category === 'dummy') {
    const dummy = g.SKILL_CONFIG.dummies.find((d)=>d.id===id)!;
    assert.deepEqual(dummy.stats,row.newStats,row.id);
    const unit = g.createDummyCombatUnit(dummy);
    unit.id = 'enemy';
    map.set(row.id,unit);
    continue;
  }
  const realm = c.mapId && g.SECRET_REALMS.find((r)=>r.id===c.mapId);
  const cfg = realm ? row.id.includes('/enforcer/') ? realm.enforcer : row.id.includes('/boss/') ? realm.boss
      : realm.enemies.find((e)=>e.id===id)
    : row.category === 'commerce' ? g.COMMERCE_CONFIG.floors.find((f)=>f.id===c.floorId)?.guard
    : row.category === 'forbidden' || row.category === 'tower' ? g.TRIAL_CONFIG[row.category].floors.find((f)=>f.floor===c.floor)?.enemy
    : { ...g.TRIAL_CONFIG.arena.projections.find((p)=>p.sectId===c.sectId)!.enemy,
        // This historical audit uses its frozen V1 stat baseline. See sword-arena-balance.ts for live stages.
        stats: row.newStats };
  assert(cfg && cfg.name===row.entityName,row.id);
  assert.deepEqual(cfg.stats,row.newStats,row.id);
  assert.deepEqual(cfg.activeSkillIds,row.activeSkillIdsPreserved,row.id);
  map.set(row.id,enemy('enemy',cfg.name,cfg.stats,cfg.activeSkillIds));
}
assert.equal(map.size,83);
function sample(p:g.PlayerState, id:string, seeds:g.BattleSeed[]) {
  const unit = g.createPlayerCombatUnit(p);
  const foe = map.get(id)!;
  const input = JSON.stringify([unit,foe]);
  const outcomes = seeds.map((seed) => {
    const report = g.runBattle(unit,foe,seed,[],{recordCastDetails:true});
    if (seed === seeds[0]) assert.deepEqual(report,g.runBattle(unit,foe,seed,[],{recordCastDetails:true}));
    const casts = report.logs.filter((l)=>l.kind==='cast');
    return {seed,winner:report.winner,rounds:report.totalRounds,first:casts[0]?.actor,
      backoffs:casts.filter((l)=>l.actor==='player' && l.cast?.fallback).length,
      hp:report.logs.at(-1)!.player.health,sp:report.logs.at(-1)!.player.spirit};
  });
  assert.equal(JSON.stringify([unit,foe]),input);
  const rounds = outcomes.map((x)=>x.rounds).sort((a,b)=>a-b);
  const percentile = (p:number)=>rounds[Math.ceil(p*rounds.length)-1];
  return {id,node:p.realm,gear:Object.values(p.equipmentSlots).flatMap((g)=>g ? [{itemId:g.itemId,enhance:g.enhanceLevel}] : []),
    sources:{main:p.skills.originSkillId, learned:p.skills.learned,roots:p.spiritRoots.stages,
      passive:p.skills.passiveSkillIds,artifacts:p.artifacts,daoCodex:p.daoCodex,companions:p.companions.activeIds},
    player:unit,enemy:foe,
    summary:{wins:outcomes.filter((x)=>x.winner==='player').length,
      losses:outcomes.filter((x)=>x.winner==='enemy').length,
      unresolved:outcomes.filter((x)=>!x.winner).length,
      limit:outcomes.filter((x)=>x.rounds===30).length,
      p50:percentile(.50),p90:percentile(.90),
      fallback:outcomes.reduce((n,x)=>n+x.backoffs,0),
      playerFirst:outcomes.filter((x)=>x.first==='player').length},outcomes};
}

const fixed = manifest.rows.map((r) => {
  const anchor = r.newAnchor;
  return sample(player(anchor.realmId as g.RealmId,anchor.periodIndex,anchor.layer),r.id,[seed]);
});
const panels = [
  sample(player('mortal'),'training/dummy/body',seeds),
  sample(player('body'),'training/dummy/body',seeds),
  sample(player('qi'),'map/qingshilin/enemy/beast',seeds),
  sample(player('qi'),'map/qingshilin/enemy/outlaw',seeds),
];
const guards = [
  {realm:'qi', period:2, layer:10, guard:'wood', shop:'gate'},
  {realm:'foundation', period:2, layer:10, guard:'iron', shop:'foundation'},
  {realm:'jindan', period:4, layer:10, guard:'copper', shop:'jindan'},
  {realm:'yuanying', period:4, layer:10, guard:'silver', shop:'yuanying'},
] as const;
let passage = g.createInitialPlayerState().commerce;
const actual = [];
for (const [i, c] of guards.entries()) {
  const id = `commerce/guard/${c.guard}`;
  const p = player(c.realm,c.period,c.layer);
  p.commerce = structuredClone(passage);
  const bare = sample(p,id,seeds);
  panels.push(bare);
  const sword = armed(p);
  if (i) {
    const previous = guards[i-1];
    panels.push(sample(equipped(sword,previous.shop,previous.realm,5),id,seeds));
  }
  for (const level of [0,5,10]) panels.push(sample(equipped(sword,c.shop,c.realm,level),id,seeds));
  const ready = equipped(sword,c.shop,c.realm,5);
  const direct = value(g.challengeCommerceGolem(ready,c.guard,seed));
  if (!direct.detail.won) throw new Error(`Fixed guard seed failed: ${c.guard}`);
  assert.equal(direct.nextState.commerce.unlockedFloor,i+1);
  assert(!g.challengeCommerceGolem(direct.nextState,c.guard,seed).ok, 'guard replay');
  passage = direct.nextState.commerce;
  actual.push({id,seed,won:direct.detail.won,rounds:direct.detail.report.totalRounds,unlockedFloor:i+1});
}

const sameGear = equipped(armed(player('qi',2,10)),'gate','qi',5);
const afterRealm = g.clonePlayerState(sameGear);
afterRealm.realm = {realmId:'foundation',periodIndex:0,layer:1,cultivationMicro:0};
afterRealm.lifespan.base=g.getRealmConfig('foundation').baseLifespan;
const crossBoundary = [sameGear,afterRealm].map((state)=>sample(state,'commerce/guard/wood',seeds));

let firstMap = value(g.travelToNode(player('qi',2,10),'qingshilin')).nextState;
firstMap.mapProgress.realms.qingshilin.exploration=49;
const boss = value(g.exploreSecretRealm(firstMap,'qingshilin',seed));
assert(boss.detail.battles[0]?.kind==='boss' && boss.nextState.mapProgress.realms.qingshilin.bossDefeated);
const chest = value(g.claimMilestoneChest(boss.nextState,'qingshilin',50));
assert(!g.claimMilestoneChest(chest.nextState,'qingshilin',50).ok);
actual.push({id:'map/qingshilin/boss/boss',seed,won:true,rounds:boss.detail.battles[0].report.totalRounds,
  reward:boss.detail.reward, repeatedChestRejected:true});

const tower = value(g.challengeWendingTower(player('qi'),1,seed));
assert(tower.detail.won && !g.challengeWendingTower(tower.nextState,1,seed).ok);
actual.push({id:'trial/tower/floor/1',seed,won:true,rounds:tower.detail.report!.totalRounds,reward:tower.detail.reward});
const forbiddenPlayer = armed(player('jindan',4,10));
forbiddenPlayer.sect.rank = g.TRIAL_CONFIG.forbidden.minRank;
const forbidden = value(g.challengeSectForbidden(forbiddenPlayer,1,seed));
assert(forbidden.detail.won && !g.challengeSectForbidden(forbidden.nextState,1,seed).ok);
actual.push({id:'trial/forbidden/floor/1',seed,won:true,rounds:forbidden.detail.report!.totalRounds,reward:forbidden.detail.reward});

const arena = value(g.challengeSwordArena(armed(player('foundation',2,10)),'qingyun',seed,'qi'));
assert(arena.detail.won && !g.challengeSwordArena(arena.nextState,'qingyun',seed,'qi').ok);
actual.push({id:'trial/arena/qingyun',seed,won:true,rounds:arena.detail.report!.totalRounds,reward:arena.detail.reward});
console.log(JSON.stringify({fixed,panels,crossBoundary,actual},null,2));
