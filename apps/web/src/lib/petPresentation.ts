/**
 * 灵兽苑展示层：只做文案、分类与资源路径。
 * 所有成本、成长、面板数值都来自共享业务查询（getPetYard / queryPetOffer），这里不复制公式。
 */
import {
  PET_CONFIG, PET_REALMS, PET_SPECIES, REALMS, countUnlockedItem, getItemConfig, resourceUnits,
  type PetAptitude, type PetInstance, type PetRealm, type PetSpecies, type PlayerState,
} from '@xianxia/shared';
import type { TabId } from '../stores/gameStore';

export function publicAssetUrl(path: string) {
  return `${import.meta.env.BASE_URL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

/** 头像只由 speciesId + bloodStage 决定。 */
export function petPortrait(speciesId: PetSpecies, bloodStage: PetInstance['bloodStage'], size: 'main' | 'thumb' = 'main') {
  const form = PET_CONFIG.forms.find((row) => row.speciesId === speciesId && row.bloodStage === bloodStage)!;
  return { src: publicAssetUrl(size === 'main' ? form.main : form.thumb), name: form.formName, key: form.portraitKey };
}

export const BLOOD_STAGES = [
  { stage: 1, name: '通灵', tone: 'green' },
  { stage: 2, name: '凝脉', tone: 'blue' },
  { stage: 3, name: '化玄', tone: 'purple' },
  { stage: 4, name: '返祖', tone: 'gold' },
] as const;
export const bloodStageInfo = (stage: number) => BLOOD_STAGES[stage - 1]!;

export const APTITUDE_INFO: Record<PetAptitude, { name: string; unit: 'percent' | 'pp' | 'value' }> = {
  attack: { name: '攻击', unit: 'percent' },
  health: { name: '生命', unit: 'percent' },
  accuracy: { name: '命中', unit: 'pp' },
  crit: { name: '暴击', unit: 'pp' },
  physicalResist: { name: '物抗', unit: 'value' },
  magicResist: { name: '仙抗', unit: 'value' },
};
export const APTITUDE_LEVEL_NAMES = ['白', '绿', '金'] as const;

/** 资质某级的加成（读取配置数组）。 */
export function aptitudeBonusText(aptitude: PetAptitude, level: number) {
  const cfg = PET_CONFIG.aptitude;
  const unit = APTITUDE_INFO[aptitude].unit;
  if (unit === 'percent') return `+${cfg.attackHealthPercent[level]}%`;
  if (unit === 'pp') return `+${cfg.accuracyCritPercentagePoints[level]} 点`;
  return `+${cfg.resistanceValues[level]}`;
}

const realmConfig = (realmId: string) => REALMS.find((realm) => realm.id === realmId);
export const realmName = (realmId: string) => realmConfig(realmId)?.name ?? realmId;
export function realmPeriodName(realmId: string, periodIndex: number) {
  const realm = realmConfig(realmId);
  return `${realm?.name ?? realmId}${realm?.periodNames[periodIndex] ?? ''}`;
}
/** 某血脉阶段可到达的最高小阶段（来自成长节点配置）。 */
export function stageRealmCap(bloodStage: number) {
  const realmId = PET_REALMS[bloodStage - 1]!;
  const nodes = PET_CONFIG.growth.realmNodes.filter((node) => node.petRealmId === realmId);
  const top = Math.max(...nodes.map((node) => node.petPeriodIndex));
  return { realmId, periodIndex: top, label: realmPeriodName(realmId, top) };
}
export const petRealmOf = (pet: Pick<PetInstance, 'bloodStage'>) => PET_REALMS[pet.bloodStage - 1] as PetRealm;

const speciesCombat = (speciesId: PetSpecies) => PET_CONFIG.combat.species.find((row) => row.speciesId === speciesId)!;

/** 物种定位与助攻说明：倍率、光环取自配置，其余是玩法文案。 */
export const SPECIES_COPY: Record<PetSpecies, { role: string; motto: string; effect: string; auraName: string }> = {
  wolf: { role: '攻伐', motto: '迅捷凶猛，单纯堆叠输出', effect: '无附加效果，倍率最高', auraName: '攻击' },
  snake: { role: '灵巧', motto: '仙伤缠袭，助主人命中', effect: '主人下一次主动伤害命中 +4 个百分点', auraName: '命中' },
  ape: { role: '护持', motto: '稳扎稳打，战中回血', effect: '为主人回复战斗初始生命的 2%，整场至多 6%', auraName: '生命' },
  tiger: { role: '爆发', motto: '一击重创，暴击更高', effect: '自身出手暴击率常驻 +5 个百分点（仍受上限）', auraName: '暴击' },
  turtle: { role: '坚守', motto: '厚甲护主，生成护盾', effect: '生成战斗初始生命 3% 的护盾，整场累计至多 9%', auraName: '物抗' },
  peng: { role: '御灵', motto: '乘风御气，化解仙伤', effect: '主人下一次受到的直接仙伤分量减少 8%', auraName: '仙抗' },
};

export function speciesAssist(speciesId: PetSpecies) {
  const row = speciesCombat(speciesId);
  const aura = row.auraByPetRealm as Partial<Record<PetRealm, number>>;
  const unit = row.auraUnit === 'percent' ? '%' : row.auraUnit === 'percentage_points' ? ' 个百分点' : ' 点';
  return {
    channel: row.damageChannel === 'magic' ? '仙伤' : '物伤',
    channelTone: row.damageChannel === 'magic' ? 'magic' : 'physical',
    multiplier: `${(row.damageCoefficientBp * PET_CONFIG.combat.independentAction.damageScaleBp / 1e6).toFixed(1).replace(/\.0$/, '')}%`,
    skillName: row.skillName,
    effectEvery: PET_CONFIG.combat.independentAction.effectEveryActions,
    speedPct: PET_CONFIG.combat.independentAction.speedOfOwnerBp / 100,
    auraText: `皇级光环：主人${SPECIES_COPY[speciesId].auraName} 金丹 +${aura.jindan ?? 0}${unit} / 元婴 +${aura.yuanying ?? 0}${unit}`,
    auraFor: (realm: PetRealm) => (aura[realm] === undefined ? null : `主人${SPECIES_COPY[speciesId].auraName} +${aura[realm]}${unit}`),
  };
}

export const SPECIES_ORDER = PET_SPECIES;
export const STARTER_SPECIES = PET_SPECIES.slice(0, 3);

export const PET_ITEM = {
  coupon: 'pet_coupon', essence: 'pet_essence', fragment: 'pet_fragment', marrow: 'pet_marrow', orb: 'pet_orb',
} as const;
export const feedItemId = (realm: PetRealm) => `pet_feed_${realm}`;
export const breakItemId = (realm: PetRealm) => `pet_break_${realm}`;
export const itemName = (itemId: string) => getItemConfig(itemId)?.name ?? itemId;

export interface MaterialSource {
  label: string;
  /** 页内动作锚点或跳转到现有模块。 */
  target: { kind: 'yard'; anchor: 'daily' | 'hunt' | 'milestone' | 'shop' | 'exchange' | 'potential' } | { kind: 'tab'; tab: TabId; label: string };
}

/** 材料的真实获取途径。数字读取奖励配置，避免与业务口径分叉。 */
export function materialSources(itemId: string): MaterialSource[] {
  const r = PET_CONFIG.rewards;
  const hunt = r.daily.firstTwoQualifiedHuntsTotal;
  if (itemId === 'pet_coupon') return [
    { label: `宗门日供：每日 ${r.daily.sectCoupons} 张`, target: { kind: 'yard', anchor: 'daily' } },
    { label: `巡猎前两胜：共 ${hunt.coupons} 张`, target: { kind: 'yard', anchor: 'hunt' } },
    { label: '境界里程碑：入宗 / 筑基 / 金丹 / 元婴', target: { kind: 'yard', anchor: 'milestone' } },
    { label: '商盟限购：每日 4 张', target: { kind: 'yard', anchor: 'shop' } },
  ];
  if (itemId.startsWith('pet_feed_')) return [
    { label: '兽元丹兑换券 1:1 兑换（可选已开放的任一境界）', target: { kind: 'yard', anchor: 'exchange' } },
  ];
  if (itemId.startsWith('pet_break_')) {
    const realm = itemId.slice('pet_break_'.length) as PetRealm;
    const next = PET_REALMS[PET_REALMS.indexOf(realm) + 1];
    return [{
      label: next ? `人物首次达到${realmName(next)}的里程碑奖励（适用于${realmName(realm)}灵兽突破）` : '本篇无下一境界',
      target: { kind: 'yard', anchor: 'milestone' },
    }];
  }
  if (itemId === 'pet_essence') return [
    { label: `巡猎前两胜：共 ${hunt.essence} 份`, target: { kind: 'yard', anchor: 'hunt' } },
    { label: '境界里程碑奖励', target: { kind: 'yard', anchor: 'milestone' } },
    { label: '商盟限购：每日 2 份', target: { kind: 'yard', anchor: 'shop' } },
    { label: '灵解多余灵兽可回收', target: { kind: 'yard', anchor: 'exchange' } },
  ];
  if (itemId === 'pet_fragment') return [
    { label: `巡猎前两胜：共 ${hunt.fragments} 枚`, target: { kind: 'yard', anchor: 'hunt' } },
    { label: '筑基 / 金丹 / 元婴里程碑各 4 枚', target: { kind: 'yard', anchor: 'milestone' } },
  ];
  if (itemId === 'pet_marrow') return [
    { label: `宗门日供（主人筑基起）：每日 ${r.daily.marrowPillsFromFoundation} 颗`, target: { kind: 'yard', anchor: 'daily' } },
    { label: '筑基 / 金丹里程碑各 3 颗', target: { kind: 'yard', anchor: 'milestone' } },
    { label: '商盟限购（主人筑基起）：每日 2 颗', target: { kind: 'yard', anchor: 'shop' } },
  ];
  if (itemId === 'pet_orb') return [
    { label: '首次满足王级 / 皇级资格：各赠 1 枚（终身一次）', target: { kind: 'yard', anchor: 'potential' } },
    { label: `兽印碎片兑换（主人筑基起）：${PET_CONFIG.potential.additionalOrbExchange.fragments} 枚换 1 枚，每日 1 次`, target: { kind: 'yard', anchor: 'exchange' } },
  ];
  if (itemId === 'spirit_stone') return [
    { label: '洞府灵脉产出原石，精炼成灵石', target: { kind: 'tab', tab: 'cave', label: '前往洞府' } },
    { label: '宗门任职俸禄', target: { kind: 'tab', tab: 'sect', label: '前往师门' } },
  ];
  if (itemId === 'spirit_qi') return [
    { label: '洞府聚灵阵产出灵气；容量不足需提升阵法等级', target: { kind: 'tab', tab: 'roots', label: '前往聚灵阵' } },
  ];
  return [];
}

/** 业务短码 → 玩家可读说明。未知短码原样展示，便于联调发现缺口。 */
const REASONS: Record<string, string> = {
  pet_color_bottleneck:'已达当前品阶上限，请先颜色进阶',pet_period_bottleneck:'已到分期瓶颈，请确认破境费用',
  pet_all_locked:'全部资质已锁定，请先手动解锁',pet_new_gold:'获得新金资质，连洗已停止',
  pet_evolution_incomplete:'需境界、血脉同时达到当前品阶上限',pet_invalid_protection:'请选择保资质丹要求数量的现有金资质',
  pet_only_gold_lock:'只有满值金资质可锁定',pet_potential_full:'潜能已强化至七档',
  pet_obsolete_command:'请使用新的培养入口',pet_v3_required:'请刷新灵兽规则',pet_unknown_shop_item:'此物尚未上架',pet_unknown_legacy_item:'此物不能兑换',pet_invalid_command:'操作无效，请刷新重试',pet_refine_count_overflow:'洗练次数已达存档上限',pet_random_seed_required:'等待权威随机结算',pet_invalid_progress:'培养记录异常，请先恢复存档',pet_invalid_node:'境界记录异常',pet_invalid_grade:'品阶记录异常',pet_invalid_random:'随机结果异常',pet_invalid_potential:'潜能类型无效',pet_unknown_species:'灵兽种类无效',

  pet_migration_required: '旧伙伴档案尚未迁入新灵兽苑',
  pet_already_migrated: '已迁入新灵兽苑',
  pet_owner_realm_required: '主人境界不足',
  pet_unknown_instance: '找不到这只灵兽，请刷新',
  pet_in_battle: '战斗进行中，灵兽暂不可操作',
  pet_already_claimed: '已领取',
  pet_world_day_unavailable: '今日尚未开始，请稍后刷新',
  pet_join_sect_required: '需先拜入宗门',
  pet_species_locked: '该物种尚未解锁（主人筑基后开放）',
  pet_bag_full: '灵兽袋已满',
  pet_id_overflow: '灵兽编号已用尽',
  pet_starter_pending: '已有一只待领的初始灵兽',
  pet_starter_species: '初始灵兽只能在青狼、灵蛇、山猿中选择',
  pet_no_pending: '没有待领的灵兽',
  pet_terminal: '已达本篇顶峰（元婴中期）',
  pet_blood_bottleneck: '培养已满，需要血脉突破',
  pet_owner_phase_blocked: '灵兽等级超过本体，恐难驾驭，不可继续提升',
  pet_blood_full: '血脉已满',
  pet_training_incomplete: '本境界培养尚未圆满',
  pet_blood_incomplete: '血脉未满 100',
  pet_invalid_sacrifice: '所选祭材不合法',
  pet_aptitude_full: '该资质已是金色',
  pet_aptitude_realm_required: '主人境界不足以开启此项',
  pet_potential_active: '该潜能已激活',
  pet_potential_ineligible: '尚未满足潜能资格',
  pet_hunt_limit: '今日巡猎奖励次数已满',
  pet_stamina_insufficient: '精力不足',
  pet_hunt_reward_unavailable: '没有待领的巡猎奖励',
  pet_shop_limit: '已达今日限购',
  pet_protected: '锁定、出战或战斗中的灵兽不能被消耗',
  pet_qi_capacity: '灵气主池容量不足（需提升聚灵阵）',
  pet_qi_insufficient: '灵气主池余额不足',
  pet_stones_insufficient: '灵石不足',
  pet_materials_insufficient: '材料不足',
  pet_hunt_seed_required: '巡猎需要联机结算',
  inventory_full: '纳戒已满',
  stale_pet_price: '价格版本已更新，请重新确认',
  stale_pet_quote: '报价已变化，已刷新为最新状态，请重新确认',
  stale_pet_action: '状态已更新，请重新确认',
  invalid_pet_action: '操作无效',
  pet_confirmation_required: '此操作需要确认报价',
  pet_receipt_unconfirmed: '回执未能核实，服务器可能已经执行',
  legacy_pet_retired: '旧版灵兽契约已下架，新灵兽请在灵兽苑领养',
};
export const STALE_REASONS = new Set(['stale_pet_price', 'stale_pet_quote', 'stale_pet_action']);
export function petReason(code: string | null | undefined) {
  if (!code) return '';
  return REASONS[code] ?? code;
}

/**
 * 只有业务层明确拒绝（已知短码）才能断定“未提交、未扣费”。
 * 回执缺失、与请求对不上或其他未知消息，一律视为“结果未确认”。
 */
export function isDefiniteRejection(code: string | null | undefined) {
  return !!code && code !== 'pet_receipt_unconfirmed' && code in REASONS;
}

/** 提交前后对比用：取权威存档中的可见余额，不推算任何结算。 */
export type PetWalletSnapshot = Record<string, { label: string; value: number }>;
const WALLET_ITEMS = ['pet_coupon', 'pet_essence', 'pet_fragment', 'pet_marrow', 'pet_orb',
  ...PET_REALMS.map((r) => `pet_feed_${r}`), ...PET_REALMS.filter((r) => r !== 'yuanying').map((r) => `pet_break_${r}`)];
export function petWalletSnapshot(player: PlayerState): PetWalletSnapshot {
  const snap: PetWalletSnapshot = {
    stone: { label: '灵石', value: resourceUnits(player.resources.spiritStone) },
    qi: { label: '灵气主池', value: player.spiritQi },
    pets: { label: '灵兽数量', value: player.pets?.owned.length ?? 0 },
  };
  for (const id of WALLET_ITEMS) snap[id] = { label: itemName(id), value: countUnlockedItem(player, id) };
  return snap;
}
export function walletChanges(before: PetWalletSnapshot, after: PetWalletSnapshot) {
  return Object.entries(after).flatMap(([key, now]) => {
    const was = before[key]?.value ?? 0;
    return was === now.value ? [] : [{ key, label: now.label, before: was, after: now.value }];
  });
}


export const MILESTONE_NAMES = { join: '拜入宗门', foundation: '首次筑基', jindan: '首次结丹', yuanying: '首次元婴' } as const;

/** 仅已收录且主人已达对应境界的形态可查看详情。 */
export function unlockedPetForms(codex: readonly string[], ownerRealm: PlayerState['realm']['realmId']) {
  const realmIndex = PET_REALMS.indexOf(ownerRealm as PetRealm);
  return codex.filter(key => {
    const stage = Number(key.split(':')[1]);
    return stage >= 1 && stage <= 4 && realmIndex >= stage - 1;
  });
}
