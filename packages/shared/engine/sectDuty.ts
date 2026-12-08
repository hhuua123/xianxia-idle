import { REALMS } from './config';
import { SECT_PROGRESSION } from './sectProgressionConfig';
import { canPerformSectDuty } from './sectProgression';
import type {
  PlayerState,
  SectDutyChange,
  SectDutyId,
  SectDutyLog,
  SectDutyState,
  SectState,
} from '../types/player';
import { LEGACY_SECT_DUTY_IDS } from '../types/player';
import { SECT_CONFIG } from './sectConfig';
import { clonePlayerState } from './state';
import { rejectAction, succeedAction } from './action';

const { entries, logLimit } = SECT_CONFIG.duties;
export const getSectDuty = (id: SectDutyId) => [...entries, ...SECT_PROGRESSION.duties].find((entry) => entry.id === id);
function dutyAllowed(state: PlayerState, id: SectDutyId, continuing = false) {
  const definition=SECT_PROGRESSION.duties.find(d=>d.id===id);
  return definition
    ? continuing ? REALMS.findIndex(r=>r.id===state.realm.realmId)>=REALMS.findIndex(r=>r.id===definition.realmId) &&
      (definition.element===null||state.spiritRoots.stages[definition.element]>=definition.rootStage) : canPerformSectDuty(state,id)
    : state.numericVersion !== 3 && LEGACY_SECT_DUTY_IDS.some((legacy) => legacy === id);
}

function validLogs(logs: SectDutyLog[]) {
  return (
    Array.isArray(logs) &&
    logs.length <= logLimit &&
    logs.every((entry) => {
      const definition = entry && getSectDuty(entry.dutyId);
      return (
        !!definition &&
        Number.isSafeInteger(entry.rounds) &&
        entry.rounds > 0 &&
        Number.isSafeInteger(entry.contribution) &&
        entry.contribution === entry.rounds * definition.contribution
      );
    })
  );
}

function validChange(action: SectDutyChange, current: SectDutyId) {
  return (
    action?.type === 'stop' ||
    (action?.type === 'switch' &&
      action.nextDutyId !== current &&
      !!getSectDuty(action.nextDutyId))
  );
}

export function validSectDutyState(sect: SectState) {
  if (!validLogs(sect.dutyHistory)) return false;
  if (sect.activeDuty === null)
    return !!sect.currentSectId || sect.dutyHistory.length === 0;
  const duty = sect.activeDuty;
  const def = duty && getSectDuty(duty.dutyId);
  return (
    !!sect.currentSectId &&
    !!def &&
    (duty.pendingMs === undefined || Number.isSafeInteger(duty.pendingMs) && duty.pendingMs >= 0 && duty.pendingMs < 1000) &&
    Number.isSafeInteger(duty.elapsedSec) &&
    duty.elapsedSec >= 0 &&
    duty.elapsedSec < def.roundSeconds &&
    Number.isSafeInteger(duty.completedRounds) &&
    duty.completedRounds >= 0 &&
    (duty.pendingAction === null || validChange(duty.pendingAction, duty.dutyId)) &&
    (duty.paused === null ||
      duty.paused === 'offline_cap' ||
      duty.paused === 'contribution_cap') &&
    validLogs(duty.logs)
  );
}

function newDuty(dutyId: SectDutyId, logs: SectDutyLog[]): SectDutyState {
  return {
    dutyId,
    elapsedSec: 0,
    completedRounds: 0,
    pendingAction: null,
    paused: null,
    logs,
  };
}

function applyChange(sect: SectState, action: SectDutyChange) {
  const logs = sect.activeDuty!.logs;
  if (action.type === 'stop') {
    sect.dutyHistory = logs;
    sect.activeDuty = null;
  } else {
    sect.activeDuty = newDuty(action.nextDutyId, logs);
  }
}

export function startSectDuty(state: PlayerState, dutyId: SectDutyId) {
  if (!state.sect.currentSectId) return rejectAction(state, 'not_in_sect');
  if (!validSectDutyState(state.sect) || !getSectDuty(dutyId))
    return rejectAction(state, 'invalid_duty');
  if (!dutyAllowed(state, dutyId)) return rejectAction(state, 'duty_requirements');
  const duty = state.sect.activeDuty;
  if (duty && (duty.dutyId !== dutyId || !duty.paused))
    return rejectAction(state, 'duty_active');
  const next = clonePlayerState(state);
  if (next.sect.activeDuty) next.sect.activeDuty.paused = null;
  else {
    next.sect.activeDuty = newDuty(dutyId, next.sect.dutyHistory);
    next.sect.dutyHistory = [];
  }
  return succeedAction(next, { dutyId });
}

export function scheduleDutyChange(
  state: PlayerState,
  action: SectDutyChange,
  when: 'roundEnd' | 'now' = 'roundEnd',
) {
  if (!state.sect.currentSectId) return rejectAction(state, 'not_in_sect');
  const duty = state.sect.activeDuty;
  if (!duty || !validSectDutyState(state.sect)) return rejectAction(state, 'duty_inactive');
  if (action.type === 'switch' && !dutyAllowed(state, action.nextDutyId)) return rejectAction(state, 'duty_requirements');
  if (!validChange(action, duty.dutyId) || (when !== 'roundEnd' && when !== 'now'))
    return rejectAction(state, 'invalid_duty');
  if (when === 'roundEnd' && duty.paused) return rejectAction(state, 'duty_paused');
  const next = clonePlayerState(state);
  if (when === 'now') applyChange(next.sect, action);
  else next.sect.activeDuty!.pendingAction = { ...action };
  return succeedAction(next, { action, when });
}

export function cancelDutyChange(state: PlayerState) {
  if (!state.sect.currentSectId) return rejectAction(state, 'not_in_sect');
  if (!validSectDutyState(state.sect) || !state.sect.activeDuty?.pendingAction)
    return rejectAction(state, 'duty_no_pending_change');
  const next = clonePlayerState(state);
  next.sect.activeDuty!.pendingAction = null;
  return succeedAction(next, {});
}

function recordRounds(duty: SectDutyState, rounds: number, earned: number) {
  const tail = duty.logs.at(-1);
  if (tail?.dutyId === duty.dutyId && Number.isSafeInteger(tail.contribution + earned)) {
    tail.rounds += rounds;
    tail.contribution += earned;
  } else {
    duty.logs.push({ dutyId: duty.dutyId, rounds, contribution: earned });
    if (duty.logs.length > logLimit) duty.logs.shift();
  }
}

/** Only elapsed seconds supplied by the tick boundary earn rewards. At most one queued transition can apply. */
export function settleSectDutyTick(state: PlayerState, deltaSec: number): PlayerState {
  if (
    !Number.isSafeInteger(deltaSec) ||
    deltaSec <= 0 ||
    !state.sect.activeDuty ||
    state.sect.activeDuty.paused === 'contribution_cap' ||
    !validSectDutyState(state.sect)
  )
    return state;
  const next = clonePlayerState(state);
  const { sect } = next;
  if (!dutyAllowed(state, sect.activeDuty!.dutyId,true)) {
    sect.dutyHistory = sect.activeDuty!.logs; sect.activeDuty = null; return next;
  }
  sect.activeDuty!.paused = null;
  let budget = deltaSec;
  while (budget > 0 && sect.activeDuty) {
    const duty = sect.activeDuty;
    const definition = getSectDuty(duty.dutyId)!;
    const slice = duty.pendingAction
      ? Math.min(budget, definition.roundSeconds - duty.elapsedSec)
      : budget;
    budget -= slice;
    const elapsed = duty.elapsedSec + slice;
    const rounds = Math.floor(elapsed / definition.roundSeconds);
    const payable = Math.min(
      rounds,
      Math.floor((Number.MAX_SAFE_INTEGER - sect.contribution) / definition.contribution),
      Number.MAX_SAFE_INTEGER - duty.completedRounds,
    );
    const earned = payable * definition.contribution;
    if (payable > 0) {
      sect.contribution += earned;
      duty.completedRounds += payable;
      recordRounds(duty, payable, earned);
    }
    duty.elapsedSec = elapsed % definition.roundSeconds;
    if (payable < rounds) {
      duty.paused = 'contribution_cap';
      return next;
    }
    if (payable && duty.pendingAction) {
      const action = duty.pendingAction;
      const invalidTarget = action.type === 'switch' && !dutyAllowed(next, action.nextDutyId);
      applyChange(sect, invalidTarget ? {type:'stop'} : action);
    }
  }
  return next;
}

/** Fractional seconds carry across sync boundaries, including intervals longer than 24 hours. */
export function settleSectDutyTime(state: PlayerState, elapsedMs: number): PlayerState {
  const duty=state.sect.activeDuty;
  if (!duty || !validSectDutyState(state.sect) || !Number.isSafeInteger(elapsedMs) || elapsedMs<0 ||
    !Number.isSafeInteger(elapsedMs+(duty.pendingMs??0))) return state;
  const total=elapsedMs+(duty.pendingMs??0);
  let next=settleSectDutyTick(state,Math.floor(total/1000));
  if(next.sect.activeDuty && next.sect.activeDuty.paused!=='contribution_cap') {
    if(next===state)next=clonePlayerState(state);
    next.sect.activeDuty!.pendingMs=total%1000;
    next.sect.activeDuty!.paused=null;
  }
  return next;
}
