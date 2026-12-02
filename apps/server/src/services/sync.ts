import { createHash, createHmac, randomBytes } from 'node:crypto';
import * as g from '@xianxia/shared';
import type { CultivationPolicy } from './cultivationPolicy';
import type { Storage, SyncLock, SaveRecord, Audit, CultivationBackup } from './storage';
export function initialSave(now: number, economicAt?: number, rulesAt?: number): Omit<SaveRecord, 'userId'> {
  let state = g.createInitialPlayerState();
  if (economicAt !== undefined) state = g.migrateCultivationV3(state, economicAt);
  if (rulesAt !== undefined) state = g.migrateCultivationRulesV2(state, rulesAt);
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
const publicSave = (s: SaveRecord, now: number, message?: string, economicVersion?: 2 | 3, raw = false, economicRulesVersion?: 2): g.SyncResponse => ({
  skillSystemVersion: g.SKILL_SYSTEM_VERSION,
  attributeRulesVersion: g.ATTRIBUTE_RULES_VERSION,
  version: s.version,
  serverNow: now,
  pendingMs: s.pendingMs,
  state: raw ? s.state : g.clonePlayerState(s.state),
  actionResults: [],
  economicVersion,
  economicRulesVersion,
  message,
});
function safeState(p: g.PlayerState) {
  return (
    g.validNumericState(p) &&
    g.validIdentityState(p) &&
    (p.numericVersion === 3 ||
      (typeof p.realm.cultivationMicro === 'number' && p.realm.cultivationMicro <= g.getCultivationStorageCap(p))) &&
    g.validLoadoutState(p) &&
    g.validSectState(p.sect) &&
    g.validMapState(p) &&
    g.validEventState(p) &&
    g.validCommerceState(p.commerce) &&
    Object.values(p.resources).every((n) => Number.isSafeInteger(n) && n >= 0) &&
    Number.isSafeInteger(p.spiritQi) &&
    p.spiritQi >= 0 &&

    Number.isFinite(p.age) &&
    p.age >= 0
  );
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
  async createInitialSave(now: number) {
    const economicAt = await this.activeCutover(now);
    const rulesAt = await this.activeRulesCutover(now, economicAt);
    return initialSave(now, economicAt ?? undefined, rulesAt ?? undefined);
  }
  async sync(userId: string, body: unknown): Promise<{ status: number; body: g.SyncResponse }> {
    const skillVersion = body && typeof body === 'object' && 'clientSkillSystemVersion' in body
      ? body.clientSkillSystemVersion : undefined;
    if (skillVersion !== g.SKILL_SYSTEM_VERSION) {
      const save = await this.db.getSave(userId);
      return { status: 426, body: publicSave(save, this.clock(), '需要更新客户端后才能使用新功法规则', undefined, true) };
    }
    const clientVersion = body && typeof body === 'object' && 'clientAttributeRulesVersion' in body
      ? body.clientAttributeRulesVersion : undefined;
    // A compatibility refusal is read-only and applies before acquiring a lock or registering cutovers.
    if (clientVersion !== g.ATTRIBUTE_RULES_VERSION) {
      const save = await this.db.getSave(userId);
      return { status: 426, body: publicSave(save, this.clock(), '需要更新客户端后才能使用新属性规则', undefined, true) };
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
      const before = await this.db.getSave(userId),
        requestTime = this.clock(),
        effectiveAt = await this.activeCutover(requestTime),
        rulesAt = await this.activeRulesCutover(requestTime, effectiveAt),
        economicRulesVersion = rulesAt !== null || before.state.cultivationRulesVersion === 2 ? 2 : undefined,
        now = Math.max(requestTime, before.lastSyncAt, effectiveAt ?? 0, rulesAt ?? 0),
        economicVersion = effectiveAt !== null || before.state.numericVersion === 3 ? 3 : 2;
      const claimed = body && typeof body === 'object' && 'clientNumericVersion' in body
        ? body.clientNumericVersion : undefined;
      // This is client compatibility, not cheating. It precedes all player settlement/writes.
      if (economicVersion === 3 && claimed !== g.CULTIVATION_NUMERIC_VERSION)
        return { status: 426, body: publicSave(before, now, '需要更新客户端后才能继续修行', 3, true) };
      const claimedRules = body && typeof body === 'object' && 'clientCultivationRulesVersion' in body
        ? body.clientCultivationRulesVersion : undefined;
      if (economicRulesVersion === 2 && claimedRules !== g.CULTIVATION_RULES_VERSION)
        return {status:426,body:publicSave(before,now,'需要更新客户端后才能继续修行',3,true,2)};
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
      if (parsed.data.baseVersion !== before.version)
        return {
          status: 409,
          body: publicSave(before, now, '存档版本已更新，请确认最新进度', economicVersion, false, economicRulesVersion),
        };
      const transitioning = economicVersion === 3 && before.state.numericVersion !== 3;
      const transitioningRules = economicRulesVersion === 2 && before.state.cultivationRulesVersion !== 2;
      const transitioningGongfa = before.state.skillSystemVersion === undefined;
      if ((transitioning || transitioningRules || transitioningGongfa) && parsed.data.actions.length) {
        // First acquire the new authoritative plan. A V3-capable application may still
        // hold quotes and queued intentions produced under the old rules.
        return {status:409,body:publicSave(before,now,'规则已调整，请读取最新存档后重新确认操作',economicVersion,true,economicRulesVersion)};
      }
      let validated: g.PlayerState;
      try {
        validated = g.migrateNumericState(before.state);
        if (!g.validNumericState(validated)) throw new Error('Invalid player numeric state');
        if (transitioningGongfa ? !g.validLegacyGongfaSnapshot(validated) : !g.validLoadoutState(validated))
          throw new Error('Invalid skill snapshot');
      } catch {
        throw Object.assign(new Error('存档格式无法读取，原数据已保留'), {statusCode:503});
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
      const tick = transitioning
        ? g.settleCultivationCutover(before.state, elapsedMs,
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
      if (sourceSnapshotHash) {
        try {
          state = g.migrateLegacyGongfa(state, sourceSnapshotHash);
        } catch {
          throw Object.assign(new Error('旧功法存档校验失败，原数据已保留'), { statusCode: 503 });
        }
      }
      const logs: Audit[] = [];
      let nonce = before.nonce;
      for (const [index, action] of parsed.data.actions.entries()) {
        nonce++;
        const result = g.replayAction(state, action, privateActionSeed(before.rngSeed, nonce));
        if (!result.ok || !safeState(result.nextState))
          return reject('illegal_action', {
            index,
            kind: action.kind,
            reason: result.reason ?? 'invalid_result',
          });
        state = result.nextState;
        logs.push({ action, nonce, result: result.detail ?? null });
      }
      if (!safeState(state)) return reject('invalid_tick_result', {});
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
        transitioningRules ? backup : undefined, sourceSnapshotHash ? { ...backup, sourceSnapshotHash } : undefined)))
        return {
          status: 409,
          body: publicSave(await this.db.getSave(userId), this.clock(), '存档版本已更新', economicVersion),
        };
      return {
        status: 200,
        body: {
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
