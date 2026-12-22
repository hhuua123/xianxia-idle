import { DISCIPLE_RULES as R, DISCIPLE_TIERS, DISCIPLE_GIFTS } from '../config/disciples';
import {
  discipleBookSchema,
  discipleCommand,
  type Disciple,
  type DiscipleCommand,
  type DiscipleTeam,
  type DiscipleBook,
} from '../types/disciples';
import type { PlayerState } from '../types/player';
import type { BattleSeed } from '../types/combat';
import type { MapReward } from '../types/map';
import { rejectAction, succeedAction } from './action';
import { clonePlayerState } from './state';
import { isValidRngKeyPart, keyedHash32, keyedUniform } from './prng';
import { getPlayerAvatars, isAvatarForGender, validateDisplayName } from './playerProfile';
import { consumeProgressionItem, PROGRESSION } from './progressionSupplies';
import { SECRET_REALMS, getSecretRealmConfig } from './mapConfig';
import { getItemConfig } from './itemConfig';
import { getRemainingRealmSweeps, isRealmNodeCleared, spendRealmRuns, stationedDrops } from './explore';
import { grantMapReward } from './mapRewards';
import { unitsToMicros } from './precision';
import { REALMS, TIME } from './config';
import { SECT_CONFIG } from './sectConfig';
import { getMapDayKey } from './stamina';
import { getCultivationLayer, getCultivationPeriodCapPoints } from './cultivationCurve';
import { advanceCultivationLayersV3, cultivationCostMicro, getBaseV3RateMicro } from './cultivationV3';
import { getRealmBaseAttributes } from './attributeConfig';
import { getCombatPower } from './npcCombat';
import { getRosterNpc } from './npcRoster';
import { discipleBracket, getTournamentSize, SECT_TOURNAMENT_CONFIG } from './sectTournament';
import { tournamentPrizeRows } from './tournamentPrizes';
import { tournamentRenown } from '../config/renown';
import { grantRenown } from './renown';

export const DISCIPLE_QUALIFICATION = SECT_TOURNAMENT_CONFIG.chuanguoQualifyRank;
type Track = DiscipleTeam['track'];
const stageOf = (level: number) => R.stages.find((s) => level < s.end)!;
const cost = (level: number) => stageOf(level).minutes * 60000 * 100;
const speed = (u: Disciple) => R.speed.base + u.apt * R.speed.apt + u.root * R.speed.root;
const cap = (p: PlayerState) => R.stages.find((s) => s.id === p.realm.realmId)?.end ?? 0;
export const canEnterDiscipleTournament = (p: PlayerState) =>
  cap(p) >= R.stages[2].end && !!p.sect.currentSectId;
export function discipleStats(u: Disciple, track?: Track) {
  const level = track ? Math.min(u.level, R.stages.find((s) => s.id === track)!.end - 1) : u.level;
  const s = stageOf(level),
    realm = REALMS.find((r) => r.id === s.id)!;
  const periodIndex = Math.floor((level - s.start) / realm.layersPerPeriod),
    layer = ((level - s.start) % realm.layersPerPeriod) + 1;
  const base = getCombatPower(getRealmBaseAttributes({ realmId: s.id, periodIndex, layer }));
  const power = Math.round((base * (R.power.base + R.power.apt * u.apt + R.power.root * u.root)) / 100);
  return {
    stage: s,
    label: s.name + realm.periodNames[periodIndex] + layer + '层',
    speed: speed(u),
    power,
    progress: Math.floor((100 * u.progress) / cost(u.level)),
  };
}
export function canStationDisciple(p: PlayerState, u: Disciple, id: string) {
  const cfg = getSecretRealmConfig(id);
  return (
    !!cfg &&
    isRealmNodeCleared(p, cfg.id) &&
    REALMS.findIndex((r) => r.id === cfg.requiredRealm) <=
      REALMS.findIndex((r) => r.id === stageOf(u.level).id) &&
    !p.disciples?.units.some((v) => v.id !== u.id && v.station === id)
  );
}
function validTeams(b: DiscipleBook) {
  const entries = new Set<number>();
  return b.teams.every((t) => {
    const size = getTournamentSize(t.scope, t.track)!;
    const home = b.teams.find((h) => h.scope === 'sect' && h.track === t.track && h.sect === t.sect);
    if (
      t.home.length !== (t.scope === 'sect' ? SECT_TOURNAMENT_CONFIG.scopes.chuanguo.homeSeats : 0) ||
      new Set(t.home).size !== t.home.length ||
      !t.home.every((id) => {
        const npc = getRosterNpc(id);
        return npc?.sectId === t.sect && npc.realm.realmId === t.track;
      }) ||
      new Set(t.results.map((r) => r.rank)).size !== t.results.length ||
      new Set(t.results.map((r) => r.id)).size !== t.results.length
    )
      return false;
    return t.results.every((r) => {
      if (r.rank > size || r.id >= b.nextId) return false;
      if (t.scope === 'chuanguo')
        return home?.results.some(
          (h) => h.id === r.id && h.power === r.power && h.rank <= DISCIPLE_QUALIFICATION,
        );
      if (entries.has(r.id)) return false;
      entries.add(r.id);
      return true;
    });
  });
}
export function validDisciples(p: PlayerState) {
  const b = p.disciples;
  if (b === undefined) return true;
  if (
    !discipleBookSchema.safeParse(b).success ||
    !validTeams(b) ||
    b.day !== getMapDayKey(Math.floor(b.lastMs / 1000)) ||
    new Set(b.units.map((u) => u.id)).size !== b.units.length ||
    new Set(b.teams.map((t) => t.track + t.scope)).size !== b.teams.length ||
    (b.visitor && !b.units.some((u) => u.id === b.visitor))
  )
    return false;
  return (
    DISCIPLE_TIERS.every((t) => b.units.filter((u) => u.tier === t).length <= R.seats) &&
    b.units.every(
      (u) =>
        u.id < b.nextId &&
        u.level < cap(p) &&
        u.progress <= cost(u.level) &&
        isAvatarForGender(u.avatar, u.gender) &&
        validateDisplayName(u.name).ok &&
        (!u.title || validateDisplayName(u.title).ok) &&
        u.apt >= R.tiers[u.tier].min &&
        u.apt <= R.tiers[u.tier].max &&
        (u.pending > 0
          ? u.depot.spiritStones > 0 && u.depot.items.every((i) => !!getItemConfig(i.itemId))
          : !u.depot.spiritStones && !u.depot.items.length) &&
        u.pending <= PROGRESSION.mapSweepDailyLimit &&
        (u.station ? canStationDisciple(p, u, u.station) : !u.carry && !u.pending),
    )
  );
}
function cultivate(u: Disciple, elapsed: number, ceiling: number) {
  u.progress += elapsed * speed(u);
  while (u.progress >= cost(u.level)) {
    if (u.level + 1 >= ceiling) {
      u.progress = cost(u.level);
      break;
    }
    u.progress -= cost(u.level++);
  }
}
function chooseVisitor(b: DiscipleBook, seed: BattleSeed) {
  const r = keyedUniform(seed.keyLow, seed.keyHigh, b.day);
  return r < R.visitorChance ? (b.units[Math.floor((r / R.visitorChance) * b.units.length)]?.id ?? 0) : 0;
}
/** 在每日重置之后调用。昨日剩余次数来自重置前的快照，只有今天完成的轮次写回今日次数。 */
export function settleDisciples(
  state: PlayerState,
  now: number,
  seed: BattleSeed,
  prior: Record<string, number> = {},
) {
  if (!state.disciples || now <= state.disciples.lastMs) return state;
  const p = clonePlayerState(state),
    b = p.disciples!,
    day = p.stamina.lastResetDayKey;
  for (const u of b.units) {
    cultivate(u, now - b.lastMs, cap(p));
    if (day > b.day) u.gifts = 0;
    if (!u.station) continue;
    const limit = PROGRESSION.mapSweepDailyLimit;
    const mapIndex = SECRET_REALMS.findIndex((r) => r.id === u.station);
    let start = b.lastMs;
    // 暂存一整日的产出。至多跨过一个已耗尽的旧日和一个完整日。
    for (let d = b.day; d <= day && u.pending < limit; d++) {
      const end = Math.min(
        now,
        ((d + 1) * SECT_CONFIG.dailySeconds - SECT_CONFIG.dayUtcOffsetSeconds) * 1000,
      );
      const left =
        d === day
          ? getRemainingRealmSweeps(p, u.station)
          : limit - (d === b.day ? (prior[u.station] ?? 0) : 0);
      const elapsed = end - start + u.carry;
      const runs = Math.min(left, limit - u.pending, Math.floor(elapsed / R.roundMs));
      if (runs) {
        // 同日、同一地图、第几轮决定掉落，离线合算与逐轮同步一致。域与来客分开。
        const dailySeed = {
          keyLow: keyedHash32(seed.keyLow, seed.keyHigh, d),
          keyHigh: keyedHash32(seed.keyHigh, seed.keyLow, d),
        };
        for (let i = 0; i < runs; i++) {
          const dailyRun = limit - left + i + 1;
          merge(u.depot, stationedDrops(p, SECRET_REALMS[mapIndex], dailySeed, mapIndex * limit + dailyRun, dailyRun));
        }
      }
      u.pending += runs;
      u.carry = runs === left || u.pending === limit ? 0 : elapsed % R.roundMs;
      if (d === day && runs) spendRealmRuns(p, u.station, runs);
      start = end;
    }
  }
  if (day > b.day) {
    b.day = day;
    b.teams = [];
    b.visitor = chooseVisitor(b, seed);
    b.notice = '';
  }
  b.lastMs = now;
  return p;
}
function drawApt(t: Disciple['tier'], roll: () => number) {
  const { min, max } = R.tiers[t],
    v = roll(),
    band = R.aptCutoffs.findIndex((x) => v < x);
  return min + Math.floor(((band + roll()) * (max - min + 1)) / R.aptCutoffs.length);
}
function drawRoot(roll: () => number) {
  const v = roll();
  return R.rootCutoffs.findIndex((x) => v < x);
}
function recruit(b: DiscipleBook, tier: Disciple['tier'], roll: () => number) {
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(roll() * xs.length)];
  const gender = roll() < 0.5 ? 'male' : 'female';
  const avatars = getPlayerAvatars(gender);
  const unused = avatars.filter((a) => !b.units.some((u) => u.avatar === a));
  const u: Disciple = {
    id: b.nextId++,
    tier,
    gender,
    avatar: pick(unused.length ? unused : avatars),
    name: pick(R.surnames) + pick(R.names),
    title: '',
    fate: Math.floor(roll() * R.fates.length),
    apt: drawApt(tier, roll),
    root: drawRoot(roll),
    level: 0,
    progress: 0,
    aptMiss: 0,
    rootMiss: 0,
    station: '',
    carry: 0,
    pending: 0,
    depot: { spiritStones: 0, items: [] },
    gifts: 0,
  };
  b.units.push(u);
  return u;
}
function ritual(p: PlayerState, u: Disciple) {
  if (p.numericVersion !== 3 || !p.cultivationV3) return false;
  const rate = getBaseV3RateMicro(
    p,
    getCultivationLayer(p.realm, p.cultivationRulesVersion).basePerRoundPoints,
  );
  const before = BigInt(p.realm.cultivationMicro),
    room = cultivationCostMicro(getCultivationPeriodCapPoints(p)) - before;
  const amount = (rate * BigInt(stageOf(u.level).ritual)) / BigInt(TIME.cultivationRoundSeconds);
  const gain = amount < room ? amount : room;
  if (gain <= 0n) return false;
  p.realm.cultivationMicro = String(before + gain);
  const ledger = p.cultivationV3.ledger;
  ledger.encounterMicro = String(BigInt(ledger.encounterMicro ?? 0) + gain);
  advanceCultivationLayersV3(p);
  return true;
}
export function discipleCandidates(p: PlayerState, track: Track, scope: DiscipleTeam['scope']) {
  const b = p.disciples;
  if (!b || !canEnterDiscipleTournament(p) || b.teams.some((t) => t.track === track && t.scope === scope))
    return [];
  const home = b.teams.find(
    (t) => t.track === track && t.scope === 'sect' && t.sect === p.sect.currentSectId,
  );
  return b.units.filter((u) =>
    scope === 'sect'
      ? u.level >= R.stages.find((s) => s.id === track)!.start &&
        !b.teams.some((t) => t.results.some((r) => r.id === u.id))
      : home?.results.some((r) => r.id === u.id && r.rank <= DISCIPLE_QUALIFICATION),
  );
}
function compete(p: PlayerState, c: Extract<DiscipleCommand, { type: 'compete' }>, seed: BattleSeed) {
  const { scope, track, ids } = c,
    b = p.disciples!,
    sect = p.sect.currentSectId;
  const candidates = discipleCandidates(p, track, scope);
  if (!sect || new Set(ids).size !== ids.length || !ids.every((id) => candidates.some((u) => u.id === id)))
    return;
  const team = ids.map((id) => candidates.find((u) => u.id === id)!);
  const home = b.teams.find((t) => t.track === track && t.scope === 'sect');
  const powers = team.map((u) =>
    scope === 'sect' ? discipleStats(u, track).power : home!.results.find((r) => r.id === u.id)!.power,
  );
  const bracket = discipleBracket(scope, track, sect, [seed.keyLow, seed.keyHigh], powers, home?.home ?? []);
  const rows = tournamentPrizeRows(scope, track, track);
  const results = team.map((u, i) => {
    const rank = bracket.ranks[i],
      { stones, items } = rows.find((r) => rank <= r.to)!.prize;
    return {
      id: u.id,
      name: u.title || u.name,
      power: powers[i],
      rank,
      stones,
      items: [...items],
      renown: tournamentRenown(scope, rank),
    };
  });
  b.teams.push({ scope, track, sect, home: scope === 'sect' ? bracket.home : [], results });
  return results;
}
function merge(reward: MapReward, drop: MapReward) {
  reward.spiritStones += drop.spiritStones;
  for (const item of drop.items) {
    const existing = reward.items.find((i) => i.itemId === item.itemId);
    if (existing) existing.quantity += item.quantity;
    else reward.items.push({ ...item });
  }
}
export function executeDisciples(
  state: PlayerState,
  command: DiscipleCommand,
  serial: number,
  day: number,
  seed: BattleSeed,
  now?: number,
) {
  const fail = (reason: string) => rejectAction(state, reason);
  const checked = discipleCommand.safeParse(command);
  if (!seed || !isValidRngKeyPart(seed.keyLow) || !isValidRngKeyPart(seed.keyHigh))
    return fail('invalid_seed');
  if (
    !checked.success ||
    !now ||
    !Number.isSafeInteger(now) ||
    now < 0 ||
    day !== state.stamina.lastResetDayKey ||
    day !== getMapDayKey(Math.floor(now / 1000)) ||
    (state.disciples?.serial ?? 0) !== serial ||
    !cap(state)
  )
    return fail('disciple_stale');
  const c = checked.data;
  let lane = 0;
  const roll = () => keyedUniform(seed.keyLow, seed.keyHigh, lane++);
  let p = clonePlayerState(state);
  const b: DiscipleBook = p.disciples ?? {
    serial: 0,
    day,
    lastMs: now,
    nextId: 1,
    pity: {},
    units: [],
    visitor: 0,
    teams: [],
    notice: '',
  };
  if (b.day !== day || b.lastMs !== now) return fail('disciple_stale');
  const reward: MapReward = { spiritStones: 0, items: [] },
    notes: string[] = [];
  if (c.type === 'recruit') {
    const paid = consumeProgressionItem(p, 'disciple_recruit_' + c.tier, c.count);
    if (!paid.ok) return fail('disciple_ticket');
    p = paid.nextState;
    for (let i = 0; i < c.count; i++) {
      if (b.units.filter((u) => u.tier === c.tier).length < R.seats) {
        const pity = (b.pity[c.tier] ?? 0) + 1;
        if (pity >= R.pity || roll() < R.recruitChance) {
          const u = recruit(b, c.tier, roll);
          b.pity[c.tier] = 0;
          notes.push(u.name + '入门');
          continue;
        }
        b.pity[c.tier] = pity;
      }
      const v = roll(),
        { itemId, amount } = R.loot.find((l) => v < l.until)!;
      merge(reward, {
        spiritStones: itemId ? 0 : amount,
        items: itemId ? [{ itemId, quantity: amount }] : [],
      });
    }
    if (!state.disciples?.units.length && b.units.length && b.nextId === b.units.length + 1)
      b.visitor = b.units[0].id;
  } else if (c.type === 'compete') {
    const results = compete(p, c, seed);
    if (!results) return fail('disciple_team');
    for (const r of results) {
      merge(reward, { spiritStones: r.stones, items: r.items });
      if (!grantRenown(p, r.renown)) return fail('resource_overflow');
    }
    notes.push('大比落幕，声望 +' + results.reduce((n, r) => n + r.renown, 0));
  } else {
    const u = b.units.find((u) => u.id === c.id);
    if (!u) return fail('disciple_stale');
    switch (c.type) {
      case 'rename': {
        const name = validateDisplayName(c.name),
          title = c.title.trim() ? validateDisplayName(c.title) : undefined;
        if (!name.ok || (title && !title.ok)) return fail('disciple_name');
        u.name = name.value;
        u.title = title?.value ?? '';
        notes.push('已改录门籍');
        break;
      }
      case 'gift': {
        const gift = DISCIPLE_GIFTS.find((g) => g.itemId === c.itemId);
        if (!gift || u.gifts >= R.dailyGifts || u.progress >= cost(u.level)) return fail('disciple_gift');
        const paid = consumeProgressionItem(p, gift.itemId, gift.quantity);
        if (!paid.ok) return fail('insufficient_materials');
        p = paid.nextState;
        u.gifts++;
        cultivate(u, gift.minutes * 60000, cap(p));
        notes.push('抵修行 ' + gift.minutes + ' 分钟');
        break;
      }
      case 'wash': {
        const isRoot = c.field === 'root',
          rules = R.tiers[u.tier],
          fee = unitsToMicros(rules.cost);
        const miss = isRoot ? 'rootMiss' : 'aptMiss',
          old = u[c.field];
        if (old >= (isRoot ? R.roots.length - 1 : rules.max)) return fail('disciple_max');
        if (p.resources.spiritStone < fee) return fail('insufficient_spirit_stone');
        const paid = consumeProgressionItem(p, isRoot ? 'disciple_jade' : 'disciple_marrow', 1);
        if (!paid.ok) return fail('insufficient_materials');
        p = paid.nextState;
        p.resources.spiritStone -= fee;
        const draw = isRoot ? drawRoot(roll) : drawApt(u.tier, roll);
        u[c.field] = Math.max(draw, old + (u[miss] + 1 >= R.washPity ? 1 : 0));
        u[miss] = u[c.field] > old ? 0 : u[miss] + 1;
        notes.push(
          u[miss] ? '洗练未进，保留原值' : isRoot ? '灵根化为' + R.roots[u.root] : '资质提升至 ' + u.apt,
        );
        break;
      }
      case 'station':
        if (u.pending || c.realmId === u.station || (c.realmId && !canStationDisciple(p, u, c.realmId)))
          return fail('disciple_station');
        u.station = c.realmId;
        u.carry = 0;
        notes.push(u.station ? '已赴' + getSecretRealmConfig(u.station)!.name : '已召回洞府');
        break;
      case 'claim': {
        if (!u.station || !u.pending) return fail('disciple_pending');
        const rounds = u.pending;
        merge(reward, u.depot);
        u.depot = { spiritStones: 0, items: [] };
        notes.push('收取 ' + rounds + ' 轮');
        u.pending = 0;
        break;
      }
      case 'end':
        if (u.station || u.pending) return fail('disciple_station');
        if (c.furnace && !ritual(p, u)) return fail('disciple_ritual');
        b.units = b.units.filter((d) => d.id !== u.id);
        if (b.visitor === u.id) b.visitor = 0;
        notes.push(c.furnace ? '一缕真元归入丹田。' : u.name + '已辞别山门。');
        break;
      case 'visit':
        if (b.visitor !== u.id) return fail('disciple_stale');
        b.visitor = 0;
        reward.spiritStones = R.visitStones;
        reward.items.push({ itemId: roll() < 0.5 ? 'disciple_marrow' : 'disciple_jade', quantity: 1 });
        notes.push(u.name + '献礼');
        break;
    }
  }
  if (reward.spiritStones) notes.push('灵石 +' + reward.spiritStones);
  notes.push(...reward.items.map((i) => getItemConfig(i.itemId)!.name + ' ×' + i.quantity));
  b.notice = notes.join(' · ');
  b.serial++;
  p.disciples = b;
  if (reward.items.length || reward.spiritStones) {
    const grant = grantMapReward(p, reward);
    if (!grant.ok) return fail(grant.reason);
    p = grant.nextState;
  }
  return succeedAction(p, { notice: b.notice, reward });
}
