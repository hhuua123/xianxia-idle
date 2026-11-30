import { getSkillCapacity, getSkillConfig, type PlayerState } from '@xianxia/shared';

export function LoadoutSlots({
  player,
  highlighted,
  onSelect,
}: {
  player: PlayerState;
  highlighted?: number | null;
  onSelect?: (index: number, id: string | undefined) => void;
}) {
  return (
    <ol className="gongfa-slots" aria-label="出战槽位">
      {Array.from({ length: getSkillCapacity(player).active }, (_, index) => {
        const id = player.skills.activeSkillIds[index];
        const name = id ? getSkillConfig(id)?.name : undefined;
        const label = name ?? (onSelect ? '+ 配置招式' : '空位');
        return (
          <li key={index} data-active={highlighted === index}>
            {onSelect ? (
              <button
                type="button"
                aria-label={`第 ${index + 1} 槽 · ${label}`}
                onClick={() => onSelect(index, id)}
              >
                <span>{index + 1}</span>
                {label}
              </button>
            ) : (
              <div>
                <span>{index + 1}</span>
                {label}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
