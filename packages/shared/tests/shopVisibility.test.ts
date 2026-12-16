import {describe,it,expect} from 'vitest';
import * as g from '../index';
const seed={keyLow:4,keyHigh:9};
function player(){let p=g.createInitialPlayerState();p.realm.realmId='qi';p=g.joinSect(p,'qingyun').nextState;p.sect.rank=4;p.sect.contribution=100000;p.resources.spiritStone=g.unitsToMicros(100000);return p;}
describe('境界商品可见性与权威门禁',()=>{
 it('典籍按真实参悟门槛而非封面品色，未来典籍不入目录',()=>{
  const p=player(),sect=g.SECTS.find(x=>x.id==='qingyun')!;
  const rows=g.getSectLibraryCatalogue(p,sect);
  expect(rows.some(x=>x.skill?.id==='gf_qingyun_origin_green')).toBe(false);
  expect(rows.every(x=>x.realmId===null||g.canViewRealmGoods(p,x.realmId))).toBe(true);
  expect(rows.some(x=>x.skill?.id==='gf_qingyun_origin_purple')).toBe(false);
  const high=sect.library.find(x=>!g.canViewItemGoods(p,x.itemId))!;
  expect(high).toBeDefined();expect(g.getSectShopOffer(p,sect.id,high.itemId)?.affordable).toBe(false);
  const denied=g.replayAction(p,{kind:'sect',command:{type:'buy',sectId:sect.id,itemId:high.itemId}},seed);expect(denied.ok).toBe(false);expect(denied.nextState).toBe(p);
 });
 it('练气不可见高阶丹方；伪造购买或预先持方都不可绕过境界',()=>{
  const p=player();p.alchemy={...g.freshAlchemy(),rank:3,apprenticed:true,learnedRecipes:['foundation_breakthrough']};
  expect(g.getAlchemyShop(p).map(x=>x.recipeId)).toEqual(['qi_pet']);expect(g.getAlchemyRealmRanks(p)).toEqual([1]);
  for(const intent of [{type:'buyManual',recipeId:'foundation_pet'},{type:'buyPill',itemId:'pojing_pill_2',quantity:1},{type:'craft',recipeId:'foundation_breakthrough_bridge',batches:1}] as g.AlchemyIntent[]){
   const r=g.replayAction(p,{kind:'growth',command:{type:'alchemy',intent,actionId:1,quote:g.alchemyQuote(p,intent)}},seed);expect(r.ok).toBe(false);expect(r.nextState).toBe(p);
  }
  p.realm.realmId='foundation';expect(g.getAlchemyRealmRanks(p)).toEqual([1]);expect(g.getAlchemyShop(p).every(x=>x.recipeId==='qi_pet'||x.recipeId.startsWith('foundation_'))).toBe(true);
 });
 it('装备商品采用独立品级门槛，不改变装备属性',()=>{
  const p=player(),item=g.ITEM_CONFIG.items.find(x=>x.category==='equipment'&&x.realmGrade===2)!;
  expect(item).toBeDefined();const snapshot=JSON.stringify(item);expect(g.canViewItemGoods(p,item.id)).toBe(false);p.realm.realmId='foundation';expect(g.canViewItemGoods(p,item.id)).toBe(true);expect(JSON.stringify(item)).toBe(snapshot);
 });
});
