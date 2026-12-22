import { copyPetCollection, freshPets } from './petState';
import { copySystemState } from './systemEffects';
import { legacyCultivationAmount } from './cultivationMoney';
import { migrateMapProgress } from './mapMigration';
import {
  migrateNumericState,
  wholeCultivationMicro,
  wholeSpiritStoneMicro,
} from './numeric';
import titleRules from '../config/titles.json';
import trialRules from '../config/trials.json';
import { createInitialTrials } from './eventState';
import { emptyArtifacts } from './artifactRules';
import { MAP_CONFIG } from './mapConfig';
import { MAP_START_NODE_ID, SECRET_REALM_IDS, type MapProgress } from '../types/map';
/**
 * 玩家存档工厂与纯函数辅助：所有引擎模块通过 clonePlayerState
 * 保证「输入 state 绝不被原地修改」的纯函数红线。
 */

import { INITIAL, getRealmConfig } from './config';
import { SKILL_CONFIG } from './skillConfig';
import { GONGFA, SKILL_SYSTEM_VERSION } from './gongfaConfig';
import {
  EQUIPMENT_SLOT_IDS,
  type EquipmentSlot,
  type InventoryEntry,
  type SkillsState,
} from '../types/player';
import type {
  CaveFacilityId,
  CommerceState,
  ElementId,
  PlayerState,
  ResourceId,
  SectState,
} from '../types/player';

/** 五行灵根初始阶：全部未觉醒 */
const ZERO_ELEMENT_STAGES: Record<ElementId, number> = {
  metal: 0,
  wood: 0,
  water: 0,
  fire: 0,
  earth: 0,
};

/** 资源初始存量（微单位）：全部归零 */
const ZERO_RESOURCES: Record<ResourceId, number> = {
  spiritStone: 0,
  food: 0,
  wood: 0,
  iron: 0,
  herb: 0,
  rawOre: 0,
};

/** 洞府初始灵仆数：全部为 0 */
const ZERO_SERVANTS: Record<CaveFacilityId, number> = {
  farm: 0,
  forest: 0,
  mine: 0,
  garden: 0,
  vein: 0,
};

/** 洞府初始设施等级：全部 1 级 */
const INITIAL_FACILITY_LEVELS: Record<CaveFacilityId, number> = {
  farm: 1,
  forest: 1,
  mine: 1,
  garden: 1,
  vein: 1,
};

export function createInitialSectState(): SectState {
  return {
    activeDuty: null,
    dutyHistory: [],
    welcomeGiftClaimed: [],
    currentSectId: null,
    rank: null,
    contribution: 0,
    reputation: 0,
    sectRelations: {
      qingyun: 'neutral',
      badao: 'neutral',
      yuling: 'neutral',
      zhenyue: 'neutral',
      xingluo: 'neutral',
      yingyue: 'neutral',
    },
    manuals: {},
    dayIndex: 0,
    salaryDay: -1,
    preachDay: -1,
    retreatDay: -1,
    bountyDay: -1,
    completedBountyIds: [],
  };
}

export function createInitialSkillsState(): SkillsState {
  return {
    learned: Object.fromEntries(GONGFA.filter((skill) => skill.sectId === 'common').map(
      ({ id, manualTier }) => [id, { level: 1, manualTier }],
    )),
    originSkillId: 'gf_common_origin',
    activeSkillIds: ['gf_common_attack'],
    passiveSkillIds: ['gf_common_defense'],
  };
}
export function createLegacySkillsState(): SkillsState {
  return {
    learned: Object.fromEntries(
      SKILL_CONFIG.initialLearned.map((id) => [id, { level: 1 }]),
    ),
    originSkillId: SKILL_CONFIG.defaultOrigin,
    activeSkillIds: [...SKILL_CONFIG.initialActive],
    passiveSkillIds: [],
  };
}
export function createInitialEquipmentSlots(): Record<
  EquipmentSlot,
  InventoryEntry | null
> {
  return Object.fromEntries(EQUIPMENT_SLOT_IDS.map((id) => [id, null])) as Record<
    EquipmentSlot,
    InventoryEntry | null
  >;
}

export function createInitialMapProgress(): MapProgress {
  return {
    expeditionRulesVersion: 2,
    realms: Object.fromEntries(
      SECRET_REALM_IDS.map((id) => [
        id,
        { exploration: 0, claimedMilestones: [] as number[], bossDefeated: false },
      ]),
    ) as MapProgress['realms'],
    currentMapNodeId: MAP_START_NODE_ID,
    dailyRunsByRealm: {},
    visitedRealmIds: [],
    currentRoomId: MAP_CONFIG.initialRoomId,
    pendingSecretEncounter: null,
    actionNonce: 0,
    wandererGiftDay: -1,
    wandererTradeDay: -1,
  };
}
export function createInitialStaminaState() {
  return {
    current: MAP_CONFIG.stamina.dailyMaxByRealm.mortal,
    dailyMax: MAP_CONFIG.stamina.dailyMaxByRealm.mortal,
    reserve: 0,
    reserveMax: MAP_CONFIG.stamina.dailyMaxByRealm.mortal * MAP_CONFIG.stamina.reserveDays,
    lastResetDayKey: -1,
  };
}



/** 创建全新玩家存档（凡人 · 第 1 层 · 16 岁 · 未测灵根 · 聚灵阵一级） */
export function createInitialPlayerState(): PlayerState {
  return {
    skillSystemVersion: SKILL_SYSTEM_VERSION,
    migrationStudyQiCredit: 0,
    legacyBookAllowance: {},
    version: 1,
    numericVersion: 2,
    cultivationRoundProgressSec: 0,
    cultivationRoundWork: 0,
    immortalFate: 0,
    reputation: 0,
    equippedTitleId: titleRules.defaultId,
    unlockedTitleIds: [titleRules.defaultId],
    trials: createInitialTrials(),
    artifacts: emptyArtifacts(),
    companions: { owned: [], activeIds: [] },
    petSystemVersion: 2,
    pets: {...freshPets(),rulesVersion:3},
    bestiary: { version:1, seenIds:[], historyVersion:1 },
    craftingNonce: 0,
    stamina: createInitialStaminaState(),
    mapProgress: createInitialMapProgress(),
    skills: createInitialSkillsState(),
    equipmentSlots: createInitialEquipmentSlots(),
    inventory: [],
    inventoryNextId: 1,
    sect: createInitialSectState(),
    commerce: createInitialCommerce(),
    worldLayer: 'chuanguo',
    reincarnationCount: 0,
    realm: {
      realmId: 'mortal',
      periodIndex: 0,
      layer: 1,
      cultivationMicro: 0,
    },
    age: INITIAL.startAge,
    lifespan: { base: getRealmConfig('mortal').baseLifespan, bonusYears: 0 },
    injury: { active: false, healAtAge: 0 },
    breakthroughFailCount: 0,
    pillsUsedByRealm: {},
    spiritRoots: {
      stages: { ...ZERO_ELEMENT_STAGES },
      affinity: [],
      fateRemark: '',
    },
    spiritQi: 0,
    spiritArrayLevel: 1,
    resources: { ...ZERO_RESOURCES },
    caveServants: { ...ZERO_SERVANTS },
    caveFacilityLevels: { ...INITIAL_FACILITY_LEVELS },
    caveHalted: false,
    cultivationBuff: null,
    encounter: {
      pending: [],
      elapsedCaveSeconds: 0,
      triggerCount: 0,
    },
    lastSyncAt: 0,
  };
}

/** 深拷贝存档（所有嵌套字段均为扁平对象/数组，浅层展开即等价深拷贝） */
export function migrateSectDuty(state: PlayerState): PlayerState {
  const sect = state.sect;
  if (!sect || (sect.activeDuty !== undefined && sect.dutyHistory !== undefined))
    return state;
  return {
    ...state,
    sect: {
      ...sect,
      activeDuty: sect.activeDuty === undefined ? null : sect.activeDuty,
      dutyHistory: sect.dutyHistory === undefined ? [] : sect.dutyHistory,
    },
  };
}

export function createInitialCommerce(): CommerceState {
  return { unlockedFloor: 0, bribedGate: false, defeatedGolems: [], qixian:{day:0,daily:{},lifetime:{}} };
}

export function migrateCommerceState(state: PlayerState): PlayerState {
  return state.commerce === undefined ? { ...state, commerce: createInitialCommerce() } : state;
}

export function clonePlayerState(state: PlayerState): PlayerState {
  state = migrateCommerceState(migrateSectDuty(migrateMapProgress(migrateNumericState(state))));
  return {
    ...state,
    ...(state.qiEconomy && { qiEconomy: {
      ...state.qiEconomy,
      escrow: { ...state.qiEconomy.escrow },
      migration: {
        ...state.qiEconomy.migration,
        rootStages: { ...state.qiEconomy.migration.rootStages },
        facilityLevels: { ...state.qiEconomy.migration.facilityLevels },
        source: { ...state.qiEconomy.migration.source },
      },
    } }),
    ...(state.qiV2 && { qiV2: {
      ...state.qiV2,
      ...(state.qiV2.artifactCaveWork ? {artifactCaveWork:[...state.qiV2.artifactCaveWork]} : {}),
      warehouseEscrow: { ...state.qiV2.warehouseEscrow },
      lastPayroll: state.qiV2.lastPayroll && { ...state.qiV2.lastPayroll },
      exchange: { ...state.qiV2.exchange, counts: { ...state.qiV2.exchange.counts } },
      migration: {
        ...state.qiV2.migration,
        sourceWarehouses: { ...state.qiV2.migration.sourceWarehouses },
        sourceWarehouseEscrow: { ...state.qiV2.migration.sourceWarehouseEscrow },
        sourceRootStages: { ...state.qiV2.migration.sourceRootStages },
        sourceFacilities: { ...state.qiV2.migration.sourceFacilities },
      },
    }}),
    ...lobbyIdentityDefaults(state),
    ...(state.cultivationV3 ? { cultivationV3: {
      ...state.cultivationV3, ledger: {...state.cultivationV3.ledger},
      remainder: {...state.cultivationV3.remainder},
      ...(state.cultivationV3.rulesMigration ? {rulesMigration: {
        ...state.cultivationV3.rulesMigration,
        fromRealm: {...state.cultivationV3.rulesMigration.fromRealm},
        toRealm: {...state.cultivationV3.rulesMigration.toRealm},
        oldRemainder: {...state.cultivationV3.rulesMigration.oldRemainder},
        newRemainder: {...state.cultivationV3.rulesMigration.newRemainder},
      }} : {}),
      migration: {...state.cultivationV3.migration,
        initialRemainder: {...state.cultivationV3.migration.initialRemainder},
        cultivationBuff: state.cultivationV3.migration.cultivationBuff
          ? {...state.cultivationV3.migration.cultivationBuff} : null},
    }} : {}),
    commerce: { ...state.commerce, ...(state.commerce.qixian && {qixian:{...state.commerce.qixian,
      daily:{...state.commerce.qixian.daily},lifetime:{...state.commerce.qixian.lifetime}}}), defeatedGolems: [...state.commerce.defeatedGolems] },
    ...(state.dailyRealms ? {dailyRealms: structuredClone(state.dailyRealms)} : {}),
    ...(state.resonancePeak ? {resonancePeak:{...state.resonancePeak}} : {}),
    ...(state.enhancementPity ? {enhancementPity: {...state.enhancementPity}} : {}),
    ...(state.travel ? {travel:structuredClone(state.travel)} : {}),
    ...(state.disciples ? {disciples:structuredClone(state.disciples)} : {}),
    ...(state.spiritEyes ? {spiritEyes: structuredClone(state.spiritEyes)} : {}),
    ...(state.sumeru ? {sumeru: structuredClone(state.sumeru)} : {}),
    ...(state.fishing ? {fishing: structuredClone(state.fishing)} : {}),
    ...(state.story ? {story: {...state.story, completed: {...state.story.completed}}} : {}),
    ...(state.system ? {system: copySystemState(state.system)} : {}),
    trials: {
      ...state.trials,
      ...(state.trials.xuanlu ? {xuanlu:{...state.trials.xuanlu,lastReceipt:state.trials.xuanlu.lastReceipt ? {...state.trials.xuanlu.lastReceipt,reward:{...state.trials.xuanlu.lastReceipt.reward,items:state.trials.xuanlu.lastReceipt.reward.items.map(i=>({...i}))}} : null}} : {}),
      swordArenaClearedSects: [...state.trials.swordArenaClearedSects],
      ...(state.trials.arenaLadder ? { arenaLadder: structuredClone(state.trials.arenaLadder) } : {}),
      ...(state.trials.arenaWins ? { arenaWins: structuredClone(state.trials.arenaWins) } : {}),
    },
    artifacts: state.artifacts ? structuredClone(state.artifacts) : emptyArtifacts(),
    companions: {
      owned: state.companions.owned.map((c) => ({ ...c })),
      activeIds: [...state.companions.activeIds],
    },
    ...(state.pets ? {pets: copyPetCollection(state.pets)} : {}),
    ...(state.dailySupplies ? {dailySupplies: {...state.dailySupplies, counts: {...state.dailySupplies.counts}}} : {}),
    ...(state.forging ? {forging: {...state.forging,...(state.forging.blueprints && {blueprints:[...state.forging.blueprints]}),...(state.forging.bagsUsed && {bagsUsed:{...state.forging.bagsUsed}}),...(state.forging.job?{job:{...state.forging.job,...(state.forging.job.soulMix&&{soulMix:[...state.forging.job.soulMix]}),rolls:{...state.forging.job.rolls}}}:{}),manualRanks:[...state.forging.manualRanks],crafted:Object.fromEntries(Object.entries(state.forging.crafted).map(([k,v])=>[k,[...v]])),lastReceipt:state.forging.lastReceipt?{...state.forging.lastReceipt}:null}} : {}),
    ...(state.readWorldLetters ? {readWorldLetters:[...state.readWorldLetters]} : {}),
    ...(state.foundry?{foundry:{...state.foundry,gifts:[...state.foundry.gifts],gates:[...state.foundry.gates],learned:[...state.foundry.learned],...(state.foundry.job?{job:{...state.foundry.job}}:{})}}:{}),
    ...(state.mifa?{mifa:{...state.mifa,books:state.mifa.books.map(b=>({...b})),gates:[...state.mifa.gates]}}:{}),
    ...(state.estate ? {estate: JSON.parse(JSON.stringify(state.estate))} : {}),
    ...(state.alchemy ? {alchemy: JSON.parse(JSON.stringify(state.alchemy))} : {}),
    ...(state.gongfaMigration ? { gongfaMigration: {
      ...state.gongfaMigration,
      investments: { ...state.gongfaMigration.investments },
      pendingBySkill: { ...state.gongfaMigration.pendingBySkill },
    } } : {}),
    ...(state.legacyBookAllowance ? { legacyBookAllowance: Object.fromEntries(
      Object.entries(state.legacyBookAllowance).map(([id, allowance]) => [id, { ...allowance }]),
    ) } : {}),
    ...(state.bestiary?{bestiary:{...state.bestiary,seenIds:[...state.bestiary.seenIds]}}:{}),
    stamina: { ...state.stamina },
    mapProgress: {
      ...state.mapProgress,
      ...(state.mapProgress.lessons && { lessons: [...state.mapProgress.lessons] }),
      ...(state.mapProgress.dailySweepsByRealm ? {dailySweepsByRealm:{...state.mapProgress.dailySweepsByRealm}} : {}),
      dailyRunsByRealm: { ...state.mapProgress.dailyRunsByRealm },
      visitedRealmIds: [...state.mapProgress.visitedRealmIds],
      realms: Object.fromEntries(
        SECRET_REALM_IDS.map((id) => [
          id,
          {
            ...state.mapProgress.realms[id],
            claimedMilestones: [...state.mapProgress.realms[id].claimedMilestones],
            ...(state.mapProgress.realms[id].restSteps ? { restSteps: [...state.mapProgress.realms[id].restSteps!] } : {}),
            ...(state.mapProgress.realms[id].encountersByStage ? {
              encountersByStage: [...state.mapProgress.realms[id].encountersByStage!],
            } : {}),
          },
        ]),
      ) as MapProgress['realms'],
      pendingSecretEncounter: state.mapProgress.pendingSecretEncounter
        ? { ...state.mapProgress.pendingSecretEncounter }
        : null,
    },
    skills: {
      ...state.skills,
      learned: Object.fromEntries(
        Object.entries(state.skills.learned).map(([id, p]) => [id, { ...p }]),
      ),
      activeSkillIds: [...state.skills.activeSkillIds],
      passiveSkillIds: [...state.skills.passiveSkillIds],
    },
    equipmentSlots: Object.fromEntries(
      EQUIPMENT_SLOT_IDS.map((slot) => [
        slot,
        state.equipmentSlots[slot] ? { ...state.equipmentSlots[slot]!, ...(state.equipmentSlots[slot]!.soulMix&&{soulMix:[...state.equipmentSlots[slot]!.soulMix!]}), ...(state.equipmentSlots[slot]!.forgedRolls ? {forgedRolls:{...state.equipmentSlots[slot]!.forgedRolls}} : {}) } : null,
      ]),
    ) as PlayerState['equipmentSlots'],
    inventory: state.inventory.map((item) => ({ ...item, ...(item.soulMix&&{soulMix:[...item.soulMix]}), ...(item.forgedRolls ? {forgedRolls: {...item.forgedRolls}} : {}) })),
    sect: {
      ...state.sect,
      activeDuty:
        state.sect.activeDuty === null
          ? null
          : {
              ...state.sect.activeDuty,
              pendingAction: state.sect.activeDuty.pendingAction
                ? { ...state.sect.activeDuty.pendingAction }
                : null,
              logs: state.sect.activeDuty.logs.map((log) => ({ ...log })),
            },
      dutyHistory: state.sect.dutyHistory.map((log) => ({ ...log })),
      welcomeGiftClaimed: [...state.sect.welcomeGiftClaimed],
      sectRelations: { ...state.sect.sectRelations },
      manuals: Object.fromEntries(
        Object.entries(state.sect.manuals).map(([id, progress]) => [id, { ...progress }]),
      ),
      completedBountyIds: [...state.sect.completedBountyIds],
    },
    realm: {
      ...state.realm,
      cultivationMicro: state.numericVersion === 3
        ? state.realm.cultivationMicro : wholeCultivationMicro(legacyCultivationAmount(state.realm.cultivationMicro)),
    },
    lifespan: { ...state.lifespan },
    injury: { ...state.injury },
    ...(state.tribulation ? {tribulation:{...state.tribulation}} : {}),
    pillsUsedByRealm: { ...state.pillsUsedByRealm },
    spiritRoots: {
      ...state.spiritRoots,
      stages: { ...state.spiritRoots.stages },
      affinity: [...state.spiritRoots.affinity],
    },
    resources: {
      ...state.resources,
      spiritStone: wholeSpiritStoneMicro(state.resources.spiritStone),
    },
    caveServants: { ...state.caveServants },
    caveFacilityLevels: { ...state.caveFacilityLevels },
    cultivationBuff: state.cultivationBuff ? { ...state.cultivationBuff } : null,
    encounter: {
      ...state.encounter,
      pending: state.encounter.pending.map((p) => ({ ...p })),
    },
  };
}

/** Add only absent legacy fields; never replace malformed present values. */
export function lobbyIdentityDefaults(state: Partial<PlayerState>) {
  const legacyTitles = trialRules.arena.projections
    .filter((e) =>
      state.trials?.swordArenaClearedSects.includes(
        e.sectId as import('../types/player').SectId,
      ),
    )
    .map((e) => e.legacyTitle);
  return {
    immortalFate: state.immortalFate ?? 0,
    reputation: state.reputation ?? state.sect?.reputation ?? 0,
    equippedTitleId: state.equippedTitleId ?? titleRules.defaultId,
    unlockedTitleIds: [
      ...(state.unlockedTitleIds ?? [titleRules.defaultId, ...legacyTitles]),
    ],
  };
}
