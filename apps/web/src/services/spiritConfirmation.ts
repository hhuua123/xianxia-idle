import {
  getSpiritArrayUpgradePlan, getSpiritResonance, getSpiritRootUpgradePlan, SPIRIT_ELEMENTS,
  type ClientAction, type PlayerState, type TestSpiritRootsResult,
  type UpgradeSpiritArrayResult, type UpgradeSpiritRootResult,
} from '@xianxia/shared';

export type SpiritAction = Extract<ClientAction, { kind: 'testRoots' | 'upgradeRoot' | 'upgradeArray' }>;
type RootReceipt = NonNullable<UpgradeSpiritRootResult['detail']>;
type ArrayReceipt = NonNullable<UpgradeSpiritArrayResult['detail']>;
type TestReceipt = NonNullable<TestSpiritRootsResult['detail']>;
export type SpiritOutcome =
  | { kind: 'testRoots'; receipt: TestReceipt }
  | { kind: 'upgradeRoot'; receipt: RootReceipt; resonanceChanged: boolean }
  | { kind: 'upgradeArray'; receipt: ArrayReceipt }
  | { kind: 'reselect' | 'unconfirmed'; message?: string };

type RootExpectation = Pick<RootReceipt,'element' | 'stageBefore' | 'stageAfter' | 'qiCost' | 'discountApplied'>;
export type SpiritExpectation =
  | { kind: 'testRoots' }
  | { kind: 'upgradeRoot'; plan: RootExpectation; resonanceBefore: string | undefined; resonanceAfter: RootReceipt['resonanceAfter'] }
  | { kind: 'upgradeArray'; plan: ArrayReceipt };

export function isSpiritAction(action: ClientAction): action is SpiritAction {
  return action.kind === 'testRoots' || action.kind === 'upgradeRoot' || action.kind === 'upgradeArray';
}

export function describeSpiritAction(
  state: PlayerState, action: SpiritAction, requireAffordable = true,
): SpiritExpectation | null {
  if (action.kind === 'testRoots') {
    const valid = state.qiV2 ? !state.qiV2.rootTested : state.realm.realmId === 'mortal' && !state.spiritRoots.fateRemark &&
      SPIRIT_ELEMENTS.every(({id}) => state.spiritRoots.stages[id] === 0);
    return valid ? {kind: 'testRoots'} : null;
  }
  if (action.kind === 'upgradeRoot') {
    const p = getSpiritRootUpgradePlan(state, action.element);
    return (state.qiEconomyRulesVersion || state.spiritRoots.fateRemark) &&
        (!requireAffordable || p.upgradeable) && p.nextStage !== null
      ? { kind: action.kind, plan: {
        element: action.element, stageBefore: p.stage, stageAfter: p.nextStage,
        qiCost: p.qiCost, discountApplied: p.discountApplied,
      }, resonanceBefore: getSpiritResonance(state)?.thresholdId,
        resonanceAfter: getSpiritResonance({ ...state, spiritRoots: {
          ...state.spiritRoots, stages: { ...state.spiritRoots.stages, [action.element]: p.nextStage },
        } }) }
      : null;
  }
  const { level: fromLevel, cost, next, affordable } = getSpiritArrayUpgradePlan(state);
  if (!cost || !next || (requireAffordable && !affordable)) return null;
  const toLevel = next.level;
  return { kind: action.kind, plan: { fromLevel, toLevel, cost,
    qiPerSecondAfter: next.qiPerSecond, poolCapacityAfter: next.poolCapacity } };
}

function matchesFields(value: unknown, expected: object): boolean {
  return typeof value === 'object' && value !== null &&
    Object.entries(expected).every(([key, field]) => (value as Record<string, unknown>)[key] === field);
}

export function matchSpiritReceipt(
  expected: SpiritExpectation, receipt: unknown, state: PlayerState, laterState = false,
): SpiritOutcome {
  const unconfirmed = { kind: 'unconfirmed' } as const;
  if (!receipt || typeof receipt !== 'object') return unconfirmed;
  if (expected.kind === 'testRoots') {
    const detail = receipt as Partial<TestReceipt>;
    const actual = state.spiritRoots;
    if (!Array.isArray(detail.affinity) || detail.affinity.length < 1 || detail.affinity.length > 2 ||
        detail.affinity.length !== actual.affinity.length || new Set(detail.affinity).size !== detail.affinity.length ||
        !detail.affinity.every((id) => SPIRIT_ELEMENTS.some((element) => element.id === id) && actual.affinity.includes(id)) ||
        typeof detail.fateRemark !== 'string' || !detail.fateRemark || detail.fateRemark !== actual.fateRemark ||
        (state.qiV2 ? !state.qiV2.rootTested : SPIRIT_ELEMENTS.some(({id}) => actual.stages[id] !== 0))) return unconfirmed;
    return {kind: expected.kind, receipt: {affinity: detail.affinity, fateRemark: detail.fateRemark}};
  }
  if (expected.kind === 'upgradeRoot') {
    const detail = receipt as Partial<RootReceipt>;
    const { resonanceAfter: resonance } = expected;
    const stage = state.spiritRoots.stages[expected.plan.element];
    if (!matchesFields(detail, expected.plan) || (laterState ? stage < expected.plan.stageAfter : stage !== expected.plan.stageAfter) ||
        (resonance ? !matchesFields(detail.resonanceAfter, resonance) : detail.resonanceAfter !== null)) return unconfirmed;
    return {kind: expected.kind, receipt: {...expected.plan, resonanceAfter: resonance},
      resonanceChanged: !!resonance && resonance.thresholdId !== expected.resonanceBefore};
  }
  const {cost, ...level} = expected.plan;
  const detail = receipt as Partial<ArrayReceipt>;
  const current = state.spiritArrayLevel;
  return matchesFields(detail,level) && matchesFields(detail.cost,cost) &&
    (laterState ? current >= level.toLevel : current === level.toLevel)
    ? {kind: expected.kind, receipt: expected.plan}
    : unconfirmed;
}
