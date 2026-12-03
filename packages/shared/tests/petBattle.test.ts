import { expect, it } from 'vitest';
import { createPlayerCombatUnit, createInitialPlayerState, createDummyCombatUnit, getPetBattleInput, getPetPanel,
  computeCombatStatsWithBreakdown, migrateCultivationV3, migrateCultivationRulesV2, migrateQiEconomyV1, freshPets, PET_SPECIES, runBattle, SKILL_CONFIG, type PetInstance, type CombatUnit } from '../index';
import { BattlePet } from '../engine/petBattle';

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

it.each([[1,220,18],[2,713,59],[3,2297,190],[4,12276,1018]] as const)(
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
it('主人落空仍计，受控与纯回神不计，普攻最多只计一次', () => {
  const [player, enemy] = pair();
  player.stats.accuracy = 0;
  player.stats.speed = 30;
  activate(player,'wolf');
  const r = runBattle(player,enemy,seed,[{
    id:'timing',
    onTurnStart(ctx, unit) {
      if (unit.id === 'player' && ctx.turn === 2)
        unit.buffs.push({id:'stun',remainingTurns:1,appliedTurn:ctx.turn});
    },
    onBeforeSkillCast(ctx, unit, skill) {
      if (unit.id === 'player' && ctx.turn === 3) {
        skill.damageCoefficient = 0;
        skill.spiritRestore = 1;
      }
    },
  }]);
  const assists = r.logs.filter(log=> log.origin === 'companion' && log.actor === player.id && !log.text.includes('承伤'));
  expect(assists[0].round).toBe(4);
  expect(assists[1].round).toBe(6);
  expect(r.logs.filter(log => log.actor === 'player' && log.round < 4 && log.kind === 'miss').length).toBeGreaterThan(0);
});
it('护盾全挡仍计合格直伤，物仙拆分抗性后仅汇总一次', () => {
  const [player] = pair();
  activate(player,'wolf');
  player.activePet!.stats.physicalResist = 100;
  player.activePet!.stats.magicResist = 0;
  const pet = new BattlePet(player,player.activePet!);
  for (const amount of [0,100,100]) pet.receiveEnemyAction({physical:amount,magic:0},noLog);
  expect(pet.snapshot().health).toBe(220);
  pet.receiveEnemyAction({physical:100,magic:200},noLog);
  expect(pet.snapshot().health).toBe(145);
});
it('混伤中云鹏只减仙伤；灵蛇一次标记消耗，辅助可以在助攻未命中时生效', () => {
  const [player,target] = pair();
  for (const species of ['snake','peng'] as const) {
    activate(player,species);
    const pet = new BattlePet(player,player.activePet!);
    for (let i=0;i<2;i++) pet.assist(target,()=>({landed:false,critical:false}),()=>0,noLog,noLog);
    if (species === 'peng') {
      expect(pet.magicFactor(0)).toBe(1);
      expect(100+100*pet.magicFactor(1)).toBe(192);
      expect(pet.magicFactor(1)).toBe(1);
    } else {
      expect(pet.nextHitAccuracy()).toBe(4);
      expect(pet.nextHitAccuracy()).toBe(0);
    }
  }
});
it('猿实际回血 6% 与龟累计盾 9% 上限，过期不用退款', () => {
  const [player,target] = pair();
  for (const species of ['ape','turtle'] as const) {
    activate(player,species);
    const pet = new BattlePet(player,player.activePet!);
    let actual = 0;
    const shields = [];
    for (let i=0;i<5;i++) {
      player.health = i === 0 ? 1000 : 910;
      const before = player.health;
      const miss = () => ({landed:false,critical:false});
      pet.assist(target,miss,()=>0,noLog,noLog);
      pet.assist(target,miss,()=>0,noLog,noLog);
      actual += player.health-before;
      shields.push(pet.snapshot().shield);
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
  const pet = new BattlePet(player,player.activePet!);
  for (let i=0;i<3;i++) pet.receiveEnemyAction({physical:10000,magic:10000},noLog);
  expect(pet.snapshot().health).toBe(0);
  expect(player.stats.health).toBe(1000);
  expect(player.health).toBe(Math.min(hp,1000));
  expect(player.shield).toBe(55);
});
it('实际战斗里六系都有独立助攻，宠杀敌即结算，快照不污染下一战', () => {
  for (const species of PET_SPECIES) {
    const [player,target] = pair();
    activate(player,species);
    player.activePet!.stats.attack = 1e5;
    player.activePet!.stats.health = 1e5;
    const report = runBattle(player,target,seed);
    expect(report.winner).toBe('player');
    expect(report.logs.at(-2)?.origin).toBe('companion');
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

it.each(['shield','defense','armorBreak'] as const)('主人动作全部收尾后助攻，不继承已到期的 %s', buff => {
  const [player,target] = pair();
  player.stats.speed = 30;
  activate(player,'wolf');
  player.activePet!.stats.attack = 100;
  if (buff === 'armorBreak') target.stats.physicalResist = 100;
  const battle = runBattle(player,target,{keyLow:1,keyHigh:994},[{
    id:'one-opportunity',
    onBeforeSkillCast(ctx, actor) {
      if (actor.id === 'player' && ctx.turn === 2) {
        const enemy = ctx.enemy;
        enemy.buffs.push({id:buff,remainingTurns:1,appliedTurn:1});
        if (buff === 'shield') enemy.shield = 300;
      }
    },
  }]);
  const strike = battle.logs.find(log => log.round === 2 && log.origin === 'companion' &&
    log.actor === 'player' && log.skillName === '青狼')!;
  expect(strike.text).toContain(`受创 ${buff === 'armorBreak' ? 55 : 110}`);
  expect(strike.enemy.buffs.some(row => row.id === buff)).toBe(false);
});
