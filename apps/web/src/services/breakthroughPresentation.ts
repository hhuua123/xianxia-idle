import { REALMS, type PlayerState } from '@xianxia/shared';
export const BREAKTHROUGH_EVENT = 'xianxia-breakthrough-celebration';
export const TRIBULATION_PROCESS_EVENT = 'xianxia-tribulation-process';
export const TRIBULATION_UNRESOLVED_EVENT = 'xianxia-tribulation-unresolved';
export const TRIBULATION_FAILURE_EVENT = 'xianxia-tribulation-failure';
export interface TribulationFailure {
  after: PlayerState;
  lostCultivationMicro: number;
}
export function announceTribulationFailure(
  after: PlayerState,
  lostCultivationMicro: number,
) {
  window.dispatchEvent(
    new CustomEvent<TribulationFailure>(TRIBULATION_FAILURE_EVENT, {
      detail: { after, lostCultivationMicro },
    }),
  );
}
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
