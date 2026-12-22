import { ARENA_REALMS, type ArenaRealm } from '../types/events';
import file from '../config/trials.json';
import { deepFreeze } from './configValidate';
import { REALMS } from './config';
import { SECT_IDS, type RealmId, type SectId } from '../types/player';
import { COMBAT_STAT_IDS, type CombatStats } from '../types/combat';
import type { MapReward } from '../types/map';
import { getItemConfig } from './itemConfig';
import { getGongfaSource } from './gongfaConfig';
import { getSkillConfig } from './skillConfig';
import { isPortraitKey } from './portraits';
export interface TrialEnemy {
  name: string;
  stats: CombatStats;
  activeSkillIds: string[];
  /** 头像素材键（见 portraits.ts），仅展示。 */
  portrait: string;
  realmId?: RealmId;
  periodIndex?: number;
  layer?: number;
  intro?: string;
}
export interface TrialFloor {
  floor: number;
  enemy: TrialEnemy;
  reward: MapReward;
  dailyReward?: MapReward;
}
export interface ArenaProjection {
  sectId: SectId;
  legacyTitle: string;
  enemy: Omit<TrialEnemy, 'stats'> & { intro: string };
}
export interface ArenaStage {
  realmId: ArenaRealm;
  title: string;
  perRound: number;
  reputation: number;
  reward: MapReward;
  stats: Record<SectId, CombatStats>;
}
/** 连破论剑：对手依次轮换六派，功力逐位递增；里程奖励按该境首胜奖励折算，只发一次。 */
export interface ArenaLadderConfig {
  limit: number;
  startBp: number;
  stepBp: number;
  milestones: { wins: number; shareBp: number }[];
}
export type TrialConfig = Omit<typeof file, 'forbidden' | 'tower' | 'arena' | 'portal'> & {
  forbidden: { requiredRealm: RealmId; minRank: number; floors: TrialFloor[] };
  tower: {
    requiredRealm: RealmId;
    dailySpiritStonesPerFloor: number;
    milestoneEvery: number;
    floors: TrialFloor[];
  };
  arena: { requiredRealm: RealmId; ladder: ArenaLadderConfig; projections: ArenaProjection[]; stages: ArenaStage[] };
  portal: Omit<typeof file.portal, 'requiredRealm'> & { requiredRealm: RealmId };
};
export function validateTrialsFile(raw: unknown): Readonly<TrialConfig> {
  const c = raw as TrialConfig,
    int = (n: number, min = 0) => Number.isSafeInteger(n) && n >= min && n <= 1e6,
    realm = (id: string) => REALMS.some((r) => r.id === id);
  const enemy = (e: TrialEnemy) =>
    e &&
    e.name &&
    e.stats &&
    COMBAT_STAT_IDS.every(
      (k) => Number.isFinite(e.stats[k]) && e.stats[k] >= 0 && e.stats[k] <= 1e9,
    ) &&
    e.stats.health > 0 &&
    isPortraitKey(e.portrait) &&
    Array.isArray(e.activeSkillIds) &&
    e.activeSkillIds.length <= 6 &&
    e.activeSkillIds.every((id) => getSkillConfig(id)?.track === 'active');
  const reward = (r: MapReward, inheritance = false) =>
    r &&
    int(r.spiritStones) &&
    Array.isArray(r.items) &&
    r.items.every((i) => (getItemConfig(i.itemId) ||
      (inheritance && getGongfaSource(i.itemId)?.file === 'packages/shared/config/trials.json')) && int(i.quantity, 1));
  const floors = (f: TrialFloor[], n: number, forbidden = false) =>
    Array.isArray(f) &&
    f.length === n &&
    f.every((e, i) => e.floor === i + 1 && enemy(e.enemy) && reward(e.reward, forbidden && e.floor === 5));
  if (
    !c ||
    !c.forbidden ||
    !c.tower ||
    !c.arena ||
    !c.portal ||
    !realm(c.forbidden.requiredRealm) ||
    c.forbidden.requiredRealm !== 'jindan' ||
    c.forbidden.minRank !== 3 ||
    !floors(c.forbidden.floors, 6, true) ||
    !c.forbidden.floors
      .at(-1)!
      .reward.items.some((i) => i.itemId === c.portal.tokenItemId && i.quantity === 1) ||
    !realm(c.tower.requiredRealm) ||
    c.tower.requiredRealm !== 'foundation' ||
    !floors(c.tower.floors, 99) ||
    !c.tower.floors.every(
      (f, i) =>
        !i ||
        (f.enemy.stats.health > c.tower.floors[i - 1].enemy.stats.health &&
          f.enemy.stats.attack > c.tower.floors[i - 1].enemy.stats.attack),
    ) ||
    !c.tower.floors.every((f) =>
      (f.floor % c.tower.milestoneEvery === 0 || f.floor === 99)
        ? f.reward.spiritStones > 0 && f.reward.items.length > 0
        : f.reward.spiritStones === 0 && f.reward.items.length === 0,
    ) ||
    !c.tower.floors.every(f=>f.dailyReward&&reward(f.dailyReward)&&f.enemy.realmId&&['foundation','jindan'].includes(f.enemy.realmId)&&int(f.enemy.periodIndex??-1)&&int(f.enemy.layer??0,1)&&!!f.enemy.intro) ||
    !int(c.tower.dailySpiritStonesPerFloor, 1) ||
    c.tower.milestoneEvery !== 5 ||
    !Array.isArray(c.arena.projections) ||
    c.arena.projections.length !== SECT_IDS.length ||
    c.arena.requiredRealm !== ARENA_REALMS[0] ||
    !Array.isArray(c.arena.stages) || c.arena.stages.length !== ARENA_REALMS.length ||
    new Set(c.arena.stages.map(s => s.title)).size !== ARENA_REALMS.length ||
    !c.arena.stages.every((s, i) =>
      s.realmId === ARENA_REALMS[i] && !!s.title && int(s.perRound, 1) &&
      int(s.reputation, 1) && reward(s.reward) && s.stats && SECT_IDS.every(id => {
        const projection = c.arena.projections.find(p => p.sectId === id);
        return projection?.legacyTitle && projection.enemy.intro &&
          enemy({ ...projection.enemy, stats: s.stats[id] });
      })) ||
    !c.arena.ladder || !int(c.arena.ladder.limit, 1) || !int(c.arena.ladder.startBp, 1) ||
    !int(c.arena.ladder.stepBp, 1) || !Array.isArray(c.arena.ladder.milestones) ||
    !c.arena.ladder.milestones.every((m, i, all) => int(m.shareBp, 1) &&
      int(m.wins, i ? all[i - 1].wins + 1 : 1) && m.wins <= c.arena.ladder.limit) ||
    c.portal.requiredRealm !== 'yuanying' ||
    c.portal.requiredPeriod !== 1 || c.portal.requiredLayer !== 10 ||
    c.portal.requiredTowerFloor !== 10 ||
    !int(c.portal.spiritStoneCost, 1) ||
    getItemConfig(c.portal.tokenItemId)?.sellPrice !== 0 ||
    !c.portal.preview
  )
    throw new Error('[trials.json] invalid trial configuration');
  return deepFreeze(c);
}
export const TRIAL_CONFIG = validateTrialsFile(file);
