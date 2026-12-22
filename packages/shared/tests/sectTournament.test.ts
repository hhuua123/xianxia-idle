import { describe, expect, it } from 'vitest';
import tournamentFile from '../config/sectTournament.json';
import {
  SECT_IDS,
  SECT_TOURNAMENT_CONFIG,
  TOURNAMENT_PLAYER,
  tournamentSupport, tournamentMatchPower, puppetCombatUnit,
  createRosterNpcCombatUnit,
  getQuickJudgeWinRate,
  getCombatPower,
  getRosterNpcCombatProfile,
  getRosterNpc,
  getSectTrackPool,
  getTournamentMatches,
  getTournamentRewardBand,
  getTournamentUpsets,
  hasChuanguoQualification,
  parseTournamentRecord,
  rankTournament,
  replayTournamentPlayerBattle,
  runSectTournament,
  selectTournamentEntrants,
  validateSectTournamentFile,
  type CombatUnit,
  type SectId,
  type TournamentRecord,
  type TournamentTrack,
} from '../index';

const SECT: SectId = 'qingyun';
const playerOf = (track: TournamentTrack, sectId: SectId = SECT): CombatUnit => {
  // 用本宗同境界最强弟子的属性当玩家快照，保证玩家有机会打进前 8。
  const npc = getSectTrackPool(sectId, track)[0];
  return { ...createRosterNpcCombatUnit(npc.id, 'player')!, name: '玩家' };
};
const run = (seed: readonly [number, number], extra: Partial<Parameters<typeof runSectTournament>[0]> = {}) =>
  runSectTournament({ scope: 'sect', track: 'qi', sectId: SECT, seed, dayKey: 100, playerUnit: playerOf('qi'), ...extra });

describe('宗门大比配置', () => {
  it('当前配置通过校验', () => {
    expect(SECT_TOURNAMENT_CONFIG.scopes.sect.tracks).toEqual({ qi: 64, foundation: 64 });
    expect(SECT_TOURNAMENT_CONFIG.scopes.chuanguo.tracks.jindan).toBe(32);
  });
  it('拒绝非 2 的幂人数与超出资格名次的本宗席位', () => {
    const bad = (patch: (c: typeof tournamentFile) => void) => {
      const c = structuredClone(tournamentFile);
      patch(c);
      return () => validateSectTournamentFile(c);
    };
    expect(bad((c) => { c.scopes.sect.tracks.qi = 48; })).toThrow(/2 的幂/);
    expect(bad((c) => { c.scopes.chuanguo.homeSeats = 9; })).toThrow(/homeSeats/);
    expect(bad((c) => { c.rewardBands[3].maxRank = 32; })).toThrow(/rewardBands/);
  });
});

describe('参赛名单', () => {
  const seed = [11, 22] as const;
  it('内部大比：玩家 + 本宗同境界 63 人，不重复', () => {
    const list = selectTournamentEntrants({ scope: 'sect', track: 'qi', sectId: SECT, seed, dayKey: 1 });
    expect(list).toHaveLength(64);
    expect(list[0]).toBe(TOURNAMENT_PLAYER);
    expect(new Set(list).size).toBe(64);
    for (const id of list.slice(1)) {
      const npc = getRosterNpc(id)!;
      expect(npc.sectId).toBe(SECT);
      expect(npc.realm.realmId).toBe('qi');
    }
  });
  it('每宗练气、筑基都够 64 人', () => {
    for (const sectId of SECT_IDS) for (const track of ['qi', 'foundation'] as const) {
      expect(() => selectTournamentEntrants({ scope: 'sect', track, sectId, seed, dayKey: 1 })).not.toThrow();
    }
  });
  it('内部大比不设金丹场', () => {
    expect(() => selectTournamentEntrants({ scope: 'sect', track: 'jindan', sectId: SECT, seed, dayKey: 1 })).toThrow();
  });
  it('川国练气场需当日资格；本宗 8 席取内部大比前列，其余 56 席来自另外五宗', () => {
    const base = { scope: 'chuanguo' as const, track: 'qi' as const, sectId: SECT, seed, dayKey: 100 };
    expect(() => selectTournamentEntrants(base)).toThrow(/资格/);

    const sectRecord = findQualified('qi');
    expect(() => selectTournamentEntrants({ ...base, dayKey: 101, sectRecord })).toThrow(/资格/);
    const list = selectTournamentEntrants({ ...base, sectRecord });
    expect(list).toHaveLength(64);
    expect(new Set(list).size).toBe(64);
    const topNpcs = sectRecord.ranking.map((s) => sectRecord.entrants[s]).filter((id) => id !== TOURNAMENT_PLAYER).slice(0, 7);
    expect(list.slice(1, 8)).toEqual(topNpcs);
    const others = list.slice(8).map((id) => getRosterNpc(id)!);
    expect(others.every((npc) => npc.sectId !== SECT && npc.realm.realmId === 'qi')).toBe(true);
  });
  it('川国金丹场直接报名，六宗金丹弟子随机 31 人', () => {
    const list = selectTournamentEntrants({ scope: 'chuanguo', track: 'jindan', sectId: SECT, seed, dayKey: 1 });
    expect(list).toHaveLength(32);
    expect(list.slice(1).every((id) => getRosterNpc(id)!.realm.realmId === 'jindan')).toBe(true);
  });
});

function findQualified(track: TournamentTrack): TournamentRecord {
  for (let i = 0; i < 200; i++) {
    const record = run([i, 7], { track, playerUnit: playerOf(track) });
    if (record.qualifiesChuanguo) return record;
  }
  throw new Error('200 次内未打进前 8');
}

describe('整场结算', () => {
  const record = run([123, 456]);

  it('同一输入结果完全一致，换种子则不同', () => {
    expect(run([123, 456])).toEqual(record);
    expect(run([124, 456]).entrants).not.toEqual(record.entrants);
  });

  it('对阵结构：63 场主赛 + 1 场季军赛，胜者都来自本场', () => {
    const matches = getTournamentMatches(record);
    expect(record.winners).toHaveLength(64);
    expect(matches).toHaveLength(64);
    expect(matches.filter((m) => m.round === 0)).toHaveLength(32);
    expect(matches.every((m) => m.slots.includes(m.winner))).toBe(true);
    const semis = matches.filter((m) => m.round === 4 && !m.bronze);
    const bronze = matches.at(-1)!;
    expect(bronze.bronze).toBe(true);
    expect([...bronze.slots].sort()).toEqual(semis.map((m) => m.loser).sort());
  });

  it('总排名：全员各一名次，前四由决赛与季军赛决定', () => {
    expect([...record.ranking].sort((a, b) => a - b)).toEqual([...Array(64).keys()]);
    const matches = getTournamentMatches(record);
    const final = matches[62], bronze = matches[63];
    expect(record.ranking.slice(0, 4)).toEqual([final.winner, final.loser, bronze.winner, bronze.loser]);
    // 5–8 名为 8 强负者，按击败者名次排序
    const quarter = matches.filter((m) => m.round === 3);
    const expected = [...quarter].sort((a, b) => record.ranking.indexOf(a.winner) - record.ranking.indexOf(b.winner)).map((m) => m.loser);
    expect(record.ranking.slice(4, 8)).toEqual(expected);
    expect(record.playerRank).toBe(record.ranking.indexOf(record.entrants.indexOf(TOURNAMENT_PLAYER)) + 1);
    expect(record.qualifiesChuanguo).toBe(record.playerRank <= 8);
  });

  it('同轮淘汰者按击败者名次排序（单败赛制下击败者互不相同）', () => {
    const entrants = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const powers = [10, 1, 10, 5, 10, 5, 10, 5];
    // 首轮 0,2,4,6 胜；次轮 0,4 胜；决赛 0 胜；季军赛 2 胜。
    const winners = [0, 2, 4, 6, 0, 4, 0, 2];
    const ranking = rankTournament({ entrants, winners, powers });
    expect(ranking.slice(0, 4)).toEqual([0, 4, 2, 6]);
    // 首轮负者：1 被冠军击败、5 被亚军击败、3 被季军击败、7 被殿军击败
    expect(ranking.slice(4)).toEqual([1, 5, 3, 7]);
  });

  it('玩家对局可按记录重算战报，胜负与记录一致', () => {
    const playerSlot = record.entrants.indexOf(TOURNAMENT_PLAYER);
    const mine = getTournamentMatches(record).filter((m) => m.slots.includes(playerSlot));
    expect(mine.length).toBeGreaterThan(0);
    for (const m of mine) {
      const result = replayTournamentPlayerBattle(record, m);
      expect(replayTournamentPlayerBattle(record, m)).toEqual(result);
      expect(result.winnerSide === 'ally' || m.winner !== playerSlot).toBe(true);
    }
    // 玩家只输一次（或夺冠 / 季军赛），之后不再出场
    const losses = mine.filter((m) => m.loser === playerSlot && !m.bronze);
    expect(losses.length).toBeLessThanOrEqual(1);
  });

  it.each(['qi','foundation'] as const)('%s 同门只在选拔时留力，晋级后战力回到名册值', track => {
    const home = findQualified(track);
    const away = run([13, 91], {scope:'chuanguo', track, sectRecord:home, playerUnit:home.playerUnit});
    const factor = track === 'qi' ? 0.84 : 0.715;
    for (const r of [home, away]) {
      r.entrants.forEach((id, i) => {
        if (id === TOURNAMENT_PLAYER) {
          expect(r.powers[i]).toBe(getCombatPower(home.playerUnit.stats));
          return;
        }
        const {power, stats} = getRosterNpcCombatProfile(id)!;
        const internal = {...stats, attack: stats.attack * factor, health: stats.health * factor};
        expect(r.powers[i]).toBe(r === home ? getCombatPower(internal) : power);
      });
    }
    const legacy = {...home, combatVersion:undefined};
    expect(parseTournamentRecord(legacy)?.qualifiesChuanguo).toBe(true);
    expect(parseTournamentRecord(legacy)?.combatVersion).toBeUndefined();
    expect(parseTournamentRecord(home)?.combatVersion).toBe(4);
  });

  it('川国大比与金丹场也能完整结算', () => {
    const sectRecord = findQualified('qi');
    const chuanguo = runSectTournament({
      scope: 'chuanguo', track: 'qi', sectId: SECT, seed: [9, 9], dayKey: sectRecord.dayKey,
      playerUnit: playerOf('qi'), sectRecord,
    });
    expect(chuanguo.qualifiesChuanguo).toBeUndefined();
    expect(parseTournamentRecord(chuanguo)).toEqual(chuanguo);
    const jindan = runSectTournament({
      scope: 'chuanguo', track: 'jindan', sectId: SECT, seed: [5, 6], dayKey: 1, playerUnit: playerOf('jindan'),
    });
    expect(jindan.entrants).toHaveLength(32);
    expect(jindan.ranking).toHaveLength(32);
  });
});

describe('快速判定', () => {
  it('胜率公式与边界', () => {
    expect(getQuickJudgeWinRate(100, 100)).toBe(0.5);
    expect(getQuickJudgeWinRate(120, 100)).toBeCloseTo(0.6747, 3);
    expect(getQuickJudgeWinRate(150, 100)).toBeCloseTo(0.8351, 3);
    expect(getQuickJudgeWinRate(100, 0)).toBe(1);
    expect(getQuickJudgeWinRate(0, 0)).toBe(0.5);
  });
  it('多场统计：战力高者胜率明显过半，但保留爆冷', () => {
    let stronger = 0, total = 0, upsets = 0;
    for (let i = 0; i < 20; i++) {
      const record = run([i * 31 + 1, 99]);
      for (const m of getTournamentMatches(record)) {
        if (record.entrants[m.winner] === TOURNAMENT_PLAYER || record.entrants[m.loser] === TOURNAMENT_PLAYER) continue;
        if (record.powers[m.winner] === record.powers[m.loser]) continue;
        total++;
        if (record.powers[m.winner] > record.powers[m.loser]) stronger++;
      }
      for (let r = 0; r < 6; r++) upsets += getTournamentUpsets(record, r).length;
    }
    expect(stronger / total).toBeGreaterThan(0.6);
    expect(stronger / total).toBeLessThan(0.95);
    expect(upsets).toBeGreaterThan(0);
  });
  it('爆冷列表：只含 NPC 对局、低战力者胜、差距达到阈值、每轮最多 3 条', () => {
    for (let i = 0; i < 10; i++) {
      const record = run([i, 3]);
      for (let r = 0; r < 6; r++) {
        const list = getTournamentUpsets(record, r);
        expect(list.length).toBeLessThanOrEqual(3);
        for (const u of list) {
          expect(tournamentMatchPower(record,u.match.index,u.match.loser)).toBeGreaterThanOrEqual(tournamentMatchPower(record,u.match.index,u.match.winner) * 1.15 - 1);
          expect(record.entrants[u.match.winner]).not.toBe(TOURNAMENT_PLAYER);
        }
      }
    }
  });
});

describe('奖励档与资格', () => {
  it('64 人场与金丹 32 人场的档位', () => {
    expect(getTournamentRewardBand(1, 64).id).toBe('top10');
    expect(getTournamentRewardBand(10, 64).id).toBe('top10');
    expect(getTournamentRewardBand(11, 64).id).toBe('top16');
    expect(getTournamentRewardBand(20, 64).id).toBe('top32');
    expect(getTournamentRewardBand(33, 64).id).toBe('participant');
    expect(getTournamentRewardBand(16, 32).id).toBe('top16');
    expect(getTournamentRewardBand(20, 32).id).toBe('participant');
  });
  it('川国资格只认同日、同场次的内部大比前 8', () => {
    const record = findQualified('qi');
    expect(hasChuanguoQualification(record, 'qi', record.dayKey)).toBe(true);
    expect(hasChuanguoQualification(record, 'qi', record.dayKey + 1)).toBe(false);
    expect(hasChuanguoQualification(record, 'foundation', record.dayKey)).toBe(false);
    expect(hasChuanguoQualification(undefined, 'qi', record.dayKey)).toBe(false);
  });
});

describe('存档校验', () => {
  const record = run([77, 88]);
  interface RawRecord {
    version: number; seed: number[]; entrants: string[]; winners: number[]; ranking: number[];
    playerRank: number; qualifiesChuanguo?: boolean; playerUnit: { stats: Partial<Record<string, number>> };
  }
  const json = (): RawRecord => JSON.parse(JSON.stringify(record));
  it('合法记录往返一致', () => {
    expect(parseTournamentRecord(json())).toEqual(record);
  });
  it('篡改胜者、排名、名次、资格或参赛者均拒收', () => {
    const tamper = (patch: (r: RawRecord) => void) => {
      const r = json();
      patch(r);
      return parseTournamentRecord(r);
    };
    expect(tamper((r) => { r.winners[0] = r.winners[0] === 0 ? 2 : 0; })).toBeUndefined();
    expect(tamper((r) => { [r.ranking[0], r.ranking[1]] = [r.ranking[1], r.ranking[0]]; })).toBeUndefined();
    expect(tamper((r) => { r.playerRank = 1 + (r.playerRank % 64); })).toBeUndefined();
    expect(tamper((r) => { r.qualifiesChuanguo = !r.qualifiesChuanguo; })).toBeUndefined();
    expect(tamper((r) => { r.entrants[r.entrants.indexOf(TOURNAMENT_PLAYER) === 0 ? 1 : 0] = 'qingyun:999'; })).toBeUndefined();
    expect(tamper((r) => { r.entrants[r.entrants.indexOf(TOURNAMENT_PLAYER) === 0 ? 1 : 0] = getSectTrackPool(SECT, 'foundation')[0].id; })).toBeUndefined();
    expect(tamper((r) => { r.seed = [1.5, 2]; })).toBeUndefined();
    expect(tamper((r) => { r.version = 2; })).toBeUndefined();
    expect(tamper((r) => { delete r.playerUnit.stats.attack; })).toBeUndefined();
  });
});

describe('随从按对局抽取',()=>{
  it.each(['sect','chuanguo'] as const)('%s 对战、战报和展示使用同一阵容，重读不重抽',scope=>{
    const modes=new Set<string>(), pets=new Set<string>();
    for(let seed=0;seed<24;seed++){
      const track=scope==='sect'?'foundation':'jindan';
      const playerUnit=playerOf(track);
      const record=run([seed,414],{scope,track,playerUnit,playerPuppets:[puppetCombatUnit(1)]});
      const copy=parseTournamentRecord(JSON.parse(JSON.stringify(record)))!;
      const slot=record.entrants.indexOf(TOURNAMENT_PLAYER);
      const match=getTournamentMatches(record).find(m=>m.slots.includes(slot))!;
      const foe=match.slots.find(i=>i!==slot)!;
      const group=tournamentSupport(record,match.index,foe);
      const report=replayTournamentPlayerBattle(record,match);
      expect(replayTournamentPlayerBattle(copy,match)).toEqual(report);
      const enemies=report.roster!.filter(x=>x.side==='enemy');
      expect(report.roster!.some(x=>x.side==='ally'&&x.kind==='puppet')).toBe(true);
      expect(enemies.find(x=>x.kind==='pet')?.name).toBe(group.pet?.name);
      expect(enemies.find(x=>x.kind==='puppet')?.name).toBe(group.puppet?.name);
      modes.add(enemies.slice(1).map(x=>x.kind).join('+'));
      if(group.pet)pets.add(group.pet.speciesId);
      expect(tournamentMatchPower(record,match.index,foe)).toBeGreaterThan(record.powers[foe]);
    }
    expect(modes).toEqual(new Set(['pet','puppet','pet+puppet']));
    expect(pets.size).toBeGreaterThan(1);
  });
  it('同一签位下轮可以换阵，取决于种子和场次',()=>{
    const r=run([123,456]);
    const rolls=(seed:typeof r.seed)=>Array.from({length:10},(_,i)=>tournamentSupport({...r,seed},i,3));
    expect(new Set(rolls(r.seed).map(x=>JSON.stringify(x))).size).toBeGreaterThan(1);
    expect(rolls(r.seed)).not.toEqual(rolls([123,457]));
  });
});
