import { expect, it, vi } from 'vitest';
import {
  addItem, clientActionSchema, createInitialPlayerState, equipGear, getEquipmentSalePlan,
  isEquipmentSaleReceipt, ITEM_CONFIG, replayAction, sellEquipmentInstances, unitsToMicros,
  batchSellByQuality, type PlayerState,
} from '../index';
import * as items from '../engine/itemConfig';

function stock() {
  let state = createInitialPlayerState();
  for (const id of ['gift_sword', 'gift_sword', 'gift_armor', 'gift_boots', 'ore_fragment', 'gift_beast', 'gift_pearl']) {
    const result = addItem(state, id);
    expect(result.ok).toBe(true);
    state = result.nextState;
  }
  state.inventory[2].locked = true;
  state.inventory[3].enhanceLevel = 1;
  return equipGear(state, 7).nextState;
}

it('按实例出售同名装备之一，精确入账且保留其他分类、保护项和实例序号', () => {
  const state = stock();
  const before = structuredClone(state);
  const result = replayAction(state, { kind: 'sellEquipmentInstances', instanceIds: [2] }, {keyLow: 0, keyHigh: 0});
  expect(result.ok).toBe(true);
  expect(result.detail).toEqual({kind:'equipment-sale', instanceIds:[2], soldCount:1, spiritStoneMicro:unitsToMicros(5)});
  expect(isEquipmentSaleReceipt(result.detail)).toBe(true);
  expect(result.nextState.inventory).toEqual(state.inventory.filter((i) => i.instanceId !== 2));
  expect(result.nextState.resources.spiritStone - state.resources.spiritStone).toBe(unitsToMicros(5));
  expect(result.nextState.inventoryNextId).toBe(state.inventoryNextId);
  expect(state).toEqual(before);
  expect(sellEquipmentInstances(result.nextState, [2]).nextState).toBe(result.nextState);
  expect(batchSellByQuality(state, 'legendary').nextState.inventory.some((i) => i.itemId === 'gift_beast')).toBe(false);
});

it('拒绝空、越界、重复、缺失、已锁、已强化、材料、契约与已穿戴，混入任一项均零成交', () => {
  const state = stock();
  const before = structuredClone(state);
  for (const ids of [[], [1, 1], [1, 0], [1, -1], [1, 1.5], [1, NaN], [1, Number.MAX_SAFE_INTEGER + 1], [1, 9999], [1, 3], [1, 4], [1, 5], [1, 6], [1, 7], Array.from({length: ITEM_CONFIG.limits.maxEntries+1}, (_, i) => i+1)]) {
    expect(sellEquipmentInstances(state, ids)).toMatchObject({ ok: false, nextState: state });
    expect(sellEquipmentInstances(state, ids).nextState).toBe(state);
  }
  expect(state).toEqual(before);
  const malformed = structuredClone(state);
  malformed.inventory.push({...malformed.equipmentSlots.weapon!});
  expect(sellEquipmentInstances(malformed, [1]).nextState).toBe(malformed);
  state.resources.spiritStone = Math.floor(Number.MAX_SAFE_INTEGER / unitsToMicros(1)) * unitsToMicros(1);
  expect(sellEquipmentInstances(state, [1])).toMatchObject({ok:false, reason:'resource_overflow'});
  expect(sellEquipmentInstances(state, [1]).nextState).toBe(state);
});

it('合法装备配置售价为零时整笔拒绝', () => {
  const state = stock();
  const original = items.getItemConfig;
  const mock = vi.spyOn(items, 'getItemConfig').mockImplementation((id) => {
    const item = original(id);
    return id === 'gift_sword' && item ? {...item, sellPrice:0} : item;
  });
  try {
    expect(getEquipmentSalePlan(state, [1, 2])).toEqual({ok:false, reason:'equipment_sale_no_price'});
    expect(sellEquipmentInstances(state, [1, 2]).nextState).toBe(state);
  } finally {
    mock.mockRestore();
  }
});

it('同步只接受合法 ID 数组，拒绝金额、伪造细节与重复 ID', () => {
  for (const payload of [
    {instanceIds:[],}, {instanceIds:[1,1]}, {instanceIds:[1,0]}, {instanceIds:['1']},
    {instanceIds:[1], spiritStoneMicro:1}, {instanceIds:[1], detail:{soldCount:1}},
  ]) expect(clientActionSchema.safeParse({kind:'sellEquipmentInstances', ...payload}).success).toBe(false);
  expect(clientActionSchema.safeParse({kind:'sellEquipmentInstances', instanceIds:[2,1]}).success).toBe(true);
  const state: PlayerState = stock();
  expect(getEquipmentSalePlan(state, [2,1])).toMatchObject({ok:true,detail:{instanceIds:[1,2]}});
});
