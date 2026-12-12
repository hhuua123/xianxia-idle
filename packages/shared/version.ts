import release from './config/gameRelease.json';
import pkg from './package.json';

/** 共享库版本号（apps 首页与 /health 健康检查展示，验证 Monorepo 引用链路） */
export const SHARED_VERSION: string = pkg.version;

/** 影响结算、存档或可提交剧情结局的非兼容改动，前后端一起升此版本。 */
export const GAME_RULES_VERSION = release.rulesVersion;

/** 唯一允许缺省握手的历史基线。后续修改 rulesVersion 时不能一起修改。 */
export const LEGACY_GAME_RULES_VERSION = '0.2.0';
export function matchesGameRules(supplied: unknown, requireExplicit = false, expected = GAME_RULES_VERSION) {
  if (supplied === undefined && !requireExplicit) return expected === LEGACY_GAME_RULES_VERSION;
  return supplied === expected;
}
