/**
 * 战斗相关类型与规则插件钩子（为大晋篇预留的核心扩展接口）。
 *
 * Phase 1 仅固化 CombatRuleHook 生命周期契约与占位类型，
 * Phase 2 实装轻策略回合战斗时填充完整字段。
 * 川国篇使用默认空钩子列表；大晋篇上线剑意、布阵、御兽协同等流派时，
 * 直接通过注册对应 CombatRuleHook 注入新机制，无需重构战斗引擎。
 */

/** 战斗上下文：回合数等全局信息（Phase 2 细化） */
export interface CombatContext {
  /** 当前回合数（从 1 起） */
  turn: number;
}

/** 参战单位（玩家、灵兽、妖兽等；Phase 2 细化属性字段） */
export interface CombatUnit {
  /** 单位唯一标识 */
  id: string;
}

/** 出战招式定义（Phase 2 细化神识消耗、伤害、增益等字段） */
export interface SkillDef {
  /** 招式配置 ID（对应 config/skills.json） */
  id: string;
}

/** 战斗规则插件：实现任一生命周期回调即可介入战斗判定 */
export interface CombatRuleHook {
  id: string;
  onBattleStart?(ctx: CombatContext): void;
  onTurnStart?(ctx: CombatContext, actor: CombatUnit): void;
  onBeforeSkillCast?(ctx: CombatContext, actor: CombatUnit, skill: SkillDef): void;
  onAfterDamage?(ctx: CombatContext, attacker: CombatUnit, target: CombatUnit, dmg: number): void;
  onTurnEnd?(ctx: CombatContext): void;
}

/** 川国篇使用默认空钩子列表（保持轻策略机制纯净） */
export const EMPTY_COMBAT_RULE_HOOKS: CombatRuleHook[] = [];
