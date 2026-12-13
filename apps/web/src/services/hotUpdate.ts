import { activateWebUpdate, checkWebUpdate } from './webUpdate';
import { GAME_RULES_VERSION } from '@xianxia/shared';
import { useSyncExternalStore } from 'react';
import { version } from '../../package.json';
import { tauriInvoke } from './deviceVault';
import { syncClient } from './syncClient';

interface Release {
  shell: string;
  current: string;
  ready: string | null;
  enabled: boolean;
  downloaded: number;
}
interface UpdateView extends Release {
  phase: 'idle' | 'checking' | 'applying';
  notice: string;
  error: string;
}

let view: UpdateView = {
  current: GAME_RULES_VERSION, shell: version, enabled: false, ready: null,
  phase: 'idle', notice: '', error: '', downloaded: 0,
};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const snapshot = () => view;
export const useHotUpdate = () => useSyncExternalStore(subscribe, snapshot);
function publish(patch: Partial<UpdateView>) {
  view = { ...view, ...patch };
  listeners.forEach(listener => listener());
}
function failure(e: unknown) {
  publish({ phase: 'idle', notice: '', error: e instanceof Error ? e.message : String(e) });
}

let lastCheck = -Infinity;
export async function checkUpdate(manual = true) {
  const invoke = tauriInvoke();
  if (!view.enabled || view.phase !== 'idle') return;
  lastCheck = performance.now();
  publish({ phase: 'checking', notice: '', error: '' });
  try {
    if (!invoke) {
      const ready = await checkWebUpdate();
      publish({ ready, phase: 'idle', notice: manual && !ready ? '已是最新版本' : '' });
      return;
    }
    const ticket = syncClient.managedUpdates && syncClient.isOnline()
      ? (await syncClient.rolloutTicket().catch(() => ({ticket:null}))).ticket : null;
    const release = await invoke<Release>('hot_update_check', { manual, ...(ticket && {ticket}) });
    publish({ ...release, phase: 'idle', notice: manual && !release.ready ? '已是最新版本' : '' });
  } catch (e) { failure(e); }
}

export async function applyUpdate() {
  const invoke = tauriInvoke();
  if (!view.enabled || !view.ready || view.phase !== 'idle') return;
  publish({ phase: 'applying', notice: '', error: '' });
  try {
    await syncClient.applyGameUpdate(invoke ? () => invoke<void>('hot_update_apply') : activateWebUpdate);
  } catch (e) { failure(e); }
}

/** Called only after React mounted. A broken JS bundle cannot acknowledge its trial. */
export function startHotUpdates() {
  const invoke = tauriInvoke();
  if (!invoke && (!import.meta.env.PROD || !window.isSecureContext || !('serviceWorker' in navigator) ||
      !document.querySelector('meta[name=game-worker]'))) return;
  let mounted = true;
  const boot = setTimeout(() => {
    if (!invoke) {
      publish({ enabled: true, shell: 'Web' });
      void checkUpdate(false);
      return;
    }
    void invoke<Release>('hot_update_boot').then(release => {
      if (!mounted) return;
      publish(release);
      void checkUpdate(false);
    }).catch(failure);
  }, 500);
  // Local signed manifests never go over the network. Look for new builds on
  // focus and once a minute without interrupting a fight or an in-flight write.
  const localFeed = !!invoke && import.meta.env.VITE_MAC_LOCAL_FEED === '1';
  const foreground = () => {
    if (document.visibilityState === 'visible' && performance.now() - lastCheck > (localFeed ? 10_000 : 300_000))
      void checkUpdate(false);
  };
  const interval = setInterval(foreground, localFeed ? 60_000 : 30 * 60_000);
  if (localFeed) window.addEventListener('focus', foreground);
  let checkedFor: number | null = null;
  const afterLogin = () => {
    const {playerNo, authenticated} = syncClient.getSnapshot();
    if (!playerNo) checkedFor = null;
    if (syncClient.managedUpdates && authenticated && playerNo && checkedFor !== playerNo && view.enabled && view.phase === 'idle') {
      checkedFor = playerNo;
      void checkUpdate(false);
    }
  };
  const unsubscribeView = subscribe(afterLogin);
  const unsubscribe = syncClient.subscribe(() => {
    afterLogin();
    if (syncClient.getSnapshot().needsUpdate && !view.ready && performance.now() - lastCheck > 30_000)
      void checkUpdate(false);
  });
  document.addEventListener('visibilitychange', foreground);
  return () => {
    mounted = false;
    clearTimeout(boot);
    clearInterval(interval);
    if (localFeed) window.removeEventListener('focus', foreground);
    document.removeEventListener('visibilitychange', foreground);
    unsubscribeView();
    unsubscribe();
  };
}
