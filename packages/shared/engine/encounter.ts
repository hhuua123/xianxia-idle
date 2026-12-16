import { getCultivationLayer, getCultivationPeriodCapPoints } from './cultivationCurve';
import { cultivationCostMicro } from './cultivationV3';
import { parseCultivationAmount } from './cultivationMoney';
import { creditResourceMicro } from './qiEconomy';
import { cultivationRewardMicro } from './numeric';
import { grantCultivation } from './cultivation';
import { CULTIVATION_SOURCE_PAUSED } from './cultivationPolicy';
import { rejectAction, succeedAction } from './action';
/** T1.3：固定五小时一遇；满队列丢弃当期事件且序号推进，不补发积压。
 * 奖励为固定配置值，seed 保留为服务端随机契约并严格校验，本期不随机放大奖励。
 * Buff 单槽覆盖刷新，不叠乘；整数剩余秒数由 tick 扣除。 */
import { addItem } from './inventory';
import { getItemConfig } from './itemConfig';
import file from '../config/encounters.json';
import {
  deepFreeze,
  expectArray,
  expectPositiveInt,
  expectRecord,
  expectString,
  makeFail,
} from './configValidate';
import { clonePlayerState } from './state';
import { isValidRngKeyPart } from './prng';
import { unitsToMicros } from './precision';
import type { PlayerState, ResourceId } from '../types/player';

export interface EncounterReward {
  item?: { itemId: string; quantity: number };
  cultivationPoints?: number;
  resources?: Partial<Record<ResourceId, number>>;
  buff?: { efficiencyRate: number; durationSeconds: number };
}
export interface EncounterConfig {
  id: string;
  title: string;
  text: string;
  choices: { label: string; resultText: string; reward: EncounterReward }[];
}
export function validateEncounters(raw: unknown) {
  const fail = makeFail('encounters.json');
  const root = expectRecord(raw, 'root', fail);
  const intervalSeconds = expectPositiveInt(root.intervalSeconds, 'intervalSeconds', fail);
  if (intervalSeconds < 14400 || intervalSeconds > 21600) fail('间隔必须在4–6小时内');
  const maxPending = expectPositiveInt(root.maxPending, 'maxPending', fail);
  if (maxPending > 3) fail('待处理上限不得超过3');
  const entries: EncounterConfig[] = expectArray(root.entries, 'entries', fail).map(
    (v) => {
      const e = expectRecord(v, 'entry', fail);
      const choices = expectArray(e.choices, 'choices', fail).map((v) => {
        const c = expectRecord(v, 'choice', fail),
          rw = expectRecord(c.reward, 'reward', fail);
        const reward: EncounterReward = {};
        for (const key of Object.keys(rw))
          if (!['cultivationPoints', 'resources', 'buff', 'item'].includes(key))
            fail('未知奖励类型');
        if (rw.cultivationPoints !== undefined)
          reward.cultivationPoints = expectPositiveInt(
            rw.cultivationPoints,
            'cultivationPoints',
            fail,
          );
        if (rw.item !== undefined) {
          const item = expectRecord(rw.item, 'item', fail);
          const itemId = expectString(item.itemId, 'itemId', fail);
          if (!getItemConfig(itemId)) fail('未知机缘物品');
          reward.item = {itemId, quantity: expectPositiveInt(item.quantity, 'quantity', fail)};
        }
        if (rw.resources !== undefined) {
          const rs = expectRecord(rw.resources, 'resources', fail);
          reward.resources = {};
          for (const key of Object.keys(rs)) {
            if (!['food', 'wood', 'iron', 'herb', 'rawOre', 'spiritStone'].includes(key))
              fail('未知资源');
            reward.resources[key as ResourceId] = expectPositiveInt(rs[key], key, fail);
          }
        }
        if (rw.buff !== undefined) {
          const b = expectRecord(rw.buff, 'buff', fail);
          // 整数倍率保证重伤与衰朽效率网格不被破坏。
          const efficiencyRate = expectPositiveInt(
            b.efficiencyRate,
            'efficiencyRate',
            fail,
          );
          if (efficiencyRate !== 2) fail('本期Buff倍率须为2');
          reward.buff = {
            efficiencyRate,
            durationSeconds: expectPositiveInt(
              b.durationSeconds,
              'durationSeconds',
              fail,
            ),
          };
        }
        if (Object.keys(reward).length === 0) fail('奖励不能为空');
        return {
          label: expectString(c.label, 'label', fail),
          resultText: expectString(c.resultText, 'resultText', fail),
          reward,
        };
      });
      if (choices.length !== 2) fail('必须恰好二选一');
      return {
        id: expectString(e.id, 'id', fail),
        title: expectString(e.title, 'title', fail),
        text: expectString(e.text, 'text', fail),
        choices,
      };
    },
  );
  if (entries.length < 8 || new Set(entries.map((e) => e.id)).size !== entries.length)
    fail('至少8条且ID唯一');
  if (!entries.some((entry) => entry.choices.some(hasResourceReward))) fail('至少一条奇遇包含资源奖励');
  return deepFreeze({ intervalSeconds, maxPending, entries });
}
function hasResourceReward(choice: EncounterConfig['choices'][number]) {
  return Object.keys(choice.reward.resources ?? {}).length > 0;
}
export const ENCOUNTERS = validateEncounters(file);
export function isEncounterChoiceAvailable(_state: Pick<PlayerState, 'numericVersion'>, _choice: EncounterConfig['choices'][number]) {
  return true;
}
export function canDismissEncounter(state: Pick<PlayerState, 'numericVersion'>, config: EncounterConfig) {
  return config.choices.every((choice) => !isEncounterChoiceAvailable(state, choice));
}
export function dismissEncounter(state: PlayerState, encounterInstanceId: number) {
  const pending = state.encounter.pending.find((entry) => entry.instanceId === encounterInstanceId);
  if (!pending) return rejectAction(state, 'encounter_not_pending');
  const config = ENCOUNTERS.entries.find((entry) => entry.id === pending.encounterId);
  if (!config || !canDismissEncounter(state, config))
    return rejectAction(state, 'encounter_cannot_dismiss');
  const next = clonePlayerState(state);
  next.encounter.pending = next.encounter.pending.filter((entry) => entry.instanceId !== encounterInstanceId);
  return succeedAction(next, {
    encounterInstanceId,
    encounterId: pending.encounterId,
    resultText: '此段见闻已了结，本次没有奖励。',
    dismissed: true,
  });
}
export function advanceEncounters(state: PlayerState, seconds: number) {
  const encounter = {
    ...state.encounter,
    pending: state.encounter.pending.map((p) => ({ ...p })),
  };
  const before = encounter.elapsedCaveSeconds;
  const after = before + seconds;
  if (!Number.isSafeInteger(after)) throw new Error('奇遇计时越界');
  const due =
    Math.floor(after / ENCOUNTERS.intervalSeconds) -
    Math.floor(before / ENCOUNTERS.intervalSeconds);
  const entries = ENCOUNTERS.entries;
  let added = 0;
  for (let i = 0; i < due; i += 1) {
    encounter.triggerCount += 1;
    if (encounter.pending.length >= ENCOUNTERS.maxPending) continue;
    const id = encounter.triggerCount;
    encounter.pending.push({
      instanceId: id,
      encounterId: entries[(id - 1) % entries.length].id,
      triggeredAtElapsedSeconds:
        (Math.floor(before / ENCOUNTERS.intervalSeconds) + i + 1) * ENCOUNTERS.intervalSeconds,
    });
    added += 1;
  }
  encounter.elapsedCaveSeconds = after;
  return { encounter, added };
}
export function resolveEncounterChoice(
  state: PlayerState,
  encounterInstanceId: number,
  choiceIndex: number,
  seed: number,
) {
  const reject = (reason: string) => ({
    ok: false as const,
    nextState: state,
    reason,
    detail: undefined,
  });
  if (!isValidRngKeyPart(seed)) return reject('invalid_seed');
  if (!Number.isSafeInteger(encounterInstanceId) || encounterInstanceId <= 0)
    return reject('invalid_instance');
  if (choiceIndex !== 0 && choiceIndex !== 1) return reject('invalid_choice');
  const pending = state.encounter.pending.find((p) => p.instanceId === encounterInstanceId);
  if (!pending) return reject('encounter_not_pending');
  const config = ENCOUNTERS.entries.find((e) => e.id === pending.encounterId);
  if (!config) return reject('unknown_encounter');
  const choice = config.choices[choiceIndex];
  if (!isEncounterChoiceAvailable(state, choice)) return reject(CULTIVATION_SOURCE_PAUSED);
  const legacy = state.numericVersion !== 3;
  let next = clonePlayerState(state);
  const resourcesGainedMicro: Partial<Record<ResourceId, number>> = {};
  const resourcesLostMicro: Partial<Record<ResourceId, number>> = {};
  for (const key of Object.keys(choice.reward.resources ?? {}) as ResourceId[]) {
    const gain = unitsToMicros(choice.reward.resources![key]!);
    if ((!state.qiEconomyRulesVersion || (key !== 'wood' && key !== 'iron' && key !== 'herb')) &&
        !Number.isSafeInteger(next.resources[key] + gain)) return reject('resource_overflow');
    const { credited, lost } = creditResourceMicro(state, next.resources, key, gain);
    resourcesGainedMicro[key] = credited;
    if (lost > 0) resourcesLostMicro[key] = lost;
  }
  const item = choice.reward.item;
  if (item) {
    const result = addItem(next, item.itemId, item.quantity);
    if (!result.ok) return reject(result.reason);
    next = result.nextState;
  }
  let cultivationGainedMicro = 0;
  let layersAdvanced = 0;
  if (!legacy) {
    const step = getCultivationLayer(next.realm,next.cultivationRulesVersion);
    const requested = step.nextCostPoints === null ? 0n : cultivationCostMicro(step.nextCostPoints)/100n;
    const balance = parseCultivationAmount(next.realm.cultivationMicro);
    const room = cultivationCostMicro(getCultivationPeriodCapPoints(next))-balance;
    const credited = room <= 0n ? 0n : requested < room ? requested : room;
    if (credited > BigInt(Number.MAX_SAFE_INTEGER)) return reject('cultivation_overflow');
    cultivationGainedMicro = Number(credited);
    next.realm.cultivationMicro = (balance+credited).toString();
    next.cultivationV3!.ledger.encounterMicro = (BigInt(next.cultivationV3!.ledger.encounterMicro ?? '0')+credited).toString();
  }
  if (legacy) {
    const granted = grantCultivation(
      next,
      cultivationRewardMicro(next, choice.reward.cultivationPoints ?? 0),
    );
    ({ nextState: next, cultivationGainedMicro, layersAdvanced } = granted);
    if (choice.reward.buff)
      next.cultivationBuff = {
        efficiencyRate: choice.reward.buff.efficiencyRate,
        remainingSeconds: choice.reward.buff.durationSeconds,
      };
  }
  next.encounter.pending = next.encounter.pending.filter(
    (p) => p.instanceId !== encounterInstanceId,
  );
  return {
    ok: true as const,
    nextState: next,
    reason: undefined,
    detail: {
      encounterInstanceId,
      resultText: item ? `${choice.resultText} 获得${getItemConfig(item.itemId)!.name} ×${item.quantity}。` : choice.resultText,
      resourcesGainedMicro,
      ...(state.qiEconomyRulesVersion && { resourcesLostMicro }),
      cultivationGainedMicro,
      layersAdvanced,
      buff: legacy ? choice.reward.buff : undefined,
    },
  };
}
