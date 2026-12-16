import {describe,it,expect} from 'vitest';
import * as g from '../index';
const seed={keyLow:4,keyHigh:9};
function player(){let p=g.createInitialPlayerState();p.realm.realmId='foundation';p=g.joinSect(p,'qingyun').nextState;p.alchemy={...g.freshAlchemy(),rank:1,apprenticed:true};p.resources.spiritStone=g.unitsToMicros(100000);p.resources.herb=g.unitsToMicros(10000);for(const id of ['lingcao_1','jingpo_1','lingcao_2','jingpo_2'])p=g.addItem(p,id,100).nextState;return p;}
function act(p:g.PlayerState,intent:g.AlchemyIntent){return {kind:'growth' as const,command:{type:'alchemy' as const,intent,actionId:g.getAlchemy(p).actionId+1,quote:g.alchemyQuote(p,intent)}};}
function run(p:g.PlayerState,intent:g.AlchemyIntent){return g.replayAction(p,act(p,intent),seed);}
describe('丹方与长老限售',()=>{
 it('练气可在宗门炼丹师处直接购买30颗启灵通窍丹，次日恢复',()=>{
  const p=player();p.realm.realmId='qi';p.alchemy=g.freshAlchemy();
  const buy=(state:g.PlayerState,quantity:number)=>run(state,{type:'buyPill',itemId:'alchemy_qi_pet',quantity});
  const full=buy(p,30).nextState;
  expect(g.countUnlockedItem(full,'alchemy_qi_pet')).toBe(30);
  expect(full.resources.spiritStone).toBe(p.resources.spiritStone-g.unitsToMicros(1500));
  expect(g.validAlchemy(full)).toBe(true);
  expect(buy(full,1)).toMatchObject({ok:false,nextState:full});
  full.sect.dayIndex++;expect(buy(full,30).ok).toBe(true);
 });
 it('没有公共丹方；购买一次掌握标准方，重复购买不扣钱',()=>{
  const p=player();expect(run(p,{type:'craft',recipeId:'foundation_breakthrough',batches:1})).toMatchObject({ok:false,reason:'alchemy_recipe_required',nextState:p});
  const action=act(p,{type:'buyManual',recipeId:'foundation_breakthrough'}),r=g.replayAction(p,action,seed);expect(r.ok).toBe(true);expect(r.nextState.resources.spiritStone).toBe(p.resources.spiritStone-g.unitsToMicros(1200));
  expect(g.knowsAlchemyRecipe(r.nextState,'foundation_breakthrough_bridge')).toBe(false);expect(run(r.nextState,{type:'craft',recipeId:'foundation_breakthrough',batches:1}).ok).toBe(true);
  expect(g.replayAction(r.nextState,action,seed).nextState).toEqual(r.nextState);expect(run(r.nextState,{type:'buyManual',recipeId:'foundation_breakthrough'}).nextState).toBe(r.nextState);
  expect(run(p,{type:'buyManual',recipeId:'foundation_breakthrough_bridge'}).ok).toBe(false);
 });
 it('成品无需炼丹资格，不累计炼制考核，限额跨宗门共享且次日恢复',()=>{
  let p=player();p.alchemy!.rank=0;p.alchemy!.apprenticed=false;const a=act(p,{type:'buyPill',itemId:'pojing_pill_2',quantity:3});const r=g.replayAction(p,a,seed);expect(r.ok).toBe(true);p=r.nextState;
  expect(p.resources.spiritStone).toBe(g.unitsToMicros(100000-390));expect(g.countUnlockedItem(p,'pojing_pill_2')).toBe(3);expect(p.alchemy!.crafted).toEqual({});expect(g.replayAction(p,a,seed).nextState).toEqual(p);
  p.sect.currentSectId='badao';expect(run(p,{type:'buyPill',itemId:'pojing_pill_2',quantity:1}).nextState).toBe(p);
  p.sect.dayIndex++;expect(run(p,{type:'buyPill',itemId:'pojing_pill_2',quantity:1}).ok).toBe(true);
 });
 it('属性丹每种每日一颗，跨境界全部属性丹合计三颗',()=>{
  let p=player();p.realm.realmId='jindan';for(const id of ['alchemy_foundation_health','alchemy_foundation_attack','alchemy_jindan_health']){const r=run(p,{type:'buyPill',itemId:id,quantity:1});expect(r.ok).toBe(true);p=r.nextState;}
  expect(run(p,{type:'buyPill',itemId:'alchemy_jindan_attack',quantity:1})).toMatchObject({ok:false,reason:'alchemy_daily_limit'});
  expect(run(player(),{type:'buyPill',itemId:'alchemy_foundation_health',quantity:2}).ok).toBe(false);
 });
 it('不售元婴成品，售价和日限额均来自配置',()=>{
  const p=player();p.realm.realmId='yuanying';expect(run(p,{type:'buyPill',itemId:'pojing_pill_4',quantity:1}).ok).toBe(false);
  const offer=g.getAlchemyShop(p).find(x=>x.recipeId==='jindan_pet')!;expect(offer).toMatchObject({pillPrice:155,manualPrice:1600,dailyLimit:20});
  expect(run(p,{type:'buyManual',recipeId:'yuanying_pet'}).nextState.resources.spiritStone).toBe(g.unitsToMicros(95200));
 });
 it('不足灵石、满包、非法数量与伪造报价整笔拒绝，无资产变化',()=>{
  const p=player();p.resources.spiritStone=0;expect(run(p,{type:'buyManual',recipeId:'foundation_pet'}).nextState).toBe(p);expect(run(p,{type:'buyPill',itemId:'pojing_pill_2',quantity:1}).nextState).toBe(p);
  let full=player();while(full.inventory.length<g.ITEM_CONFIG.limits.maxEntries)full=g.addItem(full,'gift_sword',1).nextState;expect(run(full,{type:'buyPill',itemId:'pojing_pill_2',quantity:1}).nextState).toBe(full);
  for(const n of [0,-1,1.5,31])expect(g.clientActionSchema.safeParse(act(full,{type:'buyPill',itemId:'pojing_pill_2',quantity:n})).success).toBe(false);
  const a=act(full,{type:'buyManual',recipeId:'foundation_pet'});a.command.quote='free';expect(g.replayAction(full,a,seed).nextState).toBe(full);
 });
 it('开发旧档只撤销炼丹资格及考核记录，不清物品和已服属性；一次性生效',()=>{
  const p=player();delete p.alchemy!.rulesVersion;p.alchemy!.rank=3;p.alchemy!.used.alchemy_foundation_attack=2;
  const raw=JSON.stringify(p),next=g.normalizeAlchemy(p);expect(g.getAlchemy(p)).toMatchObject({rank:0,apprenticed:false,learnedRecipes:[]});expect(JSON.stringify(p)).toBe(raw);expect(next.inventory).toEqual(p.inventory);expect(next.resources).toEqual(p.resources);expect(next.alchemy!.used).toEqual(p.alchemy!.used);expect(g.normalizeAlchemy(next)).toBe(next);
  next.alchemy!.affinity['qingyun:alchemy']=5000;const q=run(next,{type:'apprentice'}).nextState;expect(g.normalizeAlchemy(q).alchemy!.apprenticed).toBe(true);
 });
 it('旧公共制丹动作不能绕过丹方校验',()=>{const p=player();expect(g.replayAction(p,{kind:'growth',command:{type:'craft',recipeId:'craft_healing_pill',useSectFire:true}},seed).nextState).toBe(p);});
 it('存档序列化后仍保留已学和限额，畸形计数不接受',()=>{let p=run(player(),{type:'buyManual',recipeId:'foundation_pet'}).nextState;p=run(p,{type:'buyPill',itemId:'alchemy_foundation_pet',quantity:20}).nextState;const q=JSON.parse(JSON.stringify(p));expect(g.validAlchemy(q)).toBe(true);expect(g.getAlchemyShop(q).find(x=>x.recipeId==='foundation_pet')).toMatchObject({remaining:0,learned:true});q.alchemy.dailyPurchases.alchemy_foundation_pet=21;expect(g.validAlchemy(q)).toBe(false);});
});
