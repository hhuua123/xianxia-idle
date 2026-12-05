import { REALMS, type PlayerState } from '@xianxia/shared';
export const BREAKTHROUGH_EVENT = 'xianxia-breakthrough-celebration';
export const TRIBULATION_PROCESS_EVENT = 'xianxia-tribulation-process';
export const TRIBULATION_UNRESOLVED_EVENT = 'xianxia-tribulation-unresolved';
export const TRIBULATION_FAILURE_EVENT = 'xianxia-tribulation-failure';
export interface TribulationFailure {
  after: PlayerState;
  lostCultivationMicro: number | string;
}
export function announceTribulationFailure(
  after: PlayerState,
  lostCultivationMicro: number | string,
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
  spentCultivationMicro?: number | string;
}
/** Presentation only. Called after successful local settlement or authoritative replay. */
export function announceBreakthrough(
  before: PlayerState, after: PlayerState, spentCultivationMicro?: number | string,
) {
  const major =
    REALMS.findIndex((r) => r.id === after.realm.realmId) >
    REALMS.findIndex((r) => r.id === before.realm.realmId);
  if (
    !major &&
    !(
      before.realm.realmId === after.realm.realmId &&
      (after.realm.periodIndex > before.realm.periodIndex ||
        (after.realm.periodIndex === before.realm.periodIndex && after.realm.layer > before.realm.layer))
    )
  )
    return;
  window.dispatchEvent(
    new CustomEvent<BreakthroughPresentation>(BREAKTHROUGH_EVENT, {
      detail: { before, after, major, spentCultivationMicro },
    }),
  );
}

/** Ask the mounted cultivation scene to use its normal preparation/submit flow. */
export const CONTINUE_BREAKTHROUGH_EVENT = 'xianxia-continue-breakthrough';
