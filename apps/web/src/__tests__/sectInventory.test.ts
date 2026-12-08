import { earlyLocalPlayer } from './historicalLocalFixture';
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
  LEGACY_LOCAL_SAVE_KEY,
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
  const legacy = earlyLocalPlayer(p, 1);
  const original = JSON.stringify({
    schemaVersion: 1,
    player: legacy,
    pills: { longevity_mortal: 3, 'healing_pill:patterned': 2 },
    devNonce: 99,
    savedAtMs: now,
    pendingMs: 500,
  });
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, original);
  useGameStore.getState().initialize();
  const state = useGameStore.getState();
  expect(state.player.age).toBe(20);
  expect(state.player.resources.wood).toBe(p.resources.wood);
  expect(state.pendingMs).toBe(500);
  expect(state.devNonce).toBe(99);
  expect(state.pills.longevity_mortal).toBe(3);
  expect(state.pills['healing_pill:patterned']).toBe(2);
  expect(state.player.inventory).toHaveLength(2);
  expect(state.player.sect.welcomeGiftClaimed).toEqual([]);
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v2`)).toBe(original);
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).schemaVersion).toBe(7);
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
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
  expect(readLocalSave().error).toBeTruthy();
  useGameStore.getState().saveLocal();
  expect(localStorage.getItem(LEGACY_LOCAL_SAVE_KEY)).toBe(raw);
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBeNull();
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
  expect(s.sectAction({ type: 'buy', sectId: 'qingyun', itemId: 'book_gf_qingyun_origin_blue' }).ok).toBe(false);
  expect(s.sectAction({ type: 'appease', sectId: 'qingyun', method: 'compensation' }).ok).toBe(
    true,
  );
  const helmsBefore = useGameStore.getState().player.inventory.filter((i) => i.itemId === 'commerce_qi_helm').length;
  expect(s.sectAction({ type: 'buy', sectId: 'qingyun', itemId: 'commerce_qi_helm' }).ok).toBe(true);
  const snapshot = useGameStore.getState().player;
  useGameStore.setState({ booted: false });
  s.initialize();
  expect(useGameStore.getState().player).toEqual(snapshot);
  expect(snapshot.inventory.filter((i) => i.itemId === 'commerce_qi_helm')).toHaveLength(helmsBefore + 1);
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
  for (const id of ['gift_sword', 'healing_pill', 'manual_breath', 'lingcao_1', 'old_charm'])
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
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(
    LEGACY_LOCAL_SAVE_KEY,
    JSON.stringify({
      schemaVersion: 2,
      player: earlyLocalPlayer(player, 2),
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

it.each(['qingyun', 'badao', 'yuling', 'zhenyue', 'xingluo', 'yingyue'] as const)(
  '%s 领礼售出后刷新、免费威慑和重入不重发，仍恢复初始心法',
  (id) => {
    const s = useGameStore.getState();
    s.debugSectStart();
    const player = useGameStore.getState().player;
    useGameStore.setState({
      player: { ...player, realm: { ...player.realm, realmId: 'yuanying' } },
    });
    expect(s.sectAction({ type: 'join', sectId: id }).ok).toBe(true);
    s.sellInventory('legendary');
    const balance = useGameStore.getState().player.resources.spiritStone;
    s.sectAction({ type: 'betray' });
    s.sectAction({ type: 'appease', sectId: id, method: 'intimidation' });
    useGameStore.setState({ booted: false });
    s.initialize();
    const result = s.sectAction({ type: 'join', sectId: id });
    expect(result.ok).toBe(true);
    expect(result.message).toContain('已领取');
    expect(useGameStore.getState().player.inventory).toEqual([]);
    expect(useGameStore.getState().player.resources.spiritStone).toBe(balance);
    expect(Object.values(useGameStore.getState().player.sect.manuals)).toEqual(
      Array.from({ length: 3 }, () => ({ sectId: id, level: 1, cultivationMicro: 0 })),
    );
    expect(readLocalSave().save?.player.sect.welcomeGiftClaimed).toEqual([id]);
  },
);
it('旧schema2出售并消仇后无物品/无仇恨的档案也不能重新领礼，迁移备份并写schema3', () => {
  const initial = createInitialPlayerState();
  // 模拟旧版已领礼、售出并免费消仇：实例号已用过，但其他可见历史已消失。
  const { welcomeGiftClaimed, ...oldSect } = initial.sect;
  const legacy = {
    ...initial,
    inventoryNextId: 2,
    sect: oldSect,
    realm: { ...initial.realm, realmId: 'yuanying' },
  };
  const raw = JSON.stringify({
    schemaVersion: 2,
    player: earlyLocalPlayer(legacy as unknown as typeof initial, 2),
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
  useGameStore.getState().initialize();
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-v3`)).toBe(raw);
  expect(useGameStore.getState().player.sect.welcomeGiftClaimed).toHaveLength(6);
  expect(useGameStore.getState().sectAction({ type: 'join', sectId: 'qingyun' }).ok).toBe(true);
  expect(useGameStore.getState().player.inventory).toEqual([]);
  expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).schemaVersion).toBe(7);
});
it('可证明尚无物品与宗门活动的schema2仍保留首次赠礼资格；Phase1迁移同样保留', () => {
  const initial = createInitialPlayerState();
  const raw = JSON.stringify({
    schemaVersion: 2,
    player: earlyLocalPlayer(initial, 2),
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
  useGameStore.getState().initialize();
  expect(useGameStore.getState().player.sect.welcomeGiftClaimed).toEqual([]);
  useGameStore.getState().debugSectStart();
  expect(useGameStore.getState().sectAction({ type: 'join', sectId: 'qingyun' }).ok).toBe(true);
  expect(useGameStore.getState().player.inventory).toHaveLength(1);
});
it('schema3缺少领取记录视为损坏，不通过重新迁移重置资格', () => {
  const initial = createInitialPlayerState(),
    { welcomeGiftClaimed, ...badSect } = initial.sect;
  const raw = JSON.stringify({
    schemaVersion: 3,
    player: { ...earlyLocalPlayer(initial, 3), sect: badSect },
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.setItem(LOCAL_SAVE_KEY, raw);
  expect(readLocalSave().error).toBeTruthy();
  useGameStore.getState().saveLocal();
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
});
it('旧版当前门派与物品原样保留，无法确定的其他门派资格保守处理；备份失败不覆盖旧档', () => {
  const s = useGameStore.getState();
  s.debugSectStart();
  s.sectAction({ type: 'join', sectId: 'qingyun' });
  const player = structuredClone(useGameStore.getState().player);
  player.sect.manuals = { manual_qingyun: { sectId: 'qingyun', level: 1, cultivationMicro: 0 } };
  const raw = JSON.stringify({
    schemaVersion: 2,
    player: earlyLocalPlayer(player, 2),
    savedAtMs: now,
    pendingMs: 0,
    devNonce: 1,
  });
  localStorage.removeItem(LOCAL_SAVE_KEY);
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY, raw);
  const write = localStorage.setItem.bind(localStorage);
  vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key.endsWith('pre-v3')) throw new Error('quota');
    write(key, value);
  });
  expect(readLocalSave().error).toBeTruthy();
  s.saveLocal();
  expect(localStorage.getItem(LEGACY_LOCAL_SAVE_KEY)).toBe(raw);
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBeNull();
  vi.restoreAllMocks();
  expect(readLocalSave().save?.player.inventory).toEqual(player.inventory);
  expect(readLocalSave().save?.player.sect.currentSectId).toBe('qingyun');
  expect(readLocalSave().save?.player.sect.welcomeGiftClaimed).toHaveLength(6);
});

// These cases exercise roles created before the cultivation and Qi cutovers.
vi.hoisted(() => vi.stubEnv('VITE_CULTIVATION_BALANCE_EFFECTIVE_AT','2099-01-01T00:00:00Z'));
