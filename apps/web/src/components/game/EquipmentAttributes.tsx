import { SAND_TYPES, SAND_REQUIRED, getEquipmentStatContribution, SKILL_CONFIG, type InventoryEntry, type StatBonuses } from '@xianxia/shared';
import { AttributeNumber } from './AttributeNumber';

export function AttributeBonuses({ bonuses, primary = false }: { bonuses: StatBonuses; primary?: boolean }) {
  const stats = SKILL_CONFIG.statMeta.filter(({id}) => (bonuses[id] ?? 0) !== 0);
  return <>{(primary ? stats.slice(0, 2) : stats).map(({id, name, percent}) => (
    <span key={id} className="ns-bonus">
      {id === 'crit' ? '暴击几率' : name} <AttributeNumber value={bonuses[id]!} signed suffix={percent ? '%' : ''} />
    </span>
  ))}</>;
}

export function SoulRatio({mix}:{mix:number[]}) {
  return <div>器灵 · {SAND_TYPES.flatMap(({name},i)=>mix[i] ? [name+' '+Number((mix[i]*100/SAND_REQUIRED).toFixed(1))+'%'] : []).join(' · ')}</div>;
}

export function EquipmentAttributes({itemId, level, rolls, mix}: {mix?:number[]; itemId: string; level: number; rolls?: InventoryEntry['forgedRolls']}) {
  const {base, enhancement, total} = getEquipmentStatContribution(itemId, level, rolls, mix);
  return <div className="equipment-attributes">
    {mix&&<SoulRatio mix={mix}/>}
    <div>装备本体（+0） · <AttributeBonuses bonuses={base} /></div>
    {level > 0 && <div>强化 +{level} · <AttributeBonuses bonuses={enhancement} /></div>}
    <div>当前贡献 · <AttributeBonuses bonuses={total} /></div>
  </div>;
}
