import { CHECKIN_REWARDS, MAKEUP_COST, MAKEUP_LIMIT } from '../config/checkin';
import type { SystemState } from './systemEffects';
export { MAKEUP_COST, MAKEUP_LIMIT };

// 日序已包含游戏时区偏移，直接在 UTC 上读取年月日，避免设备时区二次偏移。
export function checkinMonth(day: number) {
  const date = new Date(day * 86_400_000);
  const year = date.getUTCFullYear(), month = date.getUTCMonth() + 1;
  const start = day - date.getUTCDate() + 1;
  const length = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const offset = (new Date(start * 86_400_000).getUTCDay() + 6) % 7;
  return { year, month, start, length, offset };
}

export function checkinCalendar(sys: SystemState) {
  const today = sys.daily.day;
  const month = checkinMonth(today);
  const signed = new Set(sys.checkinDays);
  if (sys.daily.checkin) signed.add(today);
  const days = CHECKIN_REWARDS.slice(0, month.length).map((reward, i) => ({
    day: month.start + i, date: i + 1, reward, claimed: signed.has(month.start + i),
  }));
  return { ...month, today, days, remaining: MAKEUP_LIMIT - (sys.daily.makeups ?? 0) };
}
