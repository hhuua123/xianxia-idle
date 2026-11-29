/** T1.3：固定五小时一遇；满队列丢弃当期事件且序号推进，不补发积压。
 * 奖励为固定配置值，seed 保留为服务端随机契约并严格校验，本期不随机放大奖励。
 * Buff 单槽覆盖刷新，不叠乘；整数剩余秒数由 tick 扣除。 */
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
import { CULTIVATION_MICROS_PER_POINT, unitsToMicros, expPerLayerMicro } from './precision';
import { getRealmConfig } from './config';
import type { PlayerState, ResourceId } from '../types/player';

export interface EncounterReward {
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
  const entries: EncounterConfig[] = expectArray(root.entries, 'entries', fail).map((v) => {
    const e = expectRecord(v, 'entry', fail);
    const choices = expectArray(e.choices, 'choices', fail).map((v) => {
      const c = expectRecord(v, 'choice', fail),
        rw = expectRecord(c.reward, 'reward', fail);
      const reward: EncounterReward = {};
      for (const key of Object.keys(rw))
        if (!['cultivationPoints', 'resources', 'buff'].includes(key)) fail('未知奖励类型');
      if (rw.cultivationPoints !== undefined)
        reward.cultivationPoints = expectPositiveInt(
          rw.cultivationPoints,
          'cultivationPoints',
          fail,
        );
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
        const efficiencyRate = expectPositiveInt(b.efficiencyRate, 'efficiencyRate', fail);
        if (efficiencyRate !== 2) fail('本期Buff倍率须为2');
        reward.buff = {
          efficiencyRate,
          durationSeconds: expectPositiveInt(b.durationSeconds, 'durationSeconds', fail),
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
  });
  if (entries.length < 8 || new Set(entries.map((e) => e.id)).size !== entries.length)
    fail('至少8条且ID唯一');
  return deepFreeze({ intervalSeconds, maxPending, entries });
}
export const ENCOUNTERS = validateEncounters(file);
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
  let added = 0;
  for (let i = 0; i < due; i += 1) {
    encounter.triggerCount += 1;
    if (encounter.pending.length >= ENCOUNTERS.maxPending) continue;
    const id = encounter.triggerCount;
    encounter.pending.push({
      instanceId: id,
      encounterId: ENCOUNTERS.entries[(id - 1) % ENCOUNTERS.entries.length].id,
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
  const choice = config.choices[choiceIndex],
    next = clonePlayerState(state);
  const resourcesGainedMicro: Partial<Record<ResourceId, number>> = {};
  for (const key of Object.keys(choice.reward.resources ?? {}) as ResourceId[]) {
    const gain = unitsToMicros(choice.reward.resources![key]!);
    if (!Number.isSafeInteger(next.resources[key] + gain)) return reject('resource_overflow');
    next.resources[key] += gain;
    resourcesGainedMicro[key] = gain;
  }
  const realm = getRealmConfig(next.realm.realmId),
    cap = expPerLayerMicro(realm);
  let cultivationGainedMicro =
    (choice.reward.cultivationPoints ?? 0) * CULTIVATION_MICROS_PER_POINT;
  const capacity =
    (realm.layersPerPeriod - next.realm.layer + 1) * cap - next.realm.cultivationMicro;
  cultivationGainedMicro = Math.min(cultivationGainedMicro, Math.max(0, capacity));
  next.realm.cultivationMicro += cultivationGainedMicro;
  let layersAdvanced = 0;
  while (next.realm.layer < realm.layersPerPeriod && next.realm.cultivationMicro >= cap) {
    next.realm.cultivationMicro -= cap;
    next.realm.layer += 1;
    layersAdvanced += 1;
  }
  if (choice.reward.buff)
    next.cultivationBuff = {
      efficiencyRate: choice.reward.buff.efficiencyRate,
      remainingSeconds: choice.reward.buff.durationSeconds,
    };
  next.encounter.pending = next.encounter.pending.filter(
    (p) => p.instanceId !== encounterInstanceId,
  );
  return {
    ok: true as const,
    nextState: next,
    reason: undefined,
    detail: {
      resultText: choice.resultText,
      resourcesGainedMicro,
      cultivationGainedMicro,
      layersAdvanced,
      buff: choice.reward.buff,
    },
  };
}
