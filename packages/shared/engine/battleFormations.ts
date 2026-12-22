import file from '../config/battleFormations.json';
import type { BattleSeed, BattleUnitKind, CombatStats, CombatUnit } from '../types/combat';
import { TEAM_BATTLE_MAX_PER_SIDE } from '../types/combat';
import { deepFreeze } from './configValidate';
import { keyedUniform } from './prng';
import { getMonster, monsterUnitKind } from './bestiary';
import { isPortraitKey } from './portraits';
import { SECT_IDS } from '../types/player';

/** 多敌人编组的静态配置。业务数值只在 battleFormations.json 中调整。 */
export const BATTLE_FORMATIONS = deepFreeze(file);
const bp = (n: unknown) => Number.isSafeInteger(n) && (n as number) > 0 && (n as number) <= 10000;
const weights = (list: readonly number[]) =>
  Array.isArray(list) && list.length >= 1 && list.length <= TEAM_BATTLE_MAX_PER_SIDE &&
  list.every((w) => Number.isSafeInteger(w) && w >= 0) && list.some((w) => w > 0);
{
  const f = BATTLE_FORMATIONS;
  if (f.version !== 1 || ![f.enemyStrengthBp,f.mapMonsterStrengthBp].every(n=>Number.isSafeInteger(n)&&n>0) ||
      ![1, 2, 3].every((k) => bp(f.groupScaleBp[String(k) as '1' | '2' | '3'])) ||
      !weights(f.map.battleSizeWeights) || f.map.battleSizeWeights.length > 3 ||
      ![1, 2, 3].includes(f.map.ambush.size) ||
      !bp(f.map.boss.leaderScaleBp) || !bp(f.map.boss.escortScaleBp) || f.map.boss.escorts < 0 || f.map.boss.escorts > 5 ||
      // 段末精英的主从倍率均读配置；校验允许首领倍率超过 10000。
      !(Number.isSafeInteger(f.map.elite?.leaderScaleBp) && f.map.elite.leaderScaleBp > 0 && f.map.elite.leaderScaleBp <= 30000) ||
      !bp(f.map.elite?.escortScaleBp) ||
      !bp(f.trial.leaderScaleBp) || !bp(f.trial.escortScaleBp) || f.trial.escortNames.length > 5 ||
      f.trial.escortPortraits.length !== f.trial.escortNames.length || !f.trial.escortPortraits.every(isPortraitKey) ||
      !isPortraitKey(f.playerPortrait) ||
      !SECT_IDS.every((id) => isPortraitKey(f.map.ambush.enforcerPortraits[id])) ||
      !bp(f.commerce.leaderScaleBp) || !bp(f.commerce.escortScaleBp) || !f.commerce.escortSuffix ||
      !Number.isSafeInteger(f.formationRandom.randomNonce) || f.formationRandom.randomNonce < 65536)
    throw new Error('[battleFormations] invalid config');
}

export interface EnemySource {
  name: string;
  /** 正式物种身份，同时用于头像和招牌神通；不允许用展示选项替换物种。 */
  monsterId?: string;
  stats: CombatStats;
  activeSkillIds: readonly string[];
}
/** 第 1 名敌人保留旧 ID `enemy`（兼容旧判定与钩子），其余为 `enemy-2`… */
export const enemySlotId = (index: number) => (index === 0 ? 'enemy' : `enemy-${index + 1}`);
/** 由静态配置生成敌方单位；scaleBp 同时缩放气血与攻击，保留整数气血。 */
export function createEnemyUnit(source: EnemySource, index: number, options: {
  name?: string; kind?: BattleUnitKind; scaleBp?: number; legacyEnemyId?: CombatUnit['legacyEnemyId'];
  monsterId?: string;
  monsterTier?: CombatUnit['monsterTier'];
  /** 现成头像路径（如商盟傀儡）；不参与结算。 */
  portrait?: string;
} = {}): CombatUnit {
  // 舆图连战保留损耗，单独定标，编队与难度只在最后取整一次。
  const strength = source.monsterId ? BATTLE_FORMATIONS.mapMonsterStrengthBp : BATTLE_FORMATIONS.enemyStrengthBp;
  const scale = (options.scaleBp ?? 10000) * strength / 100_000_000;
  const stats = { ...source.stats };
  if (scale !== 1) {
    stats.health = Math.max(1, Math.round(stats.health * scale));
    stats.attack = Math.round(stats.attack * scale * 1e6) / 1e6;
  }
  const monsterId = options.monsterId ?? source.monsterId;
  if(source.monsterId&&options.monsterId&&source.monsterId!==options.monsterId)
    throw new Error('[combat] cannot override a live monster identity');
  const entry = monsterId ? getMonster(monsterId) : undefined;
  return {
    id: enemySlotId(index),
    name: options.name ?? source.name,
    kind: options.kind ?? (entry ? monsterUnitKind(entry) : 'monster'),
    stats,
    health: stats.health,
    spirit: stats.spirit,
    shield: 0,
    buffs: [],
    skillCursor: 0,
    skills: source.activeSkillIds.map((skillId) => ({ skillId, level: 1 })),
    ...(options.legacyEnemyId ? { legacyEnemyId: options.legacyEnemyId } : {}),
    ...(monsterId ? { monsterId } : {}),
    ...(source.monsterId && entry ? { monsterSkillVersion: 1 as const, monsterTier: options.monsterTier ?? 'normal' } : {}),
    ...(options.portrait ? { portrait: options.portrait } : {}),
  };
}
/** 按权重从 [1..n] 取人数；roll ∈ [0,1)。 */
export function pickGroupSize(sizeWeights: readonly number[], roll: number) {
  const total = sizeWeights.reduce((s, w) => s + w, 0);
  let pick = roll * total;
  for (const [index, weight] of sizeWeights.entries()) {
    pick -= weight;
    if (pick < 0) return index + 1;
  }
  return sizeWeights.length;
}
export const groupScaleBp = (size: number) =>
  BATTLE_FORMATIONS.groupScaleBp[String(Math.min(3, Math.max(1, size))) as '1' | '2' | '3'];
/** 不占战斗随机流的编组随机数：使用与战斗 nonce 不相交的高位通道。 */
export const formationRoll = (seed: BattleSeed, lane: number) =>
  keyedUniform(seed.keyLow, seed.keyHigh, BATTLE_FORMATIONS.formationRandom.randomNonce + lane);
