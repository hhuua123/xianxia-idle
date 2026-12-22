import { createHash, createHmac, randomBytes } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import * as g from '@xianxia/shared';
import type { CultivationPolicy } from './cultivationPolicy';
import type { MailClaim, Storage, SyncLock, SaveRecord, Audit, CultivationBackup } from './storage';
export function initialSave(now: number, economicAt?: number, rulesAt?: number, qiAt?: number, qiV2At?: number): Omit<SaveRecord, 'userId'> {
  let state = g.createInitialPlayerState();
  // Activate V3 only after a capable client has restored the authoritative save.
  state.pets = {...state.pets!,rulesVersion:undefined};
  if (economicAt !== undefined) state = g.migrateCultivationV3(state, economicAt);
  if (rulesAt !== undefined) state = g.migrateCultivationRulesV2(state, rulesAt);
  if (qiAt !== undefined) state = g.migrateQiEconomyV1(state, qiAt);
  if (qiV2At !== undefined) state = g.migrateQiEconomyV2(state,qiV2At,true);
  state = g.applyDailyStaminaReset(state, g.getMapDayKey(Math.floor(now / 1000)));
  state = g.advanceSectDay(state, Math.floor(now / 1000));
  state = g.enableManualTribulation(state);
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
export function privateCultivationSeed(secret: string) {
  const b = createHmac('sha256', secret).update('cultivation-rounds:v1').digest();
  return { keyLow: b.readUInt32LE(0), keyHigh: b.readUInt32LE(4) };
}
const publicSave = (s: SaveRecord, now: number, message?: string, economicVersion?: 2 | 3, economicRulesVersion?: 2): g.SyncResponse => ({
  tribulationRulesVersion: g.TRIBULATION_RULES_VERSION,
  qiV2Capability: 2,
  qiEconomyCapability: g.QI_ECONOMY_RULES_VERSION,
  qiEconomyRulesVersion: s.state.qiEconomyRulesVersion,
  skillSystemVersion: g.SKILL_SYSTEM_VERSION,
  attributeRulesVersion: g.ATTRIBUTE_RULES_VERSION,
  version: s.version,
  serverNow: now,
  pendingMs: s.pendingMs,
  // 下发前清掉已下架物品，客户端不会收到无法识别的物品。
  state: g.publicDailyRealmPlayer(g.purgeRetiredItems(s.state)),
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
    (a.kind === 'artifact' && ['craft','strength','ascend','wash'].includes(a.intent.type)) ||
    (a.kind==='growth' && a.command.type==='estate' && ['auction','visit'].includes(a.command.intent.type)) ||
    a.kind === 'spiritPool' || a.kind === 'disciples' || a.kind === 'travel' ||
    (a.kind === 'dailyRealm' && ['challenge','reveal','chord','towerStart'].includes(a.command.type)) ||
    (a.kind === 'growth' && a.command.type === 'enhance') ||
    (a.kind === 'sumeru' && a.command.type === 'start') ||
    (a.kind === 'fishing' && a.command.type === 'cast') ||
    (a.kind === 'system' && a.command.type === 'draw') ||
    (a.kind === 'pet' && g.petNeedsRandom(a.command)) ||
    a.kind === 'realmBreakthrough' ||
    a.kind === 'testRoots' ||
    a.kind === 'refineOre' ||
    a.kind === 'encounter' ||
    (a.kind === 'growth' && (a.command.type === 'craft' || a.command.type === 'alchemy'||a.command.type==='forging'&&a.command.intent.type==='craft')) ||
    (a.kind === 'commerce' && a.command.type === 'challenge') ||
    (a.kind === 'sect' && (a.command.type === 'bounty' || a.command.type === 'deepRetreat' || a.command.type === 'tournament')) ||
    (a.kind === 'map' && ['explore', 'choice', 'sweep','autoRun','streetFight'].includes(a.command.type)) ||
    (a.kind === 'world' && ['tower', 'foundry', 'mifaGuard','forbidden', 'arena', 'arenaLadder','xuanluChallenge','xuanluSweep'].includes(a.command.type))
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
    const qiV2 = cultivation.qiV2EffectiveAt;
    if (qiV2 !== undefined && (!Number.isSafeInteger(qiV2) || qiV2 < (qi ?? rules ?? 0)))
      throw new Error('Invalid Qi V2 effective instant');
  }
  private readonly registeredCutovers = new Map<3 | 4 | 5 | 6, number>();

  private async resolveCutovers(now: number, register: boolean) {
    const resolve = async (id: 3 | 4 | 5 | 6, planned?: number, prerequisite: number | null = 0) => {
      if (prerequisite === null) return null;
      const candidate = planned !== undefined && planned >= prerequisite && now >= planned ? planned : undefined;
      const existing = this.registeredCutovers.get(id) ?? await this.db.cultivationEffectiveAt(undefined, id);
      const stored = existing ?? (register && candidate !== undefined
        ? await this.db.cultivationEffectiveAt(candidate, id)
        : null);
      if (stored !== null) {
        if (stored < prerequisite) throw new Error('Invalid registered cutover order');
        this.registeredCutovers.set(id, stored);
      }
      return stored ?? candidate ?? null;
    };
    const economicAt = await resolve(3, this.cultivation.effectiveAt);
    const rulesAt = await resolve(4, this.cultivation.rulesEffectiveAt, economicAt);
    const qiAt = await resolve(5, this.cultivation.qiEffectiveAt, rulesAt);
    const configuredV2 = this.cultivation.qiV2EffectiveAt;
    const qiV2At = await resolve(6,configuredV2,qiAt ?? rulesAt ?? 0);
    return {economicAt, rulesAt, qiAt, qiV2At};
  }
  async qiRulesDue(now: number) {
    return (await this.resolveCutovers(now, false)).qiAt !== null;
  }
  async qiV2Due(now: number) {
    return (await this.resolveCutovers(now,false)).qiV2At !== null;
  }
  async createInitialSave(now: number, wantsV2 = false) {
    const {economicAt, rulesAt, qiAt, qiV2At} = await this.resolveCutovers(now,true);
    if (qiV2At !== null || (wantsV2 && this.cultivation.qiV2EffectiveAt === undefined))
      return initialSave(now,economicAt ?? now,rulesAt ?? now,qiAt ?? undefined,qiV2At ?? now);
    return initialSave(now,economicAt ?? undefined,rulesAt ?? undefined,qiAt ?? undefined);
  }
  async sync(userId: string, body: unknown, mail?: MailClaim): Promise<{ status: number; body: g.SyncResponse }> {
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
    const claimedQiV2 = body && typeof body === 'object' && 'clientQiV2' in body ? body.clientQiV2 : undefined;
    if (claimedQiV2 !== 2) {
      const saved = await this.db.getSave(userId);
      if (claimedQiV2 !== undefined || saved.state.qiV2 || await this.qiV2Due(this.clock()))
        return {status:426,body:publicSave(saved,saved.lastSyncAt,'需要更新客户端后才能使用新灵气规则')};
    }
    if (claimedQi !== g.QI_ECONOMY_RULES_VERSION && claimedQiV2 !== 2) {
      const save = await this.db.getSave(userId);
      if (claimedQi !== undefined || save.state.qiEconomyRulesVersion || await this.qiRulesDue(this.clock()))
        return { status: 426, body: publicSave(save, this.clock(), '需要更新客户端后才能使用新灵气规则') };
    }
    const petRules=body&&typeof body==='object'&&'clientPetRulesVersion' in body?body.clientPetRulesVersion:undefined;
    // Only legacy clients need a pre-lock compatibility read. The authoritative
    // read under the lock still checks the current save for every client.
    if (petRules !== 3) {
      const petSave = await this.db.getSave(userId);
      if (petSave.state.pets?.rulesVersion === 3)
        return {status:426,body:publicSave(petSave,petSave.lastSyncAt,'需要更新客户端后才能使用新灵兽规则')};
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
      if(petRules!==3 && before.state.pets?.rulesVersion===3) return {status:426,body:publicSave(before,before.lastSyncAt,'需要更新客户端后才能使用新灵兽规则')};
      let prepared: ReturnType<typeof g.prepareCloudPlayerSave>;
      try {
        prepared = g.prepareCloudPlayerSave(before.state);
        if(petRules!==3 && before.state.pets?.rulesVersion!==3)prepared.state={...prepared.state,pets:before.state.pets,petSystemVersion:before.state.petSystemVersion};
      } catch {
        throw unreadableSave();
      }
      const requestTime = this.clock();
      if (claimedQiV2 !== 2 && (before.state.qiV2 || await this.qiV2Due(requestTime)))
        return {status:426,body:publicSave(before,before.lastSyncAt,"需要更新客户端后才能使用新灵气规则")};
      if (claimedQiV2 !== 2 && claimedQi !== g.QI_ECONOMY_RULES_VERSION && await this.qiRulesDue(requestTime))
        return {status:426, body:publicSave(before, before.lastSyncAt, '需要更新客户端后才能使用新灵气规则')};
      const {economicAt: configuredAt, rulesAt: configuredRulesAt, qiAt, qiV2At} = await this.resolveCutovers(requestTime, true);
      const effectiveAt = configuredAt ?? qiV2At;
      const rulesAt = configuredRulesAt ?? qiV2At;
      const validated = g.enableManualTribulation(prepared.state),
        economicRulesVersion = rulesAt !== null || before.state.cultivationRulesVersion === 2 ? 2 : undefined,
        now = Math.max(requestTime, before.lastSyncAt, effectiveAt ?? 0, rulesAt ?? 0, qiAt ?? 0, qiV2At ?? 0),
        economicVersion = effectiveAt !== null || before.state.numericVersion === 3 ? 3 : 2;
      const qiActive = qiV2At !== null || qiAt !== null || !!before.state.qiEconomyRulesVersion;
      if (qiActive && claimedQiV2 !== 2 && claimedQi !== g.QI_ECONOMY_RULES_VERSION)
        return { status: 426, body: publicSave(before, now, '需要更新客户端后才能使用新灵气规则') };
      const claimed = body && typeof body === 'object' && 'clientNumericVersion' in body
        ? body.clientNumericVersion : undefined;
      // This is client compatibility, not cheating. It precedes all player settlement/writes.
      if (economicVersion === 3 && claimed !== g.CULTIVATION_NUMERIC_VERSION)
        return { status: 426, body: publicSave(before, now, '需要更新客户端后才能继续修行', 3) };
      const claimedTribulation = body && typeof body === 'object' && 'clientTribulationRulesVersion' in body
        ? body.clientTribulationRulesVersion : undefined;
      if (economicVersion === 3 && claimedTribulation !== g.TRIBULATION_RULES_VERSION)
        return {status:426,body:publicSave(before,now,'渡劫规则已更新，请更新客户端',3)};
      const claimedRules = body && typeof body === 'object' && 'clientCultivationRulesVersion' in body
        ? body.clientCultivationRulesVersion : undefined;
      if (economicRulesVersion === 2 && claimedRules !== g.CULTIVATION_RULES_VERSION)
        return {status:426,body:publicSave(before,now,'需要更新客户端后才能继续修行',3,2)};
      if (this.cultivation.pauseWrites)
        return { status: 503, body: publicSave(before, now, '修行结算暂时暂停，请稍后再试', economicVersion) };
      const parsed = g.syncRequestSchema.safeParse(body);
      const reject = async (reason: string, detail: unknown, message = '操作未通过校验，已恢复权威存档') => {
        await this.db.flag(userId, reason, detail);
        return {
          status: 422,
          body: publicSave(before, now, message, economicVersion),
        };
      };
      if (!parsed.success)
        return reject('invalid_payload', {
          issues: parsed.error.issues.map((i) => ({
            path: i.path,
            code: i.code,
          })),
        });
      const { baseVersion, actions, qiRequestId } = parsed.data;
      const hasPetAction = actions.some(action => action.kind === 'pet' || (action.kind==='growth'&&['alchemy','forging','estate','readWorldLetter'].includes(action.command.type)));
      const hasProgressionAction = actions.some(g.requiresProgressionReceipt);
      const quoted = qiActive && actions.some(g.hasQiActionQuote);
      const tracked = quoted || ((qiActive || hasPetAction || hasProgressionAction) && qiRequestId !== undefined && actions.length > 0);
      const recover = (version: number, receipts: readonly {result: unknown}[]) => ({
        status: 200, body: {
          ...publicSave(before, before.lastSyncAt, undefined, economicVersion, economicRulesVersion),
          qiActionCommit: {version, requestId:qiRequestId},
          actionResults: receipts.map(receipt => receipt.result),
        },
      });
      if (tracked && qiRequestId) {
        const committed = await this.db.committedQiRequest(userId, qiRequestId);
        if (committed) {
          // A writer may have advanced after our snapshot if the lease expired.
          if (committed.version > before.version)
            return {status:423,body:publicSave(before,before.lastSyncAt,'存档正在更新，请重试',economicVersion,economicRulesVersion)};
          const samePrefix = committed.receipts.every((receipt,index) =>
            receipt.qiRequestId === qiRequestId && isDeepStrictEqual(receipt.action, actions[index]));
          if (samePrefix && committed.receipts.length === actions.length)
            return recover(committed.version, committed.receipts);
          const last = actions.at(-1);
          const needsNewQuote = samePrefix && committed.receipts.length === actions.length - 1 &&
            last !== undefined && g.hasQiActionQuote(last);
          return {status:409,body:{
            ...publicSave(before,before.lastSyncAt, needsNewQuote
              ? '前序操作已保存，请重新读取报价' : '请求与已保存的操作不匹配',economicVersion,economicRulesVersion),
            ...(needsNewQuote && {qiQuoteRefresh:true,qiActionCommit:{version:committed.version,requestId:qiRequestId}}),
          }};
        }
      }
      if (baseVersion !== before.version) {
        // Older pending quotes may lack a request ID. Bind those to the
        // original write version and exact action list.
        const commitVersion = baseVersion + 1;
        if ((quoted || hasPetAction) && !qiRequestId && commitVersion <= before.version) {
          const receipts = await this.db.committedActions(userId, commitVersion);
          if (receipts.length === actions.length && receipts.every((receipt, index) =>
            receipt.qiRequestId === undefined && isDeepStrictEqual(receipt.action, actions[index])))
            return recover(commitVersion, receipts);
        }
        return {
          status: 409,
          body: { ...publicSave(before, before.lastSyncAt, '存档版本已更新，请确认最新进度', economicVersion, economicRulesVersion),
            qiEconomyRulesVersion: qiV2At !== null || before.state.qiV2 ? 2 : qiActive ? 1 : undefined, ...(quoted && {qiQuoteRefresh:true}) },
        };
      }
      const transitioningTribulation = economicVersion === 3 && !before.state.tribulation;
      const transitioning = economicVersion === 3 && before.state.numericVersion !== 3;
      const transitioningRules = economicRulesVersion === 2 && before.state.cultivationRulesVersion !== 2;
      const transitioningGongfa = before.state.skillSystemVersion === undefined;
      const transitioningQiV2 = qiV2At !== null && !before.state.qiV2;
      const transitioningQi = qiAt !== null && !before.state.qiEconomyRulesVersion;
      if ((transitioningTribulation || transitioning || transitioningRules || transitioningGongfa || transitioningQi || transitioningQiV2) && parsed.data.actions.length) {
        // First acquire the new authoritative plan. A V3-capable application may still
        // hold quotes and queued intentions produced under the old rules.
        return {status:409,body:{...publicSave(before,now,'规则已调整，请读取最新存档后重新确认操作',economicVersion,economicRulesVersion),
          qiEconomyRulesVersion: qiV2At !== null || before.state.qiV2 ? 2 : qiActive ? 1 : undefined}};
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
      const qiCutover = (at:number) => ({effectiveAt:at,prefixMs:Math.min(elapsedMs,Math.max(0,at-before.lastSyncAt))});
      const tick = transitioningQiV2
        ? g.settleQiV2Cutover(transitioning ? prepared.originalDenomination : validated,elapsedMs,qiCutover(qiV2At!),
            {numeric:numericCutover,rules:rulesCutover,qi:transitioningQi ? qiCutover(qiAt!) : undefined,pendingMs:before.pendingMs},privateCultivationSeed(before.rngSeed))
        : transitioningQi
        ? g.settleQiEconomyCutover(transitioning ? prepared.originalDenomination : validated, elapsedMs,
            { effectiveAt: qiAt!, prefixMs: Math.min(elapsedMs, Math.max(0, qiAt! - before.lastSyncAt)) },
            { numeric: numericCutover, rules: rulesCutover, pendingMs: before.pendingMs })
        : transitioning
        ? g.settleCultivationCutover(prepared.originalDenomination, elapsedMs,
            Math.min(elapsedMs, Math.max(0, effectiveAt! - before.lastSyncAt)), before.pendingMs, effectiveAt!, rulesCutover)
        : rulesCutover
          ? g.settleCultivationRulesCutover(validated, elapsedMs, rulesCutover.prefixMs, rulesCutover.effectiveAt)
          : economicVersion === 3
          ? g.applyCultivationTime(validated, elapsedMs, undefined, privateCultivationSeed(before.rngSeed),
              Math.min(elapsedMs, Math.max(0, (this.cultivation.paceEffectiveAt ?? 0) - before.lastSyncAt)))
          : g.applyTimeTick(validated, Math.min(Math.floor(totalLegacyMs / 1000), g.TIME.maxOfflineSeconds));
      const pendingMs = economicVersion === 3 ? 0 : totalLegacyMs % 1000;
      const backup: CultivationBackup = {
        state:before.state,version:before.version,lastSyncAt:before.lastSyncAt,pendingMs:before.pendingMs,
      };
      let state = g.applyDailyStaminaReset(
        g.enableManualTribulation(tick.nextState),
        g.getMapDayKey(Math.floor(now / 1000)),
      );
      state = g.advanceSectDay(state, Math.floor(now / 1000));
      if (state.disciples) state = g.settleDisciples(state,now,privateActionSeed(before.rngSeed,-2n),before.state.mapProgress.dailySweepsByRealm);
      if (!parsed.data.actions.some(a => a.kind==='travel')) state = g.refreshTravel(state,now);
      if(before.state.bestiary?.historyVersion!==1){
        const historicalIds=await this.db.historicalBestiaryIds(userId);
        state=g.recordBestiarySightings(g.backfillBestiaryHistory(state),historicalIds);
      }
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
        // Private auction key per save, stable across reconnects and other actions.
        const auction = action.kind==='growth' && action.command.type==='estate' && action.command.intent.type==='auction';
        const seed = auction ? privateActionSeed(before.rngSeed,-1n) : privateActionSeed(before.rngSeed, nonce);
        const result = g.replayAction(state, action, seed, now);
        if (!result.ok && action.kind==='growth' && ['estate','readWorldLetter'].includes(action.command.type))
          return {status:409,body:publicSave(before,before.lastSyncAt,result.reason,economicVersion,economicRulesVersion)};
        if (!result.ok && action.kind === 'sect' && action.command.type === 'tournament' &&
            (result.reason === 'inventory_full' || result.reason === 'resource_overflow'))
          return { status: 409, body: publicSave(before, before.lastSyncAt, result.reason, economicVersion, economicRulesVersion) };
        if (!result.ok && ['deep_retreat_unavailable','deep_retreat_changed','retreat_token_limit','retreat_storage_full','retreat_already_claimed','retreat_realm_required',
          'workshop_tool_owned','workshop_realm_required','duty_requirements','bounty_realm_required',
          'bounty_already_completed','sect_donation_removed'].includes(result.reason ?? ''))
          return {status:409,body:{...publicSave(before,before.lastSyncAt,result.reason,economicVersion,economicRulesVersion)}};
        if (!result.ok && (result.reason===g.MARKET_INJURY_MESSAGE||result.reason==='mifa_locked'||g.isDailyProgressionAction(action)||result.reason==='tower_salary_retired'))
          return {status:409,body:{...publicSave(before,before.lastSyncAt,result.reason,economicVersion,economicRulesVersion)}};
        if (!result.ok && (result.reason==='use_alchemy_workshop' ||
          (action.kind==='world' && action.command.type==='foundry')))
          return {status:409,body:{...publicSave(before,before.lastSyncAt,result.reason,economicVersion,economicRulesVersion)}};
        if (!result.ok && ((action.kind === 'pet' && result.reason !== 'invalid_pet_action') ||
          (action.kind==='growth'&&['alchemy','forging'].includes(action.command.type)&&!['invalid_alchemy_action','invalid_alchemy_gift','invalid_forging_action'].includes(result.reason??''))))
          return {status: 409, body: {...publicSave(before, before.lastSyncAt, result.reason,
            economicVersion, economicRulesVersion)}};
        if (!result.ok && state.qiEconomyRulesVersion &&
            ['stale_qi_quote', 'insufficient_capacity', 'invalid_withdrawal', 'pool_locked',
              'insufficient_qi', 'skill_spirit_pool_required', 'insufficient_materials', 'realm_cap',
              'world_cap', 'max_stage', 'untested', 'root_allowance', 'pool_exchange_only', 'daily_limit',
              'insufficient_food', 'insufficient_pool', 'inventory_full', 'servant_limit'].includes(result.reason ?? ''))
          return { status: 409, body: {
            ...publicSave(before, before.lastSyncAt, '操作条件已变化，请重新读取报价', economicVersion, economicRulesVersion),
            ...(g.hasQiActionQuote(action) && {qiQuoteRefresh:true}),
          } };
        if (!result.ok || !g.validPlayerSaveState(result.nextState))
          return reject('illegal_action', {
            index,
            kind: action.kind,
            reason: result.reason ?? 'invalid_result',
          }, action.kind === 'map' && result.reason && [
            'inventory_full', 'resource_overflow', 'insufficient_stamina', 'realm_daily_limit', 'secret_realm_locked',
          ].includes(result.reason) ? result.reason : undefined);
        state = petRules===3 ? g.migratePetsV3(result.nextState) : result.nextState;
        logs.push({ action, nonce, result: result.detail ?? null, ...(tracked && qiRequestId && {qiRequestId}) });
      }
      // Mail is a server-resolved receipt. Settle elapsed time with the old balance first.
      if (mail) {
        const granted = g.grantMail(state, mail.gifts);
        if (!granted) return {status:409,body:publicSave(before,before.lastSyncAt,
          '无法容纳全部附件，请核对纳戒和仓库容量',economicVersion,economicRulesVersion)};
        state = granted;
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
        transitioningRules ? backup : undefined, sourceSnapshotHash ? { ...backup, sourceSnapshotHash } : undefined, transitioningQi ? backup : undefined, transitioningQiV2 ? backup : undefined, mail))) {
        // Keep a potentially committed request retryable until its audit record can be checked.
        const latest = await this.db.getSave(userId);
        return {
          status: tracked || hasPetAction ? 423 : 409,
          body: publicSave(latest, latest.lastSyncAt, '存档版本已更新', economicVersion, economicRulesVersion),
        };
      }
      return {
        status: 200,
        body: {
          tribulationRulesVersion: g.TRIBULATION_RULES_VERSION,
          qiV2Capability: 2,
          qiEconomyCapability: g.QI_ECONOMY_RULES_VERSION,
          qiEconomyRulesVersion: state.qiEconomyRulesVersion,
          skillSystemVersion: g.SKILL_SYSTEM_VERSION,
          attributeRulesVersion: g.ATTRIBUTE_RULES_VERSION,
          version: next.version,
          serverNow: now,
          pendingMs,
          state: g.publicDailyRealmPlayer(state),
          economicVersion,
          economicRulesVersion,
          tickSummary: economicVersion === 3 ? tick.summary : {
            ...tick.summary, capped: totalLegacyMs > g.TIME.maxOfflineSeconds * 1000,
          },
          actionResults: logs.map((l) => l.result),
          ...(tracked && {qiActionCommit:{version:next.version,requestId:qiRequestId}}),
        },
      };
    } finally {
      await this.locks.release(userId, token);
    }
  }
}
