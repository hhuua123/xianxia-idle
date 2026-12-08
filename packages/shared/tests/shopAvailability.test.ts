import { describe, expect, it } from 'vitest';
import {
  COMMERCE_CONFIG, CYCLE_CONFIG, MAP_CONFIG, SECTS,
  addItem, applyDailyStaminaReset, buyWandererTrade, createInitialPlayerState,
  getCommerceOffer, getItemConfig, getSectShopOffer, isItemForSale,
  prepareCloudPlayerSave, replayAction, unitsToMicros, validPlayerSaveState, validEventState,
  type ClientAction,
} from '../index';
import file from '../config/shopAvailability.json';

const seed = { keyLow: 1, keyHigh: 2 };

describe('暂时下架的丹药与占位商品', () => {
  it('各货架和宗门藏经阁不再展示下架商品，有用途的装备与破境丹保留', () => {
    const shelves = [
      ...COMMERCE_CONFIG.locations.map((s) => s.goods),
      ...COMMERCE_CONFIG.floors.map((s) => s.goods),
      ...SECTS.flatMap((s) => [s.shop, s.library]),
      MAP_CONFIG.cityShop, CYCLE_CONFIG.fairItems,
    ];
    for (const shelf of shelves)
      expect(shelf.every((g) => isItemForSale(g.itemId))).toBe(true);
    expect(COMMERCE_CONFIG.locations.find((s) => s.id === 'curio')!.goods).toEqual([]);
    expect(MAP_CONFIG.cityShop.some((g) => g.itemId === 'pojing_pill_1')).toBe(true);
    expect(SECTS.every((s) => s.shop.some((g) => g.itemId === 'commerce_qi_helm'))).toBe(true);
    for (const id of file.suspendedItemIds) {
      expect(isItemForSale(id)).toBe(false);
      expect(isItemForSale(`${id}:patterned`)).toBe(false);
    }
  });

  it('旧请求无法从商盟、宗门、主城和易宝会购买，拒绝时不扣费、不发物品', () => {
    const p = applyDailyStaminaReset(createInitialPlayerState(), 100);
    p.resources.spiritStone = unitsToMicros(100_000);
    p.mapProgress.currentRoomId = 'market';
    p.age = 33;
    p.commerce = { unlockedFloor: 3, bribedGate: true, defeatedGolems: ['iron', 'copper'] };
    const actions: ClientAction[] = [
      { kind: 'commerce', command: { type: 'buy', locationId: 'curio', itemId: 'commerce_realm_fragment' } },
      { kind: 'commerce', command: { type: 'buy', locationId: 'curio', itemId: 'commerce_sumeru_charm' } },
      { kind: 'commerce', command: { type: 'buy', locationId: 'foundation', itemId: 'longevity_foundation' } },
      { kind: 'commerce', command: { type: 'buy', locationId: 'foundation', itemId: 'healing_pill' } },
      { kind: 'commerce', command: { type: 'buy', locationId: 'jindan', itemId: 'insight_pill' } },
      { kind: 'sect', command: { type: 'buy', sectId: 'qingyun', itemId: 'healing_pill' } },
      { kind: 'sect', command: { type: 'buy', sectId: 'qingyun', itemId: 'longevity_qi' } },
      { kind: 'sect', command: { type: 'buy', sectId: 'qingyun', itemId: 'sect_formula' } },
      { kind: 'map', command: { type: 'cityBuy', itemId: 'healing_pill' } },
      { kind: 'world', command: { type: 'fair', itemId: 'longevity_yuanying' } },
    ];
    for (const action of actions) {
      const result = replayAction(p, action, seed);
      expect(result.ok).toBe(false);
      expect(result.nextState).toBe(p);
    }
    expect(getCommerceOffer(p, 'foundation', 'healing_pill')).toBeUndefined();
    expect(getSectShopOffer(p, 'qingyun', 'healing_pill')).toBeUndefined();
  });

  it('保留旧易宝会已购记录的合法性，同时仍拒绝重新购买下架商品', () => {
    const p = applyDailyStaminaReset(createInitialPlayerState(), 100);
    p.age = 33;
    p.fairPurchases = { cycleId: 2, counts: { longevity_yuanying: 1 } };
    expect(validEventState(p)).toBe(true);
    expect(validPlayerSaveState(p)).toBe(true);
    const loaded = prepareCloudPlayerSave(p).state;
    expect(loaded.fairPurchases).toEqual(p.fairPurchases);
    expect(validPlayerSaveState(loaded)).toBe(true);
    const result = replayAction(p, {kind: 'world', command: {type: 'fair', itemId: 'longevity_yuanying'}}, seed);
    expect(result.ok).toBe(false);
    expect(result.nextState).toBe(p);
    expect(validEventState({...p, fairPurchases: {cycleId: 2, counts: {longevity_yuanying: 2}}})).toBe(false);
  });

  it('散修不再出售疗伤丹，拒绝请求保留灵石与当日交易次数', () => {
    const day = MAP_CONFIG.wanderers.findIndex((w) => w.trade.itemId === 'healing_pill');
    expect(day).toBeGreaterThanOrEqual(0);
    const p = applyDailyStaminaReset(createInitialPlayerState(), day);
    p.resources.spiritStone = unitsToMicros(1000);
    p.mapProgress.currentRoomId = MAP_CONFIG.wanderers[day].roomId;
    expect(buyWandererTrade(p)).toMatchObject({ ok: false, reason: 'unknown_goods' });
    expect(buyWandererTrade(p).nextState).toBe(p);
  });

  it('保留旧物品定义和库存，云端读档不会删除已持有丹药或奇物', () => {
    let p = createInitialPlayerState();
    for (const id of file.suspendedItemIds) {
      expect(getItemConfig(id)).toBeDefined();
      const added = addItem(p, id, 2);
      expect(added.ok).toBe(true);
      p = added.nextState;
    }
    const { state } = prepareCloudPlayerSave(p);
    expect(validPlayerSaveState(state)).toBe(true);
    expect(state.inventory).toEqual(p.inventory);
  });
});
