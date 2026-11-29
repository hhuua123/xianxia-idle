import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import {
  createInitialPlayerState,
  getItemConfig,
  addItem,
  unitsToMicros,
  getInventoryPillCounts,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import {
  LOCAL_SAVE_KEY,
  readLocalSave,
  allowSaveReset,
  validLocalPlayer,
} from '../stores/localSave';
const now = 1800000000000;
beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(now);
  localStorage.clear();
  allowSaveReset();
  useGameStore.getState().resetPlayer();
  useGameStore.setState({ booted: false, storageMessage: null });
});
afterEach(() => vi.restoreAllMocks());
it('schema1旧档迁移保留进度并将丹药迁入纳戒，备份原始文件，刷新不重复发放', () => {
  const p = createInitialPlayerState();
  p.age = 20;
  p.resources.wood = unitsToMicros(37);
  const { inventory, inventoryNextId, sect, ...legacy } = p;
  const original = JSON.stringify({
    schemaVersion: 1,
    player: legacy,
    pills: { longevity_mortal: 3, 'pill_zhuji:patterned': 2 },
    devNonce: 99,
    savedAtMs: now,
    pendingMs: 500,
  });
  localStorage.setItem(LOCAL_SAVE_KEY, original);
  useGameStore.getState().initialize();
  const state = useGameStore.getState();
  expect(state.player.age).toBe(20);
  expect(state.player.resources.wood).toBe(p.resources.wood);
  expect(state.pendingMs).toBe(500);
  expect(state.devNonce).toBe(99);
  expect(state.pills.longevity_mortal).toBe(3);
  expect(state.pills['pill_zhuji:patterned']).toBe(2);
  expect(state.player.inventory).toHaveLength(2);
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v2`)).toBe(original);
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).schemaVersion).toBe(2);
  useGameStore.setState({ booted: false });
  useGameStore.getState().initialize();
  expect(useGameStore.getState().player.inventory).toEqual(state.player.inventory);
});
it('损坏新增字段和未知物品不能混入存档，不覆盖原始数据', () => {
  const p = createInitialPlayerState();
  expect(
    validLocalPlayer({
      ...p,
      inventory: [{ instanceId: 1, itemId: 'bad', quantity: 1, locked: false }],
      inventoryNextId: 2,
    }),
  ).toBe(false);
  expect(
    validLocalPlayer({ ...p, sect: { ...p.sect, currentSectId: 'qingyun', rank: null } }),
  ).toBe(false);
  const raw = JSON.stringify({
    schemaVersion: 2,
    player: { ...p, inventory: [null] },
    pills: {},
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  expect(readLocalSave().error).toBeTruthy();
  useGameStore.getState().saveLocal();
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
});
it('拜师、领俸、悬赏、叛门、转派、洗白和购买结果均可刷新保留', () => {
  const s = useGameStore.getState();
  s.initialize();
  s.debugSectStart();
  expect(s.sectAction({ type: 'join', sectId: 'qingyun' }).ok).toBe(true);
  expect(s.sectAction({ type: 'salary' }).ok).toBe(true);
  expect(s.sectAction({ type: 'salary' }).ok).toBe(false);
  const player = useGameStore.getState().player;
  useGameStore.setState({
    player: { ...player, resources: { ...player.resources, herb: unitsToMicros(5) } },
  });
  expect(s.sectAction({ type: 'bounty', bountyId: 'herb_delivery' }).ok).toBe(true);
  expect(s.sectAction({ type: 'betray' }).ok).toBe(true);
  expect(s.sectAction({ type: 'join', sectId: 'badao' }).ok).toBe(true);
  expect(s.sectAction({ type: 'salary' }).ok).toBe(false);
  expect(s.sectAction({ type: 'bounty', bountyId: 'herb_delivery' }).ok).toBe(false);
  expect(s.sectAction({ type: 'buy', sectId: 'qingyun', itemId: 'pill_zhuji' }).ok).toBe(false);
  expect(s.sectAction({ type: 'appease', sectId: 'qingyun', method: 'compensation' }).ok).toBe(
    true,
  );
  expect(s.sectAction({ type: 'buy', sectId: 'qingyun', itemId: 'pill_zhuji' }).ok).toBe(true);
  const snapshot = useGameStore.getState().player;
  useGameStore.setState({ booted: false });
  s.initialize();
  expect(useGameStore.getState().player).toEqual(snapshot);
  expect(getInventoryPillCounts(snapshot).pill_zhuji).toBe(1);
});
it('丹药只有纳戒一份库存：锁定不能服用，解锁可服用，出售后不能重复消费', () => {
  const s = useGameStore.getState();
  s.grantPills();
  const entry = useGameStore
    .getState()
    .player.inventory.find((i) => i.itemId === 'longevity_mortal')!;
  s.lockItem(entry.instanceId);
  expect(useGameStore.getState().pills.longevity_mortal).toBe(0);
  expect(s.takeLongevity()).toContain('不足');
  s.lockItem(entry.instanceId);
  expect(s.takeLongevity()).toContain('增加');
  expect(useGameStore.getState().pills.longevity_mortal).toBe(2);
  expect(s.sellInventory('uncommon').ok).toBe(true);
  expect(useGameStore.getState().pills.longevity_mortal).toBe(0);
  expect(s.takeLongevity()).toContain('不足');
  expect(readLocalSave().save?.player.inventory.some((i) => i.itemId === 'longevity_mortal')).toBe(
    false,
  );
});
it('锁定物品刷新后仍不会误卖，所有五分页由配置分类', () => {
  let player = createInitialPlayerState();
  for (const id of ['gift_sword', 'healing_pill', 'manual_breath', 'low_herb', 'old_charm'])
    player = addItem(player, id).nextState;
  useGameStore.setState({ player });
  const s = useGameStore.getState();
  s.lockItem(player.inventory[0].instanceId);
  s.sellInventory('legendary');
  const saved = readLocalSave().save!.player;
  expect(saved.inventory).toHaveLength(1);
  expect(saved.inventory[0].locked).toBe(true);
  expect(getItemConfig(saved.inventory[0].itemId)?.category).toBe('equipment');
});
it('宗门日历在真实时间边界换日，闭关模拟不凭角色年龄重置领取次数', () => {
  const s = useGameStore.getState();
  s.initialize();
  s.debugSectStart();
  s.sectAction({ type: 'join', sectId: 'qingyun' });
  s.sectAction({ type: 'salary' });
  s.simulateOffline(259200);
  expect(s.sectAction({ type: 'salary' }).ok).toBe(false);
  vi.mocked(Date.now).mockReturnValue(now + 86400000);
  s.advanceClock(now + 86400000);
  expect(s.sectAction({ type: 'salary' }).ok).toBe(true);
});

it('schema2忽略旧丹药缓存，不能凭头部余额复制造物', () => {
  const player = createInitialPlayerState();
  localStorage.setItem(
    LOCAL_SAVE_KEY,
    JSON.stringify({
      schemaVersion: 2,
      player,
      pills: { longevity_mortal: 999 },
      devNonce: 1,
      savedAtMs: now,
      pendingMs: 0,
    }),
  );
  useGameStore.getState().initialize();
  expect(useGameStore.getState().player.inventory).toEqual([]);
  expect(useGameStore.getState().pills.longevity_mortal).toBe(0);
  expect(useGameStore.getState().takeLongevity()).toContain('不足');
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).pills).toBeUndefined();
});
