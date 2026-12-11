/**
 * 剧情调度：任何功能（开局、突破、地点首访……）调用 playStory 即可排队播放一段剧情。
 * 同一时间只播一段，其余排队；StoryHost 订阅这里并渲染画面。
 */
import { getStoryScript } from '@xianxia/shared';

export interface StoryRequest {
  storyId: string;
  /** 播完是否写入云端完成记录；预览（?story=）不写。 */
  record: boolean;
}

let queue: StoryRequest[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };

export function playStory(storyId: string, options: { record?: boolean } = {}) {
  if (!getStoryScript(storyId)) return false;
  if (queue.some((item) => item.storyId === storyId)) return true;
  queue = [...queue, { storyId, record: options.record ?? true }];
  emit();
  return true;
}

export const storyDirector = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  current: (): StoryRequest | null => queue[0] ?? null,
  finish() {
    queue = queue.slice(1);
    emit();
  },
  /** 退出登录或切换账号时清空，避免把上个账号的剧情带给下个账号。 */
  clear() {
    if (!queue.length) return;
    queue = [];
    emit();
  },
};
