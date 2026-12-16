import {describe,it,expect} from 'vitest';
import * as g from '../index';
const now=1800000000000,m=g.unitsToMicros,seed={keyLow:4,keyHigh:9};
function player(){
  const p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true);
  p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;
  p.qiV2!.rootTested=true;p.mapProgress.lessons=[...g.GUIDE_MODULES];
  p.resources.spiritStone=m(10000);
  return p;
}
function act(p:g.PlayerState,intent:g.EstateIntent){
  const r=g.replayAction(p,{kind:'growth',command:{type:'estate',intent,revision:g.getEstate(p).revision}},seed);
  expect(r.ok,r.reason).toBe(true);
  return r.nextState;
}
const offer=(p:g.PlayerState,op:g.AuctionIntent['op'],index=0,price=0):g.AuctionIntent=>({type:'auction',day:p.sect.dayIndex,index,price,op});
function villa(){
  let p=player();p.spiritArrayLevel=10;
  for(const id of g.CAVE_V2_IDS)p.caveFacilityLevels[id]=21;
  for(const id of ['wood','iron','herb'] as const)p.resources[id]=m(3000);
  p=act(p,{type:'promote',rank:1,site:'east',name:''});
  p=act(p,offer(p,'open'));
  const i=p.estate!.auction!.lots.length-1;
  p=act(p,offer(p,'star',i));
  p=act(p,offer(p,'batch',0,g.nextBid(p.estate!.auction!.lots[0])));
  const win=act(p,offer(p,'buy',i,2250));
  expect(win.resources.spiritStone).toBe(m(10000-win.estate!.paid!));
  expect(g.executeEstate(win,offer(win,'buy',i,2250),win.estate!.revision,seed).ok).toBe(false);
  return act(win,{type:'promote',rank:2,site:'west',name:'云山'});
}
describe('洞府志',()=>{
  it('新价与仓级、预留同步，保留旧版报价',()=>{
    const p=player();p.spiritArrayLevel=24;
    expect(g.getSpiritArrayUpgradePlan(p).cost).toEqual({wood:11664,iron:7776,herb:7776,spiritStone:1025});
    p.spiritArrayLevel=60;expect(g.getSpiritArrayUpgradePlan(p).cost).toBeNull();
  });
  it('旧营建委托不再接受，手工筹备条件保留',()=>{
    const p=player();
    expect(g.estateIntent.safeParse({type:'order',order:{},quote:''}).success).toBe(false);
    expect(g.estateNeeds(p)).toContain('田林矿药各达3级');
  });
  it('个人来信按进度送达，同一封只读一次，读档后保留',()=>{
    const p=player();p.realm.realmId='qi';
    const action={kind:'growth',command:{type:'readWorldLetter',id:'earthheart'}} as const;
    expect(g.replayAction(p,action,seed).ok).toBe(false);
    p.realm.realmId='foundation';
    expect(g.worldLetters(p).filter(x=>!x.read)).toHaveLength(2);
    const q=g.replayAction(p,action,seed).nextState;
    expect(g.replayAction(q,action,seed).nextState.readWorldLetters).toEqual(['earthheart']);
    expect(g.worldLetters(JSON.parse(JSON.stringify(q)))[0].read).toBe(true);
    expect(p.readWorldLetters).toBeUndefined();
    expect(g.validPlayerSaveState({...q,readWorldLetters:['earthheart','earthheart']})).toBe(false);
    expect(g.worldLetters(villa()).some(l=>l.id==='herbalist')).toBe(true);
  });
  it('药种门槛、首株即采、离线生长与禁止重复采收',()=>{
    let p=villa();
    const harvest={type:'harvest'} as const;
    expect(g.executeEstate(p,{type:'plant',crop:'ancient'},p.estate!.revision,seed).ok).toBe(false);
    p=act(act(p,{type:'plant',crop:'sunflower'}),harvest);
    expect(g.executeEstate(p,harvest,p.estate!.revision,seed).ok).toBe(false);
    p=act(p,{type:'discard',dew:'sunflower'});
    p=act(p,{type:'plant',crop:'lingzhi'});
    const time=g.cropTime('lingzhi');
    p=g.applyCultivationTime(p,time+1000,time-1).nextState;
    expect(g.executeEstate(p,harvest,p.estate!.revision,seed).ok).toBe(false);
    p=act(g.applyCultivationTime(p,1).nextState,harvest);
    expect(p.estate?.dew).toBe('lingzhi');
    expect(g.validPlayerSaveState(JSON.parse(JSON.stringify(p)))).toBe(true);
    expect(g.validEstate({...p.estate,growing:'lingzhi'})).toBe(false);
  });
  it('灵药仅限单炉与指定丹药，拒绝时留药，重试不重复点火',()=>{
    let p=g.joinSect(act(act(villa(),{type:'plant',crop:'sunflower'}),{type:'harvest'}),'qingyun').nextState;
    const recipeId='foundation_breakthrough';
    p.alchemy={...g.freshAlchemy(),rank:1,apprenticed:true,learnedRecipes:[recipeId]};
    p=g.addItem(g.addItem(p,'lingcao_2',26).nextState,'jingpo_2',3).nextState;
    const cmd=(batches:number)=>{
      const intent={type:'craft' as const,recipeId,batches,dew:'sunflower' as const};
      return {intent,actionId:1,quote:g.alchemyQuote(p,intent)};
    };
    expect(g.getAlchemyPlan(p,recipeId)?.reason).toBe('alchemy_material_missing');
    expect(g.getAlchemyPlan(p,'foundation_pet','sunflower')).toBeNull();
    expect(g.executeAlchemy(p,cmd(2),seed).ok).toBe(false);
    const result=g.executeAlchemy(p,cmd(1),seed);
    expect(result.ok).toBe(true);expect(result.nextState.estate?.dew).toBeNull();
    expect(g.executeAlchemy(result.nextState,cmd(1),seed).nextState).toEqual(result.nextState);
    expect(p.estate?.dew).toBe('sunflower');
  });
});

it('每日锁单、逐口竞价、重放与留席',()=>{
 let p=player();p.estate={...g.getEstate(p),rank:1};
 p=act(p,offer(p,'open'));
 const b=p.estate!.auction!,i=b.lots.length-1;
 expect(i).toBeGreaterThanOrEqual(2);expect(i).toBeLessThanOrEqual(5);
 expect(g.executeEstate(p,offer(p,'buy',i,2250),1,seed).ok).toBe(false);
 expect(g.executeEstate(p,offer(p,'open'),1,seed).ok).toBe(false);
 p=act(p,offer(p,'batch',0,g.nextBid(b.lots[0])));
 expect(p.estate?.auction?.lots[i].status).toBe('held');
 p.sect.dayIndex++;
 p=act(p,offer(p,'open'));
 expect(p.estate?.auction?.reserve?.status).toBe('held');
 expect(g.executeEstate(p,offer(p,'buy',6,1),p.estate!.revision,seed).ok).toBe(false);
 const balance=p.resources.spiritStone;
 for(let k=1800;k<=3000;k+=300){
   const a=offer(p,'bid',6,k),rev=p.estate!.revision;
   const q=act(p,a);
   expect(g.executeEstate(q,a,rev,seed).ok).toBe(false);
   expect(g.validEstate(JSON.parse(JSON.stringify(q.estate)))).toBe(true);
   if(q.estate!.paid){expect(q.resources.spiritStone).toBe(balance-m(k));return;}
   expect(q.resources.spiritStone).toBe(balance);
   expect(g.executeEstate(q,offer(q,'buy',6,2250),rev+1,seed).ok).toBe(false);
   p=q;
 }
 throw Error('封顶未成交');
});
it('丹方直接学习，普通拍品入库，同日不重抽',()=>{
 const seen=new Set<string>();
 for(let d=1;d<=24;d++){
   let p=player();p.sect.dayIndex=d;
   p=act(p,offer(p,'open'));
   const lots=p.estate!.auction!.lots;
   for(const [i,l] of lots.entries()){
     const cost=g.directPrice(l),balance=p.resources.spiritStone;
     if(balance<m(cost))break;
     seen.add(l.kind);
     const q=act(p,offer(p,'buy',i,cost));
     expect(q.resources.spiritStone).toBe(balance-m(cost));
     if(l.kind==='丹方')expect(g.knowsAlchemyRecipe(q,l.id)).toBe(true);
     else if(l.kind==='炼器图纸'){
       expect(g.knowsBlueprint(q,l.id)).toBe(false);
       const item=q.inventory.find(i=>i.itemId===g.BAG_RECIPES.find(r=>r.id===l.id)!.planId)!;
       expect(g.knowsBlueprint(g.learnBlueprint(q,item.instanceId).nextState,l.id)).toBe(true);
     }
     else expect(g.countUnlockedItem(q,l.id)-g.countUnlockedItem(p,l.id)).toBe(l.qty);
     p=q;
   }
 }
 expect([...seen]).toEqual(expect.arrayContaining(['装备','丹方','灵材','炼器图纸']));
});
it('练气散修可直接购买渡劫用的心魔丹，限购且不开放丹方',()=>{
 const p=player();p.realm.realmId='qi';
 const itemId='alchemy_foundation_demon';
 const buy=(s:g.PlayerState,n:number)=>{
   const intent={type:'buyPill',itemId,quantity:n} as const;
   return g.executeAlchemy(s,{intent,actionId:g.getAlchemy(s).actionId+1,quote:g.alchemyQuote(s,intent)},seed);
 };
 expect(g.getAlchemyShop(p).some(x=>x.itemId===itemId)).toBe(false);
 const q=buy(p,10);expect(q.ok).toBe(true);
 expect(g.countUnlockedItem(q.nextState,itemId)).toBe(10);
 expect(buy(q.nextState,1).ok).toBe(false);
});
it('炼器心得仅供已拜师者学习，秘境原料需要对应通关，精血按持有灵兽筛选',()=>{
 const kinds=new Set<string>();
 for(let day=1;day<=40;day++){
   const p=player();p.realm.realmId='jindan';p.sect.currentSectId='qingyun';p.sect.dayIndex=day;
   p.forging={...g.freshForging(),apprenticed:true};
   p.dailyRealms={...g.dailyRealmState(p),cleared:{ice:3}};
   let q=act(p,offer(p,'open'));
   const lots=q.estate!.auction!.lots;
   expect(lots.some(l=>l.kind==='灵兽精血')).toBe(false);
   for(const [i,l] of lots.entries()){
     const buy=l.kind==='炼器心得'||l.kind==='法宝材料';
     q=act(q,offer(q,buy?'buy':'skip',i,buy?g.directPrice(l):g.nextBid(l)));
     if(l.kind==='炼器心得')expect(q.forging!.manualRanks).toContain(Number(l.id));
     if(l.kind==='法宝材料')expect(g.countUnlockedItem(q,'secret_ice_soul')).toBe(1);
     kinds.add(l.kind);
   }
 }
 expect([...kinds]).toEqual(expect.arrayContaining(['炼器心得','法宝材料']));
});

it.each(g.BAG_RECIPES)('拍卖行按境界投放 $id，图纸在纳戒和已学习时均不重拍',r=>{
 let p=player();p.realm.realmId=r.realmId;p.lifespan.base=g.getRealmConfig(r.realmId).baseLifespan;
 p.resources.spiritStone=m(100000);
 for(let day=1;day<=40;day++){
   p.sect.dayIndex=day;
   p=act(p,offer(p,'open'));
   const lots=p.estate!.auction!.lots;
   for(const [i,l] of lots.entries()){
     if(l.kind==='炼器图纸')expect(g.BAG_RECIPES.find(b=>b.id===l.id)!.rank).toBeLessThanOrEqual(r.rank);
     if(l.id!==r.id){p=act(p,offer(p,'skip',i,g.nextBid(l)));continue;}
     const before=p.inventory.length;
     p=act(p,offer(p,'buy',i,g.directPrice(l)));
     expect(g.knowsBlueprint(p,r.id)).toBe(false);
     expect(p.inventory).toHaveLength(before+1);
     for(let n=1;n<=10;n++){
       if(n===6){
         const id=p.inventory.find(i=>i.itemId===r.planId)!.instanceId;
         p=g.learnBlueprint(p,id).nextState;
         expect(g.knowsBlueprint(p,r.id)).toBe(true);
         expect(p.inventory).toHaveLength(before);
       }
       p.sect.dayIndex++;
       p=act(p,offer(p,'open'));
       expect(p.estate!.auction!.lots.some(x=>x.id===r.id)).toBe(false);
     }
     return;
   }
 }
 throw new Error('图纸未上拍');
});
