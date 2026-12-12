import { useSyncExternalStore } from 'react';
import { syncClient } from '../services/syncClient';

/** 当前角色资料；创角前（或资料尚未拉到）返回空值。 */
export function usePlayerProfile() {
  const view = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  return view.profile;
}

export function usePlayerName(): string {
  return usePlayerProfile()?.displayName ?? '无名散修';
}
