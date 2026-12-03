import { INITIAL } from '@xianxia/shared';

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
