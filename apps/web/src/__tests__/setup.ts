/**
 * 测试环境适配：Node 下无 window/localStorage，为 zustand persist
 * （v5 经 window.localStorage 访问存储）提供最小内存实现。
 * 仅测试用，不影响浏览器行为。
 */

import { vi } from 'vitest';

vi.mock('../stores/localWriter', () => ({
  canWriteLocalSave: () => true,
  usesIndexedLocalSave: () => false,
  requestLocalWriter: () => () => {},
  localWriterMessage: () => '本地存档写入暂不可用',
}));

const memory = new Map<string, string>();

const localStorageMock = {
  get length() {
    return memory.size;
  },
  key: (index: number) => Array.from(memory.keys())[index] ?? null,
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, value);
  },
  removeItem: (key: string) => {
    memory.delete(key);
  },
  clear: () => {
    memory.clear();
  },
};

(globalThis as Record<string, unknown>).localStorage = localStorageMock;
(globalThis as Record<string, unknown>).window = globalThis;

// Browser presentation events use a real EventTarget while store tests remain DOM-free.
const presentationEvents = new EventTarget();
Object.assign(window, {
  addEventListener: presentationEvents.addEventListener.bind(presentationEvents),
  removeEventListener: presentationEvents.removeEventListener.bind(presentationEvents),
  dispatchEvent: presentationEvents.dispatchEvent.bind(presentationEvents),
});
