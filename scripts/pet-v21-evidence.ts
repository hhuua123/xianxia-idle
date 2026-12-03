import * as g from '../packages/shared';
import type { CombatUnit, PetCommand, PetInstance, PetRealm, PlayerState } from '../packages/shared';

const price = g.PET_PRICE_VERSION;
const seedList = [3, 19, 43, 77, 99, 150, 201, 358];
const settle = <T extends {ok: boolean; nextState: PlayerState; reason?: string}>(result: T) => {
  if (!result.ok) throw new Error(result.reason);
  return result.nextState;
};
const base = () => g.migrateQiEconomyV1(
  g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(), 0), 1), 2);
function setRealm(p: PlayerState, realm: PetRealm, periodIndex: number) {
  return g.normalizePets({...p,
    realm: {...p.realm, realmId:realm, periodIndex, layer:1},
    lifespan: {...p.lifespan,base:g.getRealmConfig(realm).baseLifespan},
  });
}
function petAction(p: PlayerState, command: PetCommand, seed = 19) {
  return g.executePetAction(p,g.createPetAction(p,command),{}, {keyLow:seed,keyHigh:8001});
}
function routeReport() {
  const schedule = [
    ['qi',0,5],['qi',2,13],['foundation',0,13],['foundation',2,20],
    ['jindan',0,23],['jindan',2,30],['jindan',4,35],['yuanying',1,50],
    ['yuanying',1,50],['yuanying',1,50],
  ] as const;
  let p = setRealm(settle(g.testSpiritRoots(base(),17,39)), 'qi', 0);
  for (const facility of ['farm','forest','mine','garden','vein'] as const)
    p = settle(g.assignServants(p,facility,facility === 'farm' ? 3 : 1));
  p = settle(g.joinSect(p,'qingyun'));
  p = settle(petAction(p,{type:'starter',speciesId:'wolf'}));
  const ledger = [];
  let couponsGranted = 6, essenceGranted = 5, fragmentsGranted = 0;
  for (const [index,[realm,period,level]] of schedule.entries()) {
    const day = 20000 + index;
    const utc8Midnight = day * 86400 - 28800;
    p = setRealm(p,realm,period);
    // Script this input independently of pets. Array level is a published
    // scenario assumption; the costs of reaching it are captured below.
    const arrayFrom = p.spiritArrayLevel;
    const arrayCost = {wood:0, iron:0, herb:0};
    for (let l = arrayFrom + 1;l <= level;l++) {
      const cost = g.getQiArrayLevel(l).costToEnterProvisional;
      for (const res of ['wood','iron','herb'] as const) arrayCost[res] += cost[res];
    }
    p.spiritArrayLevel = level;
    const qiStart = p.spiritQi, reserveStart = p.qiEconomy!.reserve;
    const wallet = p.resources.spiritStone;
    const costs = {qi:0,stones:0};
    const attempts: {command: string; count: number; reason?: string}[] = [];
    const act = (command: PetCommand, seed?: number) => {
      const result = petAction(p,command,seed);
      if (result.ok) {
        p = result.nextState;
        costs.qi += result.detail.cost.qi;
        costs.stones += result.detail.cost.stones;
        if (['claimSect','claimHunts','claimMilestone'].includes(command.type)) {
          couponsGranted += result.detail.grant.pet_coupon ?? 0;
          essenceGranted += result.detail.grant.pet_essence ?? 0;
          fragmentsGranted += result.detail.grant.pet_fragment ?? 0;
        }
      }
      attempts.push({command:command.type,count:result.detail?.count??0,
        reason:result.reason ?? result.detail?.stopReason ?? undefined});
      return result;
    };
    p = g.applyDailyStaminaReset(p,day);
    p = g.advanceSectDay(p,utc8Midnight);
    for (let i=0; i<4; i++) {
      const promoted = g.promoteSectRank(p);
      if (!promoted.ok) break;
      p = promoted.nextState;
    }
    const salary = g.claimSectSalary(p);
    p = settle(salary);
    for (const milestone of g.getPetYard(p).pendingMilestones)
      if (milestone !== 'join') act({type:'claimMilestone',milestone});
    act({type:'claimSect'});
    for (let attempt=0; attempt<8 && p.pets!.day.hunts<2;attempt++)
      act({type:'hunt'},seedList[attempt]);
    act({type:'claimHunts'});
    const qiGain = {base:0,reserve:0,lost:0,produced:0};
    let rootSpent = 0, skillSpent = 0, reserveTaken = 0;
    const withdraw = () => {
      const plan = g.getQiWithdrawalPlan(p,'pool','reserve');
      if (plan.maximum < 1) return;
      const before = p.spiritQi;
      const result = g.withdrawQiEconomy(p,'pool','reserve',plan.maximum);
      if (result.ok) {
        p = result.nextState;
        reserveTaken += p.spiritQi - before;
      }
    };
    // Two check-ins. Both advance actual Qi and cave production. Spell and
    // root upgrades use the normal prerequisites and compete for main Qi.
    for (let checkin=0;checkin<2;checkin++) {
      if (!p.sect.activeDuty || p.sect.activeDuty.paused) p = settle(g.startSectDuty(p,'patrol'));
      withdraw();
      const tick = g.applyTimeTick(p,43200);
      p = tick.nextState;
      for (const key of ['base','reserve','lost','produced'] as const)
        qiGain[key] += tick.summary.qiIncome?.[key] ?? 0;
      if (checkin === 0) {
        const before = p.spiritQi;
        const root = g.upgradeSpiritRoot(p,'metal');
        if (root.ok) { p = root.nextState; rootSpent += before - p.spiritQi; }
        const training = g.upgradeSkill(p,p.skills.activeSkillIds[0]);
        if (training.ok) { skillSpent += p.spiritQi - training.nextState.spiritQi; p = training.nextState; }
        withdraw();
      }
      let pet = p.pets!.owned[0];
      for (let i=0;i<2;i++) {
        const r = g.petRealm(pet);
        const have = g.countUnlockedItem(p,'pet_coupon');
        if (have && !g.petNode(pet).terminal)
          act({type:'exchangeFeed',realmId:r,quantity:Math.min(have,g.petNode(pet).feedRequiredToCompleteSegment)});
        act({type:'train',petId:1,quantity:64});
        act({type:'absorb',petId:1,quantity:64});
        pet = p.pets!.owned[0];
        if (!g.petNode(pet).crossRealmAtFull) break;
        const br = act({type:'breakthrough',petId:1,sacrifice:{type:'fragments'}});
        pet = p.pets!.owned[0];
        if (!br.ok) break;
      }

    }
    if (index === schedule.length - 1) {
      // A later repeatable route uses the same actual reward flow. It cannot
      // withdraw the fragments already committed to the main pet.
      const nextDay = 20000 + schedule.length;
      let second = p;
      const branch = [];
      for (let d=nextDay; d<nextDay+12; d++) {
        second = g.applyDailyStaminaReset(second,d);
        for (let tries=0; tries<seedList.length && second.pets!.day.hunts<2; tries++) {
          const hunt = petAction(second,{type:'hunt'},seedList[tries]);
          second = settle(hunt);
        }
        second = settle(petAction(second,{type:'claimHunts'}));
        const owned = second.pets!.owned.length > 1;
        const candidate = owned ? {type:'exchangeOrb' as const} : {type:'exchangePet' as const,speciesId:'snake' as const};
        const exchanged = petAction(second,candidate);
        if (exchanged.ok) second = exchanged.nextState;
        branch.push({day:d-19999,owned:second.pets!.owned.length,fragments:g.countUnlockedItem(second,'pet_fragment'),
          orbs:g.countUnlockedItem(second,'pet_orb')});
        if (g.countUnlockedItem(second,'pet_orb') >= 2) break;
      }
      console.error(JSON.stringify({secondPet:branch}));
    }
    const ore = Math.floor(p.resources.rawOre / g.RESOURCE_MICROS_PER_UNIT);
    const refined = g.refineRawOre(p,ore,19,index+1,0);
    p = settle(refined);
    // The minimum guaranteed lift is separately tracked; random marrow
    // appears only in actual wallet closing balance, never in D.
    const wanderer = g.getDailyWanderer(p)!;
    if (p.mapProgress.currentRoomId !== 'gate')
      p = settle(g.moveMudRoom(p,'gate'));
    if (wanderer.roomId !== 'gate') p = settle(g.moveMudRoom(p,wanderer.roomId));
    const gift = g.claimWandererGift(p);
    p = settle(gift);
    const counts = Object.fromEntries(['pet_coupon','pet_essence','pet_fragment','pet_marrow','pet_orb',
      ...g.PET_REALMS.map(r=>`pet_feed_${r}`)].map(id=>[id,g.countUnlockedItem(p,id)]));
    ledger.push({day:index+1,player:{realmId:realm,periodIndex:period,arrayLevel:level},
      arrayScenarioCost:arrayCost, ore, salary:salary.detail?.spiritStones,
      actualWanderer:gift.detail?.reward.spiritStones, baseOreStones:refined.detail?.spiritStonesFromOre,
      incomeQi:qiGain, rootSpent, skillSpent, reserveTaken, qiStart, qiEnd:p.spiritQi,
      reserveStart,reserveEnd:p.qiEconomy!.reserve,walletStart:g.resourceUnits(wallet),
      walletEnd:g.resourceUnits(p.resources.spiritStone),petSpent:costs,counts,
      grossGrants:{coupons:couponsGranted,essence:essenceGranted,fragments:fragmentsGranted},
      pet:{...p.pets!.owned[0]},attempts});
  }
  return ledger;
}

function combatReport() {
  const kinds = ['physical','magic','mixed'] as const;
  const attackFor = (kind: typeof kinds[number]) => g.GONGFA.find(x=>x.category==='attack' &&
    x.forms.some(form => {
      const w = form.damageWeights;
      return w && (kind==='physical' ? w.physical===1 : kind==='magic' ? w.magic===1 : w.physical>0 && w.magic>0);
    }))!;
  const result = [];
  for (const [rank, realm] of g.PET_REALMS.entries()) {
    const baseState = setRealm(base(),realm,0);
    const enemyId = g.PET_CONFIG.huntEnemyIds[realm][0];
    const [region,id] = enemyId.split('/');
    const routeEnemy = g.getSecretRealmConfig(region)!.enemies.find(row=>row.id===id)!;
    for (const gear of ['bare','standard','high'] as const) {
      let p = structuredClone(baseState);
      const items = [];
      if (gear !== 'bare') for (const slot of g.EQUIPMENT_SLOT_IDS) {
        const itemId = `commerce_${realm}_${slot}`;
        const grant = g.addItem(p,itemId);
        p = settle(grant);
        p = settle(g.equipGear(p,grant.detail!.instanceIds[0]));
        p.equipmentSlots[slot]!.enhanceLevel = gear === 'high' ? 10 : 0;
        items.push({itemId,enhance:p.equipmentSlots[slot]!.enhanceLevel});
      }
      for (const kind of kinds) for (const duration of ['short','long'] as const) {
        const enemy = g.createDummyCombatUnit(routeEnemy);
        if (duration === 'long') enemy.stats.health *= 6;
        enemy.health = enemy.stats.health;
        const skill = attackFor(kind);
        const form = skill.forms.find(form => form.damageWeights && (kind==='physical'
          ? form.damageWeights.physical===1 : kind==='magic' ? form.damageWeights.magic===1
          : form.damageWeights.physical>0 && form.damageWeights.magic>0))!;
        enemy.skillSystemVersion = g.SKILL_SYSTEM_VERSION;
        enemy.skills = [{skillId:skill.id, manualTier:form.tier,level:1}];
        for (const build of [null,...g.PET_SPECIES.flatMap(id=>[{id,full:false},{id,full:true}])]) {
          const p1 = structuredClone(p);
          if (build) {
            const pet: PetInstance = {
              petId:1,speciesId:build.id,nickname:'',bloodStage:(rank+1) as PetInstance['bloodStage'],
              locked:false,progress:0,periodIndex:0,blood:build.full?100:0,
              paidEssence:build.full?g.PET_CONFIG.blood.essenceToFull[rank]:0,
              aptitudes:Object.fromEntries(g.PET_APTITUDES.map(key=>[key,build.full?(rank>=2?2:rank===1?1:0):0])) as PetInstance['aptitudes'],
              king:build.full&&rank>=1,emperor:build.full&&rank>=2,
            };
            p1.pets = {...g.freshPets(),owned:[pet],activePetId:1,nextPetId:2};
          }
          const owner = g.createPlayerCombatUnit(p1);
          const cases = seedList.map(keyLow => {
            const battle = g.runBattle(owner,enemy,{keyLow,keyHigh:8001},[],{recordCastDetails:true});
            const end = battle.logs.at(-1)!;
            let primary = 0, pet = 0, healing = 0, shield = 0, spirit = 0, fallback = 0, damageTaken = 0;
            for (const log of battle.logs) {
              const damage = Number(/受创 (\d+)/.exec(log.text)?.[1] ?? 0);
              if (log.actor !== owner.id) {
                damageTaken += damage;
                continue;
              }
              if (log.origin==='companion') {
                pet += damage;
                healing += Number(/生命恢复 (\d+)/.exec(log.text)?.[1] ?? 0);
                shield += Number(/灵兽生成护盾 (\d+)/.exec(log.text)?.[1] ?? 0);
              } else primary += damage;
              spirit += log.cast?.spiritSpent ?? 0;
              fallback += log.cast?.fallback ? 1 : 0;
            }
            return {keyLow,winner:battle.winner,rounds:battle.totalRounds,primary,pet,
              hp:end.player.health,damageTaken,petSurvived:(end.player.pet?.health??0)>0,healing,shield,spirit,fallback};
          });
          result.push({realm,gear,items,skillIds:owner.skills,enemy:{id:enemyId,kind,duration,skill:enemy.skills[0]},
            pet:build, cases});
        }
      }
    }
  }
  return result;
}

function naturalProgression() {
  let p = settle(g.testSpiritRoots(base(),17,39));
  let elapsedSec = 0;
  const milestones = [];
  for (const seconds of [60,240,420,720,70875,202640,784390,238095]) {
    p = g.applyCultivationTime(p, seconds * 1000).nextState;
    elapsedSec += seconds;
    const status = g.getBreakthroughStatus(p);
    if (seconds !== 238095) {
      if (!status.ready) throw new Error('Natural progression did not hit expected gate');
      p = settle(status.kind === 'mid-stage'
        ? g.attemptMidStageBreakthrough(p) : g.attemptRealmBreakthrough(p,{authoritativeRoll:0}));
    }
    milestones.push({elapsedSec, realmId:p.realm.realmId, period:p.realm.periodIndex,
      layer:p.realm.layer, remaining:p.realm.cultivationMicro, ledger:p.cultivationV3?.ledger});
  }
  return milestones;
}

const mode = process.argv[2];
if (mode === 'combat') console.log(JSON.stringify({price,seedKeyHigh:8001, matrix:combatReport()}));
else if (mode === 'economy') console.log(JSON.stringify({price,pricing:g.PET_CONFIG.stonePricing, days:routeReport()},null,2));
else if (mode === 'natural') console.log(JSON.stringify({price,milestones:naturalProgression()},null,2));
else throw new Error('Use combat, economy or natural');
