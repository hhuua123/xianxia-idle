import { describe,it,expect } from 'vitest';
import { COMBAT_STAT_IDS } from '../types/combat';
import { qiV2Array, qiV2MinArray } from '../engine/qiV2Config';
import { PET_V3,newPetV3Progress,validPetV3Progress,refinePetV3,petV3RefineCost,evolvePetV3,trainPetV3,petV3Panel,petV3OwnerBonuses,petV3GoldCount,petV3PotentialCost,type PetV3Progress } from '../engine/petV3';
const base=()=>newPetV3Progress(1,()=>0);
const golden=(count:number):PetV3Progress=>{const p=base();for(const id of COMBAT_STAT_IDS.slice(0,count)){p.multipliers[id]=13500;p.locks.push(id);}return p;};
describe('approved pet V3 numerical rules',()=>{
 it('has exactly 11 independent descending probability buckets totaling 100%',()=>{
  for(const row of PET_V3.refineWeights){expect(row).toHaveLength(11);expect(row.reduce((a,b)=>a+b,0)).toBe(10000);row.slice(1).forEach((v,i)=>expect(v).toBeLessThan(row[i]));}
  expect(PET_V3.refineWeights.map(x=>x.at(-1))).toEqual([200,60,20,2]);
 });
 it('draws initial blood once in the proper interval',()=>{
  for(let g=1;g<=4;g++){expect(newPetV3Progress(g,()=>0).blood).toBe((g-1)*10+5);expect(newPetV3Progress(g,()=>.999).blood).toBe((g-1)*10+8);}
 });
 it('rejects invalid random sources and malformed state',()=>{
  for(const x of [-1,1,NaN,Infinity])expect(()=>newPetV3Progress(1,()=>x)).toThrow();
  expect(validPetV3Progress({...base(),locks:['attack','attack']},1)).toBe(false);
  expect(validPetV3Progress({...base(),node:60},1)).toBe(false);
 });
 it('keeps locked gold immutable and charges locks before the roll',()=>{
  const p=golden(5),snapshot=structuredClone(p);
  expect(petV3RefineCost(p,1).stones).toBe(450);
  const next=refinePetV3(p,1,()=>0);
  expect(p).toEqual(snapshot);expect(next.locks).toEqual(p.locks);
  for(const id of p.locks)expect(next.multipliers[id]).toBe(13500);
 });
 it('does not reset the fixed 100 counter on natural gold',()=>{
  const p={...base(),refineCount:38};const next=refinePetV3(p,1,()=>.9999);
  expect(petV3GoldCount(next)).toBe(11);expect(next.refineCount).toBe(39);
 });
 it('forces one new gold at 100 even if every natural draw is minimum',()=>{
  const next=refinePetV3({...golden(5),refineCount:99},4,()=>0);
  expect(petV3GoldCount(next)).toBe(6);expect(next.refineCount).toBe(100);
  expect(petV3RefineCost(next,4).pityRemaining).toBe(100);
 });
 it('guarantees all gold within 1100 when no natural draw wins',()=>{
  let p=base();for(let i=0;i<1100;i++)p=refinePetV3(p,4,()=>0);
  expect(petV3GoldCount(p)).toBe(11);expect(()=>petV3RefineCost(p,4)).toThrow('pet_all_locked');
 });
 it('allows a player to unlock and lose even a full-gold attribute',()=>{
  const p=golden(11);p.locks=p.locks.filter(id=>id!=='attack');
  const next=refinePetV3(p,1,()=>0);expect(next.multipliers.attack).toBe(8500);expect(petV3GoldCount(next)).toBe(10);
 });
 it('color evolution preserves node, blood, pity, potential ranks and chosen gold',()=>{
  const p={...golden(11),node:59,blood:10,refineCount:99,potentialRanks:{king:7,emperor:6,imperial:5}};
  const next=evolvePetV3(p,1,'king',COMBAT_STAT_IDS.slice(0,5));
  expect(next.node).toBe(59);expect(next.blood).toBe(10);expect(next.refineCount).toBe(99);expect(next.potentialRanks).toEqual(p.potentialRanks);
  expect(petV3GoldCount(next)).toBe(5);expect(next.multipliers.speed).toBe(9500);expect(petV3GoldCount(p)).toBe(11);
 });
 it('rejects insufficient blood, duplicate protections, and manufactured gold',()=>{
  expect(()=>evolvePetV3({...golden(11),node:59,blood:9},1,null,[])).toThrow();
  expect(()=>evolvePetV3({...golden(11),node:59,blood:10},1,'king',['attack','attack','attack','attack','attack'])).toThrow();
  expect(()=>evolvePetV3({...base(),node:59,blood:10},1,'king',COMBAT_STAT_IDS.slice(0,5))).toThrow();
 });
 it('major realm costs 10 source-realm pills and retains multipliers',()=>{
  const p={...golden(8),node:29};const result=trainPetV3(p,1,30);
  expect(result.qi).toBe(204);expect(result.pill).toBe('alchemy_qi_pet');expect(result.pillCount).toBe(10);expect(result.next.multipliers).toEqual(p.multipliers);
 });
 it('charges period pills and blocks exact owner/grade ceilings',()=>{
  const p={...base(),node:9};expect(trainPetV3(p,1,10)).toMatchObject({qi:170,pill:'alchemy_qi_pet',pillCount:10});
  expect(()=>trainPetV3(p,1,9)).toThrow('pet_owner_phase_blocked');
  expect(()=>trainPetV3({...p,node:59},1,129)).toThrow('pet_color_bottleneck');
  expect(trainPetV3({...p,node:119},4,129).qi).toBe(1050);
 });
 it.each([
  // First node, entry Qi, minimum array, first and last ordinary costs, nine-step total.
  [0,   0,   1,  41,  96,  616],
  [10,  170, 4,  48,  102, 677],
  [20,  170, 4,  55,  109, 738],
  [30,  204, 7,  73,  171, 1099],
  [40,  245, 10, 86,  183, 1209],
  [50,  275, 12, 98,  195, 1318],
  [60,  330, 15, 121, 280, 1806],
  [70,  390, 18, 155, 331, 2193],
  [80,  465, 21, 198, 395, 2673],
  [90,  550, 24, 248, 467, 3216],
  [100, 660, 27, 292, 525, 3674],
  [110, 780, 30, 285, 663, 4269],
  [120, 1050,35, 417, 892, 5892],
 ])('can finish the whole period starting at node %i on its entry array', (start,entry,level,first,last,total)=>{
  const quote=(node:number)=>trainPetV3({...base(),node},4,129);
  if(start>0){
   const step=quote(start-1);
   expect(step.qi).toBe(entry);
   expect(qiV2MinArray(step.qi)).toBe(level);
   expect(step.pillCount).toBe(10);
  }
  const costs=Array.from({length:9},(_,i)=>{
   const step=quote(start+i);
   expect(step.pill).toBeNull();
   expect(step.pillCount).toBe(0);
   expect(step.next.node).toBe(start+i+1);
   return step.qi;
  });
  expect(costs[0]).toBe(first);
  expect(costs[8]).toBe(last);
  expect(costs.reduce((sum,cost)=>sum+cost,0)).toBe(total);
  expect(costs.every((cost,i)=>Number.isSafeInteger(cost) && cost>(costs[i-1]??0) && cost<=qiV2Array(level).capacity)).toBe(true);
 });
 it('counts the strongest of eight matching contracts without an active flag',()=>{
  const p={...golden(8),node:120,potentialRanks:{king:7,emperor:7,imperial:7}};
  const wolves=petV3OwnerBonuses(Array.from({length:8},()=>({speciesId:'wolf' as const,progress:p})));
  const weak={...p,potentialRanks:{...p.potentialRanks,emperor:1}};
  for(const pair of [[weak,p],[p,weak]]) {
    const mixed=petV3OwnerBonuses([...pair.map(progress=>({speciesId:'wolf' as const,progress})),{speciesId:'turtle',progress:p}]);
    expect(mixed.attack).toBeCloseTo(.03);
    expect(mixed.magicResist).toBeCloseTo(.09);
  }
  expect(wolves.attack).toBeCloseTo(.03);expect(wolves.health).toBe(0);
  const turtles=petV3OwnerBonuses(Array.from({length:8},()=>({speciesId:'turtle' as const,progress:p})));
  expect(turtles.physicalResist).toBeCloseTo(.09);expect(turtles.magicResist).toBeCloseTo(.09);
 });
 it('every ordinary level improves all 11 attributes and late refinement recomputes growth',()=>{
  for(const node of [0,15,30,45,60,85,110,125]){
   const p={...base(),node};const a=petV3Panel(p,4,'wolf'),b=petV3Panel({...p,node:node+1},4,'wolf');
   for(const id of COMBAT_STAT_IDS)expect(b[id]).toBeGreaterThan(a[id]);
  }
  const p={...base(),node:20};const a=petV3Panel(p,1,'wolf');const b=petV3Panel({...p,multipliers:{...p.multipliers,attack:13500}},1,'wolf');expect(b.attack).toBeGreaterThan(a.attack);
 });
});

describe('independent review regressions',()=>{
 it('keeps the largest valid counter readable and blocks its next paid action',()=>{
  const p={...base(),refineCount:Number.MAX_SAFE_INTEGER-1};
  const next=refinePetV3(p,1,()=>0);
  expect(validPetV3Progress(next,1)).toBe(true);
  expect(()=>petV3RefineCost(next,1)).toThrow('pet_refine_count_overflow');
 });
 it('rejects invalid ranks before returning a potential price or host multiplier',()=>{
  const p=golden(8);p.potentialRanks.emperor=0;
  expect(()=>petV3PotentialCost(p,'emperor')).toThrow('pet_invalid_progress');
  expect(()=>petV3OwnerBonuses([{speciesId:'wolf',progress:p}])).toThrow('pet_invalid_progress');
 });
 it('does not alias nested arrays in cultivation previews',()=>{
  const p=base(),next=trainPetV3(p,1,1).next;
  next.multipliers.attack=13500;next.locks.push('attack');next.potentialRanks.king=7;
  expect(p.multipliers.attack).toBe(9500);expect(p.locks).toEqual([]);expect(p.potentialRanks.king).toBe(1);
 });
 it('matches the approved green wolf ordinary attack growth golden value',()=>{
  const p=base();p.multipliers.attack=13500;
  expect(petV3Panel({...p,node:1},1,'wolf').attack-petV3Panel(p,1,'wolf').attack).toBeCloseTo(.147744,9);
 });
 it('preserves precisely 8 or 11 golds with the corresponding protection',()=>{
  const p={...golden(11),node:119,blood:30};
  expect(petV3GoldCount(evolvePetV3(p,3,'emperor',COMBAT_STAT_IDS.slice(0,8)))).toBe(8);
  expect(petV3GoldCount(evolvePetV3(p,3,'imperial',COMBAT_STAT_IDS))).toBe(11);
 });
 it('guarantees the final unlocked attribute on the 100th roll',()=>{
  const p={...golden(10),refineCount:99};expect(petV3GoldCount(refinePetV3(p,4,()=>0))).toBe(11);
 });
});
