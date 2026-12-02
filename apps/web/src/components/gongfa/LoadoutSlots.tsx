import { getSkillCapacity, getGongfa, type PlayerState, type UnitSnapshot } from '@xianxia/shared';

export function LoadoutSlots({
  player,
  highlighted,
  onSelect,
  move,
  status,
}: {
  player: PlayerState;
  highlighted?: number | null;
  onSelect?: (index: number, id: string | undefined) => void;
  move?: (index: number, delta: -1 | 1) => void;
  status?: UnitSnapshot['gongfa'];
}) {
  return (
    <ol className="gongfa-slots" aria-label="出战槽位">
      {Array.from({ length: getSkillCapacity(player).active }, (_, index) => {
        const id = player.skills.activeSkillIds[index];
        const name = id ? getGongfa(id)?.name : undefined;
        const label = name ?? (onSelect ? '+ 配置招式' : '空位');
        const remaining = id && status ? (status.cooldowns[id] ?? 0) - status.opportunity : 0;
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
                <div>{label}{id && status && <small className="gongfa-cooldown">{remaining > 0 ? `冷却 ${remaining} 次` : '就绪'}</small>}</div>
              </div>
            )}
            {id && move && <div className="gongfa-order-buttons">
              <button type="button" aria-label={`前移 ${name}`} disabled={index === 0}
                onClick={() => move(index, -1)}>↑</button>
              <button type="button" aria-label={`后移 ${name}`} disabled={index + 1 >= player.skills.activeSkillIds.length}
                onClick={() => move(index, 1)}>↓</button>
            </div>}
          </li>
        );
      })}
    </ol>
  );
}
