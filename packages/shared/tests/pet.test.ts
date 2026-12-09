import { describe, expect, it } from 'vitest';
import * as g from '../index';
import type { PetCommand, PetRealm, PlayerState } from '../index';

const seed = {keyLow: 339, keyHigh: 9};
const fund = (p: PlayerState, rows: Record<string, number>) => {
  for (const [id, quantity] of Object.entries(rows)) {
    const give = g.addItem(p, id, quantity);
    if (!give.ok) throw new Error(give.reason);
    p = give.nextState;
  }
  return p;
};
function player(realm: PetRealm = 'qi', period = 0) {
  const state = g.applyDailyStaminaReset(g.migrateQiEconomyV1(
    g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), 0), 1), 2), 20000);
  state.pets!.rulesVersion=undefined;
  state.realm = {...state.realm, realmId: realm, periodIndex: period, layer: 1};
  state.lifespan.base = g.getRealmConfig(realm).baseLifespan;
  state.spiritArrayLevel = 60;
  state.spiritQi = 100000;
  state.resources.spiritStone = g.unitsToMicros(50000);
  return g.joinSect(state, 'qingyun').nextState;
}
function act(p: PlayerState, command: PetCommand, overrideSeed = seed) {
  return g.executePetAction(p, g.createPetAction(p, command), {}, overrideSeed);
}
function commit(p: PlayerState, command: PetCommand) {
  const result = act(p, command);
  if (!result.ok) throw new Error(result.reason);
  return result.nextState;
}
function starter(p: PlayerState = player()) {
  return commit(p, {type:'starter', speciesId:'wolf'});
}

describe('灵兽 V2.1 事务', () => {
  it('初领身份、图鉴、入门奖励各只发一轮，旧动作重放被拒绝', () => {
    const start = player();
    const action = g.createPetAction(start, {type:'starter',speciesId:'wolf'});
    const result = g.executePetAction(start, action);
    expect(result.ok).toBe(true);
    expect(result.nextState.pets).toMatchObject({actionSerial:1, claims:['starter','join'], codex:['wolf:1']});
    expect(g.countUnlockedItem(result.nextState,'pet_coupon')).toBe(6);
    expect(g.executePetAction(result.nextState, action).reason).toBe('stale_pet_action');
    expect(act(result.nextState,{type:'claimMilestone',milestone:'join'}).nextState).toBe(result.nextState);
  });
  it('资质、形态和人物境界独立，六系允许同种多个稳定 ID；满容量挂起初宠', () => {
    let p = fund(player('qi'), {pet_fragment:30});
    for (let i = 0; i < 3; i++) p = commit(p,{type:'exchangePet',speciesId:'snake'});
    expect(p.pets!.owned.map(x => x.petId)).toEqual([1,2,3]);
    p = commit(p, {type:'starter',speciesId:'ape'});
    expect(p.pets!.pendingStarter).toBe('ape');
    expect(act(p,{type:'claimPending'}).reason).toBe('pet_bag_full');
    p = commit(p,{type:'dispose',petId:1,mode:'release'});
    p = commit(p,{type:'claimPending'});
    expect(p.pets!.owned.at(-1)).toMatchObject({petId:4,speciesId:'ape',bloodStage:1});
  });
  it('主人阶段拦截保留已付费进度，解禁免费晋升，计价只看灵兽', () => {
    let p = fund(starter(),{pet_feed_qi:12});
    const trained = act(p,{type:'train',petId:1,quantity:12});
    expect(trained.detail).toMatchObject({count:4,stopReason:'pet_owner_phase_blocked',cost:{qi:2160}});
    p = trained.nextState;
    expect(p.pets!.owned[0]).toMatchObject({periodIndex:0,progress:4});
    expect(act(p,{type:'train',petId:1,quantity:1}).nextState).toBe(p);
    const free = g.normalizePets({...p,realm:{...p.realm,periodIndex:1}});
    expect(free.pets!.owned[0]).toMatchObject({periodIndex:1,progress:0});
    expect(free.spiritQi).toBe(p.spiritQi);
    expect(g.countUnlockedItem(free,'pet_feed_qi')).toBe(8);
  });
  it('容量、余额分离；不会从灵池或历史余额支付', () => {
    const p = fund(starter(player('foundation')), {pet_feed_qi:1});
    p.pets!.owned[0].bloodStage = 2;
    p.spiritArrayLevel = 1;
    p.spiritQi = 0;
    const offer = g.queryPetOffer(p, {type:'train',petId:1,quantity:1});
    expect(offer.plan.missing).toEqual(expect.arrayContaining(['pet_qi_capacity','pet_qi_insufficient']));
    expect(offer.plan.qi.cost).toBe(3111);
    expect(act(p,{type:'train',petId:1,quantity:1}).nextState).toBe(p);
  });
  it('祭材与碎片互斥，锁定/同实例/在战无效，三次进阶阶数及标识正确', () => {
    let p = fund(starter(player('yuanying',4)),{
      pet_feed_qi:12,pet_feed_foundation:18,pet_feed_jindan:24,pet_feed_yuanying:10,
      pet_break_qi:2,pet_break_foundation:3,pet_break_jindan:4,pet_essence:60,pet_fragment:34,
    });
    p = commit(p, {type:'exchangePet',speciesId:'wolf'});
    p = commit(p, {type:'active',petId:1});
    p = commit(p, {type:'lock',petId:2,locked:true});
    const self = {type:'breakthrough',petId:1,sacrifice:{type:'pet',petId:1}} as const;
    expect(g.queryPetOffer(p,self).plan.missing).toContain('pet_invalid_sacrifice');
    for (const [i, n] of [12,18,24].entries()) {
      p.spiritQi = 400000;
      p = commit(p,{type:'train',petId:1,quantity:n});
      p = commit(p,{type:'absorb',petId:1,quantity:64});
      expect(act(p,{type:'absorb',petId:1,quantity:1}).nextState).toBe(p);
      const sacrifice = {type:'breakthrough',petId:1,sacrifice:{type:'pet',petId:2}} as const;
      if (i === 0) {
        expect(act(p,sacrifice).reason).toBe('pet_invalid_sacrifice');
        p = commit(p,{type:'lock',petId:2,locked:false});
        const action = g.createPetAction(p,sacrifice);
        expect(g.executePetAction(p,action,{battlePetIds:new Set([2])}).nextState).toBe(p);
        const result = act(p,sacrifice);
        expect(result.ok).toBe(true);
        expect(g.countUnlockedItem(result.nextState,'pet_fragment')).toBe(24);
        p = result.nextState;
      } else p = commit(p,{type:'breakthrough',petId:1,sacrifice:{type:'fragments'}});
      expect(p.pets!.owned[0]).toMatchObject({petId:1,bloodStage:i+2,periodIndex:0,blood:0,paidEssence:0});
      expect(p.pets!.activePetId).toBe(1);
    }
    p = commit(p,{type:'train',petId:1,quantity:10});
    expect(act(p,{type:'train',petId:1,quantity:1}).reason).toBe('pet_terminal');
    expect(p.pets!.codex).toEqual(['wolf:1','wolf:2','wolf:3','wolf:4']);
  });
  it('定向淬炼、永久王皇资格、激活与第二宠兑换分离', () => {
    let p = fund(starter(player('jindan',4)),{pet_marrow:14,pet_fragment:12});
    p.pets!.owned[0].bloodStage = 3;
    for (const aptitude of g.PET_APTITUDES) p = commit(p,{type:'refine',petId:1,aptitude});
    expect(p.pets!.rewardEligible).toEqual({king:true,emperor:false});
    p = commit(p,{type:'claimPotential',potential:'king'});
    p = commit(p,{type:'activatePotential',petId:1,potential:'king'});
    for (const aptitude of g.PET_APTITUDES.slice(0,4)) p = commit(p,{type:'refine',petId:1,aptitude});
    expect(p.pets!.rewardEligible.emperor).toBe(true);
    p = commit(p,{type:'exchangeOrb'});
    expect(act(p,{type:'exchangeOrb'}).reason).toBe('pet_shop_limit');
    p = commit(p,{type:'activatePotential',petId:1,potential:'emperor'});
    p = commit(p,{type:'dispose',petId:1,mode:'release'});
    p = commit(p,{type:'claimPotential',potential:'emperor'});
    expect(g.countUnlockedItem(p,'pet_orb')).toBe(1);
    p = g.applyDailyStaminaReset(p,20001);
    p = commit(p,{type:'exchangeOrb'});
    expect(g.countUnlockedItem(p,'pet_orb')).toBe(2);
  });
  it('权威世界日固定奖励档位，未领取狩猎结余跨日保留', () => {
    let p = starter();
    p = commit(p,{type:'claimSect'});
    p.realm.realmId = 'foundation';
    expect(g.recordPetHuntWin(p,'zixiaodi','beast')).toBe(p);
    p = g.recordPetHuntWin(p,'qingshilin','beast');
    p = g.recordPetHuntWin(p,'qingshilin','outlaw');
    expect(g.recordPetHuntWin(p,'qingshilin','outlaw')).toBe(p);
    p = g.applyDailyStaminaReset(p,20001);
    p = commit(p,{type:'claimHunts'});
    expect(g.countUnlockedItem(p,'pet_fragment')).toBe(2);
    expect(act(p,{type:'claimHunts'}).reason).toBe('pet_hunt_reward_unavailable');
    for (const milestone of ['foundation','jindan','yuanying'] as const) {
      p.realm.realmId = milestone;
      p = commit(p,{type:'claimMilestone',milestone});
      expect(act(p,{type:'claimMilestone',milestone}).reason).toBe('pet_already_claimed');
    }
    expect(g.countUnlockedItem(p,'pet_break_jindan')).toBe(4);
  });
  it('升级境界后旧报价拒绝扣款；非法数量拒绝且不推进序号', () => {
    const p = starter();
    const action = g.createPetAction(p,{type:'buyMaterial',itemId:'pet_coupon',quantity:1});
    const moved = {...p,realm:{...p.realm,realmId:'foundation' as const}};
    expect(g.executePetAction(moved,action).reason).toBe('stale_pet_quote');
    expect(g.executePetAction(p,{...action,command:{type:'buyMaterial',itemId:'pet_coupon',quantity:-1}}).nextState).toBe(p);
    const fee = g.unitsToMicros(g.petStonePrices('qi').coupon);
    expect(act(p,{type:'buyMaterial',itemId:'pet_coupon',quantity:1}).nextState.resources.spiritStone)
      .toBe(p.resources.spiritStone-fee);
  });
  it('旧四伙伴迁入保留快照，仅一次补偿；V2 拒绝旧动作', () => {
    const {petSystemVersion: _, pets: __, ...legacy} = player('foundation');
    const original = structuredClone(legacy);
    original.companions = {
      owned: ['white_beast','jade_fox','stone_puppet','cloud_crane'].map(id =>
        ({id,level:2,experience:30,friendship:10})),
      activeIds:['white_beast','jade_fox'],
    };
    const migrated = act(original,{type:'migrate'});
    const p = migrated.nextState;
    expect(p.pets!.legacy).toMatchObject({companions:original.companions,contracts:[],compensationEssence:16});
    expect(g.countUnlockedItem(p,'pet_essence')).toBe(16);
    expect(act(p,{type:'migrate'}).nextState).toBe(p);
    expect(g.feedPillToCompanion(p,'white_beast',1).reason).toBe('legacy_pet_retired');
    expect(g.createPlayerCombatUnit(p).companions).toBeUndefined();
    expect(g.buyCommerceItem(p,'curio','contract_cloud_crane').reason).toBe('unknown_goods');
  });
  it('灵解按本阶实耗回收，锁定和已出战不可消耗', () => {
    let p = starter(player('foundation'));
    const pet = p.pets!.owned[0];
    Object.assign(pet,{bloodStage:2,blood:100,paidEssence:12});
    p = commit(p,{type:'lock',petId:1,locked:true});
    const dissolve = {type:'dispose',petId:1,mode:'dissolve'} as const;
    expect(act(p,dissolve).reason).toBe('pet_protected');
    p = commit(p,{type:'lock',petId:1,locked:false});
    p = commit(p,{type:'active',petId:1});
    expect(act(p,dissolve).reason).toBe('pet_protected');
    p = commit(p,{type:'active',petId:null});
    expect(act(p,dissolve).detail?.grant).toEqual({pet_essence:9});
  });
  it.each(g.PET_REALMS)('主动狩猎用实际敌人和真实战斗，%s 无宠可通', realm => {
    const p = player(realm);
    for (let i = 1; i <= 12; i++) {
      const result = act(p,{type:'hunt'},{keyLow:i,keyHigh:21});
      expect(result.detail?.report?.winner).toBe('player');
      const [realmId, enemyId] = g.PET_CONFIG.patrolEnemyByRealm[realm].split('/');
      const source = g.getSecretRealmConfig(realmId)!.enemies.find(e => e.id === enemyId)!;
      const foes = result.detail!.report!.roster!.filter(u => u.side === 'enemy');
      const pool = g.getSecretRealmConfig(realmId)!.enemies.filter(e => g.getMonster(e.monsterId!)!.category !== 'cultivator');
      expect(foes.every(u => pool.some(e => u.monsterId === e.monsterId && u.name === e.name))).toBe(true);
      expect(new Set(foes.map(u => u.monsterId)).size).toBe(foes.length);
      expect(foes.every(u => u.maxHealth <= source.stats.health)).toBe(true);
      expect(result.nextState.stamina.current).toBe(p.stamina.current-1);
      expect(result.nextState.pets!.day.hunts).toBe(1);
    }
  });
});

it('坏档归档和同时携带两套伙伴严格拒绝；物种解锁与真实入宗条件同源', () => {
  const initial = g.createInitialPlayerState();
  initial.realm.realmId = 'qi';
  expect(g.getPetYard(initial).species[0]).toMatchObject({realmEligible:true,unlocked:false});
  expect(g.queryPetOffer(initial,{type:'exchangePet',speciesId:'wolf'}).plan.missing)
    .toContain('pet_join_sect_required');
  const joined = g.joinSect(initial,'qingyun').nextState;
  expect(g.getPetYard(joined).species[0].unlocked).toBe(true);
  const invalidArchive = structuredClone(initial);
  Object.assign(invalidArchive.pets!,{legacy:{}});
  expect(g.validPetSave(invalidArchive)).toBe(false);
  expect(() => g.prepareCloudPlayerSave(invalidArchive)).toThrow();
  const invalidLive = structuredClone(initial);
  invalidLive.companions = {activeIds:['white_beast'],owned:[{id:'white_beast',level:1,experience:0,friendship:0}]};
  expect(g.validPetSave(invalidLive)).toBe(false);
  expect(g.createPlayerCombatUnit(invalidLive).companions).toBeUndefined();
});

it('旧档业务查询区分可操作与只读归档', () => {
  const {pets:_,petSystemVersion:__,...legacy} = player('foundation');
  const old = structuredClone(legacy);
  old.companions = {activeIds:['white_beast'],owned:[{id:'white_beast',level:1,experience:10,friendship:5}]};
  const live = g.getPetYard(old).legacyAccess;
  expect(live).toMatchObject({mode:'active',activeSlots:2,data:{companions:old.companions,contracts:[]}});
  const current = commit(old,{type:'migrate'});
  const archived = g.getPetYard(current).legacyAccess;
  expect(archived).toMatchObject({mode:'archive',activeSlots:0,data:live?.data});
  archived!.data.companions.owned.length = 0;
  expect(current.pets?.legacy?.companions.owned).toHaveLength(1);
});

it('旧档满纳戒时补偿不能发放，迁入整笔拒绝并继续保有旧伙伴', () => {
  const {pets:_,petSystemVersion:__,...legacy} = player('foundation');
  legacy.companions = {activeIds:['white_beast'],owned:[{id:'white_beast',level:1,experience:10,friendship:5}]};
  const full = fund(legacy,{plain_armor:g.ITEM_CONFIG.limits.maxEntries-legacy.inventory.length});
  const result = act(full,{type:'migrate'});
  expect(result.reason).toBe('inventory_full');
  expect(result.nextState).toBe(full);
  expect(g.getPetYard(full).legacyAccess?.mode).toBe('active');
  expect(g.createPlayerCombatUnit(full).companions).toHaveLength(1);
});

it('炼丹灵兽丹真实消耗20颗，旧丹按原购买力抵扣，突破不再叠扣灵气灵石',()=>{
 let p=fund(starter(player('foundation',2)),{pet_feed_qi:12,pet_essence:30,pet_fragment:10,alchemy_foundation_pet:20});
 p=commit(p,{type:'train',petId:1,quantity:12});p=commit(p,{type:'absorb',petId:1,quantity:64});
 const command={type:'breakthrough' as const,petId:1,sacrifice:{type:'fragments' as const}};
 const offer=g.queryPetOffer(p,command);expect(offer.plan.cost.items.alchemy_foundation_pet).toBe(20);expect(offer.plan.cost.qi).toBe(0);expect(offer.plan.cost.stones).toBe(0);
 const locked=structuredClone(p);locked.inventory.find(i=>i.itemId==='alchemy_foundation_pet')!.locked=true;expect(act(locked,command).nextState).toBe(locked);
 const before=structuredClone(p),r=act(p,command);expect(r.ok).toBe(true);expect(g.countUnlockedItem(r.nextState,'alchemy_foundation_pet')).toBe(0);expect(r.nextState.spiritQi).toBe(p.spiritQi);expect(r.nextState.resources.spiritStone).toBe(p.resources.spiritStone);expect(p).toEqual(before);
 const mixed=fund(p,{pet_break_qi:1});const mixedPlan=g.queryPetOffer(mixed,command);expect(mixedPlan.plan.cost.items).toMatchObject({pet_break_qi:1,alchemy_foundation_pet:10});
});
