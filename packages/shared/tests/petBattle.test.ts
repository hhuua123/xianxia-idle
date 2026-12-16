import { expect, it } from 'vitest';
import { createPlayerCombatUnit, createInitialPlayerState, createDummyCombatUnit, getPetBattleInput, getPetPanel,
  computeCombatStatsWithBreakdown, migrateCultivationV3, migrateCultivationRulesV2, migrateQiEconomyV1, freshPets, PET_SPECIES, runBattle, SKILL_CONFIG, type PetInstance, type CombatUnit } from '../index';
import { createPetCombatUnit, PetBondEffects } from '../engine/petBattle';
import { PET_CONFIG, petSpecies } from '../engine/petConfig';

const seed = {keyLow:9,keyHigh:994};
const makePet = (speciesId: PetInstance['speciesId'] = 'wolf'): PetInstance => ({
  speciesId, petId:1, nickname:'', periodIndex:0, bloodStage:1, progress:0, blood:0, paidEssence:0,
  aptitudes:{attack:0,health:0,accuracy:0,crit:0,physicalResist:0,magicResist:0},
  king:false,emperor:false,locked:false,
});
const pair = () => {
  const player = createPlayerCombatUnit(createInitialPlayerState());
  const enemy = createDummyCombatUnit(SKILL_CONFIG.dummies[0]);
  for (const unit of [player, enemy]) {
    Object.assign(unit.stats, {health:1000, attack:1, speed:20, accuracy:100, crit:0, evade:0, physicalResist:0,magicResist:0});
    Object.assign(unit,{health:1000, skills:[], defenses: unit.defenses && []});
  }
  return [player, enemy] as const;
};
const activate = (owner: CombatUnit, speciesId: PetInstance['speciesId']) => {
  owner.petSystemVersion = 2;
  owner.activePet = getPetBattleInput(makePet(speciesId));
};
const noLog = () => {};

it('血脉阶段只用于头像：写入名单，不改变战斗过程', () => {
  const [player, enemy] = pair();
  activate(player,'tiger');
  const staged = runBattle(player,enemy,seed);
  const plain = runBattle({...player, activePet:{...player.activePet!, bloodStage:undefined}},enemy,seed);
  expect(staged.roster!.find(u => u.kind === 'pet')!.bloodStage).toBe(1);
  expect(plain.roster!.find(u => u.kind === 'pet')!.bloodStage).toBeUndefined();
  expect(staged.logs).toEqual(plain.logs);
  expect(() => runBattle({...player, activePet:{...player.activePet!, bloodStage:5 as 1}},enemy,seed)).toThrow();
});

it.each([[1,220,18],[2,1397,116],[3,8824,732],[4,110586,9169]] as const)(
  '形态 %s 裸态黄金生命与攻击', (bloodStage,health,attack) => {
    expect(getPetPanel({...makePet(),bloodStage})).toMatchObject({health,attack});
  },
);
it('无宠路径原日志和随机消耗完全一致', () => {
  const [player, enemy] = pair();
  const withSystem = runBattle(player,enemy,seed);
  delete player.petSystemVersion;
  expect(runBattle(player,enemy,seed)).toEqual(withSystem);
});
it('灵兽展开为独立参战者：自有阵位、无神识池、速度跟随主人', () => {
  const [player, enemy] = pair();
  player.stats.speed = 40;
  activate(player,'wolf');
  const r = runBattle(player,enemy,seed);
  const pet = r.roster!.find(u => u.kind === 'pet')!;
  expect(pet).toMatchObject({id:'player~pet', side:'ally', slot:2, ownerId:'player', maxSpirit:0, speciesId:'wolf', bloodStage:1,
    speed:Math.round(40*PET_CONFIG.combat.independentAction.speedOfOwnerBp/10000)});
  expect(r.order![0]).toEqual(['player','player~pet','enemy']);
  const casts = r.logs.filter(log => log.kind === 'cast' && log.actor === pet.id);
  expect(casts.length).toBeGreaterThan(0);
  expect(casts.every(log => log.target === 'enemy' && log.skillName === petSpecies('wolf').skillName)).toBe(true);
  expect(r.logs.every(log => log.units?.length === 3)).toBe(true);
  expect(r.logs.at(-1)!.units!.find(u => u.id === pet.id)!.maxSpirit).toBe(0);
});
it('敌方以种子随机在主人与灵兽之间选目标，结果可复现', () => {
  const [player, enemy] = pair();
  enemy.stats.attack = 30;
  activate(player,'turtle');
  player.activePet!.stats.health = 5000;
  const r = runBattle(player,enemy,seed);
  const targets = new Set(r.logs.filter(log => log.actor === 'enemy' && log.kind === 'cast').map(log => log.target));
  expect(targets).toEqual(new Set(['player','player~pet']));
  expect(runBattle(player,enemy,seed)).toEqual(r);
});
it('灵兽每两次出手触发一次物种余效；蛇、鹏标记一次消耗', () => {
  const [player] = pair();
  for (const species of ['snake','peng'] as const) {
    activate(player,species);
    const fx = new PetBondEffects(player, createPetCombatUnit(player));
    fx.afterStrike(noLog);
    expect(fx.nextHitAccuracy() + fx.magicFactor(1)).toBe(1);
    fx.afterStrike(noLog);
    if (species === 'peng') {
      expect(fx.magicFactor(0)).toBe(1);
      expect(100+100*fx.magicFactor(1)).toBe(192);
      expect(fx.magicFactor(1)).toBe(1);
    } else {
      expect(fx.nextHitAccuracy()).toBe(4);
      expect(fx.nextHitAccuracy()).toBe(0);
    }
  }
});
it('猿实际回血 6% 与龟累计盾 9% 上限，过期不用退款', () => {
  const [player] = pair();
  for (const species of ['ape','turtle'] as const) {
    activate(player,species);
    const fx = new PetBondEffects(player, createPetCombatUnit(player));
    let actual = 0;
    const shields = [];
    for (let i=0;i<5;i++) {
      player.health = i === 0 ? 1000 : 910;
      const before = player.health;
      fx.afterStrike(noLog);
      fx.afterStrike(noLog);
      actual += player.health-before;
      shields.push(fx.shieldValue);
    }
    if (species === 'ape') expect(actual).toBe(60);
    else expect(shields).toEqual([30,30,30,0,0]);
  }
});
it.each([900,1020])('宠阵亡撤销气血光环，当前气血 %s 只裁剪', hp => {
  const [player] = pair();
  player.stats.health = 1030;
  player.health = hp;
  player.shield = 55;
  activate(player,'ape');
  player.petAura = {stat:'health', delta:30};
  const fx = new PetBondEffects(player, createPetCombatUnit(player));
  expect(fx.retire()).toBe(true);
  expect(fx.retire()).toBe(false);
  expect(player.stats.health).toBe(1000);
  expect(player.health).toBe(Math.min(hp,1000));
  expect(player.shield).toBe(55);
});
it('灵兽倒下记录退战并撤销光环；主人倒下时灵兽随之退场', () => {
  const [player, enemy] = pair();
  enemy.stats.attack = 400;
  activate(player,'wolf');
  player.petAura = {stat:'attack', delta:0.5};
  player.stats.attack = 1.5;
  player.activePet!.stats.health = 10;
  const r = runBattle(player,enemy,seed);
  expect(r.winnerSide).toBe('enemy');
  expect(r.winner).toBe('enemy');
  const exit = r.logs.filter(log => log.actor === 'player~pet' && log.kind === 'companion' && /退战|退场/.test(log.text));
  expect(exit).toHaveLength(1);
  const last = r.logs.at(-1)!.units!;
  expect(last.find(u => u.id === 'player~pet')!.health).toBe(0);
  expect(last.find(u => u.id === 'player')!.health).toBe(0);
});
it('六系灵兽都能独立出手击杀，快照不污染下一战', () => {
  for (const species of PET_SPECIES) {
    const [player,target] = pair();
    activate(player,species);
    player.activePet!.stats.attack = 1e5;
    player.activePet!.stats.health = 1e5;
    const report = runBattle(player,target,seed);
    expect(report.winner).toBe('player');
    expect(report.winnerSide).toBe('ally');
    expect(report.logs.some(log => log.actor === 'player~pet' && (log.kind === 'damage' || log.kind === 'critical'))).toBe(true);
    expect(report.petSystemVersion).toBe(2);
    expect(runBattle(player,target,seed)).toEqual(report);
  }
});
it('内视来源与战斗使用同一光环前后值，物种面板不吃主人来源', () => {
  const state = createInitialPlayerState();
  state.realm.realmId = 'jindan';
  const pet = {...makePet(),bloodStage:3,king:true,emperor:true} as const;
  state.pets = {...freshPets(), owned:[pet],activePetId:1,nextPetId:2};
  const display = computeCombatStatsWithBreakdown(state,'attack');
  const battle = createPlayerCombatUnit(state);
  expect(display.stats.attack).toBe(battle.stats.attack);
  expect(display.steps.some(step => step.kind === 'pet')).toBe(true);
  expect(battle.activePet?.stats).toEqual(getPetPanel(pet));
});

it('皇级与灵根百分比以同一个含旧道藏的固定值为基数', () => {
  const state = migrateQiEconomyV1(migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(),0),1),2);
  state.realm.realmId = 'jindan';
  state.legacyCodexGrants = {manual_breath:{attack:0.2, health:2, spirit:0, legacySectId:null, sourceReceipt:'fixture:manual_breath'}};
  state.spiritRoots.stages.metal = state.spiritRoots.stages.wood = 1;
  for (const [species, key] of [['wolf','attack'],['ape','health']] as const) {
    const pet = {...makePet(species),bloodStage:3,king:true,emperor:true} as const;
    state.pets = {...freshPets(), owned:[pet],activePetId:1,nextPetId:2};
    const {steps} = computeCombatStatsWithBreakdown(state,key);
    const codex = steps.find(step => step.kind === 'codex')!;
    const root = steps.find(step => step.kind === 'root')!;
    const aura = steps.find(step => step.kind === 'pet')!;
    expect(aura.raw).toBe(root.raw);
    expect(aura.raw).toBe(codex.after);
    expect(aura.after-aura.before).toBeCloseTo(codex.after * 0.03,10);
  }
});
