export * from './engine/itemRegistry';
export * from './engine/artifactRules';
export * from './engine/artifactLife';
export * from './engine/artifacts';
export * from './engine/shopVisibility';
/**
 * @xianxia/shared —— 前后端共享的纯函数引擎与数据驱动配置。
 *
 * 零 DOM / 零 Node 依赖：apps/web 与 apps/server 复用同一套代码，
 * 保证前端本地推演与服务端权威结算数值零漂移。
 */

export * from './engine/alchemy';
export * from './types/alchemy';
export * from './types';
export * from './engine/config';
export * from './engine/prng';
export * from './engine/precision';
export * from './engine/state';
export * from './engine/playerSave';
export * from './engine/tickEngine';
export * from './engine/breakthrough';
export * from './engine/tribulation';
export * from './engine/spiritRoot';
export * from './engine/cave';
export { SHARED_VERSION, GAME_RULES_VERSION, LEGACY_GAME_RULES_VERSION, matchesGameRules } from './version';

export * from './engine/encounter';
export * from './engine/action';
export * from './engine/itemConfig';
export * from './engine/inventory';
export * from './engine/retiredItems';
export * from './engine/shopAvailability';
export * from './engine/sectConfig';
export * from './engine/sect';
export * from './engine/sectDuty';
export * from './engine/npcRoster';
export * from './engine/npcCombat';
export * from './engine/sectTournament';
export * from './engine/sectTournamentAction';
export * from './engine/tournamentPrizes';
export * from './engine/commerceConfig';
export * from './engine/commerce';
export * from './engine/qixianConfig';

export * from './engine/skillConfig';
export * from './engine/gongfaConfig';
export * from './engine/gongfaMigration';
export * from './engine/skill';
export * from './engine/stats';
export * from './engine/attributeConfig';

export * from './engine/combatEngine';
export * from './engine/battleFormations';
export * from './engine/bestiary';
export * from './engine/bestiaryProgress';
export * from './engine/bestiaryHistory';
export * from './engine/bestiaryDrops';
export * from './engine/monsterAbilities';
export * from './engine/portraits';
export { gongfaEffectName } from './engine/gongfaBattle';

export * from './engine/mapConfig';
export * from './engine/mapBestiary';
export * from './engine/stamina';

export * from './engine/mapState';
export * from './engine/mapMigration';
export * from './engine/explore';
export * from './engine/guide';

export * from './engine/city';

export * from './engine/craftingConfig';
export * from './engine/growthState';

export * from './engine/crafting';
export * from './engine/cultivationPolicy';
export * from './engine/companion';

export * from './engine/cycleConfig';
export * from './engine/trialConfig';
export * from './engine/xuanluConfig';
export * from './engine/xuanluState';
export * from './engine/xuanlu';
export * from './engine/eventState';
export * from './engine/trial';
export * from './types/sync';
export * from './engine/replayAction';

export * from './engine/title';
export * from './engine/cultivation';

export * from './engine/numeric';

export * from './engine/cultivationMoney';
export * from './engine/cultivationCurve';
export { migrateCultivationV3, migrateCultivationRulesV2, getCultivationRateSources, getNaturalQiPerRound } from './engine/cultivationV3';

export * from './engine/realmGrade';

export * from './engine/qiConfig';
export * from './engine/qiEconomy';

export * from './types/pet';
export * from './types/petAction';
export * from './engine/petConfig';
export * from './engine/petState';
export * from './engine/petStats';
export * from './engine/pet';
export * from './engine/qiV2Config';
export * from './engine/qiV2';
export * from './engine/caveV2';

export * from './engine/sectProgressionConfig';
export * from './engine/sectProgression';
export * from './engine/retreat';
export * from './engine/workshopTools';
export * from './config/foundry';
export * from './engine/foundry';
export * from './engine/foundryPuzzle';

export * from './engine/forging';
export * from './engine/soulSand';
export * from './config/soulSand';
export * from './engine/blueprint';
export * from './engine/progressionSupplies';
export * from './types/forging';

export * from './engine/petV3';

export * from './engine/petV3Migration';

export * from './config/disciples';
export * from './types/disciples';
export * from './engine/disciples';
export * from './engine/sumeru';
export * from './engine/fishing';
export * from './engine/spiritEyeRules';
export * from './engine/spiritEyes';
export * from './engine/systemConfig';
export * from './engine/systemEffects';
export * from './engine/system';
export * from './engine/checkin';

export * from './engine/secretRealms';
export * from './engine/playerProfile';
export * from './engine/story';
export * from './engine/gameMail';
export * from './types/operations';
export * from './engine/cloudTravel';
export * from './engine/cloudTravel/puzzle';

export * from './engine/purchase';

export * from './types/estate';
export * from './types/auction';
export * from './engine/auction';
export * from './engine/estate';
export * from './engine/worldLetters';
export * from './types/puppet';
export * from './config/puppet';
export {getPuppet,puppetConflict,refinedItem,purificationPlan,partCost,puppetBreakthroughCost,fusionCandidates} from './engine/puppet';

export * from './engine/mifaRules';
export * from './engine/mifaPuzzle';
export * from './engine/mifa';
export * from './config/renown';
export {hasTitle} from './engine/renown';
export * from './types/visitors';
export * from './config/visitors';
export {guestLimit,todayGuests,waitingGuests,visitBlock,visitOffer} from './engine/visitors';

export * from './config/garden';
export type {Garden,GardenAction,Plot} from './types/garden';
export * from './engine/garden';
export * from './engine/gardenEffects';
export * from './config/enhancement';
export * from './types/soul';
export * from './config/soul';
export * from './engine/soul';
export * from './engine/soulEffects';
