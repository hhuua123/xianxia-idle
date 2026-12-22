import {describe,it,expect} from 'vitest';
import * as g from '../index';
import {petBloodMapReward} from '../engine/explore';
import {advanceCultivationV3} from '../engine/cultivationV3';
const seed={keyLow:2,keyHigh:9};
function fund(p:g.PlayerState,items:Record<string,number>){for(const [id,n] of Object.entries(items)){const r=g.addItem(p,id,n);if(!r.ok)throw Error(r.reason);p=r.nextState;}return p;}
function fixture(){let p=g.migrateQiEconomyV1(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),0),1),2);p.realm={...p.realm,realmId:'yuanying',periodIndex:1,layer:10};p.lifespan.base=g.getRealmConfig('yuanying').baseLifespan;p=g.joinSect(p,'qingyun').nextState;p=g.applyDailyStaminaReset(p,20000);p.spiritArrayLevel=60;p.spiritQi=100000;p.resources.spiritStone=g.unitsToMicros(100000000);return p;}
function act(p:g.PlayerState,c:g.PetCommand){return g.executePetAction(p,g.createPetAction(p,c),{},seed);}
function adopt(){const r=act(fixture(),{type:'starter',speciesId:'wolf'});if(!r.ok)throw Error(r.reason);return r.nextState;}
describe('V3 authoritative transactions',()=>{
 it('new instance blood is seeded and quotes never roll; duplicate is rejected',()=>{const p=fixture(),a=g.createPetAction(p,{type:'starter',speciesId:'wolf'});expect(g.executePetAction(p,a).reason).toBe('pet_random_seed_required');const r=g.executePetAction(p,a,{},seed);expect(r.ok).toBe(true);expect(r.nextState.pets!.owned[0].v3!.blood).toBeGreaterThanOrEqual(5);expect(r.nextState.pets!.owned[0].v3!.blood).toBeLessThanOrEqual(8);expect(g.executePetAction(r.nextState,a,{},seed).reason).toBe('stale_pet_action');expect(p.pets!.owned).toHaveLength(0);});
 it('full blood and nongold lock reject without throwing or consuming; batch stops at full',()=>{let p=fund(adopt(),{pet_blood_wolf_drop:10});p.pets!.owned[0].v3!.blood=9;const r=act(p,{type:'v3Absorb',petId:1,quantity:10});expect(r.ok).toBe(true);expect(r.detail?.count).toBe(1);expect(r.nextState.pets!.owned[0].v3!.blood).toBe(10);expect(g.countUnlockedItem(r.nextState,'pet_blood_wolf_drop')).toBe(9);expect(act(r.nextState,{type:'v3Absorb',petId:1,quantity:1}).reason).toBe('pet_blood_full');expect(act(p,{type:'v3AptitudeLock',petId:1,stat:'speed',locked:true}).reason).toBe('pet_only_gold_lock');});
 it('combine ten wisps is atomic and never consumes locked stock',()=>{let p=fund(adopt(),{pet_blood_wolf_wisp:20});p.inventory.find(x=>x.itemId==='pet_blood_wolf_wisp')!.locked=true;expect(act(p,{type:'v3Combine',speciesId:'wolf',quantity:1}).ok).toBe(false);p.inventory.find(x=>x.itemId==='pet_blood_wolf_wisp')!.locked=false;const r=act(p,{type:'v3Combine',speciesId:'wolf',quantity:2});expect(r.ok).toBe(true);expect(g.countUnlockedItem(r.nextState,'pet_blood_wolf_wisp')).toBe(0);expect(g.countUnlockedItem(r.nextState,'pet_blood_wolf_drop')).toBe(2);});
 it.each([9,29,59,69,109])('period/major node %s takes 10 source-realm pills and preserves aptitudes',node=>{let p=adopt(),pet=p.pets!.owned[0];pet.bloodStage=4;pet.v3!.node=node;pet.v3!.multipliers.speed=13500;pet.v3!.locks=['speed'];const item=`alchemy_${g.petV3Node(node).realmId}_pet`;p=fund(p,{[item]:10});const r=act(p,{type:'v3Train',petId:1,quantity:1});expect(r.ok).toBe(true);expect(r.detail?.cost.items[item]).toBe(10);expect(r.nextState.pets!.owned[0].v3!.node).toBe(node+1);expect(r.nextState.pets!.owned[0].v3!.multipliers.speed).toBe(13500);});
 it('owner full node bound and color bound reject before payment',()=>{const p=adopt(),pet=p.pets!.owned[0];p.realm={...p.realm,realmId:'qi',periodIndex:0,layer:1};expect(act(p,{type:'v3Train',petId:1,quantity:1}).reason).toBe('pet_owner_phase_blocked');pet.v3!.node=1;expect(g.validPetSave(p)).toBe(false);expect(g.getActivePet({...p,pets:{...p.pets!,activePetId:1}})).toBeUndefined();p.realm={...p.realm,realmId:'yuanying',periodIndex:1,layer:10};pet.v3!.node=59;expect(act(p,{type:'v3Train',petId:1,quantity:1}).reason).toBe('pet_color_bottleneck');});
 it('color advancement preserves selected gold, blood/pity/ranks; only unprotected rolls reset',()=>{let p=fund(adopt(),{pet_protect_king:1}),v=p.pets!.owned[0].v3!;v.node=59;v.blood=10;v.refineCount=99;v.potentialRanks.king=4;const keep=g.COMBAT_STAT_IDS.slice(0,5);for(const s of g.COMBAT_STAT_IDS)v.multipliers[s]=13500;v.locks=[...g.COMBAT_STAT_IDS];const r=act(p,{type:'v3Evolve',petId:1,protection:'king',keep:[...keep]});expect(r.ok).toBe(true);const next=r.nextState.pets!.owned[0];expect(next.bloodStage).toBe(2);expect(next.v3).toMatchObject({node:59,blood:10,refineCount:99,potentialRanks:{king:4}});expect(g.petV3GoldCount(next.v3!)).toBe(5);expect(g.countUnlockedItem(r.nextState,'pet_protect_king')).toBe(0);expect(g.petV3Qualified(next.v3!,'emperor')).toBe(false);});
 it('new gold stops ten-roll batch even when another unlocked gold is lost',()=>{let p=fund(adopt(),{pet_marrow:20}),v=p.pets!.owned[0].v3!;v.multipliers.attack=13500;v.locks=[];const before=p.resources.spiritStone,r=act(p,{type:'v3Refine',petId:1,quantity:10});expect(r.ok).toBe(true);expect(r.detail?.count).toBe(1);expect(r.nextState.pets!.owned[0].v3!.multipliers.speed).toBe(13500);expect(g.countUnlockedItem(r.nextState,'pet_marrow')).toBe(19);expect(r.nextState.resources.spiritStone).toBe(before-g.unitsToMicros(200));});
 it('100th paid refine guarantees an unlocked gold and insufficient resources cannot advance pity',()=>{let p=fund(adopt(),{pet_marrow:1});p.pets!.owned[0].v3!.refineCount=99;const r=act(p,{type:'v3Refine',petId:1,quantity:1});expect(r.ok).toBe(true);expect(g.petV3GoldCount(r.nextState.pets!.owned[0].v3!)).toBeGreaterThan(0);expect(r.nextState.pets!.owned[0].v3!.refineCount).toBe(100);const fail=act(r.nextState,{type:'v3Refine',petId:1,quantity:1});expect(fail.ok).toBe(false);expect(fail.nextState).toBe(r.nextState);});
 it('dissolve protected/active refusal and seeded payout exactly once',()=>{const p=adopt();p.pets!.owned[0].locked=true;expect(act(p,{type:'v3Dissolve',petId:1}).reason).toBe('pet_protected');p.pets!.owned[0].locked=false;p.pets!.activePetId=1;expect(act(p,{type:'v3Dissolve',petId:1}).reason).toBe('pet_protected');p.pets!.activePetId=null;const a=g.createPetAction(p,{type:'v3Dissolve',petId:1}),r=g.executePetAction(p,a,{},seed);expect(r.ok).toBe(true);expect(r.nextState.pets!.owned).toHaveLength(0);expect(g.countUnlockedItem(r.nextState,'pet_blood_wolf_wisp')).toBeGreaterThanOrEqual(3);expect(g.countUnlockedItem(r.nextState,'pet_blood_wolf_wisp')).toBeLessThanOrEqual(5);expect(g.executePetAction(r.nextState,a,{},seed).ok).toBe(false);});
 it('maximum collection quote fits protocol; stale lock and owner step invalidate quote',()=>{const p=adopt(),original=p.pets!.owned[0];p.pets!.owned=Array.from({length:8},(_,i)=>({...original,petId:i+1,v3:g.copyPetV3Progress(original.v3!)}));p.pets!.nextPetId=9;const a=g.createPetAction(p,{type:'v3AptitudeLock',petId:1,stat:'health',locked:false});expect(g.petActionSchema.safeParse(a).success).toBe(true);p.pets!.owned[1].locked=true;expect(g.executePetAction(p,a,{},seed).reason).toBe('stale_pet_quote');});
 it('shop quotas reset each day and protect imperial cannot be bought',()=>{let p=fixture();expect(act(p,{type:'v3Buy',itemId:'pet_protect_imperial',quantity:1}).ok).toBe(false);p=act(p,{type:'v3Buy',itemId:'pet_marrow',quantity:40}).nextState;expect(act(p,{type:'v3Buy',itemId:'pet_marrow',quantity:1}).reason).toBe('pet_shop_limit');p=g.applyDailyStaminaReset(p,20001);expect(act(p,{type:'v3Buy',itemId:'pet_marrow',quantity:1}).ok).toBe(true);});
});
describe('Pet training with a level 15 array',()=>{
 const train={type:'v3Train',petId:1,quantity:1} as const;
 function ready(level:number){
  const state=adopt();
  state.realm={...state.realm,realmId:'jindan',periodIndex:0,layer:10};
  state.lifespan.base=g.getRealmConfig('jindan').baseLifespan;
  state.spiritArrayLevel=level;
  state.spiritQi=g.qiV2Array(level).capacity;
  const pet=state.pets!.owned[0];
  pet.bloodStage=2;
  pet.v3!.node=59;
  pet.v3!.blood=10;
  return fund(g.migrateQiEconomyV2(state,3),{alchemy_foundation_pet:10});
 }
 it('rejects a full level 14 pool or a short balance without consuming pills',()=>{
  const p=ready(14);
  expect(g.queryPetOffer(p,train).plan.qi).toMatchObject({capacity:320,cost:330,minArrayLevel:15});
  expect(act(p,train)).toMatchObject({ok:false,reason:'pet_qi_capacity'});
  expect(g.countUnlockedItem(p,'alchemy_foundation_pet')).toBe(10);
  const short=ready(15);
  short.spiritQi=329;
  expect(act(short,train)).toMatchObject({ok:false,reason:'pet_qi_insufficient'});
  expect(g.countUnlockedItem(short,'alchemy_foundation_pet')).toBe(10);
 });
 it('enters Jindan with the quoted price and reaches its tenth layer on the same array',()=>{
  let p=ready(15);
  const offer=g.queryPetOffer(p,train);
  expect(offer.cost).toMatchObject({qi:330,items:{alchemy_foundation_pet:10}});
  expect(g.executePetAction(p,{...offer.action,priceVersion:'pet-v3-20261209'}).reason).toBe('stale_pet_price');
  const result=g.executePetAction(p,offer.action);
  expect(result.ok).toBe(true);
  p=result.nextState;
  expect(p.spiritQi).toBe(10);
  expect(g.countUnlockedItem(p,'alchemy_foundation_pet')).toBe(0);
  for(let node=60;node<69;node++){
   expect(p.pets!.owned[0].v3!.node).toBe(node);
   const step=g.queryPetOffer(p,train).plan.qi;
   const rounds=Math.ceil((step.cost-p.spiritQi)/g.qiV2Array(15).perRound);
   p=advanceCultivationV3(p,rounds*g.CULTIVATION_ROUND_MS).next;
   const next=act(p,train);
   expect(next.ok).toBe(true);
   p=next.nextState;
  }
  expect(p.pets!.owned[0].v3!.node).toBe(69);
  expect(act(p,train).reason).toBe('pet_color_bottleneck');
 });
});
describe('V3 migration and map supply',()=>{
 it('legacy archive is exact, independent, idempotent, with paid training credit and king/emperor mapping',()=>{let p=adopt();delete p.pets!.rulesVersion;const pet=p.pets!.owned[0];delete pet.v3;pet.bloodStage=3;pet.periodIndex=0;pet.progress=2;pet.blood=40;pet.paidEssence=8;pet.king=true;pet.emperor=true;p.realm={...p.realm,realmId:'jindan',periodIndex:0,layer:1};const old=JSON.stringify(p),r=g.migratePetsV3(p);expect(JSON.stringify(p)).toBe(old);expect(r.pets!.v2Archive![0]).toEqual(pet);expect(r.pets!.owned[0].v3!.node).toBe(60);expect(r.pets!.owned[0].v3!.trainingCredits).toBeGreaterThan(0);expect(g.petV3GoldCount(r.pets!.owned[0].v3!)).toBeGreaterThanOrEqual(8);expect(g.migratePetsV3(r)).toBe(r);r.pets!.v2Archive![0].aptitudes.health=2;expect(pet.aptitudes.health).toBe(0);});
 it('blood drop uses dedicated lanes, one same-species stack per successful settlement, boss doubles chance',()=>{const p=fixture(),cfg=g.getSecretRealmConfig('qingshilin')!,reward={spiritStones:1,items:[]};const random=(hit:number,species:number,count:number)=>({roll:()=>0,battleSeed:seed,drop:(lane:number)=>({5000:hit,5001:species,5002:count}[lane]??0)});expect(petBloodMapReward(p,cfg,random(.119,.1,.79),reward).items).toEqual([{itemId:'pet_blood_wolf_wisp',quantity:1}]);expect(petBloodMapReward(p,cfg,random(.12,.1,.9),reward).items).toEqual([]);expect(petBloodMapReward(p,cfg,random(.239,.5,.9),reward,true).items).toEqual([{itemId:'pet_blood_ape_wisp',quantity:2}]);expect(reward.items).toEqual([]);});
 it('half of the blood drops follow the active pet, the rest follow the map',()=>{
  const p=adopt(),cfg=g.getSecretRealmConfig('cuiweihantan')!,reward={spiritStones:1,items:[]};
  const random=(lean:number)=>({roll:()=>0,battleSeed:seed,drop:(lane:number)=>({5000:0,5001:.1,5002:0,5003:lean}[lane]??0)});
  p.pets!.activePetId=1;
  expect(petBloodMapReward(p,cfg,random(.499),reward).items[0].itemId).toBe('pet_blood_wolf_wisp');
  expect(petBloodMapReward(p,cfg,random(.5),reward).items[0].itemId).toBe('pet_blood_snake_wisp');
  p.pets!.activePetId=null;
  expect(petBloodMapReward(p,cfg,random(0),reward).items[0].itemId).toBe('pet_blood_snake_wisp');
 });
 it('transmutes two foreign wisps into one, never same species, never locked stock',()=>{
  const p=fund(adopt(),{pet_blood_ape_wisp:7});
  const r=act(p,{type:'v3Transmute',from:'ape',speciesId:'wolf',quantity:3});
  expect(r.ok).toBe(true);
  expect([g.countUnlockedItem(r.nextState,'pet_blood_ape_wisp'),g.countUnlockedItem(r.nextState,'pet_blood_wolf_wisp')]).toEqual([1,3]);
  expect(act(p,{type:'v3Transmute',from:'ape',speciesId:'wolf',quantity:4}).ok).toBe(false);
  expect(act(p,{type:'v3Transmute',from:'ape',speciesId:'ape',quantity:1}).reason).toBe('pet_blood_same');
  p.inventory.find(x=>x.itemId==='pet_blood_ape_wisp')!.locked=true;
  expect(act(p,{type:'v3Transmute',from:'ape',speciesId:'wolf',quantity:1}).ok).toBe(false);
 });
 it('buys owned-species blood within a shared daily limit that resets next day',()=>{
  const p=adopt(),{price,limit}=g.PET_V3.bloodShop,buy=(s:g.PlayerState,id:string,quantity:number)=>act(s,{type:'v3Buy',itemId:id,quantity});
  p.pets!.owned.push({...p.pets!.owned[0],petId:2,speciesId:'ape',v3:g.copyPetV3Progress(p.pets!.owned[0].v3!)});p.pets!.nextPetId=3;p.pets!.codex.push('ape:1');
  expect(buy(p,'pet_blood_peng_wisp',1).reason).toBe('pet_blood_owner');
  const one=buy(p,'pet_blood_wolf_wisp',limit-1);
  expect(one.ok).toBe(true);
  expect(p.resources.spiritStone-one.nextState.resources.spiritStone).toBe(g.unitsToMicros(price*(limit-1)));
  expect(buy(one.nextState,'pet_blood_ape_wisp',2).reason).toBe('pet_shop_limit');
  const full=buy(one.nextState,'pet_blood_ape_wisp',1);
  expect(full.ok).toBe(true);expect(g.validPetSave(full.nextState)).toBe(true);
  expect(buy(full.nextState,'pet_blood_wolf_wisp',1).reason).toBe('pet_shop_limit');
  expect(buy(g.applyDailyStaminaReset(full.nextState,20001),'pet_blood_wolf_wisp',limit).ok).toBe(true);
 });
 it('all eleven battle stats reach pet unit, and only the strongest emperor contract applies while inactive',()=>{const p=adopt(),pet=p.pets!.owned[0];pet.bloodStage=4;pet.v3!.node=110;for(const id of g.COMBAT_STAT_IDS)pet.v3!.multipliers[id]=13500;pet.v3!.locks=[...g.COMBAT_STAT_IDS];pet.v3!.potentialRanks.emperor=7;p.pets!.owned=[pet,{...pet,petId:2,v3:g.copyPetV3Progress(pet.v3!)}];p.pets!.nextPetId=3;p.pets!.activePetId=null;const withBonus=g.computeCombatStats(p),without=g.computeCombatStats({...p,pets:{...p.pets!,owned:[]}});expect(withBonus.attack/without.attack).toBeCloseTo(1.03,5);p.pets!.activePetId=1;const owner=g.createPlayerCombatUnit(p),input=owner.activePet!;expect(input.skillSpiritCost).toBe(170);for(const id of g.COMBAT_STAT_IDS)expect(input.stats[id]).toBeGreaterThan(0);});
});
it('migrated purple late pet may advance to gold without any legacy node lookup failure',()=>{let p=adopt();delete p.pets!.rulesVersion;const pet=p.pets!.owned[0];delete pet.v3;pet.bloodStage=3;pet.periodIndex=2;pet.progress=0;p=g.migratePetsV3(p);p.pets!.owned[0].v3!.node=119;p.pets!.owned[0].v3!.blood=30;const r=act(p,{type:'v3Evolve',petId:1,protection:null,keep:[]});expect(r.ok).toBe(true);expect(()=>g.getPetYard(r.nextState)).not.toThrow();expect(g.getPetYard(r.nextState).owned[0].sources.representativeNode).toEqual({realmId:'yuanying',periodIndex:0,layer:10});});
it('qi pet pill has a learnable recipe and authoritative crafting consumes configured materials',()=>{let p=fixture();p.alchemy={...g.freshAlchemy(),rank:1,apprenticed:true};p.resources.herb=g.unitsToMicros(10000);p=fund(p,{yaodan_1:10,yaorou_1:100});const run=(intent:g.AlchemyIntent)=>{const r=g.replayAction(p,{kind:'growth',command:{type:'alchemy',intent,actionId:g.getAlchemy(p).actionId+1,quote:g.alchemyQuote(p,intent)}},seed);expect(r.ok).toBe(true);p=r.nextState;};run({type:'buyManual',recipeId:'qi_pet'});expect(g.getAlchemyPlan(p,'qi_pet')?.recipe).toMatchObject({herb:400,rent:50,materials:{yaodan_1:1,yaorou_1:10}});run({type:'craft',recipeId:'qi_pet',batches:1});expect(g.countUnlockedItem(p,'alchemy_qi_pet')).toBe(0);p=g.advanceAlchemyTime(p,g.ALCHEMY.batchDurationMs);run({type:'collect'});expect(g.countUnlockedItem(p,'alchemy_qi_pet')).toBeGreaterThanOrEqual(8);expect(g.countUnlockedItem(p,'yaodan_1')).toBe(9);});

it.each(g.PET_SPECIES)('V3 %s real battle: MP and cooldown remain valid through 10/20/30 rounds',species=>{
 const p=adopt(),pet=p.pets!.owned[0];pet.speciesId=species;pet.v3!.node=58;p.pets!.activePetId=1;
 const owner=g.createPlayerCombatUnit(p),enemy=g.createDummyCombatUnit(g.SKILL_CONFIG.dummies[0]);
 for(const unit of [owner,enemy]){unit.stats.health=1e8;unit.health=1e8;unit.stats.attack=1;unit.skills=[];if(unit.defenses)unit.defenses=[];}
 const battle=g.runBattle(owner,enemy,seed);expect(battle.totalRounds).toBe(30);expect(g.runBattle(owner,enemy,seed)).toEqual(battle);
 const casts=battle.logs.filter(l=>l.actor==='player~pet'&&l.kind==='cast');expect(casts).toHaveLength(30);expect(casts[0].skillName).toBe('灵兽普攻');expect(casts[1].skillName).not.toBe('灵兽普攻');
 const skillTurns=casts.flatMap((l,i)=>l.skillName==='灵兽普攻'?[]:[i]);for(let i=1;i<skillTurns.length;i++)expect(skillTurns[i]-skillTurns[i-1]).toBeGreaterThanOrEqual(2);
 for(const rounds of [10,20,30]){const logs=battle.logs.filter(l=>l.round<=rounds);expect(logs.some(l=>l.actor==='player~pet'&&l.kind==='cast')).toBe(true);for(const log of logs){const unit=log.units?.find(u=>u.id==='player~pet');if(unit){expect(unit.spirit).toBeGreaterThanOrEqual(0);expect(unit.spirit).toBeLessThanOrEqual(unit.maxSpirit);}}}
});

it('malformed preserved V2 archives reject before normalization',()=>{const p=adopt();p.pets!.v2Archive=[{...p.pets!.owned[0],v3:undefined,aptitudes:{attack:0,health:0,accuracy:0,crit:0,physicalResist:0,magicResist:0},blood:0,paidEssence:0}];expect(g.validPetSave(p)).toBe(true);p.pets!.v2Archive[0].nickname='x'.repeat(41);expect(g.validPetSave(p)).toBe(false);expect(()=>g.prepareCloudPlayerSave(p)).toThrow();});

describe('compact pet controls: grouped potential and automatic refinement',()=>{
 it('upgrades only active non-maxed potentials with one combined payment and rejects a replay',()=>{
  const p=fund(adopt(),{pet_potential:100});const v=p.pets!.owned[0].v3!;
  for(const stat of g.COMBAT_STAT_IDS.slice(0,8))v.multipliers[stat]=13500;
  v.potentialRanks={king:3,emperor:1,imperial:4};
  const king=g.petV3PotentialCost(v,'king'),emperor=g.petV3PotentialCost(v,'emperor');
  const action=g.createPetAction(p,{type:'v3PotentialAll',petId:1});const r=g.executePetAction(p,action);
  expect(r.ok).toBe(true);expect(r.nextState.pets!.owned[0].v3!.potentialRanks).toEqual({king:4,emperor:2,imperial:4});
  expect(r.detail?.cost.stones).toBe(king.stones+emperor.stones);expect(r.detail?.cost.items.pet_potential).toBe(king.pills+emperor.pills);
  expect(g.executePetAction(r.nextState,action).reason).toBe('stale_pet_action');
  expect(v.potentialRanks).toEqual({king:3,emperor:1,imperial:4});
 });
 it('grouped potentials skip maxed ranks, preserve dormant ranks and reject insufficient stock atomically',()=>{
  const p=fund(adopt(),{pet_potential:1});const v=p.pets!.owned[0].v3!;
  expect(act(p,{type:'v3PotentialAll',petId:1}).reason).toBe('pet_potential_ineligible');
  for(const stat of g.COMBAT_STAT_IDS)v.multipliers[stat]=13500;
  v.potentialRanks={king:7,emperor:1,imperial:2};const before=JSON.stringify(p);
  const fail=act(p,{type:'v3PotentialAll',petId:1});expect(fail.ok).toBe(false);expect(JSON.stringify(fail.nextState)).toBe(before);
  const r=act(fund(p,{pet_potential:100}),{type:'v3PotentialAll',petId:1});expect(r.ok).toBe(true);expect(r.nextState.pets!.owned[0].v3!.potentialRanks).toEqual({king:7,emperor:2,imperial:3});
  v.potentialRanks={king:7,emperor:7,imperial:7};expect(act(p,{type:'v3PotentialAll',petId:1}).reason).toBe('pet_potential_full');
 });
 it('automatic refinement continues beyond ten to gold/pity, charges actual iterations and requires an authoritative seed',()=>{
  const p=fund(adopt(),{pet_marrow:150});p.pets!.owned[0].bloodStage=4;
  const action=g.createPetAction(p,{type:'v3Refine',petId:1,quantity:100});
  expect(g.executePetAction(p,action).reason).toBe('pet_random_seed_required');const r=g.executePetAction(p,action,{},seed);
  expect(r.ok).toBe(true);expect(r.detail!.count).toBeGreaterThan(10);expect(r.detail!.count).toBeLessThanOrEqual(100);
  expect(r.detail!.stopReason).toBe('pet_new_gold');expect(g.petV3GoldCount(r.nextState.pets!.owned[0].v3!)).toBeGreaterThan(0);
  expect(g.countUnlockedItem(r.nextState,'pet_marrow')).toBe(150-r.detail!.count);
  expect(r.nextState.pets!.owned[0].v3!.refineCount).toBe(r.detail!.count);
  expect(g.petCommandSchema.safeParse({type:'v3Refine',petId:1,quantity:101}).success).toBe(false);
 });
 it('automatic refinement stops on exhausted stock without free rolls and handles all-locked pets',()=>{
  const p=fund(adopt(),{pet_marrow:2});p.pets!.owned[0].bloodStage=4;
  const r=act(p,{type:'v3Refine',petId:1,quantity:100});expect(r.ok).toBe(true);expect(r.detail!.count).toBe(2);expect(g.countUnlockedItem(r.nextState,'pet_marrow')).toBe(0);
  expect(r.nextState.pets!.owned[0].v3!.refineCount).toBe(2);expect(act(r.nextState,{type:'v3Refine',petId:1,quantity:100}).ok).toBe(false);
  const v=p.pets!.owned[0].v3!;for(const stat of g.COMBAT_STAT_IDS)v.multipliers[stat]=13500;v.locks=[...g.COMBAT_STAT_IDS];expect(act(p,{type:'v3Refine',petId:1,quantity:100}).reason).toBe('pet_all_locked');
 });
});

it('auto stops when a manually unlocked gold rolls gold again, and never overspends stones',()=>{
 const p=fund(adopt(),{pet_marrow:100}),v=p.pets!.owned[0].v3!;
 for(const stat of g.COMBAT_STAT_IDS)v.multipliers[stat]=13500;
 v.locks=g.COMBAT_STAT_IDS.filter(stat=>stat!=='speed');v.refineCount=99;
 const r=act(p,{type:'v3Refine',petId:1,quantity:100});expect(r.ok).toBe(true);expect(r.detail!.count).toBe(1);expect(r.detail!.stopReason).toBe('pet_new_gold');expect(r.nextState.pets!.owned[0].v3!.locks).toHaveLength(11);
 const q=fund(adopt(),{pet_marrow:10});q.pets!.owned[0].bloodStage=4;const cost=g.petV3RefineCost(q.pets!.owned[0].v3!,4).stones;q.resources.spiritStone=g.unitsToMicros(cost+1);
 const insufficient=act(q,{type:'v3Refine',petId:1,quantity:100});expect(insufficient.ok).toBe(true);expect(insufficient.detail!.count).toBe(1);expect(insufficient.nextState.resources.spiritStone).toBe(g.unitsToMicros(1));expect(g.countUnlockedItem(insufficient.nextState,'pet_marrow')).toBe(9);
});

it('灵兽报价不受 JSONB 嵌套对象键序影响，首次解灵成功，真实属性变化仍拒绝', () => {
  const p = adopt();
  const action = g.createPetAction(p, {type:'v3Dissolve',petId:1});
  const restored = JSON.parse(JSON.stringify(p, (_,value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.length-b.length || (a<b ? -1 : 1)))
      : value)) as g.PlayerState;
  expect(restored).toEqual(p);
  expect(g.createPetAction(restored,action.command).petQuote).toBe(action.petQuote);
  expect(g.executePetAction(restored,action,{},seed).ok).toBe(true);
  restored.pets!.owned[0].v3!.blood++;
  expect(g.executePetAction(restored,action,{},seed).reason).toBe('stale_pet_quote');
});
