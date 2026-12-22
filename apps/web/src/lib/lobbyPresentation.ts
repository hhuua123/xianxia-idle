import { moduleUnlocked } from '@xianxia/shared';
import {
  CULTIVATION_ROUND_MS,
  INITIAL,
  getBreakthroughStatus,
  getCultivationProgress,
  getCultivationStorageCap,
  getCultivationTutorial,
  type PlayerState,
} from '@xianxia/shared';

/** 十二月古称：一个名字同时给出季节与月份。仅供展示。 */
const MONTH_NAMES = [
  '孟春', '仲春', '季春',
  '孟夏', '仲夏', '季夏',
  '孟秋', '仲秋', '季秋',
  '孟冬', '仲冬', '季冬',
] as const;
const DIGITS = '零一二三四五六七八九';
const UNITS = ['', '十', '百', '千'] as const;

/** 1–9999 的中文小写数字（如 12 → 十二，105 → 一百零五）；越界回退阿拉伯数字。 */
export function chineseNumeral(n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 9999) return String(n);
  const digits = String(n).split('').map(Number);
  let out = '';
  let pendingZero = false;
  digits.forEach((d, i) => {
    const unit = UNITS[digits.length - 1 - i];
    if (d === 0) {
      pendingZero = out !== '';
      return;
    }
    if (pendingZero) out += '零';
    pendingZero = false;
    out += d === 1 && unit === '十' && out === '' ? '' : DIGITS[d];
    out += unit;
  });
  return out;
}

/**
 * 仙途纪年：由角色年龄相对开局年龄推导，纯展示，不参与任何结算。
 * 一游戏年 = 现实 2 小时，因此一个月约现实 10 分钟。
 */
export function formatJourneyCalendar(age: number, startAge: number = INITIAL.startAge) {
  const elapsed = Number.isFinite(age) ? Math.max(0, age - startAge) : 0;
  const yearIndex = Math.floor(elapsed);
  const month = Math.min(11, Math.floor((elapsed - yearIndex) * 12));
  return {
    year: yearIndex + 1,
    monthName: MONTH_NAMES[month],
    text: `仙途 第${chineseNumeral(yearIndex + 1)}年 · ${MONTH_NAMES[month]}`,
  };
}

/** 首页年龄只显示整岁，精确值放提示。 */
export function formatLobbyAge(age: number) {
  return { text: `${Math.floor(age)} 岁`, exact: `${age.toFixed(2)} 岁` };
}

/** 首页资源栏：数值为 0 的资源先不出现，获得后再显示。 */
export function visibleLobbyResources<T extends { value: number }>(resources: readonly T[]) {
  return resources.filter((r) => r.value > 0);
}

/** 修为环：与首页修为数值使用同一组余额与门槛。 */
export function cultivationGauge(player: PlayerState) {
  const progress = getCultivationProgress(player);
  const balance = BigInt(progress.balanceMicro);
  const threshold =
    player.numericVersion === 3
      ? progress.nextCostMicro === null ? null : BigInt(progress.nextCostMicro)
      : BigInt(getCultivationStorageCap(player));
  const ratio =
    threshold === null || threshold <= 0n
      ? 1
      : Number((balance >= threshold ? threshold : balance) * 10000n / threshold) / 10000;
  return {
    balance,
    threshold,
    ratio,
    full: threshold === null || balance >= threshold,
    perRoundMicro: BigInt(progress.effectivePerRoundMicro),
  };
}

/** 现实时长（展示用）：分钟以下合并为“不足一分钟”。 */
export function formatEta(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 60) return '不足 1 分钟';
  const minutes = Math.ceil(seconds / 60);
  if (minutes < 60) return `约 ${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `约 ${hours} 小时 ${rest} 分` : `约 ${hours} 小时`;
}

export function formatLifespan(age: number, cap: number) {
  return {
    text: `${Math.floor(age)} / ${Math.floor(cap)} 岁`,
    exact: `年龄 ${age.toFixed(2)} 岁 · 寿元上限 ${cap} 岁`,
    remaining: cap > 0 ? Math.max(0, Math.min(1, (cap - age) / cap)) : 0,
  };
}

export type GuideIcon = 'guide' | 'encounter';
export interface PathGuide {
  icon: GuideIcon;
  text: string;
  tone: 'normal' | 'ready' | 'warning';
}

/** 道途指引：始终给出一个明确的下一步。只读状态与共享引擎输出。 */
export function pathGuide(player: PlayerState): PathGuide {
  if (player.realm.realmId === 'mortal' && !(player.qiV2?.rootTested ?? (player.spiritRoots.fateRemark !== '')))
    return { icon: 'guide', text: '第一步：测灵根，窥探天机', tone: 'ready' };
  const pending = player.encounter.pending.length;
  if (pending > 0) return { icon: 'encounter', text: `有 ${pending} 桩机缘待你抉择`, tone: 'ready' };
  const status = getBreakthroughStatus(player);
  const tutorial = getCultivationTutorial(player);
  if (player.spiritEyes?.remainingMs) return {icon:'guide',text:'真灵重创，暂时无法渡劫或进入坊市',tone:'warning'};
  if (status.reason === 'tribulation_weakness')
    return {icon:'guide',text:'天劫余威未散，静养后再叩天关',tone:'warning'};
  if (status.ready && status.kind === 'realm-tribulation')
    return { icon: 'guide', text: '修为圆满，可择机渡劫', tone: 'ready' };
  if (status.ready)
    return { icon: 'guide', text: tutorial?.label ? `修为已足：${tutorial.label}` : '修为已足，可破境晋升', tone: 'ready' };
  if (status.kind === 'none' && status.reason === 'terminal_realm')
    return { icon: 'guide', text: '已至川国之巅，静待跨界之机', tone: 'normal' };
  if (player.cultivationRulesVersion === 2 && player.numericVersion === 3 &&
      getCultivationProgress(player).index === 0 && !player.sect.currentSectId && moduleUnlocked(player, 'sect'))
    return { icon: 'guide', text: '初入练气，可前往师门择宗', tone: 'ready' };
  const gauge = cultivationGauge(player);
  if (gauge.full) return { icon: 'guide', text: '修为已蓄满，静待破境', tone: 'normal' };
  if (gauge.perRoundMicro <= 0n || gauge.threshold === null)
    return { icon: 'guide', text: '气息停滞，修为暂无进益', tone: 'warning' };
  const rounds = (gauge.threshold - gauge.balance + gauge.perRoundMicro - 1n) / gauge.perRoundMicro;
  const seconds = Number(rounds) * (CULTIVATION_ROUND_MS / 1000);
  const label = tutorial ? '距本阶段圆满' : player.numericVersion === 3 ? '距下一层' : '距修为蓄满';
  return {
    icon: 'guide',
    text: `${label}${formatEta(seconds)}`,
    tone: player.injury.active ? 'warning' : 'normal',
  };
}

/**
 * 大厅底部唯一主操作的状态：只读共享引擎的突破判定，不另立规则。
 * - untested：凡人未测灵根；sect：初入练气且未入宗门；
 * - ready：可直接晋层/破境；tribulation：须渡劫；
 * - weak：渡劫失败虚弱中；terminal：已至终点；normal：修为未满，照常修炼。
 */
export type LobbyActionMode = 'untested' | 'sect' | 'ready' | 'tribulation' | 'weak' | 'terminal' | 'normal';
export function lobbyActionMode(player: PlayerState): LobbyActionMode {
  if (!(player.qiV2?.rootTested ?? (player.spiritRoots.fateRemark !== ''))) {
    if (player.realm.realmId === 'mortal') return 'untested';
  }
  const status = getBreakthroughStatus(player);
  if (status.ready) return status.kind === 'realm-tribulation' ? 'tribulation' : 'ready';
  if (player.cultivationRulesVersion === 2 && player.numericVersion === 3 &&
      getCultivationProgress(player).index === 0 && !player.sect.currentSectId && moduleUnlocked(player, 'sect'))
    return 'sect';
  if (status.reason === 'tribulation_weakness') return 'weak';
  if (status.reason === 'terminal_realm') return 'terminal';
  return 'normal';
}
