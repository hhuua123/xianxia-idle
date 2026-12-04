import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import {
  applyTimeTick,
  createInitialPlayerState,
  applyDailyStaminaReset,
  getMapDayKey,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { startLocalClock } from '../stores/localClock';
import { readLocalSave } from '../stores/localSave';
const now = 1800000000000;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  localStorage.clear();
  useGameStore.getState().resetPlayer();
  useGameStore.setState({ booted: false });
});
afterEach(() => vi.useRealTimers());
it.each([2, 6, 24, 72])(
  '后台%ih：定时器运行也不拆分离线；pagehide不覆盖锚点；恢复仅结算一次',
  (hours) => {
    let visible = true;
    const visibilityEvents = new EventTarget(),
      pageEvents = new EventTarget();
    const stop = startLocalClock(useGameStore.getState, {
      isVisible: () => visible,
      visibilityEvents,
      pageEvents,
    });
    vi.advanceTimersByTime(1000);
    visible = false;
    visibilityEvents.dispatchEvent(new Event('visibilitychange'));
    const before = useGameStore.getState().player;
    vi.advanceTimersByTime(hours * 3600000);
    expect(useGameStore.getState().player).toBe(before);
    pageEvents.dispatchEvent(new Event('pagehide'));
    expect(readLocalSave().save?.savedAtMs).toBe(now + 1000);
    visible = true;
    visibilityEvents.dispatchEvent(new Event('visibilitychange'));
    const resumed = useGameStore.getState();
    expect(resumed.offlineSummary?.appliedSeconds).toBe(Math.min(hours, 24) * 3600);
    expect(resumed.offlineSummary?.capped).toBe(hours > 24);
    const expected = applyTimeTick(before, hours * 3600);
    expect(resumed.player).toEqual(
      applyDailyStaminaReset(expected.nextState, getMapDayKey(Math.floor(Date.now() / 1000))),
    );
    expect(resumed.offlineSummary).toEqual(expected.summary);
    pageEvents.dispatchEvent(new Event('pageshow'));
    expect(useGameStore.getState().player.age).toBe(resumed.player.age);
    stop();
    vi.advanceTimersByTime(10000);
    expect(useGameStore.getState().player.age).toBe(resumed.player.age);
  },
);
it('在线每五秒保存，隐藏时保存不足五秒的进度；重复隐藏不结算', () => {
  let visible = true;
  const visibilityEvents = new EventTarget(),
    pageEvents = new EventTarget();
  const stop = startLocalClock(useGameStore.getState, {
    isVisible: () => visible,
    visibilityEvents,
    pageEvents,
  });
  vi.advanceTimersByTime(5000);
  expect(readLocalSave().save?.savedAtMs).toBe(now + 5000);
  vi.advanceTimersByTime(500);
  visible = false;
  visibilityEvents.dispatchEvent(new Event('visibilitychange'));
  expect(readLocalSave().save?.pendingMs).toBe(500);
  vi.advanceTimersByTime(20000);
  visibilityEvents.dispatchEvent(new Event('visibilitychange'));
  expect(readLocalSave().save?.savedAtMs).toBe(now + 5500);
  stop();
});

it.each(['paused', 'closed'])(
  '隐藏后%s：完整离开区间只结算一次，资源/寿元/奇遇/毫秒余量保持一致',
  (mode) => {
    let visible = true;
    const visibilityEvents = new EventTarget(),
      pageEvents = new EventTarget();
    let stop = startLocalClock(useGameStore.getState, {
      isVisible: () => visible,
      visibilityEvents,
      pageEvents,
    });
    useGameStore.getState().preset('balanced');
    vi.advanceTimersByTime(1500);
    visible = false;
    visibilityEvents.dispatchEvent(new Event('visibilitychange'));
    const before = useGameStore.getState().player;
    const hiddenAt = Date.now();
    if (mode === 'closed') {
      vi.setSystemTime(hiddenAt + 3600000);
      pageEvents.dispatchEvent(new Event('pagehide'));
      expect(readLocalSave().save?.savedAtMs).toBe(hiddenAt);
      stop();
      // 模拟新页面内存状态，从保存的离开锚点恢复，而不是消费 pagehide 时间。
      useGameStore.setState({
        player: createInitialPlayerState(),
        booted: false,
        offlineSummary: null,
      });
    }
    vi.setSystemTime(hiddenAt + 72 * 3600000);
    visible = true;
    if (mode === 'closed')
      stop = startLocalClock(useGameStore.getState, {
        isVisible: () => visible,
        visibilityEvents,
        pageEvents,
      });
    else visibilityEvents.dispatchEvent(new Event('visibilitychange'));
    const expected = applyTimeTick(before, 72 * 3600),
      resumed = useGameStore.getState();
    expect(resumed.player).toEqual(
      applyDailyStaminaReset(expected.nextState, getMapDayKey(Math.floor(Date.now() / 1000))),
    );
    expect(resumed.offlineSummary).toEqual(expected.summary);
    expect(resumed.pendingMs).toBe(500);
    const summary = resumed.offlineSummary;
    pageEvents.dispatchEvent(new Event('pageshow'));
    visibilityEvents.dispatchEvent(new Event('visibilitychange'));
    expect(useGameStore.getState().player).toEqual(resumed.player);
    expect(useGameStore.getState().offlineSummary).toBe(summary);
    expect(readLocalSave().save?.pendingMs).toBe(500);
    stop();
  },
);

// These cases exercise roles created before the cultivation and Qi cutovers.
vi.hoisted(() => vi.stubEnv('VITE_CULTIVATION_BALANCE_EFFECTIVE_AT','2099-01-01T00:00:00Z'));
