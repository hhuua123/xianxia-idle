import { describe, expect, it } from 'vitest';
import { BATTLE_FORMATIONS, createDummyCombatUnit, runBattle, runTeamBattle, SKILL_CONFIG, TRIAL_CONFIG, type BattleResult, type CombatUnit } from '@xianxia/shared';
import { buildTimeline, pendingActors } from '../components/battle/battleTimeline';
import { buildSchedule, playbackAt } from '../components/battle/battleSchedule';
import { BattleClock, BEAT_TIMING } from '../components/battle/battleClock';
import { resolveBattleScene } from '../lib/battleScenes';
import sceneConfig from '../lib/battle_scenes.json';

const seed = { keyLow: 5, keyHigh: 77 };
const unit = (id: string, speed: number, dummy = 1): CombatUnit => {
  // 通用测试单位不带木人头像，便于单独验证各来源的头像
  const { portrait: _portrait, ...u } = createDummyCombatUnit(SKILL_CONFIG.dummies[dummy]);
  return { ...u, id, name: id, stats: { ...u.stats, speed } };
};
const team = () => runTeamBattle({ allies: [unit('player', 30), unit('a2', 25)], enemies: [unit('enemy', 28), unit('e2', 20), unit('e3', 10)] }, seed);

describe('星罗阵时间轴', () => {
  it('战报正文和阵中人物共用道号，不改动原始战报', () => {
    const player = { ...unit('player', 30), name: '无名散修' };
    for (const battle of [runBattle(player, unit('enemy', 25), seed),
      runTeamBattle({allies:[player], enemies:[unit('enemy',25)]},seed)]) {
      const original = structuredClone(battle);
      expect(battle.logs.some(l => l.text.includes('无名散修'))).toBe(true);
      const view = buildTimeline(battle, '青岚子');
      expect(view.byId.player.name).toBe('青岚子');
      const text = view.logs.map(l => l.text).join('');
      expect(text).toContain('青岚子');
      expect(text).not.toContain('无名散修');
      expect(battle).toEqual(original);
    }
  });
  it('队伍战报：每个出手者一个动作，目标为真实受击者，数值来自快照', () => {
    const report = team();
    const t = buildTimeline(report);
    expect(t.units.map((u) => u.id)).toEqual(['player', 'a2', 'enemy', 'e2', 'e3']);
    const casts = report.logs.filter((l) => l.kind === 'cast');
    expect(t.beats.filter((b) => b.kind === 'action')).toHaveLength(casts.length);
    for (const beat of t.beats.filter((b) => b.kind === 'action')) {
      const cast = report.logs[beat.castAt];
      expect(cast.kind).toBe('cast');
      expect(beat.actorId).toBe(cast.actor);
      expect(beat.targetId).toBe(cast.target);
      if (beat.outcome.kind === 'damage') {
        const before = t.frames[beat.castAt][beat.targetId!].health;
        const after = t.frames[beat.hitAt][beat.targetId!].health;
        expect(before - after).toBe(beat.outcome.amount);
      }
    }
    expect(t.rounds).toEqual(report.order);
    expect(t.winnerSide).toBe(report.winnerSide);
  });

  it('动作区间连续覆盖全部战报，自然回神并入随后的出手', () => {
    const t = buildTimeline(team());
    for (let i = 1; i < t.beats.length; i++) expect(t.beats[i].from).toBe(t.beats[i - 1].to + 1);
    for (const beat of t.beats)
      for (let i = beat.from; i < beat.castAt; i++) expect(t.logs[i].actor).toBe(beat.actorId);
  });

  it('旧双主体战报（无名单）仍可播放，并标出未知与无神识池', () => {
    const report = runBattle(unit('player', 30), unit('enemy', 20), seed);
    const legacy: BattleResult = { winner: report.winner, totalRounds: report.totalRounds, logs: report.logs };
    const t = buildTimeline(legacy);
    expect(t.legacy).toBe(true);
    expect(t.units.map((u) => [u.id, u.side])).toEqual([['player', 'ally'], ['enemy', 'enemy']]);
    expect(t.beats.every((b) => b.kind !== 'action' || b.targetId === (b.actorId === 'player' ? 'enemy' : 'player'))).toBe(true);
    expect(t.rounds.length).toBe(report.totalRounds);
    const broken = { ...legacy, logs: legacy.logs.map((l) => ({ ...l, player: { ...l.player, spirit: undefined as unknown as number } })) };
    expect(buildTimeline(broken).frames[1].player.spirit).toBeUndefined();
  });

  it('灵兽单位的神识为“无独立神识池”，不借用主人数值', () => {
    const owner = unit('player', 30);
    owner.petSystemVersion = 2;
    owner.activePet = { petId: 1, speciesId: 'wolf', name: '青狼',
      stats: { health: 300, attack: 10, accuracy: 90, crit: 0, physicalResist: 0, magicResist: 0 } };
    const t = buildTimeline(runBattle(owner, unit('enemy', 20), seed));
    const pet = t.units.find((u) => u.kind === 'pet')!;
    expect(pet.ownerId).toBe('player');
    expect(t.frames.at(-1)![pet.id].spirit).toBeNull();
    expect(t.frames.at(-1)!.player.spirit).not.toBeNull();
  });

  it('待出手队列只含本回合之后的独立出手者', () => {
    const t = buildTimeline(team());
    const first = t.beats[0];
    const pending = pendingActors(t, 0);
    expect(pending).not.toContain(first.actorId);
    expect(new Set(pending).size).toBe(pending.length);
  });
});

describe('播放排期与时钟', () => {
  it('同一时刻得到同一画面：改速只改变推进速度，不重复命中、不跳招', () => {
    const t = buildTimeline(team());
    const s = buildSchedule(t, false);
    let wall = 0;
    const clock = new BattleClock(0.5, () => wall);
    const seen: number[] = [];
    let last = -1;
    for (let step = 0; step < 20000 && !playbackAt(t, s, clock.now()).done; step++) {
      wall += 16;
      if (step === 40) clock.setRate(4);
      if (step === 300) clock.setRate(1);
      const state = playbackAt(t, s, clock.now());
      if (state.settled !== last) {
        expect(state.settled).toBe(last + 1);
        last = state.settled;
        seen.push(last);
      }
    }
    expect(seen).toEqual(t.beats.map((_, i) => i));
  });

  it('四档倍速的单招时长比例为 2 : 1 : 0.5 : 0.25', () => {
    const durations = [0.5, 1, 2, 4].map((rate) => {
      let wall = 0;
      const clock = new BattleClock(rate, () => wall);
      wall = BEAT_TIMING.strike;
      return clock.now();
    });
    expect(durations.map((d) => BEAT_TIMING.strike / d)).toEqual([2, 1, 0.5, 0.25]);
  });

  it('改速保留已走进度；暂停期间改速仍停在原处', () => {
    let wall = 0;
    const clock = new BattleClock(1, () => wall);
    wall = 500;
    clock.setRate(4);
    expect(clock.now()).toBe(500);
    wall = 600;
    expect(clock.now()).toBe(900);
    clock.pause('manual');
    clock.setRate(0.5);
    wall = 5000;
    expect(clock.now()).toBe(900);
    clock.resume('manual');
    wall = 5200;
    expect(clock.now()).toBe(1000);
  });

  it('跳过直达终局，展示最后一条战报', () => {
    const t = buildTimeline(team());
    const s = buildSchedule(t, true);
    const end = playbackAt(t, s, s.total);
    expect(end.done).toBe(true);
    expect(end.applied).toBe(t.logs.length - 1);
    expect(playbackAt(t, s, 0)).toMatchObject({ beatIndex: -1, done: false });
  });
});

describe('战斗场景', () => {
  it('按入口取名称与阵营称谓，已交付背景按清单加载', () => {
    const scene = resolveBattleScene({ id: 'map.qingshilin', kind: 'battle' });
    expect(scene.name).toBe('青石林');
    expect(scene.label('enemy', '青矶石兽', 3)).toBe('青矶石兽一伙');
    expect(scene.label('ally', '无名散修', 1)).toBe('无名散修');
    expect(scene.background).toBe('/assets/battle/scenes/map_qingshilin.webp');
    // 标为 ready 的场景必须已交付文件；川国大比会场交付后全部场景均已就绪
    const sceneFiles = Object.keys(import.meta.glob('/public/assets/battle/scenes/*.webp'));
    expect(Object.values(sceneConfig.scenes).filter((row) => row.ready && !sceneFiles.includes(`/public/assets/battle/scenes/${row.file}`))).toEqual([]);
    expect(Object.entries(sceneConfig.scenes).filter(([, row]) => !row.ready).map(([id]) => id)).toEqual([]);
    expect(resolveBattleScene({ id: 'tournament.chuanguo' }).background).toBe('/assets/battle/scenes/tournament_chuanguo.webp');
    expect(resolveBattleScene({ id: 'forbidden.1' }).background).toBe('/assets/battle/scenes/forbidden_1.webp');
    expect(resolveBattleScene({ id: 'missing' }).id).toBe('generic');
  });
});

describe('怪物库头像', () => {
  it('名单带 monsterId 时阵中用主图、出手次序用缩略图，未知条目回退名字印章', () => {
    const report = runTeamBattle({
      allies: [unit('player', 30)],
      enemies: [{ ...unit('enemy', 20), name: '苔眉麂', kind: 'monster', monsterId: 'CGM_001' }, unit('e2', 10)],
    }, seed);
    const t = buildTimeline(report);
    expect(t.byId.enemy).toMatchObject({
      monsterId: 'CGM_001',
      portrait: '/assets/monsters/battle/CGM_001.webp',
      thumb: '/assets/monsters/thumb/CGM_001.webp',
    });
    expect(t.byId.e2.portrait).toBeUndefined();
    expect(t.byId.player.portrait).toBeUndefined();
  });
});

describe('灵兽与傀儡头像', () => {
  it('灵兽按物种与血脉取形象，名单自带路径的单位（商盟傀儡）原样使用', () => {
    const report = runTeamBattle({
      allies: [unit('player', 30)],
      enemies: [{ ...unit('enemy', 20), kind: 'puppet', portrait: '/assets/npc/golem_wood.webp' }],
    }, seed);
    report.roster!.push({ id: 'player~pet', name: '虎', side: 'ally', slot: 2, kind: 'pet', speed: 1, maxHealth: 1, maxSpirit: 0,
      ownerId: 'player', speciesId: 'tiger', bloodStage: 3 });
    const t = buildTimeline(report);
    expect(t.byId['player~pet']).toMatchObject({ portrait: '/assets/pets/pet_tiger_03.webp', thumb: '/assets/pets/thumbs/pet_tiger_03.webp' });
    expect(t.byId.enemy.portrait).toBe('/assets/npc/golem_wood.webp');
  });
});

describe('头像库（assets/portraits）', () => {
  it('配置引用的每个素材键都有主图与缩略图', () => {
    const files = (dir: string) => new Set(Object.keys(import.meta.glob('/public/assets/portraits/*/*.webp'))
      .filter((p) => p.startsWith(`/public/assets/portraits/${dir}/`))
      .map((p) => p.slice(`/public/assets/portraits/${dir}/`.length, -'.webp'.length)));
    const battle = files('battle'), thumb = files('thumb');
    const keys = [
      BATTLE_FORMATIONS.playerPortrait,
      ...BATTLE_FORMATIONS.trial.escortPortraits,
      ...Object.values(BATTLE_FORMATIONS.map.ambush.enforcerPortraits),
      ...SKILL_CONFIG.dummies.map((d) => d.portrait!),
      ...TRIAL_CONFIG.forbidden.floors.map((f) => f.enemy.portrait),
      ...TRIAL_CONFIG.tower.floors.map((f) => f.enemy.portrait),
      ...TRIAL_CONFIG.arena.projections.map((p) => p.enemy.portrait),
    ];
    expect(keys.length).toBeGreaterThan(30);
    expect(keys.filter((k) => !battle.has(k) || !thumb.has(k))).toEqual([]);
  });

  it('阵中用主图，出手次序用同名缩略图；其他来源头像沿用主图', () => {
    const dummy = createDummyCombatUnit(SKILL_CONFIG.dummies[1]);
    const report = runTeamBattle({ allies: [unit('player', 30)], enemies: [dummy] }, seed);
    expect(buildTimeline(report).byId.enemy).toMatchObject({
      portrait: '/assets/portraits/battle/dummy_qi.webp',
      thumb: '/assets/portraits/thumb/dummy_qi.webp',
    });
    const golem = runTeamBattle({ allies: [unit('player', 30)], enemies: [{ ...unit('enemy', 20), portrait: '/assets/npc/golem_iron.webp' }] }, seed);
    const view = buildTimeline(golem).byId.enemy;
    expect(view.portrait).toBe('/assets/npc/golem_iron.webp');
    expect(view.thumb).toBeUndefined();
  });
});

it('战报隐藏调度术语，保留伤害、效果持续时间和失败结果', async () => {
  const {conciseBattleText} = await import('../components/game/BattleLogText');
  expect(conciseBattleText('跳过槽1冷却至第7次。回退普攻。散修施展「基础普攻」。','cast')).toBe('散修施展「基础普攻」。');
  expect(conciseBattleText('净化未成功，进入内置冷却。','buff')).toBe('净化未生效。');
  for(const text of ['暴击！灵兽受创 120，护盾吸收 30。','获得「眩晕」2 回合。','恢复生命 45。']) expect(conciseBattleText(text)).toBe(text);
  expect(conciseBattleText('物理分量减伤 25%。','buff')).toBe('物理伤害减免 25%。');
});
