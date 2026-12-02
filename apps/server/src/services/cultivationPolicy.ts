export interface CultivationPolicy {
  /** A fixed UTC epoch in milliseconds. Absent in normal predeployment. */
  effectiveAt?: number;
  pauseWrites?: boolean;
}

export function cultivationPolicyFromEnv(env: NodeJS.ProcessEnv): CultivationPolicy {
  const raw = env.CULTIVATION_BALANCE_EFFECTIVE_AT;
  const effectiveAt = raw ? Date.parse(raw) : undefined;
  if (effectiveAt !== undefined &&
      (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(raw!) ||
       !Number.isSafeInteger(effectiveAt) || effectiveAt < 0 ||
       new Date(effectiveAt).toISOString() !== (raw!.includes('.') ? raw : raw!.replace('Z','.000Z'))))
    throw new Error('CULTIVATION_BALANCE_EFFECTIVE_AT must be a valid UTC ISO instant');
  return {effectiveAt,pauseWrites:env.CULTIVATION_PAUSE_WRITES==='1'};
}
