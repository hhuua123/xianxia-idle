import { useEffect } from 'react';
import { createStore } from 'zustand/vanilla';
import { useAudioSettings } from '../stores/audioSettings';
import type { MusicLoop, Track } from './score';
import workerUrl from './musicWorker.ts?worker&url';

// 同一场试炼可能同时挂着试炼页、战报和回放。只在最后一层退出后还原场景。
const scenes = createStore(() => ({ travel: 0, battle: 0 }));
export function useMusicScene(scene: 'travel' | 'battle' | false) {
  useEffect(() => {
    if (!scene) return;
    scenes.setState((s) => ({ [scene]: s[scene] + 1 }));
    return () => scenes.setState((s) => ({ [scene]: s[scene] - 1 }));
  }, [scene]);
}

function currentTrack(): Track {
  const { battle, travel } = scenes.getState();
  return battle ? 'battle' : travel ? 'travel' : 'quiet';
}

// 常规 Web、PWA 和桌面包均从同源加载。全量 COS 构建的入口需由本页
// 创建，再通过模块导入加载带哈希的跨域脚本。
function musicWorker() {
  if (!workerUrl.startsWith('https://') || new URL(workerUrl).origin === location.origin)
    return new Worker(workerUrl, { type: 'module' });
  const entry = URL.createObjectURL(
    new Blob([`import ${JSON.stringify(workerUrl)}`], { type: 'text/javascript' }),
  );
  try {
    return new Worker(entry, { type: 'module' });
  } finally {
    URL.revokeObjectURL(entry);
  }
}

const fade = 0.55;
type Playing = { track: Track; source: AudioBufferSourceNode; level: AudioParam; start: number };

// 只在真实操作后开启一条音乐总线。曲谱在独立线程按需渲染，循环交给音频设备。
export function startBackgroundMusic() {
  if (!window.AudioContext || !window.Worker) return;
  let context: AudioContext | undefined;
  let master: GainNode;
  let playing: Playing | undefined;
  let pending: { track: Track; worker: Worker } | undefined;
  let timer: number | undefined;
  let interacted = false;
  let suspended = false;
  let hidden = document.hidden;
  const offsets = { quiet: 0, travel: 0, battle: 0 };

  function cancelRender() {
    pending?.worker.terminate();
    pending = undefined;
  }

  function transition(ctx: AudioContext, track: Track, { left, right, sr }: MusicLoop) {
    const buffer = ctx.createBuffer(2, left.length, sr);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const gain = ctx.createGain();
    source.connect(gain).connect(master);
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(0, now).linearRampToValueAtTime(1, now + fade);
    source.start(now, offsets[track]);
    if (playing) {
      const old = playing;
      // 保存乐句位置，切回时不用再听开头，也无需缓存三整首 PCM。
      offsets[old.track] = (offsets[old.track] + now - old.start) % old.source.buffer!.duration;
      old.level.cancelScheduledValues(now);
      old.level.setValueAtTime(Math.min(1, (now - old.start) / fade), now);
      old.level.linearRampToValueAtTime(0, now + fade);
      old.source.stop(now + fade);
    }
    playing = { track, source, level: gain.gain, start: now };
  }

  function render(ctx: AudioContext, track: Track) {
    const worker = musicWorker();
    pending = { track, worker };
    worker.onmessage = ({ data }: MessageEvent<MusicLoop>) => {
      if (pending?.worker !== worker) return;
      cancelRender();
      if (track !== currentTrack()) return;
      try {
        transition(ctx, track, data);
      } catch {
        // 设备无法分配音频缓冲时保留原曲，后续操作可重试。
      }
    };
    worker.onerror = () => {
      if (pending?.worker === worker) cancelRender();
    };
    worker.postMessage(track);
  }

  function sync() {
    window.clearTimeout(timer);
    const { muted, musicVolume } = useAudioSettings.getState();
    if (!interacted || hidden || muted || !musicVolume) {
      cancelRender();
      if (context && !suspended) {
        suspended = true;
        master.gain.cancelScheduledValues(0);
        master.gain.value = 0;
        void context.suspend().catch(() => {});
      }
      return;
    }
    try {
      if (!context) {
        context = new AudioContext();
        master = context.createGain();
        master.gain.value = 0;
        master.connect(context.destination);
      }
      const ctx = context;
      // 暂停请求可能还在队列里，快速切回时也要排入恢复请求。
      if (suspended || ctx.state !== 'running') void ctx.resume().catch(() => {});
      suspended = false;
      master.gain.setTargetAtTime(musicVolume / 100, ctx.currentTime, 0.035);
      const track = currentTrack();
      if (pending?.track === track) return;
      cancelRender();
      if (playing?.track !== track) render(ctx, track);
    } catch {
      // 系统禁用音频或 Worker 时不影响游戏操作。
      cancelRender();
    }
  }

  function gesture() {
    interacted = true;
    if (context?.state !== 'running' || (!pending && playing?.track !== currentTrack())) sync();
  }
  function visibility(event: Event) {
    hidden = event.type === 'pagehide' || document.hidden;
    sync();
  }

  // 合并同一轮卸载和挂载，切换战报时不打断正在合成的曲目。
  const stopScene = scenes.subscribe(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(sync, currentTrack() === 'battle' ? 0 : 160);
  });
  const stopSettings = useAudioSettings.subscribe(sync);
  const events = ['click', 'keydown', 'touchend'];
  for (const event of events) window.addEventListener(event, gesture, true);
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', visibility);
  window.addEventListener('pageshow', visibility);
  return () => {
    stopScene();
    stopSettings();
    window.clearTimeout(timer);
    cancelRender();
    for (const event of events) window.removeEventListener(event, gesture, true);
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', visibility);
    window.removeEventListener('pageshow', visibility);
    void context?.close().catch(() => {});
  };
}
