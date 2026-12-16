import { ALCHEMY, POJING, SKILL_CONFIG, getGearConfig, getItemConfig, getEquipmentStatContribution } from '@xianxia/shared';
import { ScrollModal } from '../game';
import { ItemName, ItemGrade } from '../game/RealmGrade';
import { AttributeBonuses } from '../game/EquipmentAttributes';
import { AttributeNumber } from '../game/AttributeNumber';
import './workshop-item.css';

/** Catalogue inspection is read-only and also works for items the player does not own. */
export function WorkshopItemModal({itemId,onClose}:{itemId:string|null;onClose:()=>void}) {
  const item=itemId?getItemConfig(itemId):undefined;
  const gear=item&&getGearConfig(item.id),recipe=item&&ALCHEMY.recipes.find(r=>r.itemId===item.id);
  const stat=recipe?.category==='attribute'?SKILL_CONFIG.statMeta.find(s=>s.id===recipe.stat):undefined;
  const description=recipe?.category==='breakthrough'?'渡劫时服用，提升对应境界的突破成功率。'
    :recipe?.category==='demon'?'在对应境界的心魔试炼中降低心魔强度。'
    :stat?`服用后永久提升${stat.name}。`:item?.description;
  return <ScrollModal open={!!item} title={gear?'装备详情':item?.category==='misc'?'道具详情':'丹药详情'} className="workshop-item-modal" closePosition="top-right" closeLabel="关闭详情" onClose={onClose}>
    {item&&<article className="workshop-item-detail">
      <img src={item.icon} alt={item.name}/>
      <h3><ItemName itemId={item.id}/></h3>
      <p className="workshop-item-grade"><ItemGrade itemId={item.id}/>{gear&&` · ${SKILL_CONFIG.equipmentSlots.find(s=>s.id===gear.slot)?.name}`}</p>
      <p className="workshop-item-description">{description}</p>
      {gear&&<section className="workshop-equipment-effects"><h4>装备本体（+0）</h4><AttributeBonuses bonuses={getEquipmentStatContribution(item.id,0).base}/></section>}
      {recipe&&<dl className="workshop-pill-effects">
        {stat&&<div><dt>{stat.name}</dt><dd>永久 <AttributeNumber value={recipe.increment??0} signed showExact suffix={stat.percent?' 个百分点':''}/></dd></div>}
        {recipe.category==='breakthrough'&&<div><dt>渡劫成功率</dt><dd><AttributeNumber value={POJING.bonusPerPill*100} signed showExact suffix=" 个百分点"/></dd></div>}
        {recipe.category==='demon'&&<div><dt>效果</dt><dd>降低心魔强度</dd></div>}
        {recipe.category==='pet'&&<div><dt>用途</dt><dd>灵兽大境界突破</dd></div>}
      </dl>}
    </article>}
  </ScrollModal>;
}
