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
type CavePolicy = 'balanced' | 'materials';
function routeReport(checksPerDay = 4, cavePolicy: CavePolicy = 'balanced') {
  const intervalSeconds = 86400 / checksPerDay;
  if (!Number.isSafeInteger(intervalSeconds) || intervalSeconds < 5 || intervalSeconds % 5 !== 0)
    throw new Error('Check-in interval must divide a world day on five-second boundaries');
  let p = settle(g.testSpiritRoots(base(),17,39));
  const startDay = 20000;
  const worldStart = startDay * 86400 - 28800;
  const ledger = [];
  const milestones: {elapsedSec:number; node:PlayerState['realm']}[] = [];
  const grossGrants = {coupons:0, essence:0, fragments:0};
  const materialIds = ['wood','iron','herb'] as const;
  let elapsedSec = 0;
  let secondPetOrbs = 0;
  let yuanyingMiddleAt: number | null = null;
  const lastRealm = () => p.realm.realmId === 'yuanying' && p.realm.periodIndex >= 1;
  const assignment = cavePolicy === 'materials'
    ? {farm:4,forest:2,mine:2,garden:1,vein:1} as const
    : {farm:3,forest:1,mine:1,garden:1,vein:1} as const;
  for (const facility of ['farm','forest','mine','garden','vein'] as const)
    p = settle(g.assignServants(p,facility,assignment[facility]));
  if (g.getFoodNetMicroPerSecond(p) < 0) throw new Error('Selected staffing cannot sustain its food needs');

  for (let index=0; index<30; index++) {
    const day = startDay + index;
    p = g.advanceSectDay(g.applyDailyStaminaReset(p,day),worldStart + elapsedSec);
    const start = {node:{...p.realm}, array:p.spiritArrayLevel, wallet:p.resources.spiritStone,
      qi:p.spiritQi, reserve:p.qiEconomy!.reserve, resources:{...p.resources}};
    const attempts: {command:string; count:number; reason?:string; detail?:unknown}[] = [];
    const qiIncome = {base:0,reserve:0,lost:0,produced:0};
    const warehouseLost = {wood:0,iron:0,herb:0}, warehouseCredit = {...warehouseLost};
    const arrayMaterials = {wood:0,iron:0,herb:0}, facilityMaterials = {...arrayMaterials};
    const petCosts = {qi:0,stones:0,items:{} as Record<string,number>};
    let rootSpent=0, skillSpent=0, reserveTaken=0, huntsWon=0, unassistedHuntsWon=0, salary=0;
    const act = (command: PetCommand, seed?: number) => {
      const result = petAction(p,command,seed);
      if (result.ok) {
        p = result.nextState;
        petCosts.qi += result.detail.cost.qi;
        petCosts.stones += result.detail.cost.stones;
        for (const [id,count] of Object.entries(result.detail.cost.items))
          petCosts.items[id] = (petCosts.items[id] ?? 0)+count;
        grossGrants.coupons += result.detail.grant.pet_coupon ?? 0;
        grossGrants.essence += result.detail.grant.pet_essence ?? 0;
        grossGrants.fragments += result.detail.grant.pet_fragment ?? 0;
      }
      attempts.push({command:command.type,count:result.detail?.count??0,
        reason:result.reason ?? result.detail?.stopReason ?? undefined,
        detail:result.ok ? {command, cost:result.detail.cost, grant:result.detail.grant,
          winner:result.detail.report?.winner} : command});
      return result;
    };
    const advance = (duration: number) => {
      let left = duration;
      while (left > 0) {
        let step = left;
        let tick = g.applyCultivationTime(p,step*1000);
        // Find the first playable five-second boundary at which the gate opens.
        // Speculative probes are discarded and never credited to the ledger.
        if (g.getBreakthroughStatus(tick.nextState).ready) {
          let low = 1, high = step/5;
          while (low < high) {
            const middle = Math.floor((low+high)/2);
            if (g.getBreakthroughStatus(g.applyCultivationTime(p,middle*5000).nextState).ready) high = middle;
            else low = middle+1;
          }
          step = low*5;
          if (step !== left) tick = g.applyCultivationTime(p,step*1000);
        }
        if (yuanyingMiddleAt === null && tick.nextState.realm.realmId === 'yuanying' && tick.nextState.realm.periodIndex >= 1) {
          let low = 1, high = step/5;
          while (low < high) {
            const middle=Math.floor((low+high)/2);
            const trial=g.applyCultivationTime(p,middle*5000).nextState;
            if (trial.realm.realmId === 'yuanying' && trial.realm.periodIndex >= 1) high=middle;
            else low=middle+1;
          }
          yuanyingMiddleAt=elapsedSec+low*5;
        }
        p = tick.nextState;
        elapsedSec += step;
        left -= step;
        for (const key of ['base','reserve','lost','produced'] as const)
          qiIncome[key] += tick.summary.qiIncome?.[key] ?? 0;
        for (const key of materialIds) {
          warehouseLost[key] += tick.summary.materialsLostMicro?.[key] ?? 0;
          warehouseCredit[key] += tick.summary.resourcesGainedMicro[key];
        }
        const gate = g.getBreakthroughStatus(p);
        if (!gate.ready) continue;
        p = settle(gate.kind === 'mid-stage' ? g.attemptMidStageBreakthrough(p)
          : g.attemptRealmBreakthrough(p,{authoritativeRoll:0}));
        milestones.push({elapsedSec,node:{...p.realm}});
        if (p.realm.realmId === 'qi' && !p.sect.currentSectId) {
          p = settle(g.joinSect(p,'qingyun'));
          act({type:'starter',speciesId:'wolf'});
        }
      }
    };
    const upgradeArray = () => {
      for (let attempt=0;attempt<60;attempt++) {
        const before = p;
        const upgraded = g.upgradeSpiritArray(p);
        if (upgraded.ok) {
          p = upgraded.nextState;
          for (const id of materialIds)
            arrayMaterials[id] += before.resources[id]-p.resources[id];
          continue;
        }
        attempts.push({command:'upgradeArray',count:0,reason:upgraded.reason,detail:g.getSpiritArrayUpgradePlan(p).materials});
        if (upgraded.reason !== 'insufficient_capacity') break;
        const blocker = g.getSpiritArrayUpgradePlan(p).materials.find(item=>item.capacityShortage>0);
        const facility = blocker && {wood:'forest',iron:'mine',herb:'garden'}[blocker.material] as g.CaveFacilityId;
        if (!facility) break;
        const facilityResult = g.upgradeCaveFacility(p,facility);
        if (!facilityResult.ok) {
          attempts.push({command:'upgradeFacility',count:0,reason:facilityResult.reason,detail:facility});
          break;
        }
        p = facilityResult.nextState;
        for (const id of materialIds) facilityMaterials[id] += before.resources[id]-p.resources[id];
      }
    };
    for (let check=0; check<checksPerDay; check++) {
      if (p.sect.currentSectId && (!p.sect.activeDuty || p.sect.activeDuty.paused)) p = settle(g.startSectDuty(p,'patrol'));
      advance(intervalSeconds);
      if (!p.sect.currentSectId) continue;
      upgradeArray();
      if (check === 0) {
        for (let n=0;n<4;n++) {
          const promoted=g.promoteSectRank(p);
          if (!promoted.ok) break;
          p=promoted.nextState;
        }
        const paid = g.claimSectSalary(p);
        if (paid.ok) {p=paid.nextState;salary=paid.detail.spiritStones;}
        for (const milestone of g.getPetYard(p).pendingMilestones) act({type:'claimMilestone',milestone});
        act({type:'claimSect'});
        for (const seed of seedList) {
          if (p.pets!.day.hunts >= 2) break;
          const outcome=act({type:'hunt'},seed+index*11);
          if (outcome.detail?.report?.winner === 'player') {
            huntsWon++;
            if (!p.pets!.activePetId) unassistedHuntsWon++;
          }
        }
        if (p.pets!.pendingHuntWins) act({type:'claimHunts'});
        const root=g.upgradeSpiritRoot(p,'metal');
        if (root.ok) { rootSpent+=p.spiritQi-root.nextState.spiritQi;p=root.nextState; }
        else attempts.push({command:'upgradeRoot',count:0,reason:root.reason});
        const skill=g.upgradeSkill(p,p.skills.activeSkillIds[0]);
        if (skill.ok) {skillSpent+=p.spiritQi-skill.nextState.spiritQi;p=skill.nextState;}
        else attempts.push({command:'upgradeSkill',count:0,reason:skill.reason});
      }
      const plan=g.getQiWithdrawalPlan(p,'pool','qi');
      if (plan.maximum > 0) {
        const withdrawal=g.withdrawQiEconomy(p,'pool','qi',plan.maximum);
        if (withdrawal.ok) {reserveTaken+=withdrawal.nextState.spiritQi-p.spiritQi;p=withdrawal.nextState;}
        else attempts.push({command:'withdrawReserve',count:0,reason:withdrawal.reason});
      }

      const pet=p.pets!.owned[0];
      const realm=g.petRealm(pet);
      const feedId=`pet_feed_${realm}`;
      const toFeed = [12,18,24,10][pet.bloodStage-1] -
        pet.periodIndex*g.petNode(pet).feedRequiredToCompleteSegment-pet.progress-g.countUnlockedItem(p,feedId);
      const coupons=g.countUnlockedItem(p,'pet_coupon');
      if (toFeed > 0 && coupons > 0 && !g.petNode(pet).terminal)
        act({type:'exchangeFeed',realmId:realm,quantity:Math.min(toFeed,coupons)});
      if (!g.petNode(pet).terminal) act({type:'train',petId:pet.petId,quantity:64});
      if (pet.blood < 100 && g.countUnlockedItem(p,'pet_essence')) act({type:'absorb',petId:pet.petId,quantity:64});
      const trained=p.pets!.owned[0];
      if (g.petNode(trained).crossRealmAtFull && trained.blood===100 &&
          trained.progress===g.petNode(trained).feedRequiredToCompleteSegment)
        act({type:'breakthrough',petId:trained.petId,sacrifice:{type:'fragments'}});
      const now=p.pets!.owned[0];
      if (now.bloodStage>=2) {
        for (const aptitude of g.PET_APTITUDES)
          if (now.aptitudes[aptitude]===0) act({type:'refine',petId:now.petId,aptitude});
        if (p.pets!.rewardEligible.king && !p.pets!.claims.includes('king')) act({type:'claimPotential',potential:'king'});
        if (!now.king) act({type:'activatePotential',petId:now.petId,potential:'king'});
      }
      if (now.bloodStage>=3 && p.pets!.owned[0].king) {
        for (const aptitude of g.PET_APTITUDES)
          if (p.pets!.owned[0].aptitudes[aptitude]===1) act({type:'refine',petId:now.petId,aptitude});
        if (p.pets!.rewardEligible.emperor && !p.pets!.claims.includes('emperor')) act({type:'claimPotential',potential:'emperor'});
        if (!now.emperor) act({type:'activatePotential',petId:now.petId,potential:'emperor'});
      }
      if (now.bloodStage===4 && now.periodIndex===1 && now.blood===100 && now.emperor) {
        if (p.pets!.owned.length===1 && g.countUnlockedItem(p,'pet_fragment')>=10)
          act({type:'exchangePet',speciesId:'snake'});
        if (p.pets!.owned.length>1 && secondPetOrbs<2 && g.countUnlockedItem(p,'pet_fragment')>=6 &&
            !p.pets!.day.purchases.pet_orb && act({type:'exchangeOrb'}).ok) secondPetOrbs++;
      }
    }
    const ore=Math.floor(p.resources.rawOre/g.RESOURCE_MICROS_PER_UNIT);
    const refined=ore ? g.refineRawOre(p,ore,19,index+1,0) : null;
    if (refined) p=settle(refined);
    const wanderer=g.getDailyWanderer(p)!;
    if (p.mapProgress.currentRoomId!=='gate') p=settle(g.moveMudRoom(p,'gate'));
    if (wanderer.roomId!=='gate') p=settle(g.moveMudRoom(p,wanderer.roomId));
    const gift=g.claimWandererGift(p);
    p=settle(gift);
    const stoneEarnings = salary + (refined?.detail?.spiritStonesGained ?? 0) + gift.detail.reward.spiritStones;
    if (p.resources.spiritStone !== start.wallet + g.unitsToMicros(stoneEarnings - petCosts.stones) ||
        p.spiritQi !== start.qi + qiIncome.base + reserveTaken - rootSpent - skillSpent - petCosts.qi ||
        p.qiEconomy!.reserve !== start.reserve + qiIncome.reserve - reserveTaken ||
        materialIds.some(id=>p.resources[id] !== start.resources[id] + warehouseCredit[id] -
          arrayMaterials[id] - facilityMaterials[id]))
      throw new Error(`Day ${index+1} ledger does not reconcile`);
    if (!g.validPlayerSaveState(p)) throw new Error(`Day ${index+1} produced an invalid player save`);
    ledger.push({day:index+1,elapsedSec,start,
      end:{node:{...p.realm}, array:p.spiritArrayLevel, qi:p.spiritQi, reserve:p.qiEconomy!.reserve, resources:{...p.resources}},
      salary,ore,baseOreStones:refined?.detail?.spiritStonesFromOre,
      randomOreStones:refined?.detail?.spiritStonesFromMarrow,wanderer:gift.detail?.reward.spiritStones,
      qiIncome,warehouseLost,warehouseCredit,arrayMaterials,facilityMaterials,rootSpent,skillSpent,reserveTaken,
      petCosts,huntsWon,unassistedHuntsWon,pet:p.pets!.owned[0],secondPetOrbs,grossGrants:{...grossGrants},
      inventory:p.inventory.map(({itemId,quantity,locked})=>({itemId,quantity,locked})),attempts});
    if (secondPetOrbs>=2 && lastRealm()) break;
  }
  return {checksPerDay,intervalSeconds,assignment,cavePolicy,worldStart,seedList,firstAttemptBreakthroughRoll:0,
    milestones,yuanyingMiddleAt,days:ledger};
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
else if (mode === 'economy') {
  const checks = process.argv[3] === undefined ? 4 : Number(process.argv[3]);
  const policy = process.argv[4] ?? 'balanced';
  if (policy !== 'balanced' && policy !== 'materials') throw new Error('Use balanced or materials staffing');
  console.log(JSON.stringify({price,pricing:g.PET_CONFIG.stonePricing,...routeReport(checks,policy)},null,2));
} else if (mode === 'economy-search') {
  const reports = [];
  for (const checks of [1,2,4,8,24]) for (const cave of ['balanced','materials'] as const)
    reports.push(routeReport(checks,cave));
  console.log(JSON.stringify({price,pricing:g.PET_CONFIG.stonePricing,reports},null,2));
}
else if (mode === 'natural') console.log(JSON.stringify({price,milestones:naturalProgression()},null,2));
else throw new Error('Use combat, economy, economy-search or natural');
