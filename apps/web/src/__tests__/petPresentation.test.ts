import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  PET_CONFIG, PET_SPECIES, addItem, createInitialPlayerState, executePetAction, getPetYard, getRealmConfig, joinSect,
  queryPetOffer, unitsToMicros, type PetCommand, type PlayerState,
} from '@xianxia/shared';
import {
  unlockedPetForms, isDefiniteRejection, materialSources, petPortrait, petReason, petWalletSnapshot, speciesAssist, walletChanges,
} from '../lib/petPresentation';
import { petGuidance } from '../components/pet/PetGrowth';

const root = resolve(__dirname, '../../../..');

function run(state: PlayerState, command: PetCommand) {
  const offer = queryPetOffer(state, command);
  const result = executePetAction(state, offer.action);
  if (!result.ok) throw new Error(`${command.type}: ${result.reason}`);
  return result.nextState;
}
function grant(state: PlayerState, itemId: string, n: number) {
  const r = addItem(state, itemId, n);
  if (!r.ok) throw new Error(r.reason);
  return r.nextState;
}
function joinedQi(): PlayerState {
  const fresh = createInitialPlayerState();
  fresh.pets!.rulesVersion=undefined;
  const state = { ...fresh, realm: { ...fresh.realm, realmId: 'qi' as const }, spiritQi: 20000,
    lifespan: { ...fresh.lifespan, base: getRealmConfig('qi').baseLifespan },
    resources: { ...fresh.resources, spiritStone: unitsToMicros(5000) } };
  return joinSect(state, 'qingyun').nextState;
}

describe('灵兽展示层', () => {
  it('24 个形态的主图与缩略图都按部署基础路径解析，且文件真实存在', () => {
    for (const form of PET_CONFIG.forms) {
      const species = form.speciesId as (typeof PET_SPECIES)[number];
      const main = petPortrait(species, form.bloodStage as 1, 'main');
      const thumb = petPortrait(species, form.bloodStage as 1, 'thumb');
      expect(main.name).toBe(form.formName);
      expect(main.src).not.toContain('public');
      expect(main.src.endsWith(form.main)).toBe(true);
      expect(thumb.src.endsWith(form.thumb)).toBe(true);
      expect(existsSync(resolve(root, 'apps/web/public', form.main))).toBe(true);
      expect(existsSync(resolve(root, 'apps/web/public', form.thumb))).toBe(true);
    }
  });

  it('业务层的每个灵兽失败短码都有玩家可读说明', () => {
    const source = readFileSync(resolve(root, 'packages/shared/engine/pet.ts'), 'utf8');
    const codes = new Set(source.match(/'(pet_[a-z_]+|stale_pet_[a-z]+|invalid_pet_action)'/g)?.map((s) => s.slice(1, -1)));
    const ignored = new Set(['pet_blood_', 'pet_protect_', 'pet_potential', 'pet_feed_', 'pet_break_', 'pet_coupon', 'pet_essence', 'pet_fragment', 'pet_marrow', 'pet_orb', 'pet_already_claimed']);
    for (const code of codes) {
      if ([...ignored].some((p) => code.startsWith(p)) && code !== 'pet_already_claimed') continue;
      expect(petReason(code), code).not.toBe(code);
    }
    expect(petReason('pet_qi_capacity')).not.toBe(petReason('pet_qi_insufficient'));
    expect(petReason('pet_bag_full')).not.toBe(petReason('inventory_full'));
  });

  it('独立出手说明的倍率、招式与伤害类型读取物种配置', () => {
    expect(speciesAssist('wolf')).toMatchObject({ multiplier: '60.5%', channel: '物伤', skillName: '裂风扑击', effectEvery: 2, speedPct: 95 });
    expect(speciesAssist('snake')).toMatchObject({ multiplier: '44%', channel: '仙伤' });
    expect(speciesAssist('peng').auraFor('qi')).toBeNull();
    expect(speciesAssist('ape').auraFor('jindan')).toContain('3%');
  });

  it('只有业务层明确拒绝才可声称未扣费；回执缺失或未知消息一律视为未确认', () => {
    expect(isDefiniteRejection('pet_stones_insufficient')).toBe(true);
    expect(isDefiniteRejection('stale_pet_quote')).toBe(true);
    expect(isDefiniteRejection('pet_receipt_unconfirmed')).toBe(false);
    expect(isDefiniteRejection('服务器繁忙')).toBe(false);
    expect(isDefiniteRejection(undefined)).toBe(false);
    const before = petWalletSnapshot(joinedQi());
    const after = petWalletSnapshot(grant(joinedQi(), 'pet_coupon', 1));
    expect(walletChanges(before, after)).toEqual([{ key: 'pet_coupon', label: '兽元丹兑换券', before: 0, after: 1 }]);
  });

  it('突破丹来源写明适用的灵兽境界，而不是只说“同阶”', () => {
    const [source] = materialSources('pet_break_qi');
    expect(source!.label).toContain('筑基');
    expect(source!.label).toContain('练气灵兽');
    expect(materialSources('pet_feed_foundation')[0]!.label).toContain('1:1');
  });
});

describe('道途指引', () => {
  it('依次给出：缺丹 → 主人阶段不足 → 血脉瓶颈 → 条件已齐', () => {
    let state = joinedQi();
    state = run(state, { type: 'starter', speciesId: 'wolf' });
    const entry = () => getPetYard(state).owned[0]!;
    const guide = () => {
      const e = entry();
      const brk = e.pet.bloodStage < 4 ? queryPetOffer(state, { type: 'breakthrough', petId: 1, sacrifice: { type: 'fragments' } }) : null;
      return petGuidance(state, e, brk);
    };
    expect(guide()).toMatchObject({ tone: 'short', tab: 'train' });
    expect(guide().title).toContain('练气兽元丹');

    state = run(state, { type: 'exchangeFeed', realmId: 'qi', quantity: 4 });
    expect(guide().tone).toBe('grow');
    state = run(state, { type: 'train', petId: 1, quantity: 4 });
    expect(guide()).toMatchObject({ tone: 'owner', tab: 'train' });
    expect(guide().text).toContain('中期');

    // 主人到筑基：自动晋升，喂满后进入血脉瓶颈。
    state = { ...state, realm: { ...state.realm, realmId: 'foundation', periodIndex: 0 } };
    state = grant(state, 'pet_feed_qi', 8);
    state = run(state, { type: 'train', petId: 1, quantity: 8 });
    expect(entry().pet).toMatchObject({ periodIndex: 2, progress: 4 });
    expect(guide()).toMatchObject({ tone: 'bottleneck', tab: 'blood' });

    state = grant(state, 'pet_essence', 10);
    state = grant(state, 'pet_fragment', 6);
    state = grant(state, 'pet_break_qi', 2);
    state = run(state, { type: 'absorb', petId: 1, quantity: 10 });
    expect(guide().tone).toBe('ready');

    state = run(state, { type: 'breakthrough', petId: 1, sacrifice: { type: 'fragments' } });
    const after = entry();
    expect(after.pet.petId).toBe(1);
    expect(after.form.formName).toBe('逐风灵狼');
    expect(petPortrait(after.pet.speciesId, after.pet.bloodStage).key).toBe('pet_wolf_02');
  });
});

it('图鉴只开放已收录且主人境界足够的形态，保留原始历史记录', () => {
  const codex = ['wolf:1', 'wolf:2', 'wolf:3', 'wolf:4'];
  expect(unlockedPetForms(codex, 'mortal')).toEqual([]);
  expect(unlockedPetForms(codex, 'qi')).toEqual(['wolf:1']);
  expect(unlockedPetForms(codex, 'foundation')).toEqual(['wolf:1', 'wolf:2']);
  expect(unlockedPetForms(codex, 'yuanying')).toEqual(codex);
  expect(unlockedPetForms([], 'yuanying')).toEqual([]);
  expect(codex).toHaveLength(4);
});
