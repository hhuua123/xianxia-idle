import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// 剧情工具栏与背景音乐共用的设备偏好，独立于角色存档。
export const useAudioSettings = create<{ muted: boolean; toggleMute: () => void }>()(
  persist(
    (set) => ({
      muted: false,
      toggleMute: () => set(({ muted }) => ({ muted: !muted })),
    }),
    { name: 'xianxia-audio-settings' },
  ),
);
