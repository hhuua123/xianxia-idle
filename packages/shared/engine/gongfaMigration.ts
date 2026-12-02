import migration from '../config/gongfa/legacy-migration.json';
import type { PlayerState, SectId } from '../types/player';
import { SECT_IDS } from '../types/player';
import { CRAFTING_CONFIG } from './craftingConfig';
import { deepFreeze } from './configValidate';
import {
  GONGFA_RULES, SKILL_SYSTEM_VERSION, getGongfa, getGongfaLevel, meetsGongfaRealm,
} from './gongfaConfig';
import { getLegacySkillConfig, SKILLS } from './skillConfig';
import { validLegacyLoadoutState } from './legacySkill';
import { clonePlayerState } from './state';
import { validSectState } from './sect';
import { validLoadoutState } from './skill';
import { getSpiritArrayLevel } from './spiritRoot';
import { validSavedResources } from './numeric';

const legacyRows = deepFreeze(migration.rows);
const legacyBySkill = new Map(legacyRows.map((row) => [row.legacySkillId, row]));
const legacyByBook = new Map(legacyRows.map((row) => [row.legacyManualItemId, row]));
export const isLegacyGongfaBook = (id: string) => legacyByBook.has(id);
export const GONGFA_STARTERS = deepFreeze(migration.starterGrants);
export const GONGFA_MIGRATION_ID = migration.migrationId;

if (legacyRows.length !== 26 || legacyBySkill.size !== SKILLS.length || legacyByBook.size !== SKILLS.length)
  throw new Error('[gongfa] missing legacy skill or book mapping');
for (const row of legacyRows) {
  const legacy = getLegacySkillConfig(row.legacySkillId);
  if (!legacy || (legacy.sectId ?? null) !== row.legacySectId || legacy.manualItemId !== row.legacyManualItemId)
    throw new Error(`[gongfa] invalid legacy eligibility ${row.legacySkillId}`);
  for (const sect of SECT_IDS) {
    const target = getGongfa(row.targetBySect[sect]);
    const owner = row.legacySectId ?? (row.directTargetSkillId ? 'common' : sect);
    if (!target || target.sectId !== owner || (row.directTargetSkillId && target.id !== row.directTargetSkillId))
      throw new Error(`[gongfa] invalid legacy mapping ${row.legacySkillId}/${sect}`);
  }
}

export function legacyBookTarget(itemId: string, sect: SectId | null) {
  const row = legacyByBook.get(itemId);
  if (!row || (row.legacySectId && row.legacySectId !== sect)) return undefined;
  return row.directTargetSkillId ?? (sect ? row.targetBySect[sect] : undefined);
}

export function grantGongfa(next: PlayerState, id: string, legacy = false) {
  if (next.skills.learned[id]) return;
  const skill = getGongfa(id);
  if (!skill || (skill.sectId !== 'common' && skill.sectId !== next.sect.currentSectId))
    throw new Error(`[gongfa] illegal grant ${id}`);
  const locked = !meetsGongfaRealm(next.realm.realmId, skill.forms[0].realmGate);
  if (locked && !legacy) throw new Error(`[gongfa] locked grant ${id}`);
  next.skills.learned[id] = { level: 1, manualTier: skill.manualTier, ...(locked ? { legacyLocked: true } : {}) };
  if (skill.sectId !== 'common')
    next.sect.manuals[id] = { sectId: skill.sectId, level: 1, cultivationMicro: 0 };
}

export function bindGongfaEntitlements(next: PlayerState, sect: SectId) {
  const pending = next.gongfaMigration?.pendingBySkill;
  if (!pending) return;
  for (const [legacyId, bound] of Object.entries(pending)) {
    if (bound !== null) continue;
    grantGongfa(next, legacyBySkill.get(legacyId)!.targetBySect[sect], true);
    pending[legacyId] = sect;
  }
}

export function hasLegacyGongfaEntitlement(state: PlayerState, skillId: string) {
  const packet = state.gongfaMigration;
  if (!packet) return false;
  const sect = state.sect.currentSectId;
  if (sect && GONGFA_STARTERS.currentSectEnsureLearnedLevel1[sect].includes(skillId)) return true;
  return Object.keys(packet.investments).some((id) => {
    const row = legacyBySkill.get(id);
    if (!row) return false;
    if (row.directTargetSkillId) return row.directTargetSkillId === skillId;
    return !!sect && (!Object.hasOwn(packet.pendingBySkill, id) || packet.pendingBySkill[id] === sect) &&
      row.targetBySect[sect] === skillId;
  });
}

const integer = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const record = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);
const receipt = (migration: NonNullable<PlayerState['gongfaMigration']>, id: string) =>
  `${migration.id}:${migration.sourceSnapshotHash}:${id}`;

export function validGongfaMigrationState(state: PlayerState) {
  const packet = state.gongfaMigration;
  const grants = state.legacyCodexGrants;
  const allowance = state.legacyBookAllowance;
  if (!integer(state.migrationStudyQiCredit) || !grants || !record(grants) || !allowance || !record(allowance))
    return false;
  const oldBooks = state.inventory.filter((item) => isLegacyGongfaBook(item.itemId));
  if (packet === undefined)
    return state.migrationStudyQiCredit === 0 && !Object.keys(grants).length &&
      !Object.keys(allowance).length && !oldBooks.length;
  if (!record(packet) || packet.id !== GONGFA_MIGRATION_ID || typeof packet.sourceSnapshotHash !== 'string' ||
      !/^(?:[a-f0-9]{64}|local:[a-f0-9]{8})$/.test(packet.sourceSnapshotHash) ||
      !integer(packet.legacyOriginLevel) || packet.legacyOriginLevel > 9 ||
      (packet.legacyOriginSkillId === null ? packet.legacyOriginLevel !== 0 :
        getLegacySkillConfig(packet.legacyOriginSkillId)?.track !== 'origin' || packet.legacyOriginLevel < 1) ||
      !record(packet.investments) || !record(packet.pendingBySkill))
    return false;
  const paid = Object.entries(packet.investments);
  if (!paid.every(([id, cost]) => legacyBySkill.has(id) && migration.legacyInvestmentByLevel.includes(cost)) ||
      state.migrationStudyQiCredit > paid.reduce((sum, [, cost]) => sum + cost, 0))
    return false;
  if (!Object.entries(packet.pendingBySkill).every(([id, bound]) => {
    const row = legacyBySkill.get(id);
    return Object.hasOwn(packet.investments, id) && row && !row.directTargetSkillId &&
      (bound === null ? state.sect.currentSectId === null : SECT_IDS.includes(bound));
  })) return false;
  const bonus = CRAFTING_CONFIG.codexBonusPerSkill;
  if (!Object.entries(grants).every(([id, grant]) => {
    const cfg = getLegacySkillConfig(id);
    return cfg && packet.investments[id] === migration.legacyInvestmentByLevel[8] &&
      grant && grant.legacySectId === (cfg.sectId ?? null) &&
      (!cfg.sectId || cfg.sectId === state.sect.currentSectId) &&
      grant.health === bonus.health && grant.attack === bonus.attack && grant.spirit === bonus.spirit &&
      grant.sourceReceipt === receipt(packet, id);
  })) return false;
  return oldBooks.length === Object.keys(allowance).length && oldBooks.every((item) => {
    const entry = allowance[item.instanceId];
    return entry?.itemId === item.itemId && entry.quantity === item.quantity;
  });
}

/** The caller supplies an already authenticated persisted snapshot. Old structure
 * and known old IDs must also validate; a missing version alone never qualifies. */
export function validLegacyGongfaSnapshot(state: PlayerState) {
  try {
    return state.skillSystemVersion === undefined && state.gongfaMigration === undefined &&
      state.migrationStudyQiCredit === undefined && state.legacyBookAllowance === undefined &&
      state.legacyCodexGrants === undefined && validSectState(state.sect) &&
      validLegacyLoadoutState(state) && integer(state.spiritQi) &&
      state.spiritQi <= getSpiritArrayLevel(state.spiritArrayLevel).poolCapacity &&
      validSavedResources(state.resources) &&
      Object.values(state.skills.learned).every((p) => Object.keys(p).length === 1) &&
      state.inventory.every((item) => !item.itemId.startsWith('book_gf_'));
  } catch {
    return false;
  }
}

export function migrateLegacyGongfa(state: PlayerState, sourceSnapshotHash: string) {
  if (state.skillSystemVersion === SKILL_SYSTEM_VERSION) {
    if (!validLoadoutState(state)) throw new Error('[gongfa] invalid current snapshot');
    return state;
  }
  if (!validLegacyGongfaSnapshot(state)) throw new Error('[gongfa] invalid legacy snapshot');
  const next = clonePlayerState(state);
  const sect = state.sect.currentSectId;
  const packet: NonNullable<PlayerState['gongfaMigration']> = {
    id: GONGFA_MIGRATION_ID, sourceSnapshotHash, investments: {}, pendingBySkill: {},
    legacyOriginLevel: state.skills.originSkillId ? state.skills.learned[state.skills.originSkillId].level : 0,
    legacyOriginSkillId: state.skills.originSkillId,
  };
  next.skillSystemVersion = SKILL_SYSTEM_VERSION;
  next.migrationStudyQiCredit = 0;
  next.gongfaMigration = packet;
  next.legacyCodexGrants = {};
  next.legacyBookAllowance = Object.fromEntries(
    state.inventory.filter((item) => isLegacyGongfaBook(item.itemId))
      .map(({ itemId, instanceId, quantity }) => [instanceId, { itemId, quantity }]),
  );
  next.skills = { learned: {}, originSkillId: null, activeSkillIds: [], passiveSkillIds: [] };
  next.sect.manuals = {};
  next.daoCodex = [];
  const mappings = new Map<string, string>();
  for (const [id, { level }] of Object.entries(state.skills.learned)) {
    const row = legacyBySkill.get(id)!;
    const amount = migration.legacyInvestmentByLevel[level - 1];
    packet.investments[id] = amount;
    next.migrationStudyQiCredit += amount;
    const target = row.directTargetSkillId ?? (sect ? row.targetBySect[sect] : undefined);
    if (target) {
      mappings.set(id, target);
      grantGongfa(next, target, true);
    } else packet.pendingBySkill[id] = null;
    if (state.daoCodex.includes(id)) {
      const bonus = CRAFTING_CONFIG.codexBonusPerSkill;
      next.legacyCodexGrants[id] = {
        legacySectId: getLegacySkillConfig(id)!.sectId ?? null,
        health: bonus.health!, attack: bonus.attack!, spirit: bonus.spirit!,
        sourceReceipt: receipt(packet, id),
      };
    }
  }
  for (const id of GONGFA_STARTERS.alwaysEnsureLearnedLevel1) grantGongfa(next, id);
  if (sect)
    for (const id of GONGFA_STARTERS.currentSectEnsureLearnedLevel1[sect]) grantGongfa(next, id, true);
  const previouslyEquipped = [
    state.skills.originSkillId, ...state.skills.activeSkillIds, ...state.skills.passiveSkillIds,
  ];
  const equipped = [...new Set(previouslyEquipped.flatMap((id) => {
    const target = id && mappings.get(id);
    if (!target) return [];
    const learned = next.skills.learned[target];
    const details = getGongfaLevel(target, learned.manualTier!, 1);
    return details && meetsGongfaRealm(next.realm.realmId, details.form.realmGate) ? [target] : [];
  }))];
  const cap = GONGFA_RULES.capacities[state.realm.realmId];
  next.skills.originSkillId = equipped.find((id) => getGongfa(id)!.category === 'origin') ?? null;
  next.skills.activeSkillIds = equipped.filter((id) => getGongfa(id)!.category === 'attack').slice(0, cap.attack);
  next.skills.passiveSkillIds = equipped.filter((id) => getGongfa(id)!.category === 'defense').slice(0, cap.defense).sort();
  if (!validLoadoutState(next)) throw new Error('[gongfa] invalid migration result');
  return next;
}
