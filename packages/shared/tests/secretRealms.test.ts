import {describe,it,expect} from 'vitest';
import * as g from '../index';
import {deepFreeze} from './deepFreeze';
const seed={keyLow:12,keyHigh:34};
function player(realm:g.RealmId='yuanying',period=0,layer=1){
 let p=g.createInitialPlayerState();p.realm={...p.realm,realmId:realm,periodIndex:period,layer};p.lifespan.base=g.getRealmConfig(realm).baseLifespan;
 p=g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1);p=g.applyDailyStaminaReset(p,100);
 for(const slot of g.EQUIPMENT_SLOT_IDS){p=g.addItem(p,`starter_${realm==='foundation'?2:3}_${slot}`).nextState;p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;}
 p.resources.wood=g.unitsToMicros(100000);p.resources.iron=g.unitsToMicros(100000);p.resources.spiritStone=g.unitsToMicros(100000);
 return p;
}
function challenge(p:g.PlayerState,id:Exclude<g.DailyRealmId,'tower'>,floor:number){const s=g.dailyRealmState(p);return g.executeDailyRealm(p,{type:'challenge',realmId:id,floor,day:s.day,serial:s.serial+1},seed);}
function tower(p:g.PlayerState,c:{type:'towerStart';floor:number}|{type:'flag'|'reveal'|'chord';cell:number}){const s=g.dailyRealmState(p);return g.executeDailyRealm(p,{...c,day:s.day,serial:s.serial+1},seed);}
describe('每日七境',()=>{
 it('准入、跳层、重放、跨日；旧档兼容且输入不可变',()=>{
  expect(g.dailyRealmsUnlocked(player('foundation',1))).toBe(false);expect(challenge(player('foundation',1),'ice',1).ok).toBe(false);
  const p=player();deepFreeze(p);expect(challenge(p,'ice',2).nextState).toBe(p);
  const r=challenge(p,'ice',1);expect(r.detail?.won).toBe(true);expect(challenge(r.nextState,'ice',1).ok).toBe(false);
  expect(g.executeDailyRealm(r.nextState,{type:'challenge',realmId:'ice',floor:2,day:100,serial:1},seed).ok).toBe(false);
  const tomorrow=g.applyDailyStaminaReset(r.nextState,101);expect(g.dailyRealmState(tomorrow).cleared).toEqual({});expect(challenge(tomorrow,'ice',1).detail?.won).toBe(true);
  expect(g.prepareCloudPlayerSave(r.nextState).state.dailyRealms).toEqual(r.nextState.dailyRealms);
 });
 it('四象六层准确掉落，六层后不能刷取，每个秘境独立',()=>{
  let p=player();const before=p.resources.spiritStone;
  for(const cfg of g.SECRET_REALM_DAILY.realms.slice(0,4)){
   for(let floor=1;floor<=6;floor++){const r=challenge(p,cfg.id as 'ice',floor);expect(r.detail?.won).toBe(true);p=r.nextState;}
   expect(g.countUnlockedItem(p,cfg.material3)).toBe(1);expect(g.countUnlockedItem(p,cfg.material6)).toBe(1);expect(challenge(p,cfg.id as 'ice',6).ok).toBe(false);
  }
  expect(g.resourceUnits(p.resources.spiritStone-before)).toBe(4*1950);expect(g.validPlayerSaveState(p)).toBe(true);
 });
 it('资源副本逐层扣费，失败不扣费且不前进，资源不足原子拒绝',()=>{
  let p=player();for(let f=1;f<=6;f++){p=challenge(p,'sha',f).nextState;p=challenge(p,'fu',f).nextState;}
  expect(g.resourceUnits(p.resources.wood)).toBe(92200);expect(g.resourceUnits(p.resources.iron)).toBe(87300);expect(g.countUnlockedItem(p,'secret_sha_pearl')).toBe(24);expect(g.countUnlockedItem(p,'secret_fu_stone')).toBe(6);
  const poor=player();poor.resources.wood=0;expect(challenge(poor,'sha',1).nextState).toBe(poor);
  const weak=player('foundation',2);weak.age=10000;const loss=challenge(weak,'sha',1);expect(loss.ok).toBe(true);expect(loss.detail?.won).toBe(false);expect(g.dailyRealmState(loss.nextState).cleared.sha).toBeUndefined();expect(g.resourceUnits(loss.nextState.resources.wood)).toBe(100000);
  const fu=challenge(weak,"fu",1);expect(fu.detail?.won).toBe(false);expect(fu.nextState.resources.iron).toBe(weak.resources.iron);
 });
 it('实际境界参考角色可通过对应三层/六层，使用共享战斗而非境界强制判胜',()=>{
  for(const [realm,period,limit] of [['foundation',2,3],['jindan',0,6]] as const){
   for(let floor=1;floor<=limit;floor++){let wins=0;for(let k=1;k<=30;k++){const p=player(realm,period,5);const r=g.runTeamBattle({allies:[g.createPlayerCombatUnit(p)],enemies:[g.createEnemyUnit(g.dailyRealmEnemy('ice',floor),0,{kind:'puppet'})]},{keyLow:k,keyHigh:34});if(r.winner==='player')wins++;}expect(wins,`${realm} floor ${floor}`).toBeGreaterThanOrEqual(27);}
  }
 });
});
describe('妖塔七七阵盘',()=>{
 it('首步九宫安全、标记可取消、数字与邻格一致、隐藏雷不出现在公开存档',()=>{
  let p=tower(player(),{type:'towerStart',floor:1}).nextState;
  p=tower(p,{type:'flag',cell:0}).nextState;expect(p.dailyRealms!.board!.flags).toEqual([0]);expect(tower(p,{type:'reveal',cell:0}).ok).toBe(false);
  p=tower(p,{type:'flag',cell:0}).nextState;p=tower(p,{type:'reveal',cell:24}).nextState;const b=p.dailyRealms!.board!;
  expect(b.mines).toHaveLength(5);expect(b.cells[24]).toBe(0);expect([24,...g.mineNeighbors(24)].some(c=>b.mines!.includes(c))).toBe(false);
  for(let i=0;i<49;i++)if(b.cells[i]>=0)expect(b.cells[i]).toBe(g.mineNeighbors(i).filter(n=>b.mines!.includes(n)).length);
  const publicP=g.publicDailyRealmPlayer(p);expect(publicP.dailyRealms!.board!.mines).toBeUndefined();expect(g.validPlayerSaveState(publicP)).toBe(true);expect(p.dailyRealms!.board!.mines).toHaveLength(5);
  expect(g.prepareCloudPlayerSave(p).state.dailyRealms).toEqual(p.dailyRealms);
 });
 it('触雷揭示、失败免费重试，重试不重复发奖',()=>{
  let p=tower(player(),{type:'towerStart',floor:1}).nextState;p=tower(p,{type:'reveal',cell:24}).nextState;
  p=tower(p,{type:'reveal',cell:p.dailyRealms!.board!.mines![0]}).nextState;expect(p.dailyRealms!.board!.status).toBe('lost');expect(p.dailyRealms!.board!.cells.filter(n=>n===-1)).toHaveLength(5);expect(g.countUnlockedItem(p,'pet_marrow')).toBe(0);
  expect(tower(p,{type:'towerStart',floor:1}).ok).toBe(true);
 });
 it('四层雷数、完整安全格判胜、1/3/5/7奖励且拒绝重领奖',()=>{
  let p=player();for(let f=1;f<=4;f++){
   p=tower(p,{type:'towerStart',floor:f}).nextState;p=tower(p,{type:'reveal',cell:24}).nextState;const mines=p.dailyRealms!.board!.mines!;expect(mines).toHaveLength([5,8,11,14][f-1]);
   for(let i=0;i<49;i++)if(!mines.includes(i)&&p.dailyRealms!.board!.cells[i]===-2)p=tower(p,{type:'reveal',cell:i}).nextState;
   expect(p.dailyRealms!.board!.status).toBe('won');expect(p.dailyRealms!.cleared.tower).toBe(f);expect(tower(p,{type:'towerStart',floor:f}).ok).toBe(false);
  }expect(g.countUnlockedItem(p,'pet_marrow')).toBe(16);expect(g.validPlayerSaveState(p)).toBe(true);
 });
 it('数字快速展开：标记数不足拒绝，正确标记展开安全邻格',()=>{
  let p=tower(player(),{type:'towerStart',floor:1}).nextState;p=tower(p,{type:'reveal',cell:24}).nextState;
  const b=p.dailyRealms!.board!,cell=b.cells.findIndex((n,i)=>n>0&&g.mineNeighbors(i).some(k=>b.cells[k]===-2&&!b.mines!.includes(k)));
  expect(cell).toBeGreaterThanOrEqual(0);expect(tower(p,{type:'chord',cell}).ok).toBe(false);
  for(const m of g.mineNeighbors(cell).filter(i=>b.mines!.includes(i)))p=tower(p,{type:'flag',cell:m}).nextState;
  const r=tower(p,{type:'chord',cell});expect(r.ok).toBe(true);expect(r.nextState.dailyRealms!.board!.status).not.toBe('lost');
  expect(g.mineNeighbors(cell).filter(i=>!b.mines!.includes(i)).every(i=>r.nextState.dailyRealms!.board!.cells[i]>=0)).toBe(true);
 });
 it('拒绝客户端注入种子、雷区、胜负与奖励',()=>{
  for(const key of ['mines','seed','won','reward'])expect(g.clientActionSchema.safeParse({kind:'dailyRealm',command:{type:'reveal',cell:0,day:100,serial:1,[key]:[]}}).success).toBe(false);
 });
});
describe('装备强化概率与保底',()=>{
 it('1—5级绿材，6—10级蓝材，保留灵石；无种子不结算',()=>{
  let p=player();p=g.addItem(p,'secret_sha_pearl',1).nextState;const iron=p.resources.iron,cost=g.getEquipmentEnhancePlan(p,'weapon')!;
  expect(g.enhanceEquipment(p,'weapon').ok).toBe(false);const r=g.enhanceEquipment(p,'weapon',seed);expect(r.detail?.success).toBe(true);expect(r.nextState.resources.iron).toBe(iron);expect(p.resources.spiritStone-r.nextState.resources.spiritStone).toBe(g.unitsToMicros(cost.spiritStone));expect(g.countUnlockedItem(r.nextState,'secret_sha_pearl')).toBe(0);
  r.nextState.equipmentSlots.weapon!.enhanceLevel=5;expect(g.getEquipmentEnhancePlan(r.nextState,'weapon')!.materialId).toBe('secret_fu_stone');
 });
 it('失败扣费不掉级，每败加10个百分点，100%必成后清零，保底随槽位保存',()=>{
  let p=player();p.equipmentSlots.weapon!.enhanceLevel=9;p=g.addItem(p,'secret_fu_stone',12).nextState;
  let fails=0;while(p.equipmentSlots.weapon!.enhanceLevel===9){const serial=(p.enhancementSerial??0)+1;let lo=1;while(g.keyedUniform(lo,34,serial)<.99)lo++;
   const before=p,cost=g.getEquipmentEnhancePlan(p,'weapon')!;const r=g.enhanceEquipment(p,'weapon',{keyLow:lo,keyHigh:34});expect(r.ok).toBe(true);p=r.nextState;
   if(!r.detail?.success){fails++;expect(p.equipmentSlots.weapon!.enhanceLevel).toBe(9);expect(g.getEquipmentEnhancePlan(p,'weapon')!.successRate).toBe(Math.min(100,20+fails*10));expect(p.resources.spiritStone).toBeLessThan(before.resources.spiritStone);}else expect(cost.successRate).toBe(100);
  }expect(fails).toBe(8);expect(p.enhancementPity!.weapon).toBe(0);expect(p.equipmentSlots.weapon!.enhanceLevel).toBe(10);expect(g.validPlayerSaveState(p)).toBe(true);
 });
});

it('强化11至20分档扣材，属性增长，换装继承且满级不可再扣',()=>{
 let p=player('yuanying',4);
 p.equipmentSlots.weapon!.enhanceLevel=10;
 p.resources.spiritStone=g.unitsToMicros(1000000);
 for(const id of ['secret_immortal_wood','secret_rainbow_stone'])p=g.addItem(p,id,5).nextState;
 for(let level=10;level<20;level++){
   const plan=g.getEquipmentEnhancePlan(p,'weapon')!;
   expect(plan.materialId).toBe(level<15?'secret_immortal_wood':'secret_rainbow_stone');
   expect(plan.multiplier).toBeGreaterThan(g.enhancementMultiplier(level));
   p.enhancementPity={weapon:9};
   const r=g.enhanceEquipment(p,'weapon',seed);
   expect(r.detail?.success).toBe(true);
   p=r.nextState;expect(p.equipmentSlots.weapon!.enhanceLevel).toBe(level+1);
 }
 expect(g.enhanceEquipment(p,'weapon',seed).nextState).toBe(p);
 p=g.addItem(p,'starter_2_weapon',1).nextState;
 p=g.equipGear(p,p.inventory.at(-1)!.instanceId).nextState;
 expect(p.equipmentSlots.weapon!.enhanceLevel).toBe(20);
 expect(g.validEquipmentSlots(p)).toBe(true);
 expect(g.enhancementMultiplier(20)).toBe(4.1);
});

describe('六器共鸣材料',()=>{
 it('首通赠珠仅限一次，跨日和失败不能重复领取，金丹无自选',()=>{
   const weak=player('foundation',2);weak.age=10000;
   expect(challenge(weak,'sha',1).nextState.shaFirstClearClaimed).toBeUndefined();
   let p=challenge(player('jindan',4),'sha',1).nextState;
   expect(g.countUnlockedItem(p,'secret_sha_pearl')).toBe(19);
   p=challenge(g.applyDailyStaminaReset(p,101),'sha',1).nextState;
   expect(g.countUnlockedItem(p,'secret_sha_pearl')).toBe(20);
   p=challenge(p,'sha',2).nextState;
   const c={type:'challenge',realmId:'sha',floor:3,choice:'secret_immortal_wood',day:101,serial:g.dailyRealmState(p).serial+1} as const;
   expect(g.executeDailyRealm(p,c,seed).nextState).toBe(p);
   expect(challenge(p,'sha',3).detail?.reward.items).toHaveLength(1);
 });
 it('元婴两境每天合计六份，按层独立自选，重复挑战不扣费',()=>{
   let p=player();
   for(const realmId of ['sha','fu'] as const)for(let floor=1;floor<=6;floor++){
     const choice=floor===3?'secret_rainbow_stone':floor===6?'secret_immortal_wood':undefined;
     const cmd={type:'challenge',realmId,floor,choice,day:100,serial:g.dailyRealmState(p).serial+1} as const;
     const r=g.executeDailyRealm(p,cmd,seed);expect(r.detail?.won).toBe(true);p=r.nextState;
     expect(g.executeDailyRealm(p,cmd,seed).nextState).toBe(p);
   }
   expect(g.countUnlockedItem(p,'secret_rainbow_stone')).toBe(2);
   expect(g.countUnlockedItem(p,'secret_immortal_wood')).toBe(4);
   expect(g.validPlayerSaveState(p)).toBe(true);
 });
});

describe('法宝秘境重置',()=>{
 const reset=(p:g.PlayerState,realmId:typeof g.ARTIFACT_REALM_IDS[number],resetNo:number)=>{
   const {day,serial}=g.dailyRealmState(p);
   return g.executeDailyRealm(p,{type:'reset',realmId,resetNo,day,serial:serial+1},seed);
 };
 it('四境分别扣费，重打恢复掉落并保留最高进度，次日刷新',()=>{
   let p=player();p.immortalFate=20;
   for(const id of g.ARTIFACT_REALM_IDS){
     expect(reset(p,id,1).ok).toBe(false);
     for(let n=1;n<=3;n++) p=challenge(p,id,n).nextState;
     const before=p;
     const r=reset(p,id,1);expect(r.ok).toBe(true);p=r.nextState;
     expect(p.resources.spiritStone).toBe(before.resources.spiritStone-g.unitsToMicros(2000));
     expect(p.immortalFate).toBe(before.immortalFate);
     expect(p.dailyRealms?.best?.[id]).toBe(3);
     expect(p.inventory).toEqual(before.inventory);
     const win=challenge(p,id,1);expect(win.detail?.won).toBe(true);
     p=win.nextState;
     expect(reset(p,id,1).ok).toBe(false);
     expect(reset({...p,immortalFate:4},id,2).ok).toBe(false);
     const second=reset(p,id,2);
     expect(second.ok).toBe(true);
     expect(second.nextState.immortalFate).toBe(p.immortalFate-5);
     expect(second.nextState.resources).toEqual(p.resources);
     p=challenge(second.nextState,id,1).nextState;
     expect(reset(p,id,3).ok).toBe(false);
     expect(g.validDailyRealmState(p.dailyRealms)).toBe(true);
   }
   expect(p.immortalFate).toBe(0);
   expect(g.dailyResetOffer(g.applyDailyStaminaReset(p,101),'ice')?.resetNo).toBe(1);
 });
 it('拒绝跨天、无余额、重复请求和非法秘境',()=>{
   const p=challenge(player(),'ice',1).nextState;
   const {day,serial}=g.dailyRealmState(p);
   const cmd={type:'reset',realmId:'ice',day,serial:serial+1,resetNo:1} as const;
   const done=g.executeDailyRealm(p,cmd,seed);
   expect(done.ok).toBe(true);
   expect(g.executeDailyRealm(done.nextState,cmd,seed).ok).toBe(false);
   expect(g.executeDailyRealm(g.applyDailyStaminaReset(p,101),cmd,seed).ok).toBe(false);
   for(const id of ['sha','fu','tower'])expect(reset(p,id as 'ice',1).ok).toBe(false);
   p.resources.spiritStone=g.unitsToMicros(1999);
   expect(reset(p,'ice',1).ok).toBe(false);
   expect(p.dailyRealms?.cleared.ice).toBe(1);
 });
});

describe('法宝秘境扫荡',()=>{
  const sweep=(p:g.PlayerState,id:typeof g.ARTIFACT_REALM_IDS[number])=>{
    const range=g.dailySweepOffer(p,id)!;
    const {day,serial}=g.dailyRealmState(p);
    return g.executeDailyRealm(p,{...range,day,serial:serial+1},seed);
  };
  const reset=(p:g.PlayerState,realmId:typeof g.ARTIFACT_REALM_IDS[number],resetNo:number)=>{
    const {day,serial}=g.dailyRealmState(p);
    return g.executeDailyRealm(p,{type:'reset',realmId,day,serial:serial+1,resetNo},seed).nextState;
  };
  it.each(g.ARTIFACT_REALM_IDS)('%s 两轮六层奖励、神通和手打相同，不另收费用',id=>{
    let p=player();p.immortalFate=5;
    for(let i=1;i<=6;i++)p=challenge(p,id,i).nextState;
    expect(g.dailySweepOffer(p,id)).toBeNull();
    for(const round of [1,2]){
      p=reset(p,id,round);
      const before=p;
      let manual=p;
      for(let i=1;i<=6;i++)manual=challenge(manual,id,i).nextState;
      const result=sweep(p,id);
      expect(result.ok).toBe(true);
      expect(result.detail).toMatchObject({realmId:id,sweepFrom:1,floor:6,won:true,reward:{spiritStones:1950}});
      expect(result.detail?.report).toBeUndefined();
      p=result.nextState;
      expect(p.resources).toEqual(manual.resources);
      expect(p.inventory).toEqual(manual.inventory);
      expect(p.artifacts.learned).toEqual(before.artifacts.learned);
      expect(p.immortalFate).toBe(before.immortalFate);
      expect(p.stamina).toEqual(before.stamina);
      expect(g.dailySweepOffer(p,id)).toBeNull();
      expect(g.validPlayerSaveState(p)).toBe(true);
      expect(g.prepareCloudPlayerSave(p).state.dailyRealms).toEqual(p.dailyRealms);
    }
  });
  it('仅扫本轮未领奖的层，第二轮新突破的层数可在第三轮扫荡',()=>{
    let p=player();p.immortalFate=5;
    for(let i=1;i<=3;i++)p=challenge(p,'ice',i).nextState;
    p=challenge(reset(p,'ice',1),'ice',1).nextState;
    expect(g.dailySweepOffer(p,'ice')).toMatchObject({from:2,floor:3});
    const r=sweep(p,'ice');
    expect(r.detail?.reward).toEqual({spiritStones:250,items:[{itemId:'secret_ice_soul',quantity:1}]});
    p=challenge(r.nextState,'ice',4).nextState;
    expect(p.dailyRealms?.cleared.ice).toBe(4);
    p=reset(p,'ice',2);
    expect(g.dailySweepOffer(p,'ice')).toMatchObject({from:1,floor:4});
    expect(g.dailySweepOffer(p,'fire')).toBeNull();
    expect(g.dailySweepOffer(g.applyDailyStaminaReset(p,101),'ice')).toBeNull();
  });
  it('拒绝首轮、非四境、跳层、跨日、重放。纳戒已满时灵石和进度一起回滚',()=>{
    let p=player();
    const action={type:'sweep',realmId:'ice',day:100,serial:1,from:1,floor:3} as const;
    expect(g.executeDailyRealm(p,action,seed).ok).toBe(false);
    for(let i=1;i<=3;i++)p=challenge(p,'ice',i).nextState;
    p=reset(p,'ice',1);
    const c={...action,serial:p.dailyRealms!.serial+1};
    for(const realmId of ['sha','fu','tower','fire'] as const){
      expect(g.executeDailyRealm(p,{...c,realmId:realmId as 'ice'},seed).ok).toBe(false);
    }
    for(const bad of [{from:2},{floor:6},{floor:2},{day:101}]){
      expect(g.executeDailyRealm(p,{...c,...bad},seed).nextState).toBe(p);
    }
    const done=sweep(p,'ice').nextState;
    expect(g.executeDailyRealm(done,c,seed).ok).toBe(false);
    expect(g.executeDailyRealm(done,{...c,serial:c.serial+1},seed).ok).toBe(false);
    p.inventory=p.inventory.filter(x=>x.itemId!=='secret_ice_soul');
    p=g.addItem(p,'starter_1_armor',g.inventoryCapacity(p)-g.occupiedSlots(p)).nextState;
    deepFreeze(p);
    const full=sweep(p,'ice');
    expect(full.reason).toBe('inventory_full');
    expect(full.nextState).toBe(p);
  });
});
