import { describe, expect, it } from 'vitest';
import * as g from '../index';

const seed={keyLow:12,keyHigh:34};
const recipeId='yuanying_weapon';
function smith(){
  let p=g.createInitialPlayerState();
  p.realm.realmId='yuanying';
  p.lifespan.base=g.getRealmConfig('yuanying').baseLifespan;
  p=g.joinSect(p,'qingyun').nextState;
  p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);
  p.resources.iron=g.unitsToMicros(10000);
  p.resources.spiritStone=g.unitsToMicros(10000);
  p.forging={...g.freshForging(),rank:3,apprenticed:true};
  for(const m of g.FORGING.recipes.find(r=>r.id===recipeId)!.materials)
    p=g.addItem(p,m.itemId,m.quantity).nextState;
  p=g.addItem(p,'xuanhuo_cauldron').nextState;
  p.inventory.at(-1)!.itemId=g.vessels.forging[3];
  p=g.addItem(p,'soul_sand_mo_4',15).nextState;
  p=g.addItem(p,'soul_sand_shou_1',120).nextState;
  return p;
}
function forge(p:g.PlayerState,intent:g.ForgingIntent,quote=g.forgingQuote(p,intent)){
  return g.executeForging(p,{actionId:g.getForging(p).actionId+1,intent,quote},seed);
}

describe('铸魂砂',()=>{
  it('每本两系，每阶四系，掉落数量按普通、精英、守关分别计算',()=>{
    const ids=new Set<string>();
    for(const cfg of g.SECRET_REALMS){
      const pool=g.mapSandItems(cfg.id,cfg.requiredRealm);
      expect(pool).toHaveLength(2);
      for(const {itemId,grade} of pool){
        ids.add(itemId);
        expect(g.getItemConfig(itemId)).toMatchObject({realmGrade:grade,category:'material',stackable:true});
      }
      for(const [kind,n] of [['normal',1],['elite',2],['boss',3]] as const){
        expect(g.rollSand(cfg.id,cfg.requiredRealm,kind,()=>0)).toEqual([{itemId:pool[0].itemId,quantity:4*n}]);
        expect(g.rollSand(cfg.id,cfg.requiredRealm,kind,()=>0.999)).toEqual([{itemId:pool[1].itemId,quantity:8*n}]);
      }
    }
    expect(ids.size).toBe(16);
    const p=smith(),cfg=g.SECRET_REALMS[0];
    p.mapProgress.currentMapNodeId=cfg.id;
    for(const [step,n] of [[9,2],[29,3]]){
      p.mapProgress.realms[cfg.id].exploration=step;
      const drop=g.exploreSecretRealm(p,cfg.id,seed).detail!.reward.items.filter(m=>ids.has(m.itemId));
      expect(drop).toHaveLength(1);
      expect(drop[0].quantity).toBeGreaterThanOrEqual(4*n);
      expect(drop[0].quantity).toBeLessThanOrEqual(8*n);
    }
  });
  it('只要求元婴六器，按器灵值加权，完整覆盖四种偏向',()=>{
    const p=smith();
    for(const r of g.forgingRecipes) expect(!!g.getForgingPlan(p,r.id)?.sand).toBe(!!r.slot&&r.realmId==='yuanying');
    expect(g.sandPlan(p)).toMatchObject({valid:true,total:240,mix:[120,0,0,120]});
    expect(g.soulBonuses([60,60,60,60])).toEqual({attack:100,crit:0.15,speed:0.25,evade:0.1625,spirit:3,qiRecovery:0.2,health:750,physicalResist:0.35,magicResist:0.35});
  });
  it('报价绑定配方，缺少、超投、锁定与伪造数量均不扣费',()=>{
    const p=smith(),sand=g.sandPlan(p).counts;
    const craft={type:'craft' as const,recipeId,sand};
    const before=structuredClone(p);
    const quote=g.forgingQuote(p,craft);
    for(const n of [-1,1.5,14,16,241]){
      const changed=sand.slice();changed[3]=n;
      expect(forge(p,{...craft,sand:changed})).toMatchObject({ok:false,nextState:p});
    }
    expect(forge(p,{...craft,sand:sand.slice(1)}).ok).toBe(false);
    expect(forge(p,{type:'craft',recipeId}).ok).toBe(false);
    expect(forge(p,{...craft,sand:sand.map(()=>0)},quote).reason).toBe('stale_forging_quote');
    expect(p).toEqual(before);
    p.inventory.at(-1)!.locked=true;
    expect(forge(p,craft)).toMatchObject({ok:false,nextState:p,reason:'forging_sand_missing'});
  });
  it('开炉扣砂，出炉读档、穿戴和洗练均保留配比，战斗属性计入加成',()=>{
    const p=smith();
    const started=forge(p,{type:'craft',recipeId,sand:g.sandPlan(p).counts}).nextState;
    const mix=[120,0,0,120];
    expect(started.forging?.job?.soulMix).toEqual(mix);
    expect(g.sandPlan(started).total).toBe(0);
    const loaded=g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(started))).state;
    const done=g.advanceForgingTime(loaded,g.FORGING.durationMs);
    const gear=done.inventory.at(-1)!;
    expect(gear.soulMix).toEqual(mix);
    const worn=g.equipGear(done,gear.instanceId).nextState;
    expect(worn.equipmentSlots.weapon?.soulMix).toEqual(mix);
    const plain=g.clonePlayerState(worn);
    delete plain.equipmentSlots.weapon!.soulMix;
    expect(g.computeCombatStats(worn).health-g.computeCombatStats(plain).health).toBeCloseTo(1500);
    const base = g.getEquipmentStatContribution(gear.itemId,0,gear.forgedRolls).base;
    expect(g.getEquipmentStatContribution(gear.itemId,0,gear.forgedRolls,mix).base.attack).toBeCloseTo(base.attack!+200);
    // 青云宗主修功法额外提升攻击 4%。
    expect(g.computeCombatStats(worn).attack-g.computeCombatStats(plain).attack).toBeCloseTo(208);
    const polished=forge(g.addItem(worn,'refine_stone').nextState,{type:'refine',instanceId:gear.instanceId});
    expect(polished.ok).toBe(true);
    const saved=g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(polished.nextState))).state;
    expect(saved.equipmentSlots.weapon?.soulMix).toEqual(mix);
    saved.equipmentSlots.weapon!.soulMix![0]++;
    expect(g.validPlayerSaveState(saved)).toBe(false);
  });
});
