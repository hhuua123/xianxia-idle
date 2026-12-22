import { describe, expect, it } from 'vitest';
import {
  addItem,
  bribeGatekeeper,
  buyCommerceItem,
  challengeCommerceGolem,
  clonePlayerState,
  COMMERCE_CONFIG,
  createInitialPlayerState,
  equipGear,
  EQUIPMENT_SLOT_IDS,
  getGearConfig,
  GONGFA, grantGongfa, joinSect, meetsGongfaRealm,
  getItemConfig,
  getRealmConfig,
  getSkillCapacity,
  migrateCommerceState,
  unitsToMicros,
  validCommerceState,
  validateCommerceFile,
  type PlayerState,
  type RealmId,
} from '../index';
import file from '../config/commerce.json';
import { deepFreeze } from './deepFreeze';

const seed = { keyLow: 12, keyHigh: 99 };
function funded(stones = 100_000) {
  const state = createInitialPlayerState();
  state.resources.spiritStone = unitsToMicros(stones);
  return state;
}
function prepare(p: PlayerState, realmId: RealmId, periodIndex: number) {
  let state = clonePlayerState(p);
  state.realm = { realmId, periodIndex, layer: 10, cultivationMicro: 0 };
  state.lifespan.base = getRealmConfig(realmId).baseLifespan;
  if (!state.sect.currentSectId) state = joinSect(state, 'qingyun').nextState;
  const eligible = GONGFA.filter((skill) => skill.sectId === 'qingyun' &&
    meetsGongfaRealm(realmId, skill.forms[0].realmGate));
  for (const skill of eligible) {
    grantGongfa(state, skill.id);
    const form = skill.forms.at(-1)!;
    const current = meetsGongfaRealm(realmId, form.realmGate) ? form : skill.forms[0];
    state.skills.learned[skill.id] = { level: current.maxLevel, manualTier: current.tier };
    state.sect.manuals[skill.id].level = current.maxLevel;
  }
  const pick = (category: 'origin' | 'attack' | 'defense', n: number) =>
    eligible.filter((skill) => skill.category === category).sort((a, b) =>
      ['white', 'green', 'blue', 'purple'].indexOf(b.manualTier) -
      ['white', 'green', 'blue', 'purple'].indexOf(a.manualTier)).slice(0, n).map((skill) => skill.id);
  state.skills.originSkillId = pick('origin', 1)[0] ?? 'gf_common_origin';
  state.skills.activeSkillIds = pick('attack', getSkillCapacity(state).attack);
  state.skills.passiveSkillIds = pick('defense', getSkillCapacity(state).defense);
  return EQUIPMENT_SLOT_IDS.reduce((player, slot) => {
    const added = addItem(player, `commerce_${realmId}_${slot}`);
    if (!added.ok) throw new Error(added.reason);
    const equipped = equipGear(added.nextState, added.detail.instanceIds[0]).nextState;
    equipped.equipmentSlots[slot]!.enhanceLevel = 10;
    return equipped;
  }, state);
}

describe('万宝商盟', () => {
  it('外苑购入一次发放一件，未入阁及楼层不符时整笔拒绝', () => {
    const state = funded();
    deepFreeze(state);
    const good = COMMERCE_CONFIG.locations[0].goods[0];
    const bought = buyCommerceItem(state, 'gate', good.itemId);
    expect(bought.ok).toBe(true);
    expect(bought.nextState.resources.spiritStone).toBe(
      state.resources.spiritStone - unitsToMicros(good.price),
    );
    expect(bought.nextState.inventory).toMatchObject([
      { itemId: good.itemId, quantity: 1 },
    ]);
    const first = COMMERCE_CONFIG.floors[1].goods[0];
    expect(buyCommerceItem(state, 'jindan', first.itemId)).toMatchObject({
      ok: false,
      reason: 'commerce_floor_locked',
    });
    expect(buyCommerceItem(state, 'gate', first.itemId).nextState).toBe(state);
    const poor = funded(good.price - 1);
    expect(buyCommerceItem(poor, 'gate', good.itemId).nextState).toBe(poor);
    const full = addItem(state, good.itemId, 48).nextState;
    expect(buyCommerceItem(full, 'gate', good.itemId).nextState).toBe(full);
  });

  it('门仪按配置整数扣费，足额整笔成交，少 1 灵石拒绝且门仪只收一次', () => {
    const price = COMMERCE_CONFIG.bribeSpiritStones;
    const enough = funded(price);
    const poor = funded(price - 1);
    expect(bribeGatekeeper(poor).nextState).toBe(poor);
    const accepted = bribeGatekeeper(enough);
    expect(accepted.ok).toBe(true);
    expect(accepted.nextState.resources.spiritStone).toBe(0);
    expect(accepted.nextState.commerce).toMatchObject({
      unlockedFloor: 1,
      bribedGate: true,
      defeatedGolems: [],
    });
    expect(validCommerceState(accepted.nextState.commerce)).toBe(true);
    expect(bribeGatekeeper(accepted.nextState).nextState).toBe(accepted.nextState);
    expect(challengeCommerceGolem(accepted.nextState, 'wood', seed).nextState).toBe(
      accepted.nextState,
    );
    const ready = prepare(bribeGatekeeper(funded()).nextState, 'foundation', 2);
    const second = challengeCommerceGolem(ready, 'iron', seed);
    expect(second.nextState.commerce).toMatchObject({
      unlockedFloor: 2,
      bribedGate: true,
      defeatedGolems: ['iron'],
    });
    expect(validCommerceState(second.nextState.commerce)).toBe(true);
    expect(
      buyCommerceItem(ready, 'foundation', 'commerce_foundation_weapon').ok,
    ).toBe(true);
    expect(
      buyCommerceItem(ready, 'jindan', COMMERCE_CONFIG.floors[1].goods[0].itemId).reason,
    ).toBe('commerce_floor_locked');
  });

  it('元婴阁以元婴前期为标杆，金丹前期全套强化与满级功法不能轻易破关', () => {
    const ready = prepare(funded(), 'jindan', 0);
    ready.commerce = { unlockedFloor: 2, bribedGate: false, defeatedGolems: ['wood', 'iron'] };
    const advanced = clonePlayerState(ready);
    advanced.realm = { ...advanced.realm, realmId: 'yuanying', layer: 1 };
    advanced.lifespan.base = getRealmConfig('yuanying').baseLifespan;
    // 突破后仍穿原金丹装，避免用尚未开放的三层装备验证准入。
    const wins = (p: PlayerState) => Array.from({length: 32}, (_, i) => {
      const r = challengeCommerceGolem(p, 'copper', {keyLow: i + 1, keyHigh: 99});
      expect(r.ok).toBe(true);
      return r.detail!.won;
    }).filter(Boolean).length;
    expect(wins(ready)).toBe(0);
    expect(wins(advanced)).toBeGreaterThanOrEqual(28);
  });

  it('真实战斗按木铁铜银顺序开放，战败无进度，跳层与重复挑战不执行', () => {
    let player = funded();
    const loss = challengeCommerceGolem(player, 'wood', seed);
    expect(loss.detail?.won).toBe(false);
    expect(loss.nextState).toStrictEqual(player);
    for (const [index, floor] of COMMERCE_CONFIG.floors.entries()) {
      const { guard } = floor;
      player = prepare(player, guard.realmId, guard.periodIndex);
      deepFreeze(player);
      for (const other of COMMERCE_CONFIG.floors.filter(
        (entry) => entry.level !== floor.level,
      ))
        expect(challengeCommerceGolem(player, other.guard.id, seed).nextState).toBe(player);
      const won = challengeCommerceGolem(player, guard.id, seed);
      expect(won.detail?.report.winner).toBe('player');
      expect(won.detail?.report.roster?.filter((u) => u.side === 'enemy').map((u) => u.portrait))
        .toEqual([guard.avatar, guard.avatar]);
      expect(won.nextState.commerce.unlockedFloor).toBe(index + 1);
      expect(won.nextState.commerce.defeatedGolems).toEqual(
        COMMERCE_CONFIG.floors.slice(0, index + 1).map((entry) => entry.guard.id),
      );
      expect(validCommerceState(won.nextState.commerce)).toBe(true);
      player = won.nextState;
    }
    expect(challengeCommerceGolem(player, 'silver', seed).nextState).toBe(player);
    expect(COMMERCE_CONFIG.floors[3].goods).toHaveLength(0);
  });

  it('在售货架配齐六部位，筑基装备转宗门贡献，旧档补空白进度，伪造楼层组合不通过校验', () => {
    const state = funded();
    Reflect.deleteProperty(state, 'commerce');
    expect(migrateCommerceState(state).commerce).toMatchObject({
      unlockedFloor: 0,
      bribedGate: false,
      defeatedGolems: [],
    });
    expect(
      validCommerceState({
        unlockedFloor: 3,
        bribedGate: true,
        defeatedGolems: ['copper'],
      }),
    ).toBe(false);
    expect(
      validCommerceState({ unlockedFloor: 0, bribedGate: true, defeatedGolems: [] }),
    ).toBe(false);
    const shelves = [COMMERCE_CONFIG.locations[0], ...COMMERCE_CONFIG.floors.slice(1, 3)];
    for (const shelf of shelves) {
      const gear = shelf.goods.flatMap((good) => getGearConfig(good.itemId) ?? []);
      expect(gear.map((entry) => entry.slot)).toEqual(EQUIPMENT_SLOT_IDS);
      for (const entry of gear)
        expect(getItemConfig(entry.itemId)?.icon).toContain('/' + entry.itemId + '.');
    }
    const untrusted = structuredClone(file);
    untrusted.locations[0].goods[0].price = 0.5;
    expect(() => validateCommerceFile(untrusted)).toThrow(/整数/);
  });
});
