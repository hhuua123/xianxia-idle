export interface CultivationPolicy {
  /** A fixed UTC epoch in milliseconds. Absent in normal predeployment. */
  effectiveAt?: number;
  paceEffectiveAt?: number;
  rulesEffectiveAt?: number;
  qiEffectiveAt?: number;
  qiV2EffectiveAt?: number;
  requireQiV2Registration?: boolean;
  pauseWrites?: boolean;
}

function readInstant(raw: string | undefined, name: string) {
  if (!raw) return undefined;
  const instant = Date.parse(raw);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(raw) ||
      !Number.isSafeInteger(instant) || instant < 0 ||
      new Date(instant).toISOString() !== (raw.includes('.') ? raw : raw.replace('Z', '.000Z')))
    throw new Error(`${name} must be a valid UTC ISO instant`);
  return instant;
}

export function cultivationPolicyFromEnv(env: NodeJS.ProcessEnv): CultivationPolicy {
  const qiEffectiveAt = readInstant(env.QI_ECONOMY_EFFECTIVE_AT, 'QI_ECONOMY_EFFECTIVE_AT');
  return {
    effectiveAt: readInstant(env.CULTIVATION_BALANCE_EFFECTIVE_AT, 'CULTIVATION_BALANCE_EFFECTIVE_AT'),
    paceEffectiveAt: readInstant(env.CULTIVATION_PACE_EFFECTIVE_AT, 'CULTIVATION_PACE_EFFECTIVE_AT'),
    rulesEffectiveAt: readInstant(env.CULTIVATION_RULES_EFFECTIVE_AT, 'CULTIVATION_RULES_EFFECTIVE_AT'),
    ...(qiEffectiveAt !== undefined && { qiEffectiveAt }),
    requireQiV2Registration:true,
    qiV2EffectiveAt: readInstant(env.QI_ECONOMY_V2_EFFECTIVE_AT, 'QI_ECONOMY_V2_EFFECTIVE_AT'),
    pauseWrites: env.CULTIVATION_PAUSE_WRITES === '1',
  };
}
