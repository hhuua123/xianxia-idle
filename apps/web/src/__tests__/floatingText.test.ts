import { beforeEach, expect, it } from 'vitest';
import { floatText, useFloatingText } from '../components/game/FloatingTextLayer';
import { useGameStore } from '../stores/gameStore';
beforeEach(() => useFloatingText.getState().clear());
it('飘字不改变玩家/存档，密集反馈有界，清理旧动画不会误删新反馈', () => {
  const player = useGameStore.getState().player;
  const saved = localStorage.getItem('xianxia-local-save-v1');
  floatText('灵根精进', 'jade');
  const expiredId = useFloatingText.getState().entries[0].id;
  for (let i = 0; i < 20; i++) floatText(`收获 ${i}`, 'gold');
  const current = useFloatingText.getState().entries;
  expect(current.length).toBeLessThanOrEqual(4);
  useFloatingText.getState().remove(expiredId);
  expect(useFloatingText.getState().entries).toEqual(current);
  expect(useGameStore.getState().player).toBe(player);
  expect(localStorage.getItem('xianxia-local-save-v1')).toBe(saved);
});
it('Store 支持三种语义反馈、移除单条及 clear 清空队列', () => {
  floatText('打坐修为');
  floatText('突破成功', 'gold');
  floatText('渡劫未成', 'cinnabar');
  expect(useFloatingText.getState().entries.map((e) => e.tone)).toEqual([
    'jade',
    'gold',
    'cinnabar',
  ]);
  const target = useFloatingText.getState().entries[1];
  useFloatingText.getState().remove(target.id);
  expect(useFloatingText.getState().entries.map((e) => e.text)).toEqual(['打坐修为', '渡劫未成']);
  useFloatingText.getState().clear();
  expect(useFloatingText.getState().entries).toEqual([]);
});
