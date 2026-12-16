import { inventoryCategories, inventoryPlacement, inventoryPurposes } from '../lib/inventoryCategories';
import type { InventoryFilters } from '../lib/inventoryPresentation';
import { expect, it } from 'vitest';
import { ITEMS, addItem, createInitialPlayerState, equipGear, getItemConfig, unitsToMicros } from '@xianxia/shared';
import { getInventoryArtwork } from '../lib/inventoryAssets';
import { emptyFilters, filterInventory, previewEquipmentSale, previewInventoryEquip, sortInventory } from '../lib/inventoryPresentation';

it('筛选同维 OR、跨维 AND，排序以独立实例为稳定同名次序', () => {
  let state = createInitialPlayerState();
  for (const id of ['gift_sword', 'gift_sword', 'baiyushan_blade', 'gift_armor', 'old_charm'])
    state = addItem(state, id).nextState;
  state.inventory[1].locked = true;
  const ids = sortInventory(filterInventory(state.inventory, 'equipment', '', {
    ...emptyFilters, slot:'weapon', qualities:['common', 'uncommon', 'rare'], locks:['unlocked'],
  }), 'name').map((i) => i.instanceId);
  expect([...ids].sort()).toEqual([1, 3]);
  expect(sortInventory(state.inventory.slice(0,2).reverse(), 'name').map((i) => i.instanceId)).toEqual([1,2]);
  expect(filterInventory(state.inventory, 'misc', ' 护符 ', emptyFilters)).toHaveLength(1);
});

it('复核只绑定所选字段，无关修为、余额和掉落不改变清单；锁定、穿戴、移除使整单失效', () => {
  let state = addItem(createInitialPlayerState(), 'gift_sword', 2).nextState;
  const before = previewEquipmentSale(state, [2,1]);
  expect(before.ok).toBe(true);
  state = addItem(state, 'gift_armor').nextState;
  state.resources.spiritStone += unitsToMicros(10);
  state.realm.cultivationMicro = 1;
  expect(previewEquipmentSale(state, [1,2])).toEqual(before);
  state.inventory[1].locked = true;
  expect(previewEquipmentSale(state, [1,2])).toEqual({ok:false, reason:'item_locked'});
  state.inventory[1].locked = false;
  expect(previewEquipmentSale(equipGear(state,2).nextState, [1,2])).toEqual({ok:false, reason:'item_missing'});
  state.inventory.splice(1, 1);
  expect(previewEquipmentSale(state, [1,2])).toEqual({ok:false, reason:'item_missing'});
});

it('洗练系数变化使出售清单失效，属性排列顺序不影响复核', () => {
  const state = addItem(createInitialPlayerState(), 'commerce_foundation_weapon').nextState;
  state.inventory[0].forgedRolls = {attack: 9000, crit: 10000};
  const before = previewEquipmentSale(state, [1]);
  expect(before.ok).toBe(true);
  state.inventory[0].forgedRolls.attack = 9100;
  const refined = previewEquipmentSale(state, [1]);
  expect(refined.ok).toBe(true);
  expect(refined).not.toEqual(before);
  state.inventory[0].forgedRolls = {crit: 10000, attack: 9100};
  expect(previewEquipmentSale(state, [1])).toEqual(refined);
});

it('真实试穿保留锁定、无损继承和旧装退回；双强化阻断', () => {
  let state = addItem(createInitialPlayerState(), 'gift_sword').nextState;
  state = addItem(state, 'baiyushan_blade').nextState;
  state = equipGear(state, 1).nextState;
  state.equipmentSlots.weapon!.enhanceLevel = 3;
  state.inventory[0].locked = true;
  const compare = previewInventoryEquip(state, state.inventory[0])!;
  expect(compare.equip.ok).toBe(true);
  expect(compare.equip.nextState.equipmentSlots.weapon).toMatchObject({instanceId: 2, locked: true, enhanceLevel:3});
  expect(compare.equip.nextState.inventory).toEqual([expect.objectContaining({instanceId:1, enhanceLevel:0})]);
  expect(compare.after?.attack).toBeGreaterThan(compare.before.attack);
  expect(state.equipmentSlots.weapon!.instanceId).toBe(1);
  state.inventory[0].enhanceLevel = 1;
  expect(previewInventoryEquip(state, state.inventory[0])?.equip).toMatchObject({ok:false, reason:'enhancement_inherit_conflict'});
});

it('纳戒、内视与邮件使用同一个物品图标', () => {
  for (const id of ['plain_helm','gift_armor','refined_iron','healing_pill','dajin_token','gift_sword','baiyushan_blade','pet_coupon','lingcao_1','manual_breath','map_token','tower_token'])
    expect(getInventoryArtwork(getItemConfig(id)!)).toBe(getItemConfig(id)!.icon);
});


it('keeps grade 0 and general separate, sorts numerically, and combines quality independently', () => {
  let player = createInitialPlayerState();
  for (const id of ['plain_helm','gift_armor','jieyuan_blade','gift_sword','refined_herb'])
    player = addItem(player,id,1).nextState;
  const byGrade = (grades: InventoryFilters['grades'], category: 'equipment' | 'material') =>
    filterInventory(player.inventory,category,'',{...emptyFilters,grades}).map((entry)=>entry.itemId);
  expect(byGrade([0],'equipment')).toEqual(['plain_helm']);
  expect(byGrade([null],'equipment')).toEqual([]);
  expect(byGrade([null],'material')).toEqual(['refined_herb']);
  expect(sortInventory(player.inventory,'grade').map((entry)=>entry.itemId))
    .toEqual(['jieyuan_blade','gift_armor','gift_sword','plain_helm','refined_herb']);
  expect(filterInventory(player.inventory,'equipment','',{...emptyFilters,grades:[1],qualities:['rare']})).toEqual([]);
});

it('每件物品只进入一个纳戒分类，细分用途完整覆盖各自的物品', () => {
  const entries = ITEMS.map(({ id }, index) => ({
    itemId: id, instanceId: index + 1, enhanceLevel: 0, locked: false, quantity: 1,
  }));
  const all = inventoryCategories.flatMap(({ id }) => {
    const rows = filterInventory(entries, id, '', emptyFilters);
    expect(rows.length, id).toBeGreaterThan(0);
    const purposes = inventoryPurposes.get(id);
    if (purposes) {
      const groups = [...purposes].flatMap((purpose) => filterInventory(entries, id, '', { ...emptyFilters, purpose }));
      expect(groups.map((r) => r.itemId).sort()).toEqual(rows.map((r) => r.itemId).sort());
    }
    return rows;
  });
  expect(all.map((r) => r.itemId).sort()).toEqual(entries.map((r) => r.itemId).sort());
});

it('图纸和成品分开，灵兽丹药、秘法和闭关令按用途归类', () => {
  for (const [id, category, purpose] of [
    ['puppet_blueprint', 'blueprint', '傀儡'], ['plan_sack_1', 'blueprint', '芥子袋'],
    ['sect_formula', 'blueprint', '丹方'], ['sack_1', 'misc', '芥子袋'], ['retreat_1h', 'misc', '令牌'],
    ['mifa_moon_1', 'mifa', '灵气'], ['mifa_pine_2', 'mifa', '修为'],
    ['pet_feed_qi', 'pet', '兽丹'], ['alchemy_qi_pet', 'pet', '兽丹'], ['pet_blood_wolf_drop', 'pet', '精血'],
    ['yaorou_1', 'pet', '兽材'], ['alchemy_foundation_health', 'pill', '属性'],
    ['secret_ice_soul', 'material', '法宝'], ['secret_ice_crystal', 'material', '丹火'],
    ['lingcao_1', 'material', '炼丹'], ['forge_weapon_core', 'material', '炼器'],
  ]) expect(inventoryPlacement(id), id).toEqual({ category, purpose });
});
