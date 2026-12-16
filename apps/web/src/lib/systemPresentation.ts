/** 系统（随身天机）界面文案、图标与引导推导。只做展示，不参与结算。 */
import {
  effectiveSystemStat, ITEM_CONFIG, REALMS, SYSTEM_CONFIG, getSubsystem, getSystemItem, getSystemTier,
  type PlayerState, type SubsystemConfig, type SystemDrawResult, type SystemTaskConfig, type SystemTierId,
} from '@xianxia/shared';
import type { TabId } from '../stores/gameStore';

/**
 * 美术资产登记：交付后把对应项改为文件路径（相对 /assets/system/）。
 * 为 null 时界面使用内置的纹样与字符徽记，不会请求不存在的文件。
 */
export const SYSTEM_ART: Record<string, string | null> = {
  sprite: 'sprite_idle.webp',
  spriteTalk: 'sprite_talk.webp',
  backdrop: 'backdrop.webp',
  panelFrame: 'panel_frame.webp',
  cornerOrnament: 'corner_cloud.webp',
  cardBack: 'card_back.webp',
  fragment: 'fragment.webp',
  chestClosed: 'chest_closed.webp',
  chestOpen: 'chest_open.webp',
  currencyGold: 'point_gold.webp',
  currencyCyan: 'point_cyan.webp',
  currencyRed: 'point_red.webp',
  systemExp: 'system_exp.webp',
  taskPoint: 'task_point.webp',
  claimCard: 'claim_card.webp',
  bloodChest: 'blood_chest.webp',
  artifactChest: 'artifact_chest.webp',
  poolBronze: 'pool_bronze.webp',
  poolIron: 'pool_iron.webp',
  poolSilver: 'pool_silver.webp',
  poolGold: 'pool_gold.webp',
  poolAmethyst: 'pool_amethyst.webp',
  poolPlatinum: 'pool_platinum.webp',
  poolDiamond: 'pool_diamond.webp',
  emblem_cave_farm: 'emblem_cave_farm.webp',
  emblem_cave_forest: 'emblem_cave_forest.webp',
  emblem_cave_garden: 'emblem_cave_garden.webp',
  emblem_cave_mine: 'emblem_cave_mine.webp',
  emblem_qi_aid: 'emblem_qi_aid.webp',
  emblem_enhance_aid: 'emblem_enhance_aid.webp',
  emblem_pet_blood: 'emblem_pet_blood.webp',
  emblem_artifact_aid: 'emblem_artifact_aid.webp',
  emblem_sect_aid: 'emblem_sect_aid.webp',
  emblem_atk: 'emblem_atk.webp',
  emblem_hp: 'emblem_hp.webp',
  emblem_pdef: 'emblem_pdef.webp',
  emblem_mdef: 'emblem_mdef.webp',
  emblem_tribulation: 'emblem_tribulation.webp',
  emblem_alchemy: 'emblem_alchemy.webp',
  emblem_tasks: 'emblem_tasks.webp',
  emblem_shop: 'emblem_shop.webp',
};
export const systemArt = (key: string) => {
  const file = SYSTEM_ART[key];
  return file ? `/assets/system/${file}` : null;
};

/** 素材未到时的字符徽记。 */
export const SUBSYSTEM_GLYPH: Record<string, string> = {
  cave_farm: '田', cave_forest: '林', cave_garden: '药', cave_mine: '矿', qi_aid: '炁',
  enhance_aid: '淬', pet_blood: '血', artifact_aid: '宝', sect_aid: '宗',
  atk: '锋', hp: '元', pdef: '甲', mdef: '罡', tribulation: '劫', alchemy: '丹',
};
export const POOL_GLYPH: Record<string, string> = {
  bronze: '铜', iron: '铁', silver: '银', gold: '金', amethyst: '晶', platinum: '铂', diamond: '钻',
};

export const tierName = (tier: SystemTierId) => `${getSystemTier(tier)?.name ?? ''}阶`;

const REASONS: Record<string, string> = {
  system_day_pending: '天机尚未校准，请稍候再试',
  system_checked_in: '该日已签到',
  checkin_date_invalid: '日期已变更，请重新选择',
  makeup_limit: '今日补签次数已用完',
  makeup_fate: '仙缘不足，无法补签',
  unknown_subsystem: '未知的子系统',
  subsystem_max_tier: '此子系统已至川国可达的最高阶',
  subsystem_level_required: '需先将当前阶升至满级',
  insufficient_fragments: '碎片不足五枚',
  invalid_system_action: '操作参数无效',
  subsystem_closed: '子系统尚未开启',
  subsystem_max_level: '已至满级，可凭下一阶碎片晋阶',
  insufficient_system_exp: '系统经验不足',
  subsystem_locked: '尚未满足使用条件',
  claim_card_unavailable: '今日次数卡已用满或无卡可用',
  system_claimed: '今日已领取',
  system_claim_empty: '当前没有可领取的数量',
  system_overflow_full: '仓中已达溢出上限（两倍仓容）',
  invalid_system_pick: '请选择要领取的物品',
  invalid_seed: '天机紊乱，请重试',
  system_pool_locked: '此抽奖尚未开放',
  system_draw_limit: '今日抽取次数已达上限',
  insufficient_system_points: '系统点不足，可前往系统回收兑换',
  system_pool_empty: '此抽奖已无可出之物',
  system_recycle_closed: '当前境界无法回收此物',
  insufficient_cultivation: '修为余额不足',
  insufficient_currency: '灵石不足',
  system_item_missing: '没有可开启的宝箱',
  system_activity_short: '活跃度未达宝箱门槛',
  system_chest_claimed: '宝箱已领取',
  insufficient_task_points: '任务点不足',
  inventory_full: '纳戒已满，请先整理',
};
export const systemReasonText = (reason: string) => REASONS[reason] ?? '系统暂无法响应此操作';

export const itemLabel = (id: string) => ITEM_CONFIG.items.find((i) => i.id === id)?.name ?? id;

export function drawResultLabel(r: SystemDrawResult) {
  if (r.type === 'fragment') return { title: `${getSubsystem(r.system)?.name ?? r.system}碎片`, sub: tierName(r.tier), tier: r.tier as SystemTierId | 'exp' | 'item' };
  if (r.type === 'exp') return { title: '系统经验', sub: `+${r.amount}`, tier: 'exp' as const };
  return { title: getSystemItem(r.item)?.name ?? r.item, sub: `×${r.count}`, tier: 'item' as const };
}

/** 当前等级与下一等级的效果描述。 */
export function effectText(realm: PlayerState['realm']['realmId'], sub: SubsystemConfig, tier: SystemTierId, level: number): string {
  const e = sub.tiers[tier];
  if (!e) return '';
  const v = (c?: readonly [number, number]) => (c ? c[0] + c[1] * (level - 1) : 0);
  const pct = (n: number) => `${Math.round(n * 100) / 100}%`;
  switch (sub.kind) {
    case 'cave': return `${sub.resourceName}每轮产出 +${pct(v(e.outputPct))}；每日领取仓容 ${pct(v(e.claimPct))}`;
    case 'qi': return `灵气每轮产出 +${pct(v(e.outputPct))}；每日领取灵气池上限的 ${pct(v(e.claimPct))}`;
    case 'pick': return `每日择一领取 ${Math.floor(v(e.amount))} 份`;
    case 'contribution': return `每日领取宗门贡献 ${Math.floor(v(e.amount))}`;
    case 'stat': return `${sub.stat === 'attack' ? '攻击' : sub.stat === 'health' ? '生命' : sub.stat === 'physicalResist' ? '物抗' : '仙抗'} +${effectiveSystemStat(realm, v(e.stat), sub.stat)}`;
    case 'tribulation': return `渡劫成功率 +${pct(v(e.ratePct))}`;
    case 'alchemy': return `炼丹材料消耗 −${pct(v(e.discountPct))}（向下取整）`;
  }
}

/** 子系统是否在川国可获得（出现在已开放世界层的抽奖中）。 */
export function obtainableTiers(state: PlayerState, subId: string): SystemTierId[] {
  const tiers = new Set<SystemTierId>();
  for (const pool of SYSTEM_CONFIG.pools) {
    if (!pool.worldLayers.includes(state.worldLayer)) continue;
    for (const e of pool.entries) if (e.type === 'fragment' && e.system === subId) tiers.add(e.tier);
  }
  return [...tiers];
}

/** 碎片出自哪一档抽奖。 */
export function fragmentSource(subId: string, tier: SystemTierId) {
  return SYSTEM_CONFIG.pools.find((p) => p.entries.some((e) => e.type === 'fragment' && e.system === subId && e.tier === tier));
}

/** 日常任务的“前往”目的地。 */
export function taskDestination(task: SystemTaskConfig): { tab?: TabId; panel?: 'draw' | 'recycle' | 'resource' } | null {
  switch (task.kind) {
    case 'checkin': return null;
    case 'draw': return { panel: 'draw' };
    case 'recycle': return { panel: 'recycle' };
    case 'claim': return { panel: 'resource' };
    case 'sectSalary': case 'sectBounty': case 'sectRetreat': case 'wending': return { tab: 'sect' };
    case 'wanderer': return { tab: 'market' };
    case 'explore': case 'sweep': case 'xuanlu': case 'dailyRealm': case 'sumeru': return { tab: 'map' };
    case 'counter':
      switch (task.counter) {
        case 'gongfa': return { tab: 'skills' };
        case 'cave': return { tab: 'cave' };
        case 'roots': return { tab: 'roots' };
        case 'alchemy': case 'forging': return { tab: 'sect' };
        case 'enhance': return { tab: 'inventory' };
        default: return null;
      }
  }
}

const STAGE_GUIDE: Record<string, { motto: string; steps: string[] }> = {
  mortal: { motto: '宿主初入仙途，凡躯亦可问道。', steps: ['测定灵根，知晓先天亲和', '静坐修炼，积攒修为踏入锻体', '每日首个十连免费，切莫错过'] },
  body: { motto: '锻体打熬肉身，根基越稳，日后越远。', steps: ['洞府已开，派遣灵仆营生', '研习通用功法，配好出战招式', '集齐五枚碎片即可开启子系统'] },
  qi: { motto: '练气入门，宗门、灵根、秘境，一样不可少。', steps: ['拜入川国六大门派，领取俸禄与悬赏', '培养灵根、升级聚灵阵', '探索秘境，积攒灵石与装备'] },
  foundation: { motto: '筑基既成，丹器两道就此开启。', steps: ['丹房炼丹、炼器房打造装备', '问鼎碑、玄炉秘境每日登临', '强化装备，为金丹之劫备足底蕴'] },
  jindan: { motto: '金丹大道，七境洞天与须弥渡已为宿主敞开。', steps: ['挑战七境洞天、须弥渡镇压', '赤铁抽奖：绿阶灵气援助与渡劫堪破', '备足凝婴丹，冲击元婴'] },
  yuanying: { motto: '元婴老怪，川国已难有敌手。', steps: ['晋升宗门长老，登顶问鼎碑', '把赤铁子系统全部升满', '筹备前往大晋'] },
};

/** 系统引导：境界总纲 + 依据存档推导的待办提醒。 */
export function systemGuidance(state: PlayerState) {
  const guide = STAGE_GUIDE[state.realm.realmId] ?? STAGE_GUIDE.mortal;
  const realmName = REALMS.find((r) => r.id === state.realm.realmId)?.name ?? '';
  const alerts: string[] = [];
  const rank = REALMS.findIndex((r) => r.id === state.realm.realmId);
  if (!state.spiritRoots.affinity.length && rank >= 0) alerts.push('灵根尚未测定');
  if (rank >= REALMS.findIndex((r) => r.id === 'qi') && !state.sect.currentSectId) alerts.push('尚未拜入宗门');
  return { realmName, ...guide, alerts };
}
