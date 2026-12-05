/** 演出时钟：按“真实时间差 × 当前倍速”累加战斗时间。
 * 改速时先以旧档结算已经过的时间，余下按新档；暂停原因可叠加（手动、详情、后台）。 */
export class BattleClock {
  private gameAnchor = 0;
  private wallAnchor: number;
  private pausedFor = new Set<string>();

  constructor(private rateValue: number, private readonly wall: () => number = () => performance.now()) {
    this.wallAnchor = wall();
  }

  get rate() {
    return this.rateValue;
  }

  get paused() {
    return this.pausedFor.size > 0;
  }

  isPausedFor(reason: string) {
    return this.pausedFor.has(reason);
  }

  now(real = this.wall()) {
    return this.gameAnchor + (this.pausedFor.size ? 0 : Math.max(0, real - this.wallAnchor) * this.rateValue);
  }

  setRate(next: number) {
    if (!(next > 0) || next === this.rateValue) return;
    const real = this.wall();
    this.gameAnchor = this.now(real);
    this.wallAnchor = real;
    this.rateValue = next;
  }

  pause(reason: string) {
    if (this.pausedFor.has(reason)) return;
    const real = this.wall();
    this.gameAnchor = this.now(real);
    this.wallAnchor = real;
    this.pausedFor.add(reason);
  }

  resume(reason: string) {
    if (!this.pausedFor.delete(reason) || this.pausedFor.size) return;
    this.wallAnchor = this.wall();
  }

  /** 直接跳到某个战斗时刻（跳过、重看）。 */
  seek(gameTime: number) {
    this.gameAnchor = Math.max(0, gameTime);
    this.wallAnchor = this.wall();
  }
}

/** 一招动作的分段（占本招时长的比例）。与原型一致：起手、突进、落点亮名、命中、归位。 */
export const BEAT_PHASES = {
  windup: 0.11,
  label: 0.29,
  landing: 0.41,
  impact: 0.43,
  hold: 0.72,
  labelOff: 0.82,
  hitOff: 0.79,
} as const;

/** 1× 下的基础时长（毫秒）。只用于演出，不参与结算。 */
export const BEAT_TIMING = {
  intro: 550,
  strike: 1720,
  strikeReduced: 950,
  plain: 900,
  plainReduced: 700,
  assist: 760,
  gap: 570,
} as const;
