import {itemRegistration} from './itemRegistry';
import bags from '../config/ringBags.json';
import data from '../config/qixian.json';
import type { CommerceState, PlayerState } from '../types/player';
import { SYSTEM_CONFIG, type SystemPoolId } from './systemConfig';
import { deepFreeze } from './configValidate';

type Material = 'spiritStone'|'food'|'wood'|'iron'|'herb';
export interface FateGood {
  id:string; name:string; price:number; limit:number; units:number;
  lifetime?:boolean; resource?:Material; item?:string; pool?:SystemPoolId;
}
export const fateItem = (good:FateGood) => itemRegistration(good.item ?? 'fate_'+good.id);
export const RING_BAGS = deepFreeze(bags);
export const nextFragment = (p:PlayerState) => FATE_GOODS.find(g=>g.pool && !p.commerce.qixian?.lifetime[g.id]);
export const ringSlots = (state:Partial<Pick<PlayerState,'commerce'|'forging'>>) =>
  (state.commerce?.qixian?.lifetime?.bag ?? 0) * data.bag.slots +
  bags.recipes.reduce((n,r)=>n+(state.forging?.bagsUsed?.[r.id]??0)*bags.slots,0);

export const FATE_GOODS: readonly FateGood[] = deepFreeze([
  ...data.resources.map(r=>({id:'pack_'+r.id,resource:r.id as Material,units:r.units,
    name:r.name,price:data.resourcePrice,limit:data.resourceLimit})),
  ...data.items,
  {id:'bag',name:'次元芥子袋',units:data.bag.slots,price:data.bag.price,limit:data.bag.limit,lifetime:true},
  ...SYSTEM_CONFIG.pools.flatMap(pool=>pool.id==='bronze'?[]:[{
    id:'fragment_'+pool.id,name:pool.name+'系统碎片',pool:pool.id,
    units:1,price:data.fragmentPrices[pool.id],limit:1,lifetime:true,
  }]),
]);

export function fateOffer(p:PlayerState,id:string){
  const good=FATE_GOODS.find(g=>g.id===id);
  if(!good)return;
  const ledger=p.commerce.qixian;
  const used=good.lifetime?ledger?.lifetime[id]:ledger?.day===p.stamina.lastResetDayKey?ledger.daily[id]:0;
  const pool=SYSTEM_CONFIG.pools.find(r=>r.id===good.pool);
  const available=!pool || (nextFragment(p)?.id===id && !!pool.entries.length && pool.worldLayers.includes(p.worldLayer));
  const remaining=good.limit-(used??0);
  const resource=data.resources.find(r=>r.id===good.resource);
  const description=resource?good.units.toLocaleString('zh-CN')+' '+resource.label:
    good.pool?`蕴含${pool!.name}之力，用于永久激活${pool!.name}系统。`:
    good.id==='bag'?'永久扩充纳戒 '+good.units+' 格':'';
  return {good,remaining,available,description,maximum:available?Math.min(remaining,Math.floor(p.immortalFate/good.price)):0};
}

export function validFateLedger(q:CommerceState['qixian']){
  if(q===undefined)return true;
  if(!q || !Number.isSafeInteger(q.day)||q.day< -1)return false;
  return (['daily','lifetime'] as const).every(k=>q[k] && typeof q[k]==='object'&&!Array.isArray(q[k])&&
    Object.entries(q[k]).every(([id,n])=>{
      const good=FATE_GOODS.find(g=>g.id===id);
      return good && !!good.lifetime===(k==='lifetime') && Number.isSafeInteger(n)&&n>=1&&n<=good.limit;
    }));
}
