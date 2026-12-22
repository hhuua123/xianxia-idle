import {describe,expect,it} from 'vitest';
import * as g from '../index';
import {advanceCultivationV3} from '../engine/cultivationV3';
import {deepFreeze} from './deepFreeze';
const seed={keyLow:23,keyHigh:19};
function player(realmId:g.RealmId='jindan') {
  let p=g.createInitialPlayerState();
  p.realm={...p.realm,realmId,periodIndex:0,layer:10};
  p.lifespan.base=g.getRealmConfig(realmId).baseLifespan;
  p=g.enableManualTribulation(g.migrateCultivationRulesV2(g.migrateCultivationV3(p,1),1));
  p.mapProgress.lessons=[...g.GUIDE_MODULES];
  return g.applyDailyStaminaReset(p,100);
}
function action(p:g.PlayerState,command:g.PoolAction['command']):g.PoolAction {
  const s=g.spiritPoolState(p);
  return {kind:'spiritPool',serial:s.serial+1,day:s.day,command};
}
function doPool(p:g.PlayerState,c:g.PoolAction['command'],keyLow=23){
  const r=g.replayAction(p,action(p,c),{...seed,keyLow});
  expect(r.ok,r.reason).toBe(true);
  expect(g.validSpiritEyes(r.nextState.spiritEyes)).toBe(true);
  return r.nextState;
}
describe('天地灵池',()=>{
 it('金丹开放，仅接收意图，同轮跨日或重放均不发奖',()=>{
  const low=player('foundation');
  expect(g.replayAction(low,action(low,{type:'begin'}),seed).ok).toBe(false);
  const p=player();
  const start=action(p,{type:'begin'});
  expect(g.clientActionSchema.safeParse({...start,drops:9}).success).toBe(false);
  expect(g.requiresProgressionReceipt(start)).toBe(true);
  expect(g.requiresImmediateSync(start)).toBe(true);
  deepFreeze(p);
  const q=doPool(p,{type:'begin'});
  expect(q).toEqual(doPool(p,{type:'begin'}));
  expect(g.replayAction(q,action(q,{type:'begin'}),seed).ok).toBe(false);
  const c=action(q,{type:'choose',pick:0});
  expect(g.replayAction(doPool(q,c.command),c,seed).ok).toBe(false);
  const tomorrow=g.applyDailyStaminaReset(q,101);
  expect(g.replayAction(tomorrow,c,seed).ok).toBe(false);
  expect(g.spiritPoolState(tomorrow).round).toBeNull();
  expect(g.validPlayerSaveState(q)).toBe(true);
 });
 it('三、四、六身，每条线索有干扰项，合看唯一，答错可继续且当天不可重开',()=>{
  for(let key=1;key<=60;key++){
    let p=doPool(player(),{type:'begin'},key);
    for(const [i,count] of [3,4,6].entries()){
      const {clue,shapes}=p.spiritEyes!.round!;
      expect(shapes.length).toBe(count);
      expect(shapes.filter(v=>v.toes===clue.toes).length).toBeGreaterThan(1);
      expect(shapes.filter(v=>v.horns===clue.horns).length).toBeGreaterThan(1);
      const match=(v:typeof clue)=>v.toes===clue.toes&&v.horns===clue.horns;
      expect(shapes.filter(match)).toHaveLength(1);
      const pick=(shapes.findIndex(match)+(i===1?1:0))%count;
      p=doPool(p,{type:'choose',pick},key+i);
    }
    expect(p.spiritEyes).toMatchObject({drops:2,answers:[true,false,true],round:null});
    expect(g.replayAction(p,action(p,{type:'begin'}),seed).ok).toBe(false);
  }
 });
 it('30 次供奉合计 165 滴，重复升一级，圆满后不再扣费',()=>{
  let p=player();
  const offer={type:'offer'} as const;
  expect(g.replayAction(p,action(p,offer),seed).ok).toBe(false);
  p.spiritEyes={...g.spiritPoolState(p),drops:165};
  for(let i=1;i<=30;i++){
    const old=p.spiritEyes!, plan=g.offeringPlan(old);
    p=doPool(p,offer,i);
    expect(old.drops-p.spiritEyes!.drops).toBe(Math.min(6,i));
    expect(plan.choices.filter(id=>old.levels[id]+1===p.spiritEyes!.levels[id])).toHaveLength(1);
  }
  expect(p.spiritEyes).toMatchObject({drops:0,levels:{tower:6,heart:10,beast:10,auction:4}});
  p.spiritEyes!.drops=6;
  expect(g.replayAction(p,action(p,offer),seed).nextState).toBe(p);
  p.spiritEyes!.levels.tower++;
  expect(g.validPlayerSaveState(p)).toBe(false);
 });
 it('吞天噬界覆盖本人、灵宠与助战傀儡，不留复活或反击机会',()=>{
  let p=g.migrateQiEconomyV2(player(),1,true);
  p.qiV2!.rootTested=true;
  p=g.joinSect(p,'qingyun').nextState;
  p=g.executePetAction(p,g.createPetAction(p,{type:'starter',speciesId:'wolf'}),{},seed).nextState;
  p.pets!.activePetId=p.pets!.owned[0].petId;
  p.estate={...g.getEstate(p),puppet:{...g.getPuppet(p),drawing:'learned',
    units:[{grade:1,parts:Array(9).fill(10),duty:{kind:'battle'}}]}};
  const r=g.replayAction(p,action(p,{type:'provoke'}),seed);
  const report=(r.detail as {report:g.BattleResult}).report;
  const damage=report.logs.filter(l=>l.kind==='damage');
  expect(new Set(damage.map(l=>l.target)).size).toBe(3);
  expect(damage.every(l=>l.actor==='cloud_beast'&&l.skillName==='吞天噬界')).toBe(true);
  expect(damage[0].units!.filter(u=>!u.health)).toHaveLength(3);
 });
 it('全体秒杀，重伤独立于渡劫虚弱，跨日只重置挑衅次数',()=>{
  const p=player(), before=g.computeCombatStats(p);
  const c={type:'provoke'} as const;
  const result=g.replayAction(p,action(p,c),seed);
  const report=(result.detail as {report:g.BattleResult}).report;
  expect(report.winner).toBe('cloud_beast');
  expect(report.totalRounds).toBe(1);
  expect(report.logs.find(l=>l.skillName==='吞天噬界')?.player.health).toBe(0);
  const injured=result.nextState;
  expect(g.injuryMs(injured)).toBe(300000);
  expect(g.attemptManualTribulation(injured).reason).toBe('tribulation_weakness');
  const after=g.computeCombatStats(injured);
  for(const k of g.COMBAT_STAT_IDS)expect(after[k]).toBeCloseTo(before[k]*.1,5);
  expect(g.replayAction(injured,{kind:'commerce',command:{type:'bribe'}},seed).reason).toContain('重伤');
  expect(g.replayAction(injured,action(injured,c),seed).ok).toBe(false);
  const pending=advanceCultivationV3(injured,299999).next;
  expect(g.injuryMs(pending)).toBe(1);
  const clear=advanceCultivationV3(pending,1).next;
  expect(g.injuryMs(clear)).toBe(0);
  expect(g.computeCombatStats(clear)).toEqual(before);
  const second=doPool(clear,c);
  expect(g.injuryMs(second)).toBe(600000);
  const tomorrow=g.applyDailyStaminaReset(second,101);
  expect(g.spiritPoolState(tomorrow)).toMatchObject({provocations:0,remainingMs:600000});
  expect(g.injuryMs(doPool(advanceCultivationV3(tomorrow,600000).next,c))).toBe(300000);
 });
 it('破妄天瞳首探前锁雷，不泄露其余雷位，不可手动解封',()=>{
  for(const floor of [1,2,3,4])for(const level of [1,6]){
    const p=player(), s=g.dailyRealmState(p);
    p.dailyRealms={...s,cleared:{tower:floor-1}};
    p.spiritEyes=g.spiritPoolState(p);p.spiritEyes.levels.tower=level;
    const q=g.executeDailyRealm(p,{type:'towerStart',serial:1,day:s.day,floor},seed).nextState;
    const b=q.dailyRealms!.board!;
    expect(b.flags).toHaveLength(Math.min(level+1,g.SECRET_REALM_DAILY.towerMines[floor-1]));
    expect(g.executeDailyRealm(q,{type:'flag',serial:2,day:s.day,cell:b.flags[0]},seed).ok).toBe(false);
    const first=b.cells.findIndex((_,i)=>!b.flags.includes(i));
    const r=g.executeDailyRealm(q,{type:'reveal',serial:2,day:s.day,cell:first},seed).nextState;
    expect(r.dailyRealms!.board!.mines).toEqual(expect.arrayContaining(b.flags));
    const pub=g.publicDailyRealmPlayer(r);
    expect(pub.dailyRealms!.board!.mines).toBeUndefined();
    expect(g.validDailyRealmState(pub.dailyRealms)).toBe(true);
  }
 });
 it('斩心劫瞳按原强度乘算',()=>{
  const p=player();p.spiritEyes=g.spiritPoolState(p);
  for(const [level,expected] of [[1,[95,123.5,152]],[10,[50,65,80]]] as const){
    p.spiritEyes.levels.heart=level;
    expect(g.getDeepRetreatPlan(p).stages.map(s=>s.strength)).toEqual(expected);
  }
 });
 it('镇荒兽瞳每秒基础攻击，停手生效，金丹初期保留手动挑战、元婴可自动胜低境',()=>{
  const p=player();p.spiritEyes=g.spiritPoolState(p);
  const start=(p:g.PlayerState)=>g.executeSumeru(p,{type:'start',bossId:'jiao',petIds:[],serial:1},seed,1800000000000).nextState.sumeru!.session!;
  for(let n=1;n<=10;n++){
    p.spiritEyes.levels.beast=n;
    const s=start(p), b=g.simulateSumeru(s,[],1000);
    expect(b.autoHits).toBe(n);
    expect(b.playerDamage).toBe(n*s.formation.swordDamage);
    expect(b.combo+b.perfect+b.good).toBe(0);
    expect(g.simulateSumeru(s,[20,260,500,740,980],1000).autoHits).toBeUndefined();
    expect(g.simulateSumeru(s,[],45000).result).not.toBe('victory');
  }
  const high=player('yuanying');high.spiritEyes=g.spiritPoolState(high);high.spiritEyes.levels.beast=5;
  expect(g.simulateSumeru(start(high),[],45000).result).toBe('victory');
 });
 it.each([0,1,2,3,4])('蜃天幻瞳 %i 级按总价取整，一口价扣款、过期报价和地母石跨日存档',level=>{
  let p=g.migrateQiEconomyV2(player(),1,true);
  p.qiV2!.rootTested=true;
  p.resources.spiritStone=g.unitsToMicros(50000);
  p.estate={...g.getEstate(p),rank:1};
  const run=(op:g.AuctionIntent['op'],index=0,price=0)=>g.executeEstate(p,
    {type:'auction',op,index,price,day:p.sect.dayIndex},g.getEstate(p).revision,seed);
  p=run('open').nextState;
  const first=p.estate!.auction!.lots[0];
  p.spiritEyes=g.spiritPoolState(p);
  p.spiritEyes.levels.auction=level;
  const reduced=(n:number)=>Math.floor(n*(100-5*level)/100);
  expect(g.auctionCost(first,p)).toBe(reduced(first.step*15));
  const next=reduced(first.step*12);
  if(level)expect(run('batch',0,first.step*12).ok).toBe(false);
  const batch=run('batch',0,next);
  expect(batch.ok).toBe(true);
  p=batch.nextState;
  expect(p.estate!.auction!.lots[0].paid).toBe(reduced(first.step*11));
  p.sect.dayIndex++;
  p=run('open').nextState;
  const reserve=p.estate!.auction!.reserve!;
  expect(g.auctionQuote(reserve,p)).toMatchObject({buy:reduced(2250),lead:reduced(1650),
    next:reduced(1800),ceiling:reduced(3000),estimate:reduced(2250)});
  if(level)expect(run('buy',6,2250).ok).toBe(false);
  expect(run('buy',6,reduced(2250)-1).ok).toBe(false);
  const won=run('buy',6,reduced(2250));
  expect(won.ok).toBe(true);
  const q=won.nextState;
  expect(p.resources.spiritStone-q.resources.spiritStone).toBe(g.unitsToMicros(reduced(2250)));
  expect(q.estate!.paid).toBe(reduced(2250));
  expect(g.validPlayerSaveState(q)).toBe(true);
  expect(g.validEstate({...q.estate,paid:1441})).toBe(false);
  q.spiritEyes!.levels.auction=4;
  expect(g.auctionQuote(q.estate!.auction!.reserve!,q).buy).toBe(reduced(2250));
  expect(g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(q))).state.estate!.paid).toBe(reduced(2250));
 });
 it('蜃天幻瞳同步降低实际举牌价，并保留对手提前放弃跟价的效果',()=>{
  let p=g.migrateQiEconomyV2(player(),1,true);
  p.qiV2!.rootTested=true;
  p.resources.spiritStone=g.unitsToMicros(500000);
  const open=g.executeEstate(p,{type:'auction',op:'open',index:0,price:0,day:p.sect.dayIndex},g.getEstate(p).revision,seed);
  expect(open.ok).toBe(true);
  p=open.nextState;
  const lot=p.estate!.auction!.lots[0], price=g.nextBid(lot);
  const bid=(q:g.PlayerState,keyLow:number)=>g.executeEstate(q,{type:'auction',op:'bid',index:0,price:g.auctionQuote(lot,q).next,day:p.sect.dayIndex},g.getEstate(q).revision,{...seed,keyLow}).nextState.estate!.auction!.lots[0];
  const q=g.clonePlayerState(p);q.spiritEyes=g.spiritPoolState(q);q.spiritEyes.levels.auction=4;
  let wins=0;
  for(let i=1;i<=40;i++){
    const plain=bid(p,i),enchanted=bid(q,i);
    if(plain.status==='sold')expect(enchanted.status).toBe('sold');
    if(enchanted.status==='sold'&&plain.status==='open'){expect(enchanted.paid).toBe(Math.floor(price*.8));wins++;}
  }
  expect(wins).toBeGreaterThan(0);
 });
});
