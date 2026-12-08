import { CULTIVATION_MICROS_PER_POINT } from '../engine/precision';
import { describe, it, expect } from 'vitest';
import {
  createInitialPlayerState,
  clonePlayerState,
  SECTS,
  SECT_CONFIG,
  SECT_RANKS,
  ITEMS,
  ITEM_QUALITY_IDS,
  joinSect,
  betraySect,
  promoteSectRank,
  claimSectSalary,
  completeSectBounty,
  doDailyPreach,
  buySectShopItem,
  getSectShopOffer,
  appeaseSectHostility,
  advanceSectDay,
  addItem,
  removeItem,
  toggleItemLock,
  batchSellByQuality,
  getBatchSalePlan,
  validSectState,
  getItemConfig,
  unitsToMicros,
  expPerLayerMicro,
  getRealmConfig,
  validateItemsFile,
  validateSectsFile,
  type PlayerState,
  type SectId,
} from '../index';
import { deepFreeze } from './deepFreeze';
import itemsFile from '../config/items.json';
import sectsFile from '../config/sects.json';
function ready(): PlayerState {
  const s = createInitialPlayerState();
  s.realm.realmId = 'qi';
  s.lifespan.base = getRealmConfig('qi').baseLifespan;
  s.spiritRoots.fateRemark = '测试命格';
  s.spiritRoots.affinity = ['metal'];
  s.resources.spiritStone = unitsToMicros(10000);
  s.resources.food = unitsToMicros(100);
  s.resources.herb = unitsToMicros(100);
  s.resources.iron = unitsToMicros(100);
  return advanceSectDay(s, 1800000000);
}
function member(id: SectId = 'qingyun') {
  const r = joinSect(ready(), id);
  expect(r.ok).toBe(true);
  return r.nextState;
}
function add(s: PlayerState, id: string, n = 1) {
  const r = addItem(s, id, n);
  expect(r.ok).toBe(true);
  return r.nextState;
}
describe('T2.1 配置与纳戒', () => {
  it('配置深冻结，分类/品质/物品ID及六派战力加载即校验', () => {
    expect(ITEM_QUALITY_IDS).toHaveLength(5);
    expect(Object.isFrozen(ITEMS[0])).toBe(true);
    expect(() =>
      validateItemsFile({ ...itemsFile, items: [...itemsFile.items, itemsFile.items[0]] }),
    ).toThrow();
    expect(() =>
      validateItemsFile({
        ...itemsFile,
        items: itemsFile.items.map((i, index) =>
          index === 0 ? { ...i, quality: 'bad' } : i,
        ),
      }),
    ).toThrow();
    expect(() =>
      validateItemsFile({
        ...itemsFile,
        items: itemsFile.items.map((i) =>
          i.id === 'pojing_pill_1' ? { ...i, isSectCoreForbidden: false } : i,
        ),
      }),
    ).toThrow(/核心禁售/);
    const bad = JSON.parse(JSON.stringify(sectsFile)) as typeof sectsFile;
    bad.sects[0].starterStats.attack = 7;
    expect(() => validateSectsFile(bad)).toThrow(/等值/);
    for (const sect of SECTS)
      expect(
        Object.entries(sect.starterStats).reduce(
          (sum, [k, v]) => sum + v * SECT_CONFIG.statWeights[k],
          0,
        ),
      ).toBe(SECT_CONFIG.starterPowerScore);
  });
  it('堆叠合并、非堆叠独立实例、删除后实例号不复用，冻结输入不变', () => {
    const s = ready();
    deepFreeze(s);
    let next = add(s, 'lingcao_1', 2);
    next = add(next, 'lingcao_1', 3);
    expect(next.inventory).toHaveLength(1);
    expect(next.inventory[0].quantity).toBe(5);
    const id = next.inventory[0].instanceId;
    next = removeItem(next, id, 5).nextState;
    next = add(next, 'gift_sword', 2);
    expect(next.inventory.map((i) => i.instanceId)).toEqual([id + 1, id + 2]);
    expect(next.inventory.every((i) => i.quantity === 1)).toBe(true);
    expect(s.inventory).toEqual([]);
  });
  it('锁定堆叠不被消耗，新收益生成独立未锁定堆叠', () => {
    let s = add(ready(), 'lingcao_1', 4);
    const id = s.inventory[0].instanceId;
    s = toggleItemLock(s, id).nextState;
    expect(removeItem(s, id).ok).toBe(false);
    s = add(s, 'lingcao_1', 1);
    expect(s.inventory).toHaveLength(2);
    expect(s.inventory[0].quantity).toBe(4);
    expect(s.inventory[1].locked).toBe(false);
  });
  it.each([0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
    '非法/过大数量 %s 原子拒绝',
    (n) => {
      const s = ready();
      expect(addItem(s, 'gift_sword', n).nextState).toBe(s);
    },
  );
  it('未知物品/实例、超量移除与非法品质不会改动状态', () => {
    const s = add(ready(), 'lingcao_1', 2);
    expect(addItem(s, 'missing').nextState).toBe(s);
    expect(removeItem(s, 999).nextState).toBe(s);
    expect(removeItem(s, s.inventory[0].instanceId, 3).nextState).toBe(s);
    expect(toggleItemLock(s, -1).nextState).toBe(s);
    expect(batchSellByQuality(s, 'bad' as 'common').nextState).toBe(s);
  });
  it('批量出售严格跳过锁定/高品质/零售价，预览与入账一致，全分页参与', () => {
    let s = add(ready(), 'gift_sword');
    s = add(s, 'lingcao_1', 3);
    s = add(s, 'beast_fang', 2);
    s = add(s, 'spirit_marrow');
    s = add(s, 'book_gf_qingyun_origin_green');
    s = toggleItemLock(s, s.inventory.find((i) => i.itemId === 'gift_sword')!.instanceId).nextState;
    const before = s.resources.spiritStone;
    deepFreeze(s);
    const preview = getBatchSalePlan(s, 'uncommon')!,
      result = batchSellByQuality(s, 'uncommon');
    expect(result.ok).toBe(true);
    expect(preview.soldCount).toBe(5);
    expect(result.detail).toEqual(preview);
    expect(result.nextState.resources.spiritStone - before).toBe(unitsToMicros(17));
    expect(result.nextState.inventory.map((i) => i.itemId)).toEqual([
      'gift_sword',
      'spirit_marrow',
      'book_gf_qingyun_origin_green',
    ]);
    expect(batchSellByQuality(result.nextState, 'uncommon').ok).toBe(false);
  });
  it('卖出灵石安全整数溢出时不扣物品', () => {
    const s = add(ready(), 'spirit_marrow', 2);
    s.resources.spiritStone = Number.MAX_SAFE_INTEGER;
    expect(batchSellByQuality(s, 'legendary').nextState).toBe(s);
  });
});
describe('T2.1 六派加入与断承', () => {
  it.each(SECTS.map((s) => [s.id, s.giftItemId, s.exclusiveManualId] as const))(
    '%s 入门发白色见面礼、记专属功法、不可重复拜师',
    (id, gift, manual) => {
      const s = ready();
      deepFreeze(s);
      const joined = joinSect(s, id);
      expect(joined.ok).toBe(true);
      expect(joined.nextState.inventory).toEqual([
        { instanceId: 1, itemId: gift, quantity: 1, locked: false, enhanceLevel:0 },
      ]);
      expect(getItemConfig(gift)!.quality).toBe('common');
      expect(joined.nextState.sect.manuals[manual]).toEqual({
        sectId: id,
        level: 1,
        cultivationMicro: 0,
      });
      expect(joined.nextState.sect.sectRelations[id]).toBe('friendly');
      expect(joinSect(joined.nextState, id).ok).toBe(false);
      expect(validSectState(joined.nextState.sect)).toBe(true);
    },
  );
  it('境界不足/未知/仇恨宗门拒绝加入，背包满时不部分入门', () => {
    const s = createInitialPlayerState();
    expect(joinSect(s, 'qingyun').ok).toBe(false);
    const q = ready();
    q.sect.sectRelations.qingyun = 'hostile';
    expect(joinSect(q, 'qingyun').ok).toBe(false);
    expect(joinSect(q, 'bad' as SectId).ok).toBe(false);
    const full = add(ready(), 'gift_sword', 500);
    expect(joinSect(full, 'qingyun').nextState).toBe(full);
  });
  it('叛门回收锁定秘籍副本与功法进度、贡献/职务清零，原门派仇恨，入门装备保留', () => {
    let s = member();
    s.sect.rank = 2;
    s.sect.contribution = 400;
    s.sect.manuals.gf_qingyun_origin_green = { sectId: 'qingyun', level: 7, cultivationMicro: 12345 };
    s.skills.learned.gf_qingyun_origin_green.level = 7;
    s = add(s, 'book_gf_qingyun_origin_green');
    s = toggleItemLock(
      s,
      s.inventory.find((i) => i.itemId === 'book_gf_qingyun_origin_green')!.instanceId,
    ).nextState;
    deepFreeze(s);
    const r = betraySect(s);
    expect(r.ok).toBe(true);
    expect(r.nextState.sect.currentSectId).toBe(null);
    expect(r.nextState.sect.rank).toBe(null);
    expect(r.nextState.sect.contribution).toBe(0);
    expect(r.nextState.sect.manuals).toEqual({});
    expect(r.nextState.inventory.some((i) => i.itemId === 'book_gf_qingyun_origin_green')).toBe(false);
    expect(r.nextState.inventory.some((i) => i.itemId === 'gift_sword')).toBe(true);
    expect(r.nextState.sect.sectRelations.qingyun).toBe('hostile');
    expect(joinSect(r.nextState, 'qingyun').ok).toBe(false);
    expect(joinSect(r.nextState, 'badao').ok).toBe(true);
    expect(s.sect.contribution).toBe(400);
  });
  it('晋升同时校验练气后期与贡献，晋升条件不扣贡献，满职务拒绝', () => {
    const s = member();
    s.sect.contribution = 100;
    expect(promoteSectRank(s).ok).toBe(false);
    s.realm.periodIndex = 2;
    const r = promoteSectRank(s);
    expect(r.ok).toBe(true);
    expect(r.nextState.sect.rank).toBe(1);
    expect(r.nextState.sect.contribution).toBe(100);
    s.sect.rank = 4;
    expect(promoteSectRank(s).ok).toBe(false);
  });
});
describe('T2.1 每日领取与交易防重复', () => {
  it('日序号只依赖传入秒数，UTC+8午夜跨日，倒退不重置；不依赖年龄或客户端时钟', () => {
    let s = member();
    s = advanceSectDay(s, 1800000000);
    const current = s.sect.dayIndex;
    expect(advanceSectDay(s, 0)).toBe(s);
    expect(() => advanceSectDay(s, 1.5)).toThrow();
    expect(() => advanceSectDay(s, NaN)).toThrow();
    const midnight = (current + 1) * 86400 - SECT_CONFIG.dayUtcOffsetSeconds;
    expect(advanceSectDay(s, midnight - 1).sect.dayIndex).toBe(current);
    expect(advanceSectDay(s, midnight).sect.dayIndex).toBe(current + 1);
  });
  it('俸禄同日一次，叛门转派不重领，下一日可领，不溢出', () => {
    const s = member(),
      first = claimSectSalary(s);
    expect(first.ok).toBe(true);
    expect(first.detail?.spiritStones).toBe(SECT_RANKS[0].dailySalary);
    expect(claimSectSalary(first.nextState).ok).toBe(false);
    const switched = joinSect(betraySect(first.nextState).nextState, 'badao').nextState;
    expect(claimSectSalary(switched).ok).toBe(false);
    expect(claimSectSalary(advanceSectDay(switched, 1800000000 + 86400)).ok).toBe(true);
    const overflow = member();
    overflow.resources.spiritStone = Number.MAX_SAFE_INTEGER;
    expect(claimSectSalary(overflow).nextState).toBe(overflow);
  });
  it('悬赏扣材料并确定性结算；同日跨宗门不重复，次日可再领，拒绝非法seed', () => {
    const s = member();
    deepFreeze(s);
    const r = completeSectBounty(s, 'herb_delivery', { keyLow: 123, keyHigh: 456 });
    expect(r.ok).toBe(true);
    expect(r).toEqual(completeSectBounty(s, 'herb_delivery', { keyLow: 123, keyHigh: 456 }));
    expect(r.nextState.resources.herb).toBe(s.resources.herb - unitsToMicros(5));
    expect(r.nextState.sect.contribution).toBe(35);
    expect(completeSectBounty(r.nextState, 'herb_delivery', { keyLow: 124, keyHigh: 456 }).ok).toBe(
      false,
    );
    const switched = joinSect(betraySect(r.nextState).nextState, 'badao').nextState;
    expect(completeSectBounty(switched, 'herb_delivery', { keyLow: 1, keyHigh: 456 }).ok).toBe(
      false,
    );
    expect(
      completeSectBounty(advanceSectDay(switched, 1800000000 + 86400), 'herb_delivery', {
        keyLow: 1,
        keyHigh: 456,
      }).ok,
    ).toBe(true);
    expect(completeSectBounty(s, 'herb_delivery', { keyLow: NaN, keyHigh: 456 }).nextState).toBe(s);
    expect(completeSectBounty(s, 'bad', { keyLow: 1, keyHigh: 456 }).ok).toBe(false);
    const poor = member();
    poor.resources.herb = 0;
    expect(completeSectBounty(poor, 'herb_delivery', { keyLow: 1, keyHigh: 456 }).nextState).toBe(
      poor,
    );
  });
  it('讲道内门以上每日一次，满修为不浪费次数，不能自动越中阶', () => {
    const s = member();
    expect(doDailyPreach(s).ok).toBe(false);
    s.sect.rank = 1;
    const r = doDailyPreach(s);
    expect(r.ok).toBe(true);
    expect(r.detail?.cultivationGainedMicro).toBeGreaterThan(0);
    expect(doDailyPreach(r.nextState).ok).toBe(false);
    s.realm.layer = 10;
    s.realm.cultivationMicro = 10 * expPerLayerMicro(getRealmConfig('qi'));
    expect(doDailyPreach(s).nextState).toBe(s);
    s.realm.cultivationMicro -= 1;
    const edge = doDailyPreach(s);
    expect(edge.ok).toBe(true);
    expect(edge.nextState.realm.layer).toBe(10);
    expect(edge.detail?.cultivationGainedMicro).toBe(CULTIVATION_MICROS_PER_POINT);
  });
  it('本门练气装备以灵石购买，藏书阁成员/职务限制；购买入纳戒失败不扣费', () => {
    const s = member();
    s.sect.contribution = 200;
    const offer = getSectShopOffer(s, 'qingyun', 'commerce_qi_helm')!;
    expect(offer.currency).toBe('spiritStone');
    const r = buySectShopItem(s, 'qingyun', 'commerce_qi_helm');
    expect(r.ok).toBe(true);
    expect(r.nextState.sect.contribution).toBe(200);
    expect(buySectShopItem(ready(), 'qingyun', 'manual_breath').ok).toBe(false);
    expect(buySectShopItem(s, 'qingyun', 'manual_star_chart').ok).toBe(false);
    let full = add(s, 'gift_sword', 499);
    expect(full.inventory).toHaveLength(500);
    expect(buySectShopItem(full, 'qingyun', 'commerce_qi_helm').nextState).toBe(full);
  });
  it.each(SECTS.map((s) => [s.id] as const))(
    '%s 仇恨交易强制1.8倍，核心禁售，赔罪洗白后恢复正常价格',
    (id) => {
      const hostile = betraySect(member(id)).nextState;
      const offer = getSectShopOffer(hostile, id, 'commerce_qi_helm')!;
      expect(offer.price).toBe(1800);
      expect(offer.currency).toBe('spiritStone');
      const bought = buySectShopItem(hostile, id, 'commerce_qi_helm');
      expect(bought.ok).toBe(true);
      expect(bought.nextState.resources.spiritStone).toBe(
        hostile.resources.spiritStone - unitsToMicros(1800),
      );
      for (const item of [`book_gf_${id}_origin_blue`])
        expect(buySectShopItem(hostile, id, item).reason).toBe('sect_core_forbidden');
      const washed = appeaseSectHostility(hostile, id, 'compensation');
      expect(washed.ok).toBe(true);
      expect(washed.nextState.sect.sectRelations[id]).toBe('neutral');
      expect(getSectShopOffer(washed.nextState, id, 'commerce_qi_helm')?.price).toBe(1000);
      expect(buySectShopItem(washed.nextState, id, 'commerce_qi_helm').ok).toBe(true);
      expect(appeaseSectHostility(washed.nextState, id, 'compensation').ok).toBe(false);
    },
  );
  it('威慑要求元婴，无仇恨/错误方法/钱不足不扣资源', () => {
    const s = betraySect(member()).nextState;
    expect(appeaseSectHostility(s, 'qingyun', 'intimidation').ok).toBe(false);
    s.realm.realmId = 'yuanying';
    const r = appeaseSectHostility(s, 'qingyun', 'intimidation');
    expect(r.ok).toBe(true);
    expect(r.nextState.resources).toEqual(s.resources);
    const poor = clonePlayerState(s);
    poor.resources.spiritStone = 0;
    expect(appeaseSectHostility(poor, 'qingyun', 'compensation').nextState).toBe(poor);
    expect(appeaseSectHostility(s, 'qingyun', 'bad' as 'compensation').ok).toBe(false);
  });
});

it('损坏的日历或领取记录不能用于生成每日收益', () => {
  for (const day of [NaN, -1, 1.5]) {
    const s = member();
    s.sect.dayIndex = day;
    expect(claimSectSalary(s).nextState).toBe(s);
    expect(completeSectBounty(s, 'herb_delivery', { keyLow: 1, keyHigh: 456 }).nextState).toBe(s);
    expect(doDailyPreach(s).nextState).toBe(s);
  }
  const s = member();
  s.sect.salaryDay = s.sect.dayIndex + 1;
  expect(claimSectSalary(s).nextState).toBe(s);
});

describe('R1：赠礼资格独立于师承与仇恨，六派不可循环刷取', () => {
  it.each(SECTS.map((s) => [s.id, s.giftItemId, s.exclusiveManualId] as const))(
    '%s 出售→叛门→免费威慑→重入循环10次只发一次',
    (id, giftId, manualId) => {
      let state = ready();
      state.realm.realmId = 'yuanying';
      state.resources.spiritStone = 0;
      for (let cycle = 0; cycle < 10; cycle++) {
        const joined = joinSect(state, id);
        expect(joined.ok).toBe(true);
        expect(joined.detail?.giftGranted).toBe(cycle === 0);
        state = joined.nextState;
        expect(state.sect.manuals[manualId]).toEqual({ sectId: id, level: 1, cultivationMicro: 0 });
        expect(state.inventory.filter((i) => i.itemId === giftId)).toHaveLength(
          cycle === 0 ? 1 : 0,
        );
        const sold = batchSellByQuality(state, 'legendary');
        expect(sold.ok).toBe(cycle === 0);
        state = sold.nextState;
        state.sect.manuals[manualId].level = 7;
        state.skills.learned[manualId].level = 7;
        state.sect.manuals[manualId].cultivationMicro = 123;
        const betrayed = betraySect(state);
        expect(betrayed.ok).toBe(true);
        state = betrayed.nextState;
        expect(state.sect.welcomeGiftClaimed).toEqual([id]);
        const appeased = appeaseSectHostility(state, id, 'intimidation');
        expect(appeased.ok).toBe(true);
        state = appeased.nextState;
        expect(state.sect.sectRelations[id]).toBe('neutral');
        expect(state.resources.spiritStone).toBe(unitsToMicros(getItemConfig(giftId)!.sellPrice));
      }
    },
  );
  it.each(SECTS.map((s) => [s.id] as const))(
    '%s 首次赠礼失败不会消耗资格，释放空间后原子发礼及标记',
    (id) => {
      const state = add(ready(), 'gift_sword', 500);
      deepFreeze(state);
      const failed = joinSect(state, id);
      expect(failed.ok).toBe(false);
      expect(failed.nextState).toBe(state);
      expect(state.sect.welcomeGiftClaimed).toEqual([]);
      expect(state.sect.currentSectId).toBeNull();
      const freed = removeItem(state, state.inventory[0].instanceId).nextState;
      const joined = joinSect(freed, id);
      expect(joined.ok).toBe(true);
      expect(joined.detail?.giftGranted).toBe(true);
      expect(joined.nextState.sect.welcomeGiftClaimed).toEqual([id]);
      expect(joined.nextState.inventory).toHaveLength(500);
      expect(freed.sect.welcomeGiftClaimed).toEqual([]);
    },
  );
  it('已领者满纳戒仍可重入恢复初始心法，领取记录深拷贝且跨日保留', () => {
    let state = ready();
    state.realm.realmId = 'yuanying';
    state = joinSect(state, 'qingyun').nextState;
    state = batchSellByQuality(state, 'legendary').nextState;
    state = betraySect(state).nextState;
    state = appeaseSectHostility(state, 'qingyun', 'intimidation').nextState;
    state = add(state, 'gift_sword', 500);
    deepFreeze(state);
    const rejoined = joinSect(state, 'qingyun');
    expect(rejoined.ok).toBe(true);
    expect(rejoined.detail?.giftGranted).toBe(false);
    expect(rejoined.nextState.inventory).toEqual(state.inventory);
    expect(rejoined.nextState.sect.manuals.gf_qingyun_origin_green).toEqual({
      sectId: 'qingyun',
      level: 1,
      cultivationMicro: 0,
    });
    expect(rejoined.nextState.sect.welcomeGiftClaimed).not.toBe(state.sect.welcomeGiftClaimed);
    expect(advanceSectDay(rejoined.nextState, 1800000000 + 86400).sect.welcomeGiftClaimed).toEqual([
      'qingyun',
    ]);
  });
  it('领取记录拒绝重复/未知/缺失，当前宗门必须有对应记录', () => {
    const state = member();
    for (const claims of [[], ['qingyun', 'qingyun'], ['missing'], undefined]) {
      const bad = { ...state.sect, welcomeGiftClaimed: claims };
      expect(validSectState(bad)).toBe(false);
    }
  });
});
