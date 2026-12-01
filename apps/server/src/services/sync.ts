import { createHmac, randomBytes } from 'node:crypto';
import * as g from '@xianxia/shared';
import type { Storage, SyncLock, SaveRecord, Audit } from './storage';
export function initialSave(now: number): Omit<SaveRecord, 'userId'> {
  let state = g.createInitialPlayerState();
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
const publicSave = (s: SaveRecord, now: number, message?: string): g.SyncResponse => ({
  version: s.version,
  serverNow: now,
  pendingMs: s.pendingMs,
  state: g.clonePlayerState(s.state),
  actionResults: [],
  message,
});
function safeState(p: g.PlayerState) {
  return (
    g.validNumericState(p) &&
    g.validIdentityState(p) &&
    p.realm.cultivationMicro <= g.getCultivationStorageCap(p) &&
    g.validLoadoutState(p) &&
    g.validSectState(p.sect) &&
    g.validMapState(p) &&
    g.validEventState(p) &&
    g.validCommerceState(p.commerce) &&
    Object.values(p.resources).every((n) => Number.isSafeInteger(n) && n >= 0) &&
    Number.isSafeInteger(p.spiritQi) &&
    p.spiritQi >= 0 &&
    Number.isSafeInteger(p.realm.cultivationMicro) &&
    p.realm.cultivationMicro >= 0 &&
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
  ) {}
  async sync(userId: string, body: unknown): Promise<{ status: number; body: g.SyncResponse }> {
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
        now = Math.max(this.clock(), before.lastSyncAt),
        parsed = g.syncRequestSchema.safeParse(body);
      const reject = async (reason: string, detail: unknown) => {
        await this.db.flag(userId, reason, detail);
        return {
          status: 422,
          body: publicSave(before, now, '操作未通过校验，已恢复权威存档'),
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
          body: publicSave(before, now, '存档版本已更新，请确认最新进度'),
        };
      if (before.version >= 2147483647) return reject('version_exhausted', {});
      if (parsed.data.actions.slice(0, -1).some(isRandom))
        return reject('random_action_must_be_last', {});
      // 余量独立存于服务端，不能由客户端上报；封顶只丢弃超额整秒。
      const elapsedMs = now - before.lastSyncAt + before.pendingMs;
      const delta = Math.min(Math.floor(elapsedMs / 1000), g.TIME.maxOfflineSeconds);
      const pendingMs = elapsedMs % 1000;
      const tick = g.applyTimeTick(before.state, delta);
      let state = g.applyDailyStaminaReset(
        tick.nextState,
        g.getMapDayKey(Math.floor(now / 1000)),
      );
      state = g.advanceSectDay(state, Math.floor(now / 1000));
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
      if (!(await this.db.commit(before.version, next, logs, snapshot)))
        return {
          status: 409,
          body: publicSave(await this.db.getSave(userId), this.clock(), '存档版本已更新'),
        };
      return {
        status: 200,
        body: {
          version: next.version,
          serverNow: now,
          pendingMs,
          state,
          tickSummary: {
            ...tick.summary,
            capped: elapsedMs > g.TIME.maxOfflineSeconds * 1000,
          },
          actionResults: logs.map((l) => l.result),
        },
      };
    } finally {
      await this.locks.release(userId, token);
    }
  }
}
