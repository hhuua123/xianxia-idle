import {
  assignServants,
  CAVE_FACILITIES,
  type ClientAction,
  type PlayerState,
} from '@xianxia/shared';

export type CaveAssignments = PlayerState['caveServants'];
type AssignmentAction = Extract<ClientAction, { kind: 'assign' }>;

export function assignedServants(assignments: CaveAssignments) {
  return Object.values(assignments).reduce((total, count) => total + count, 0);
}

export function sameAssignments(left: CaveAssignments, right: CaveAssignments) {
  return CAVE_FACILITIES.every(({ id }) => left[id] === right[id]);
}

export function planCaveAssignments(
  player: PlayerState,
  target: CaveAssignments,
  reactivate = false,
) {
  const changes = CAVE_FACILITIES.map(({ id }) => ({
    id,
    delta: target[id] - player.caveServants[id],
  })).filter(({ delta }) => delta !== 0);
  // 先收回待命人数，再派遣，满员时也能一次交换两个岗位。
  changes.sort((a, b) => a.delta - b.delta);
  const actions: AssignmentAction[] = [];
  let nextState = player;
  for (const { id } of changes) {
    const result = assignServants(nextState, id, target[id]);
    if (!result.ok) return null;
    actions.push({ kind: 'assign', facility: id, amount: target[id] });
    nextState = result.nextState;
  }
  if (!actions.length && reactivate && player.caveHalted) {
    const result = assignServants(player, 'farm', target.farm);
    if (result.ok && !result.nextState.caveHalted) {
      actions.push({ kind: 'assign', facility: 'farm', amount: target.farm });
      nextState = result.nextState;
    }
  }
  return { actions, nextState };
}
