import { REALMS, type PlayerState } from '@xianxia/shared';
export const BREAKTHROUGH_EVENT = 'xianxia-breakthrough-celebration';
export interface BreakthroughPresentation {
  before: PlayerState;
  after: PlayerState;
  major: boolean;
}
/** Presentation only. Called after successful local settlement or authoritative replay. */
export function announceBreakthrough(before: PlayerState, after: PlayerState) {
  const major =
    REALMS.findIndex((r) => r.id === after.realm.realmId) >
    REALMS.findIndex((r) => r.id === before.realm.realmId);
  if (
    !major &&
    !(
      before.realm.realmId === after.realm.realmId &&
      after.realm.periodIndex > before.realm.periodIndex
    )
  )
    return;
  window.dispatchEvent(
    new CustomEvent<BreakthroughPresentation>(BREAKTHROUGH_EVENT, {
      detail: { before, after, major },
    }),
  );
}
