import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface AudioSettings {
  muted: boolean;
  toggleMute: () => void;
  musicVolume: number;
  setMusicVolume: (volume: number) => void;
}

// 设备偏好不进角色存档。静音作用于剧情、音乐和音效，单独将音乐调到 0 则保留音效。
export const useAudioSettings = create<AudioSettings>()(
  persist(
    (set) => ({
      muted: false,
      toggleMute: () => set(({ muted }) => ({ muted: !muted })),
      musicVolume: 30,
      setMusicVolume: (volume) => set({ musicVolume: Math.max(0, Math.min(100, Math.round(volume))) }),
    }),
    { name: 'xianxia-audio-settings' },
  ),
);
