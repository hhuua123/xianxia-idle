import * as g from '../packages/shared/index';
import assert from 'node:assert/strict';
const now = 1800000000000;
const realms=['qi','foundation','jindan'] as const;
function build(id: typeof realms[number], sectId:g.SectId, period=2, layer=5, gear=true){
  let p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true);
  p.realm={...p.realm,realmId:id,periodIndex:period,layer};
  p.lifespan.base=g.getRealmConfig(id).baseLifespan;
  p=g.joinSect(p,sectId).nextState;
  assert.equal(p.sect.currentSectId,sectId);
  for(const slot of gear?['weapon','armor','helm','boots','necklace','ring']:[]){
    const add=g.addItem(p,'commerce_'+id+'_'+slot); assert(add.ok);
    const eq=g.equipGear(add.nextState,add.nextState.inventory.at(-1)!.instanceId);assert(eq.ok);
    p=eq.nextState;
  }
  const cap=g.getQiRealmCaps(p).root;
  for(const k of Object.keys(p.spiritRoots.stages) as (keyof typeof p.spiritRoots.stages)[]) p.spiritRoots.stages[k]=cap;
  const slots=g.getSkillCapacity(p);
  const skills=g.GONGFA.filter(s=>s.sectId===sectId&&g.meetsGongfaRealm(id,s.forms[0].realmGate));
  for(const s of skills){
    const level=s.forms[0].maxLevel;
    p.skills.learned[s.id]={level,manualTier:s.manualTier};
    p.sect.manuals[s.id]={sectId,level,cultivationMicro:0};
    p.daoCodex.push(s.id+':'+s.manualTier);
  }
  const ids=(c:string,n:number)=>skills.filter(s=>s.category===c).slice(-n).reverse().map(s=>s.id);
  p.skills.originSkillId=ids('origin',1)[0];p.skills.activeSkillIds=ids('attack',slots.attack);p.skills.passiveSkillIds=ids('defense',slots.defense);
  assert(g.validLoadoutState(p));
  return p;
}
// Repeat with pnpm --filter @xianxia/server exec tsx ../../scripts/sword-arena-balance.ts
// Each matchup starts from the same snapshot, without pets, artifacts or gear enhancement.
const samples=64;
for(const id of realms){
  for (const [period,layer,gear] of [[0,1,true],[2,5,false],[2,5,true],[2,10,true]] as const) {
    const rows=g.SECT_IDS.map(sectId=>{
      const p=build(id,sectId,period,layer,gear);
      assert(Object.values(p.equipmentSlots).every(slot=>!slot || !slot.enhanceLevel));
      return g.SECT_IDS.map(foe=>{
        let wins=0;
        for(let k=0;k<samples;k++){
          const result=g.challengeSwordArena(p,foe,{keyLow: k*79+1,keyHigh:k+5},id);
          assert(result.ok);
          if(result.detail.won) wins++;
        }
        return wins/samples;
      });
    });
    const rates=rows.flat();
    const mean=rates.reduce((s,n)=>s+n,0)/rates.length;
    console.log(id,period,layer,gear?'full':'bare', {mean:mean.toFixed(3),min:Math.min(...rates),max:Math.max(...rates)});
    if(period===2 && layer===5 && gear){
      console.table(rows.map((r,i)=>Object.fromEntries([['sect',g.SECT_IDS[i]],...r.map((n,k)=>[g.SECT_IDS[k],Math.round(n*100)])])));
      assert(Math.min(...rates)>0.25 && mean>0.55 && mean<0.95);
    }
    if(!period || !gear) assert(mean<0.4);
  }
}
