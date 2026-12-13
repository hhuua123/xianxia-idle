import { beforeEach, expect, it } from 'vitest';
import { configureFloatingScope, floatText, useFloatingText } from '../components/game/FloatingTextLayer';
import { useGameStore } from '../stores/gameStore';
beforeEach(() => {configureFloatingScope(()=>'default');useFloatingText.getState().clear();});
it('不为同步和普通操作回执飘字，保留实际收获、突破和失败提醒', () => {
  for (const text of ['同步中','处理中…','已记录','已同步','请求成功','装备已成功。','操作已确认','分配灵仆已成功！','装备强化请求成功','出售装备操作成功','法宝已保存','购买材料已成功。']) floatText(text);
  expect(useFloatingText.getState().entries).toHaveLength(0);
  for (const text of ['灵石 +25','突破成功','上传成功，设备缓存写入失败']) floatText(text);
  expect(useFloatingText.getState().entries.map(e=>e.text)).toEqual(['灵石 +25','突破成功','上传成功，设备缓存写入失败']);
});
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

it('空反馈不入队，相同提示去重，结束后同文案可以再次触发', () => {
  for (const empty of ['', '  ', null, undefined, false]) floatText(empty);
  expect(useFloatingText.getState().entries).toHaveLength(0);
  floatText('丹方已掌握');floatText('丹方已掌握');
  expect(useFloatingText.getState().entries).toHaveLength(1);
  const first=useFloatingText.getState().entries[0];
  useFloatingText.getState().remove(first.id);floatText('丹方已掌握');
  expect(useFloatingText.getState().entries).toHaveLength(1);
  expect(useFloatingText.getState().entries[0].id).not.toBe(first.id);
});
it('操作提示优先，自动修为飘字不能挤掉提示；长文案延长可读时间', () => {
  floatText('购得丹方');
  const first=useFloatingText.getState().entries[0];
  for(let n=0;n<20;n++)useFloatingText.getState().show(`修为 +${n}`,'jade',true);
  expect(useFloatingText.getState().entries).toEqual([first]);
  floatText('这是需要较长时间阅读的操作结果说明。'.repeat(8));
  expect(useFloatingText.getState().entries[1].duration).toBeGreaterThan(first.duration);
  expect(useFloatingText.getState().entries[1].duration).toBeLessThanOrEqual(6000);
});

it('旧展示层只清理旧归属，新存档的同文案不被去重或误清理', () => {
  let scope='old';configureFloatingScope(()=>scope);
  floatText('本地存档已重置');scope='new';floatText('本地存档已重置');
  useFloatingText.getState().clearScope('old');
  expect(useFloatingText.getState().entries.map(e=>[e.text,e.scope])).toEqual([['本地存档已重置','new']]);
});
it('新回执首次挂载可以播报，同一回执重挂载不重播，新回执仍可播报', () => {
  const first={};floatText('已售出 1 件','jade',first);
  useFloatingText.getState().remove(useFloatingText.getState().entries[0].id);
  floatText('已售出 1 件','jade',first);expect(useFloatingText.getState().entries).toHaveLength(0);
  floatText('已售出 1 件','jade',{});expect(useFloatingText.getState().entries).toHaveLength(1);
});
