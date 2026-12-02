import { getGongfa, gongfaEffectName, type UnitSnapshot } from '@xianxia/shared';

export function GongfaStatusList({ unit }: { unit: UnitSnapshot }) {
  const statuses = unit.gongfa?.statuses.filter(({ remaining, charges }) => remaining > 0 && charges !== 0);
  if (!statuses?.length) return null;
  return <p className="gongfa-note arena-status-overlays">
    {statuses.map(({ kind, sourceSkillId, remaining, charges }) =>
      <span key={`${kind}:${sourceSkillId}`} title={getGongfa(sourceSkillId)?.name}>
        {gongfaEffectName(kind)} · 余{remaining}次{charges === undefined ? '' : ` / ${charges}次生效`}
      </span>)}
  </p>;
}
