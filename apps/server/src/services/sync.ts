import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import * as g from '@xianxia/shared';
import type { CultivationPolicy } from './cultivationPolicy';
import type { Storage, SyncLock, SaveRecord, Audit, CultivationBackup } from './storage';
export function initialSave(now: number, economicAt?: number, rulesAt?: number, qiAt?: number): Omit<SaveRecord, 'userId'> {
  let state = g.createInitialPlayerState();
  if (economicAt !== undefined) state = g.migrateCultivationV3(state, economicAt);
  if (rulesAt !== undefined) state = g.migrateCultivationRulesV2(state, rulesAt);
  if (qiAt !== undefined) state = g.migrateQiEconomyV1(state, qiAt);
  state = g.applyDailyStaminaReset(state, g.getMapDayKey(Math.floor(now / 1000)));
  state = g.advanceSectDay(state, Math.floor(now / 1000));
  state.lastSyncAt = Math.floor(now / 1000);
  return {
    version: 1,
    state,
    lastSyncAt: now,
    pendingMs: 0,
    rngSeed: randomBytes(32).toString('hex'),
    nonce: 0n,
  };
}
export function privateActionSeed(secret: string, nonce: bigint) {
  const b = createHmac('sha256', secret).update(`action:${nonce}`).digest();
  return { keyLow: b.readUInt32LE(0), keyHigh: b.readUInt32LE(4) };
}
const publicSave = (s: SaveRecord, now: number, message?: string, economicVersion?: 2 | 3, economicRulesVersion?: 2): g.SyncResponse => ({
  qiEconomyCapability: g.QI_ECONOMY_RULES_VERSION,
  qiEconomyRulesVersion: s.state.qiEconomyRulesVersion,
  skillSystemVersion: g.SKILL_SYSTEM_VERSION,
  attributeRulesVersion: g.ATTRIBUTE_RULES_VERSION,
  version: s.version,
  serverNow: now,
  pendingMs: s.pendingMs,
  state: s.state,
  actionResults: [],
  economicVersion,
  economicRulesVersion,
  message,
});
function unreadableSave() {
  return Object.assign(new Error('存档格式无法读取，原数据已保留'), { statusCode: 503 });
}
/** Random action must be last: a deliberately failing dependent action must not become a free RNG oracle. */
export function isRandom(a: g.ClientAction) {
  return (
    a.kind === 'realmBreakthrough' ||
    a.kind === 'testRoots' ||
    a.kind === 'refineOre' ||
    a.kind === 'encounter' ||
    (a.kind === 'growth' && a.command.type === 'craft') ||
    (a.kind === 'commerce' && a.command.type === 'challenge') ||
    (a.kind === 'sect' && a.command.type === 'bounty') ||
    (a.kind === 'map' && ['explore', 'choice', 'sweep'].includes(a.command.type)) ||
    (a.kind === 'world' && ['tower', 'forbidden', 'arena'].includes(a.command.type))
  );
}
export class SyncService {
  constructor(
    private db: Storage,
    private locks: SyncLock,
    private clock = Date.now,
    private cultivation: CultivationPolicy = {},
  ) {
    if (cultivation.effectiveAt !== undefined &&
        (!Number.isSafeInteger(cultivation.effectiveAt) || cultivation.effectiveAt < 0))
      throw new Error('Invalid cultivation effective instant');
    const rules = cultivation.rulesEffectiveAt;
    if (rules !== undefined && (!Number.isSafeInteger(rules) || rules < (cultivation.effectiveAt ?? 0)))
      throw new Error('Invalid cultivation rules effective instant');
    const qi = cultivation.qiEffectiveAt;
    if (qi !== undefined && (!Number.isSafeInteger(qi) || qi < (rules ?? 0)))
      throw new Error('Invalid Qi economy effective instant');
  }
  private activatedAt: number | null = null;
  private async activeCutover(now: number) {
    if (this.activatedAt !== null) return this.activatedAt;
    const planned = this.cultivation.effectiveAt;
    const candidate = planned !== undefined && now >= planned ? planned : undefined;
    const stored = await this.db.cultivationEffectiveAt(candidate);
    // Another server may have activated while this lookup was in flight.
    if (stored !== null) this.activatedAt = stored;
    return this.activatedAt;
  }
  private activatedRulesAt: number | null = null;
  private async activeRulesCutover(now: number, economicAt: number | null) {
    if (this.activatedRulesAt !== null) return this.activatedRulesAt;
    const planned = this.cultivation.rulesEffectiveAt;
    if (planned !== undefined && economicAt !== null && planned < economicAt)
      throw new Error('Cultivation rules cutover precedes the registered numeric cutover');
    const candidate = planned !== undefined && economicAt !== null && now >= planned ? planned : undefined;
    const stored = await this.db.cultivationEffectiveAt(candidate, 4);
    if (stored !== null) {
      if (economicAt === null || stored < economicAt) throw new Error('Invalid registered rules cutover');
      this.activatedRulesAt = stored;
    }
    return this.activatedRulesAt;
  }
  private activatedQiAt: number | null = null;
  private async activeQiCutover(now: number, rulesAt: number | null) {
    if (this.activatedQiAt !== null) return this.activatedQiAt;
    const proposed = this.cultivation.qiEffectiveAt;
    const candidate = proposed !== undefined && now >= proposed && rulesAt !== null ? proposed : undefined;
    const stored = await this.db.cultivationEffectiveAt(candidate, 5);
    if (stored !== null && (rulesAt === null || stored < rulesAt))
      throw new Error('Qi economy cutover precedes cultivation rules V2');
    this.activatedQiAt = stored;
    return stored;
  }
  async qiRulesDue(now: number) {
    const planned = this.cultivation.qiEffectiveAt;
    return (planned !== undefined && now >= planned) || (await this.db.cultivationEffectiveAt(undefined, 5)) !== null;
  }
  async createInitialSave(now: number) {
    const economicAt = await this.activeCutover(now);
    const rulesAt = await this.activeRulesCutover(now, economicAt);
    const qiAt = await this.activeQiCutover(now, rulesAt);
    return initialSave(now, economicAt ?? undefined, rulesAt ?? undefined, qiAt ?? undefined);
  }
  async sync(userId: string, body: unknown): Promise<{ status: number; body: g.SyncResponse }> {
    const skillVersion = body && typeof body === 'object' && 'clientSkillSystemVersion' in body
      ? body.clientSkillSystemVersion : undefined;
    if (skillVersion !== g.SKILL_SYSTEM_VERSION) {
      const save = await this.db.getSave(userId);
      return { status: 426, body: publicSave(save, this.clock(), '需要更新客户端后才能使用新功法规则') };
    }
    const clientVersion = body && typeof body === 'object' && 'clientAttributeRulesVersion' in body
      ? body.clientAttributeRulesVersion : undefined;
    // A compatibility refusal is read-only and applies before acquiring a lock or registering cutovers.
    if (clientVersion !== g.ATTRIBUTE_RULES_VERSION) {
      const save = await this.db.getSave(userId);
      return { status: 426, body: publicSave(save, this.clock(), '需要更新客户端后才能使用新属性规则') };
    }
    const claimedQi = body && typeof body === 'object' && 'clientQiEconomyRulesVersion' in body
      ? body.clientQiEconomyRulesVersion : undefined;
    if (claimedQi !== g.QI_ECONOMY_RULES_VERSION) {
      const save = await this.db.getSave(userId);
      if (claimedQi !== undefined || save.state.qiEconomyRulesVersion || await this.qiRulesDue(this.clock()))
        return { status: 426, body: publicSave(save, this.clock(), '需要更新客户端后才能使用新灵气规则') };
    }
    const token = await this.locks.acquire(userId);
    if (!token)
      return {
        status: 423,
        body: publicSave(
          await this.db.getSave(userId),
          this.clock(),
          '同步正在处理，请稍后重试',
        ),
      };
    try {
      const before = await this.db.getSave(userId);
      let prepared: ReturnType<typeof g.prepareCloudPlayerSave>;
      try {
        prepared = g.prepareCloudPlayerSave(before.state);
      } catch {
        throw unreadableSave();
      }
      const validated = prepared.state,
        requestTime = this.clock(),
        effectiveAt = await this.activeCutover(requestTime),
        rulesAt = await this.activeRulesCutover(requestTime, effectiveAt),
        qiAt = await this.activeQiCutover(requestTime, rulesAt),
        economicRulesVersion = rulesAt !== null || before.state.cultivationRulesVersion === 2 ? 2 : undefined,
        now = Math.max(requestTime, before.lastSyncAt, effectiveAt ?? 0, rulesAt ?? 0, qiAt ?? 0),
        economicVersion = effectiveAt !== null || before.state.numericVersion === 3 ? 3 : 2;
      const qiActive = qiAt !== null || before.state.qiEconomyRulesVersion === 1;
      if (qiActive && claimedQi !== g.QI_ECONOMY_RULES_VERSION)
        return { status: 426, body: publicSave(before, now, '需要更新客户端后才能使用新灵气规则') };
      const claimed = body && typeof body === 'object' && 'clientNumericVersion' in body
        ? body.clientNumericVersion : undefined;
      // This is client compatibility, not cheating. It precedes all player settlement/writes.
      if (economicVersion === 3 && claimed !== g.CULTIVATION_NUMERIC_VERSION)
        return { status: 426, body: publicSave(before, now, '需要更新客户端后才能继续修行', 3) };
      const claimedRules = body && typeof body === 'object' && 'clientCultivationRulesVersion' in body
        ? body.clientCultivationRulesVersion : undefined;
      if (economicRulesVersion === 2 && claimedRules !== g.CULTIVATION_RULES_VERSION)
        return {status:426,body:publicSave(before,now,'需要更新客户端后才能继续修行',3,2)};
      if (this.cultivation.pauseWrites)
        return { status: 503, body: publicSave(before, now, '修行结算暂时暂停，请稍后再试', economicVersion) };
      const parsed = g.syncRequestSchema.safeParse(body);
      const reject = async (reason: string, detail: unknown) => {
        await this.db.flag(userId, reason, detail);
        return {
          status: 422,
          body: publicSave(before, now, '操作未通过校验，已恢复权威存档', economicVersion),
        };
      };
      if (!parsed.success)
        return reject('invalid_payload', {
          issues: parsed.error.issues.map((i) => ({
            path: i.path,
            code: i.code,
          })),
        });
      if (parsed.data.baseVersion !== before.version) {
        // The previous response may have been lost after the CAS committed.
        // Match the single quoted action, the account and the committed version.
        const [action] = parsed.data.actions;
        if (qiActive && parsed.data.actions.length === 1 && parsed.data.baseVersion + 1 === before.version &&
            g.hasQiActionQuote(action)) {
          const receipts = await this.db.committedActions(userId, before.version);
          if (receipts.length === 1 && isDeepStrictEqual(receipts[0].action, action))
            return { status: 200, body: {
              ...publicSave(before, before.lastSyncAt, undefined, economicVersion, economicRulesVersion),
              actionResults: [receipts[0].result],
            } };
        }
        return {
          status: 409,
          body: { ...publicSave(before, before.lastSyncAt, '存档版本已更新，请确认最新进度', economicVersion, economicRulesVersion),
            qiEconomyRulesVersion: qiActive ? 1 : undefined },
        };
      }
      const transitioning = economicVersion === 3 && before.state.numericVersion !== 3;
      const transitioningRules = economicRulesVersion === 2 && before.state.cultivationRulesVersion !== 2;
      const transitioningGongfa = before.state.skillSystemVersion === undefined;
      const transitioningQi = qiActive && !before.state.qiEconomyRulesVersion;
      if ((transitioning || transitioningRules || transitioningGongfa || transitioningQi) && parsed.data.actions.length) {
        // First acquire the new authoritative plan. A V3-capable application may still
        // hold quotes and queued intentions produced under the old rules.
        return {status:409,body:{...publicSave(before,now,'规则已调整，请读取最新存档后重新确认操作',economicVersion,economicRulesVersion),
          qiEconomyRulesVersion: qiActive ? 1 : undefined}};
      }
      if (before.version >= 2147483647) return reject('version_exhausted', {});
      if (parsed.data.actions.slice(0, -1).some(isRandom))
        return reject('random_action_must_be_last', {});
      const elapsedMs = now - before.lastSyncAt;
      const totalLegacyMs = elapsedMs + before.pendingMs;
      const rulesCutover = transitioningRules ? {
        effectiveAt: rulesAt!,
        prefixMs: Math.min(elapsedMs, Math.max(0, rulesAt! - before.lastSyncAt)),
      } : undefined;
      const numericCutover = transitioning ? {
        effectiveAt: effectiveAt!, prefixMs: Math.min(elapsedMs, Math.max(0, effectiveAt! - before.lastSyncAt)),
      } : undefined;
      const tick = transitioningQi
        ? g.settleQiEconomyCutover(transitioning ? prepared.originalDenomination : validated, elapsedMs,
            { effectiveAt: qiAt!, prefixMs: Math.min(elapsedMs, Math.max(0, qiAt! - before.lastSyncAt)) },
            { numeric: numericCutover, rules: rulesCutover, pendingMs: before.pendingMs })
        : transitioning
        ? g.settleCultivationCutover(prepared.originalDenomination, elapsedMs,
            Math.min(elapsedMs, Math.max(0, effectiveAt! - before.lastSyncAt)), before.pendingMs, effectiveAt!, rulesCutover)
        : rulesCutover
          ? g.settleCultivationRulesCutover(validated, elapsedMs, rulesCutover.prefixMs, rulesCutover.effectiveAt)
          : economicVersion === 3
          ? g.applyCultivationTime(validated, elapsedMs)
          : g.applyTimeTick(validated, Math.min(Math.floor(totalLegacyMs / 1000), g.TIME.maxOfflineSeconds));
      const pendingMs = economicVersion === 3 ? 0 : totalLegacyMs % 1000;
      const backup: CultivationBackup = {
        state:before.state,version:before.version,lastSyncAt:before.lastSyncAt,pendingMs:before.pendingMs,
      };
      let state = g.applyDailyStaminaReset(
        tick.nextState,
        g.getMapDayKey(Math.floor(now / 1000)),
      );
      state = g.advanceSectDay(state, Math.floor(now / 1000));
      const sourceSnapshotHash = transitioningGongfa
        ? createHash('sha256').update(JSON.stringify(backup)).digest('hex') : undefined;
      if (!g.validPlayerSaveState(state)) throw unreadableSave();
      if (sourceSnapshotHash) {
        try {
          state = g.migrateLegacyGongfa(state, sourceSnapshotHash);
        } catch {
          throw unreadableSave();
        }
        if (!g.validPlayerSaveState(state)) throw unreadableSave();
      }
      const logs: Audit[] = [];
      let nonce = before.nonce;
      for (const [index, action] of parsed.data.actions.entries()) {
        nonce++;
        const result = g.replayAction(state, action, privateActionSeed(before.rngSeed, nonce));
        if (!result.ok && state.qiEconomyRulesVersion &&
            ['stale_qi_quote', 'insufficient_capacity', 'invalid_withdrawal', 'pool_locked',
              'insufficient_qi', 'skill_spirit_pool_required', 'insufficient_materials', 'realm_cap',
              'world_cap', 'max_stage', 'untested'].includes(result.reason ?? ''))
          return { status: 409, body: publicSave(before, before.lastSyncAt, '操作条件已变化，请重新读取报价', economicVersion, economicRulesVersion) };
        if (!result.ok || !g.validPlayerSaveState(result.nextState))
          return reject('illegal_action', {
            index,
            kind: action.kind,
            reason: result.reason ?? 'invalid_result',
          });
        state = result.nextState;
        logs.push({ action, nonce, result: result.detail ?? null });
      }
      state.version = before.version + 1;
      state.lastSyncAt = Math.floor(now / 1000);
      const next = {
        ...before,
        state,
        version: state.version,
        lastSyncAt: now,
        pendingMs,
        nonce,
      };
      const snapshot =
        state.realm.realmId !== before.state.realm.realmId
          ? 'realm_breakthrough'
          : g.getMapDayKey(Math.floor(now / 1000)) >
              g.getMapDayKey(Math.floor(before.lastSyncAt / 1000))
            ? 'daily'
            : null;
      if (!(await this.db.commit(before.version, next, logs, snapshot, transitioning ? backup : undefined,
        transitioningRules ? backup : undefined, sourceSnapshotHash ? { ...backup, sourceSnapshotHash } : undefined, transitioningQi ? backup : undefined)))
        return {
          status: 409,
          body: publicSave(await this.db.getSave(userId), this.clock(), '存档版本已更新', economicVersion),
        };
      return {
        status: 200,
        body: {
          qiEconomyCapability: g.QI_ECONOMY_RULES_VERSION,
          qiEconomyRulesVersion: state.qiEconomyRulesVersion,
          skillSystemVersion: g.SKILL_SYSTEM_VERSION,
          attributeRulesVersion: g.ATTRIBUTE_RULES_VERSION,
          version: next.version,
          serverNow: now,
          pendingMs,
          state,
          economicVersion,
          economicRulesVersion,
          tickSummary: economicVersion === 3 ? tick.summary : {
            ...tick.summary, capped: totalLegacyMs > g.TIME.maxOfflineSeconds * 1000,
          },
          actionResults: logs.map((l) => l.result),
        },
      };
    } finally {
      await this.locks.release(userId, token);
    }
  }
}
