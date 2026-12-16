import { it, expect } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';

function buyer(){
  let p=g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),1),1),1,true);
  p=g.applyDailyStaminaReset(p,100);
  p.immortalFate=100000;
  return p;
}
const buy=(s:g.PlayerState,id:string,n=1)=>g.buyCommerceItem(s,'qixian',id,n);
it('满仓购买，袋中资源完整计入洞府与暂存，超限整单退回',()=>{
  for(const [i,key] of (['spiritStone','food','wood','iron','herb'] as const).entries()){
    const p=deepFreeze(buyer()),id='pack_'+key;
    const result=buy(p,id,99);
    expect(result.ok).toBe(true);
    const s=result.nextState;
    const total=(v:g.PlayerState)=>v.resources[key]+(key==='spiritStone'?0:v.qiV2!.warehouseEscrow[key]);
    expect(total(s)-total(p)).toBe(g.unitsToMicros([100000,80000,40000,20000,20000][i]*99));
    expect(s.immortalFate).toBe(p.immortalFate-98*99);
    expect(g.validPlayerSaveState(s)).toBe(true);
    expect(buy(s,id).nextState).toBe(s);
    expect(g.fateOffer(g.applyDailyStaminaReset(s,101),id)!.remaining).toBe(99);
  }
});
it('扫荡令、洗髓丹、四档强化石各自计数，不接受伪造数量',()=>{
  let s=buyer();
  for(const [i,id] of ['map_token','tower_token','pet_marrow','sha','fu','secret_immortal_wood','secret_rainbow_stone'].entries()){
    const price=[1,1,1,1,2,3,5][i],n=i<2?500:200;
    const item=g.fateOffer(s,id)!.good.item!;
    for(const qty of [-1,0,.5,n+1])expect(buy(s,id,qty).nextState).toBe(s);
    const r=buy(s,id,n);
    expect(r.ok).toBe(true);
    expect(r.nextState.immortalFate).toBe(s.immortalFate-price*n);
    expect(g.countUnlockedItem(r.nextState,item)-g.countUnlockedItem(s,item)).toBe(n);
    s=r.nextState;
    expect(buy(s,id).nextState).toBe(s);
    expect(g.validPlayerSaveState(s)).toBe(true);
  }
  s.immortalFate=0;
  expect(buy(s,'bag').nextState).toBe(s);
});
it('芥子袋永久四次，满戒后仍可扩容，重载后上限58，满戒拒单不扣仙缘',()=>{
  const p=buyer();
  const full=g.addItem(p,'gift_sword',38-p.inventory.length).nextState;
  const expanded=buy(full,'bag',4).nextState;
  expect(expanded.immortalFate).toBe(p.immortalFate-392);
  const s=g.addItem(expanded,'gift_sword',20).nextState;
  expect(s.inventory).toHaveLength(58);
  const loaded=g.prepareCloudPlayerSave(JSON.parse(JSON.stringify(s))).state;
  expect(g.inventoryCapacity(loaded)).toBe(58);
  expect(buy(loaded,'sha').nextState).toBe(loaded);
  expect(buy(g.applyDailyStaminaReset(loaded,101),'bag').ok).toBe(false);
});
it('旧档已开赤铁永久保留，未满足条件的旧档仍需购买',()=>{
  const p=buyer();p.realm.realmId='foundation';p.lifespan.base=g.getRealmConfig('foundation').baseLifespan;
  delete p.commerce.qixian;
  const unopened=g.prepareCloudPlayerSave(p).state;
  expect(unopened.commerce.qixian?.lifetime.fragment_iron).toBeUndefined();
  for(const row of g.getSystemPool('bronze')!.entries)
    if(row.type==='fragment')p.system!.subsystems[row.system]={tier:row.tier,level:1};
  const s=g.prepareCloudPlayerSave(p).state;
  expect(g.getSystemPoolStatus(s,g.getSystemPool('iron')!)).toBe('open');
  expect(buy(s,'fragment_iron').ok).toBe(false);
  expect(buy(s,'fragment_gold').ok).toBe(false);
  expect(buy(s,'fragment_bronze').ok).toBe(false);
});
