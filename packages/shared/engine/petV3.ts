import file from '../config/petsV3.json';
import { COMBAT_STAT_IDS, type CombatStatId, type CombatStats } from '../types/combat';
import { PET_REALMS, PET_SPECIES, type PetRealm, type PetSpecies } from '../types/pet';
import { deepFreeze } from './configValidate';
import { getRealmBaseAttributes } from './attributeConfig';
import { qiV2Array } from './qiV2Config';

export const PET_V3 = deepFreeze(file);
export type PetV3Potential = 'king' | 'emperor' | 'imperial';
export interface PetV3Progress {
  version: 3;
  trainingCredits?: number;
  node: number;
  blood: number;
  multipliers: Record<CombatStatId, number>;
  locks: CombatStatId[];
  refineCount: number;
  potentialRanks: Record<PetV3Potential, number>;
}
export type PetV3Random = () => number;
export const copyPetV3Progress = (p: PetV3Progress): PetV3Progress => ({...p,multipliers:{...p.multipliers},locks:[...p.locks],potentialRanks:{...p.potentialRanks}});
const statRecord = (value: number): CombatStats => Object.fromEntries(COMBAT_STAT_IDS.map(id => [id,value])) as CombatStats;
const whole = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const potentials = ['king','emperor','imperial'] as const;
export function petV3Node(node: number): {realmId: PetRealm; periodIndex: number; layer: number} {
  if (!whole(node,0,159)) throw new Error('pet_invalid_node');
  const realm = node < 30 ? 0 : node < 60 ? 1 : node < 110 ? 2 : 3;
  const local = node - PET_V3.realmStarts[realm];
  return {realmId:PET_REALMS[realm],periodIndex:Math.floor(local/10),layer:local%10+1};
}
function draw(random: PetV3Random) {
  const n=random();
  if (!Number.isFinite(n) || n<0 || n>=1) throw new Error('pet_invalid_random');
  return n;
}
export function newPetV3Progress(grade: number, random: PetV3Random): PetV3Progress {
  if (!whole(grade,1,4)) throw new Error('pet_invalid_grade');
  return {version:3,node:0,blood:10*(grade-1)+5+Math.floor(draw(random)*4),multipliers:statRecord(PET_V3.initialMultiplier),locks:[],refineCount:0,potentialRanks:{king:1,emperor:1,imperial:1}};
}
export function validPetV3Progress(p: PetV3Progress, grade: number): boolean {
  return !!p && (p.trainingCredits===undefined||whole(p.trainingCredits,0,9)) && p.version===3 && whole(grade,1,4) && whole(p.node,0,PET_V3.gradeCaps[grade-1]) &&
    whole(p.blood,0,grade*10) && whole(p.refineCount,0,Number.MAX_SAFE_INTEGER) &&
    !!p.multipliers && Object.keys(p.multipliers).length===11 && COMBAT_STAT_IDS.every(id=>PET_V3.multipliers.includes(p.multipliers[id])) &&
    Array.isArray(p.locks) && new Set(p.locks).size===p.locks.length && p.locks.every(id=>COMBAT_STAT_IDS.includes(id)&&p.multipliers[id]===13500) &&
    !!p.potentialRanks && Object.keys(p.potentialRanks).length===3 && potentials.every(id=>whole(p.potentialRanks[id],1,7));
}
export const petV3GoldCount = (p: PetV3Progress) => { checked(p,4);return COMBAT_STAT_IDS.filter(id=>p.multipliers[id]===13500).length; };
export const petV3Qualified = (p: PetV3Progress, tier: PetV3Potential) => petV3GoldCount(p)>=PET_V3.potentialThresholds[potentials.indexOf(tier)];
function checked(p: PetV3Progress, grade: number) { if(!validPetV3Progress(p,grade)) throw new Error('pet_invalid_progress'); }
export function petV3RefineCost(p: PetV3Progress,grade:number) {
  checked(p,grade);
  if(p.refineCount===Number.MAX_SAFE_INTEGER)throw new Error('pet_refine_count_overflow');
  if(p.locks.length===11) throw new Error('pet_all_locked');
  return {stones:Math.ceil(PET_V3.refineStones[grade-1]*(10000+PET_V3.lockSurchargeBp*p.locks.length)/10000),marrow:1,pityRemaining:PET_V3.pityInterval-p.refineCount%PET_V3.pityInterval};
}
/** Only call from a paid authoritative operation. Quotes must use petV3RefineCost. */
export function refinePetV3(p: PetV3Progress,grade:number,random:PetV3Random):PetV3Progress {
  petV3RefineCost(p,grade);
  const unlocked=COMBAT_STAT_IDS.filter(id=>!p.locks.includes(id));
  const nonGold=unlocked.filter(id=>p.multipliers[id]!==13500);
  const eligible=nonGold.length?nonGold:unlocked;
  const forced=(p.refineCount+1)%PET_V3.pityInterval===0?eligible[Math.floor(draw(random)*eligible.length)]:undefined;
  const multipliers={...p.multipliers};
  for(const id of unlocked){
    if(id===forced){multipliers[id]=13500;continue;}
    const roll=Math.floor(draw(random)*10000);let cumulative=0;
    const index=PET_V3.refineWeights[grade-1].findIndex(weight=>(cumulative+=weight)>roll);
    multipliers[id]=PET_V3.multipliers[index];
  }
  return {...p,multipliers,locks:COMBAT_STAT_IDS.filter(id=>multipliers[id]===13500),refineCount:p.refineCount+1,potentialRanks:{...p.potentialRanks}};
}
export function evolvePetV3(p:PetV3Progress,grade:number,protection:PetV3Potential|null,keep:readonly CombatStatId[]) {
  checked(p,grade);
  if(grade===4)throw new Error('pet_terminal');
  if(p.node!==PET_V3.gradeCaps[grade-1]||p.blood!==grade*10)throw new Error('pet_evolution_incomplete');
  const required=protection===null?0:PET_V3.potentialThresholds[potentials.indexOf(protection)];
  if(required===undefined||keep.length!==required||new Set(keep).size!==keep.length||keep.some(id=>!COMBAT_STAT_IDS.includes(id)||p.multipliers[id]!==13500))throw new Error('pet_invalid_protection');
  const multipliers=statRecord(PET_V3.initialMultiplier);for(const id of keep)multipliers[id]=13500;
  return {...p,multipliers,locks:[...keep],potentialRanks:{...p.potentialRanks}};
}
export function trainPetV3(p:PetV3Progress,grade:number,ownerNode:number) {
  checked(p,grade);
  if(!whole(ownerNode,0,159))throw new Error('pet_owner_realm_required');
  if(p.node>=PET_V3.gradeCaps[grade-1])throw new Error('pet_color_bottleneck');
  if(p.node+1>ownerNode)throw new Error('pet_owner_phase_blocked');
  const from=petV3Node(p.node),to=petV3Node(p.node+1);
  const realm=PET_REALMS.indexOf(to.realmId),level=[15,25,40,to.periodIndex===0?50:60][realm];
  const C=qiV2Array(level).capacity;
  const major=from.realmId!==to.realmId,period=major||from.periodIndex!==to.periodIndex;
  const percent=major?80:period?50:12+2*(from.layer-1)+2*from.periodIndex;
  return {next:{...copyPetV3Progress(p),node:p.node+1,trainingCredits:Math.max(0,(p.trainingCredits??0)-1)},qi:(p.trainingCredits??0)>0?0:Math.ceil(C*percent/100),pill:period?`alchemy_${from.realmId}_pet`:null,pillCount:period?10:0};
}
export function petV3PotentialCost(p:PetV3Progress,tier:PetV3Potential){
  checked(p,4);if(!potentials.includes(tier))throw new Error('pet_invalid_potential');
  if(!petV3Qualified(p,tier))throw new Error('pet_potential_ineligible');
  const rank=p.potentialRanks[tier];
  if(rank>=7)throw new Error('pet_potential_full');
  return {pills:PET_V3.potentialPills[rank-1],stones:PET_V3.potentialStones[rank-1]*[1,2,4][potentials.indexOf(tier)]};
}
/** One atomic payment upgrades each eligible, non-maxed potential; dormant ranks stay intact. */
export function petV3PotentialGroupCost(p:PetV3Progress) {
  checked(p,4);
  if(!petV3Qualified(p,'king'))throw new Error('pet_potential_ineligible');
  const tiers=potentials.filter(t=>petV3Qualified(p,t)&&p.potentialRanks[t]<7);
  if(!tiers.length)throw new Error('pet_potential_full');
  let pills=0,stones=0;
  for(const tier of tiers){const cost=petV3PotentialCost(p,tier);pills+=cost.pills;stones+=cost.stones;}
  return {tiers,pills,stones};
}
export function petV3EmperorBonus(p:PetV3Progress,species:PetSpecies){
  checked(p,4);if(!PET_SPECIES.includes(species))throw new Error('pet_unknown_species');
  if(!petV3Qualified(p,'emperor'))return {stat:PET_V3.potentialStats[species][1],fraction:0};
  const realm=PET_REALMS.indexOf(petV3Node(p.node).realmId),stat=PET_V3.potentialStats[species][1];
  return {stat,fraction:PET_V3.potentialEffectsBp.emperor[p.potentialRanks.emperor-1]/10000*PET_V3.potentialRealmBp[realm]/10000*(stat==='defense'?3:1)};
}
/** All owned pets qualify. Only the strongest contract per attribute takes effect. */
export function petV3OwnerBonuses(pets:readonly {speciesId:PetSpecies;progress:PetV3Progress}[]) {
  const result=statRecord(0);
  for(const pet of pets){const {stat,fraction}=petV3EmperorBonus(pet.progress,pet.speciesId);
    if(stat==='defense'){result.physicalResist=result.magicResist=Math.max(result.physicalResist,fraction);}
    else if(stat==='attack'||stat==='health')result[stat]=Math.max(result[stat],fraction);
  }return result;
}
function standardGrowth(node:number,id:CombatStatId){
  const current=getRealmBaseAttributes(petV3Node(node));
  if(id==='health')return {base:220,delta:current.health*.55-220};
  if(id==='attack')return {base:18.24,delta:current.attack*.38-18.24};
  let delta=0;
  for(let n=1;n<=node;n++){
    const from=petV3Node(n-1),to=petV3Node(n),r=PET_REALMS.indexOf(to.realmId);
    delta+=PET_V3.otherGrowth[id][r]*(from.realmId!==to.realmId?10:from.periodIndex!==to.periodIndex?3:1);
  }return {base:PET_V3.otherBase[id],delta};
}
export function petV3Panel(p:PetV3Progress,grade:number,species:PetSpecies):CombatStats {
  checked(p,grade);if(!PET_SPECIES.includes(species))throw new Error('pet_unknown_species');
  const result=statRecord(0),bonus=statRecord(0),realm=PET_REALMS.indexOf(petV3Node(p.node).realmId);
  const add=(stat:string,bp:number)=>{if(stat==='defense'){bonus.physicalResist+=bp/10000;bonus.magicResist+=bp/10000;}
    else if(COMBAT_STAT_IDS.includes(stat as CombatStatId))bonus[stat as CombatStatId]+=bp/10000;};
  for(const effect of PET_V3.bloodEffects[species].slice(0,Math.floor(p.blood/10)))add(String(effect[0]),Number(effect[1]));
  for(const tier of ['king','imperial'] as const)if(petV3Qualified(p,tier)){
    const stat=PET_V3.potentialStats[species][tier==='king'?0:2];
    add(stat,PET_V3.potentialEffectsBp[tier][p.potentialRanks[tier]-1]*PET_V3.potentialRealmBp[realm]/10000);
  }
  for(const id of COMBAT_STAT_IDS){const {base,delta}=standardGrowth(p.node,id),m=p.multipliers[id]/10000,qw=PET_V3.qualityBp[grade-1]/10000*PET_V3.speciesWeightsBp[species][id]/10000;
    result[id]=( ['crit','accuracy','critResist','evade'].includes(id)?base+qw*m*delta:qw*(base+m*delta))*(1+bonus[id]);
  }return result;
}
for(const weights of PET_V3.refineWeights)if(weights.length!==11||weights.reduce((a,b)=>a+b,0)!==10000)throw new Error('Invalid pet V3 weights');

export function petV3OwnerNode(realm:{realmId:string;periodIndex:number;layer:number}) {
 const index=PET_REALMS.findIndex(id=>id===realm.realmId);
 return index<0?-1:PET_V3.realmStarts[index]+realm.periodIndex*10+realm.layer-1;
}
/** Growth aptitude shown to players: ordinary per-layer growth, without hidden multiplier. */
export function petV3Aptitudes(p:PetV3Progress,grade:number,species:PetSpecies):CombatStats {
 checked(p,grade);const realm=petV3Node(p.node),r=PET_REALMS.indexOf(realm.realmId);
 const from=standardGrowth(PET_V3.realmStarts[r],'health'),next=standardGrowth(PET_V3.realmStarts[r]+1,'health');
 const atk0=standardGrowth(PET_V3.realmStarts[r],'attack'),atk1=standardGrowth(PET_V3.realmStarts[r]+1,'attack');
 return Object.fromEntries(COMBAT_STAT_IDS.map(id=>[id,(id==='health'?next.delta-from.delta:id==='attack'?atk1.delta-atk0.delta:PET_V3.otherGrowth[id][r])*PET_V3.qualityBp[grade-1]/10000*PET_V3.speciesWeightsBp[species][id]/10000*p.multipliers[id]/10000])) as CombatStats;
}
