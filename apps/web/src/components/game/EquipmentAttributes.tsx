import { getEquipmentStatContribution, SKILL_CONFIG, type InventoryEntry, type StatBonuses } from '@xianxia/shared';
import { AttributeNumber } from './AttributeNumber';

export function AttributeBonuses({ bonuses, primary = false }: { bonuses: StatBonuses; primary?: boolean }) {
  const stats = SKILL_CONFIG.statMeta.filter(({id}) => (bonuses[id] ?? 0) !== 0);
  return <>{(primary ? stats.slice(0, 2) : stats).map(({id, name, percent}) => (
    <span key={id} className="ns-bonus">
      {id === 'crit' ? '暴击几率' : name} <AttributeNumber value={bonuses[id]!} signed suffix={percent ? '%' : ''} />
    </span>
  ))}</>;
}

export function EquipmentAttributes({itemId, level, rolls}: {itemId: string; level: number; rolls?: InventoryEntry['forgedRolls']}) {
  const {base, enhancement, total} = getEquipmentStatContribution(itemId, level, rolls);
  return <div className="equipment-attributes">
    <div>装备本体（+0） · <AttributeBonuses bonuses={base} /></div>
    {level > 0 && <div>强化 +{level} · <AttributeBonuses bonuses={enhancement} /></div>}
    <div>当前贡献 · <AttributeBonuses bonuses={total} /></div>
  </div>;
}
