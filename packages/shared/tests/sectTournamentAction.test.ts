import { describe, expect, it } from 'vitest';
import {
  addItem, ITEM_CONFIG, tournamentPrizeRows, getTournamentSize, getPojingPillForRealm,
  advanceSectDay,
  clientActionSchema,
  createInitialPlayerState,
  createRosterNpcCombatUnit,
  dropInvalidSectTournaments,
  enterSectTournament,
  getRealmConfig,
  getSectTrackPool,
  getTournamentEntryPlan,
  joinSect,
  purgeRetiredItems,
  replayAction,
  runSectTournament,
  unitsToMicros,
  validSectState,
  type PlayerState,
  type TournamentRecord,
} from '../index';

const DAY = 1800000000;
const SEED = { keyLow: 12345, keyHigh: 67890 };

function member(): PlayerState {
  const s = createInitialPlayerState();
  s.realm.realmId = 'qi';
  s.lifespan.base = getRealmConfig('qi').baseLifespan;
  s.spiritRoots.fateRemark = '测试命格';
  s.spiritRoots.affinity = ['metal'];
  s.resources.spiritStone = unitsToMicros(10000);
  const joined = joinSect(advanceSectDay(s, DAY), 'qingyun');
  if (!joined.ok) throw new Error(joined.reason);
  return joined.nextState;
}

/** 当日已打进前 8 的内部大比记录（用本宗最强练气弟子的属性当玩家快照）。 */
function qualifiedRecord(dayKey: number): TournamentRecord {
  const playerUnit = { ...createRosterNpcCombatUnit(getSectTrackPool('qingyun', 'qi')[0].id, 'player')!, name: '玩家' };
  for (let i = 0; i < 200; i++) {
    const record = runSectTournament({ scope: 'sect', track: 'qi', sectId: 'qingyun', seed: [i, 3], dayKey, playerUnit });
    if (record.qualifiesChuanguo) return record;
  }
  throw new Error('未找到打进前 8 的记录');
}
const withRecords = (s: PlayerState, tournaments: PlayerState['sect']['tournaments']): PlayerState =>
  ({ ...s, sect: { ...s.sect, tournaments } });

describe('报名宗门大比', () => {
  it('未入宗门不能报名', () => {
    const s = advanceSectDay(createInitialPlayerState(), DAY);
    expect(enterSectTournament(s, 'sect', 'qi', SEED)).toMatchObject({ ok: false, reason: 'not_in_sect' });
  });

  it('报名即整场结算：写入记录、名次自洽、当日不可重报', () => {
    const s = member();
    const r = enterSectTournament(s, 'sect', 'qi', SEED);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const record = r.nextState.sect.tournaments!.sect!;
    const fame=record.playerRank===1?30:record.playerRank<=8?15:5;
    expect(record.prize?.reputation).toBe(fame);
    expect(r.nextState.reputation).toBe(s.reputation+fame);
    expect(r.nextState.sect.reputation).toBe(r.nextState.reputation);
    expect(record.dayKey).toBe(s.sect.dayIndex);
    expect(record.sectId).toBe('qingyun');
    expect(record.entrants).toHaveLength(64);
    expect(r.detail.playerRank).toBe(record.playerRank);
    expect(r.detail.qualifiesChuanguo).toBe(record.playerRank <= 8);
    expect(validSectState(r.nextState.sect)).toBe(true);
    // 记录里存的是派生种子，不是动作种子本身
    expect(record.seed).not.toEqual([SEED.keyLow, SEED.keyHigh]);
    // 原状态不变
    expect(s.sect.tournaments).toBeUndefined();

    expect(enterSectTournament(r.nextState, 'sect', 'qi', SEED)).toMatchObject({ ok: false, reason: 'tournament_already_entered' });
    // 次日可以再报
    const tomorrow = advanceSectDay(r.nextState, DAY + 86400);
    expect(getTournamentEntryPlan(tomorrow, 'sect', 'qi')).toEqual({ ok: true });
  });

  it('同一状态与种子结果一致；只能报当前境界的场次', () => {
    const s = member();
    expect(enterSectTournament(s, 'sect', 'qi', SEED)).toEqual(enterSectTournament(s, 'sect', 'qi', SEED));
    expect(enterSectTournament(s, 'sect', 'foundation', SEED)).toMatchObject({ reason: 'tournament_track_unavailable' });
    expect(enterSectTournament(s, 'sect', 'jindan', SEED)).toMatchObject({ reason: 'tournament_track_unavailable' });
    expect(enterSectTournament(s, 'chuanguo', 'jindan', SEED)).toMatchObject({ reason: 'tournament_track_unavailable' });
  });

  it('川国练气场：须当日同宗前 8，资格隔日失效；突破后仍按资格场次参赛', () => {
    const s = member();
    expect(enterSectTournament(s, 'chuanguo', 'qi', SEED)).toMatchObject({ reason: 'chuanguo_not_qualified' });

    const sectRecord = qualifiedRecord(s.sect.dayIndex);
    const qualified = withRecords(s, { sect: sectRecord });
    expect(validSectState(qualified.sect)).toBe(true);
    const r = enterSectTournament(qualified, 'chuanguo', 'qi', SEED);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const fame=r.detail.playerRank===1?100:r.detail.playerRank<=8?40:15;
    expect(r.detail.prize.reputation).toBe(fame);
    expect(r.nextState.reputation).toBe(qualified.reputation+fame);
    expect(r.nextState.sect.tournaments!.sect).toBe(sectRecord);
    expect(r.nextState.sect.tournaments!.chuanguo!.scope).toBe('chuanguo');
    expect(r.detail.qualifiesChuanguo).toBeUndefined();
    expect(enterSectTournament(r.nextState, 'chuanguo', 'qi', SEED)).toMatchObject({ reason: 'tournament_already_entered' });

    const tomorrow = advanceSectDay(qualified, DAY + 86400);
    expect(enterSectTournament(tomorrow, 'chuanguo', 'qi', SEED)).toMatchObject({ reason: 'chuanguo_not_qualified' });

    const brokeThrough = { ...qualified, realm: { ...qualified.realm, realmId: 'foundation' as const } };
    expect(getTournamentEntryPlan(brokeThrough, 'chuanguo', 'qi')).toEqual({ ok: true });
    expect(getTournamentEntryPlan(brokeThrough, 'chuanguo', 'foundation')).toMatchObject({ reason: 'chuanguo_not_qualified' });
  });

  it('同步协议接受报名指令、拒收客户端夹带的种子或结果；重放走同一入口', () => {
    const action = { kind: 'sect', command: { type: 'tournament', scope: 'sect', track: 'qi' } };
    expect(clientActionSchema.safeParse(action).success).toBe(true);
    expect(clientActionSchema.safeParse({ ...action, command: { ...action.command, seed: [1, 2] } }).success).toBe(false);
    expect(clientActionSchema.safeParse({ ...action, command: { ...action.command, track: 'yuanying' } }).success).toBe(false);
    const parsed = clientActionSchema.parse(action);
    const s = member();
    const replayed = replayAction(s, parsed, SEED);
    expect(replayed.ok).toBe(true);
    expect(replayed.nextState.sect.tournaments).toEqual(
      (enterSectTournament(s, 'sect', 'qi', SEED) as { nextState: PlayerState }).nextState.sect.tournaments);
  });
});

describe('大比记录的存档清理', () => {
  it('损坏或过期的记录在读档时丢弃，合法记录保留', () => {
    const s = member();
    const good = qualifiedRecord(s.sect.dayIndex);
    const broken = { ...JSON.parse(JSON.stringify(good)), scope: 'chuanguo', playerRank: 99 };
    const dirty = withRecords(s, { sect: good, chuanguo: broken });
    expect(validSectState(dirty.sect)).toBe(false);
    const cleaned = dropInvalidSectTournaments(dirty);
    expect(cleaned.sect.tournaments).toEqual({ sect: good });
    expect(validSectState(cleaned.sect)).toBe(true);
    expect(purgeRetiredItems(dirty).sect.tournaments).toEqual({ sect: good });
    // 合法存档原样返回
    const clean = withRecords(s, { sect: good });
    expect(dropInvalidSectTournaments(clean)).toBe(clean);
    expect(dropInvalidSectTournaments(s)).toBe(s);
  });
});

describe('大比名次奖励', () => {
  it('按赛道发放灵石，川国金丹组前四分档', () => {
    expect(tournamentPrizeRows('chuanguo', 'jindan', 'jindan').slice(0,4).map(r => r.prize.stones))
      .toEqual([6000, 5200, 4600, 4200]);
    for (const track of ['qi', 'foundation'] as const) {
      const sect = tournamentPrizeRows('sect', track, track);
      const national = tournamentPrizeRows('chuanguo', track, track);
      expect(national[0].prize.stones).toBeGreaterThan(sect[0].prize.stones);
    }
  });
  it.each([['sect','qi'],['sect','foundation'],['chuanguo','qi'],['chuanguo','foundation'],['chuanguo','jindan']] as const)(
    '%s %s 所有名次唯一覆盖，前十逐名设奖，丹药符合境界', (scope, track) => {
      const rows = tournamentPrizeRows(scope, track, track);
      const size = getTournamentSize(scope,track)!;
      expect(rows.at(-1)!.to).toBe(size);
      for (let i = 1; i <= size; i++) {
        const match = rows.filter(row => row.from <= i && row.to >= i);
        expect(match).toHaveLength(1);
        if (i <= 10) expect(match[0].from === i && match[0].to === i).toBe(true);
      }
      rows.forEach(({ prize, to }, i) => {
        expect(Number.isSafeInteger(prize.stones) && prize.stones > 0).toBe(true);
        if (i) expect(prize.stones).toBeLessThan(rows[i-1].prize.stones);
        if (to <= 16) expect(prize.items[0].itemId).toBe(getPojingPillForRealm(track)!.id);
      });
    });
  it('资格赛后突破，按原场次计算名次，发当前境界的破境丹', () => {
    const row = tournamentPrizeRows('chuanguo','qi','foundation')[0];
    expect(row.prize.items[0].itemId).toBe('pojing_pill_2');
    expect(row.prize.stones).toBe(tournamentPrizeRows('chuanguo','qi','qi')[0].prize.stones);
  });
  it('满纳戒发不下奖品时保留参赛机会，不部分发奖', () => {
    const initial = member();
    const full = addItem(initial, 'gift_sword', ITEM_CONFIG.limits.maxEntries-initial.inventory.length).nextState;
    expect(full.inventory).toHaveLength(ITEM_CONFIG.limits.maxEntries);
    full.realm.periodIndex = 2;
    full.realm.layer = 3;
    for (let n = 1; n < 150; n++) {
      const seed = { keyLow: n, keyHigh: 5 };
      const result = enterSectTournament(full,'sect','qi',seed);
      if (result.ok) continue;
      expect(result.reason).toBe('inventory_full');
      expect(result.nextState).toBe(full);
      expect(full.sect.tournaments).toBeUndefined();
      const withRoom = { ...full, inventory: full.inventory.slice(0,-2) };
      const retried = enterSectTournament(withRoom,'sect','qi',seed);
      expect(retried.ok && retried.detail.prize.items.length).toBeGreaterThan(0);
      return;
    }
    throw Error('未命中需要物品栏的名次');
  });
});
