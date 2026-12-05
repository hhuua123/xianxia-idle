import { describe, expect, it } from 'vitest';
import { INITIAL } from '@xianxia/shared';
import {
  chineseNumeral,
  formatJourneyCalendar,
  formatLobbyAge,
  visibleLobbyResources,
} from '../lib/lobbyPresentation';

describe('首页仙途纪年', () => {
  it('中文数字覆盖十位、百位与中间零', () => {
    expect([1, 10, 12, 20, 105, 110, 700, 1010].map(chineseNumeral)).toEqual([
      '一', '十', '十二', '二十', '一百零五', '一百一十', '七百', '一千零一十',
    ]);
    expect(chineseNumeral(0)).toBe('0');
    expect(chineseNumeral(1.5)).toBe('1.5');
  });

  it('以开局年龄为起点，一年十二个月古称', () => {
    const start = INITIAL.startAge;
    expect(formatJourneyCalendar(start).text).toBe('仙途 第一年 · 孟春');
    expect(formatJourneyCalendar(start + 0.5).text).toBe('仙途 第一年 · 孟秋');
    expect(formatJourneyCalendar(start + 0.9999).monthName).toBe('季冬');
    expect(formatJourneyCalendar(start + 11.25).text).toBe('仙途 第十二年 · 孟夏');
  });

  it('异常年龄不越界', () => {
    expect(formatJourneyCalendar(INITIAL.startAge - 3).text).toBe('仙途 第一年 · 孟春');
    expect(formatJourneyCalendar(Number.NaN).year).toBe(1);
  });
});

describe('首页数值', () => {
  it('年龄取整显示，精确值进提示', () => {
    expect(formatLobbyAge(16.97)).toEqual({ text: '16 岁', exact: '16.97 岁' });
  });

  it('数值为 0 的资源不出现，保持原顺序', () => {
    const list = [
      { id: 'qi', value: 3 },
      { id: 'stone', value: 0 },
      { id: 'fate', value: 1 },
    ];
    expect(visibleLobbyResources(list).map((r) => r.id)).toEqual(['qi', 'fate']);
  });
});

describe('大厅主操作状态', () => {
  it('凡人未测灵根时主操作是测灵根，测过之后照常修炼', async () => {
    const { createInitialPlayerState } = await import('@xianxia/shared');
    const { lobbyActionMode } = await import('../lib/lobbyPresentation');
    const player = createInitialPlayerState();
    expect(lobbyActionMode(player)).toBe('untested');
    player.spiritRoots.fateRemark = '金骨天成';
    if (player.qiV2) player.qiV2.rootTested = true;
    expect(['normal', 'ready']).toContain(lobbyActionMode(player));
  });
});
