import { fateItem } from '@xianxia/shared';
import { useState } from 'react';
import {
  ALCHEMY, BAG_RECIPES, FORGING, RING_BAGS, FATE_GOODS, getItemConfig,
  inventoryCapacity, type PlayerState,
} from '@xianxia/shared';
import { ScrollModal, GameButton } from '../game';

export function AlchemyForgeLedger({player,onClose}:{player:PlayerState;onClose:()=>void}) {
  const [rank,setRank]=useState(1);
  const fateBag=FATE_GOODS.find(g=>g.id==='bag')!;
  const row=(id:string,name:string,icon:string,used:number,max:number,slots?:number)=>
    <li key={id}>
      <img src={icon} alt=""/>
      <span>{name}{slots&&<small>已扩充 {used*slots} 格</small>}</span>
      <span>已用 {used}</span><b>可用 {max-used}</b>
    </li>;
  return <ScrollModal scrollBody open title="丹器详情" onClose={onClose} closePosition="top-right">
    <section className="danqi-ledger">
      <h3>芥子袋 · 纳戒共 {inventoryCapacity(player)} 格</h3>
      <ul>
        {BAG_RECIPES.map(r=>{
          const item=getItemConfig(r.id)!;
          return row(r.id,item.name,item.icon,player.forging?.bagsUsed?.[r.id]??0,RING_BAGS.limit,RING_BAGS.slots);
        })}
        {row('bag',fateBag.name,fateItem(fateBag).icon,player.commerce.qixian?.lifetime.bag??0,fateBag.limit,fateBag.units)}
      </ul>
      <h3>属性丹 · 每种终身可服 {ALCHEMY.attributeLimit} 颗</h3>
      <nav aria-label="属性丹品阶">{FORGING.ranks.map(r=>
        <GameButton skin="tab" fit key={r.rank} aria-pressed={rank===r.rank} onClick={()=>setRank(r.rank)}>{r.name}</GameButton>)}</nav>
      <ul>{ALCHEMY.recipes.filter(r=>r.rank===rank&&r.category==='attribute').map(r=>
        row(r.itemId,r.name,getItemConfig(r.itemId)!.icon,player.alchemy?.used[r.itemId]??0,ALCHEMY.attributeLimit))}</ul>
    </section>
  </ScrollModal>;
}
