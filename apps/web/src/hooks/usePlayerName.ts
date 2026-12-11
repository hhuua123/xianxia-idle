import { useSyncExternalStore } from 'react';
import { syncClient } from '../services/syncClient';

/** 当前角色道号；创角前（或资料尚未拉到）回落为“无名散修”。 */
export function usePlayerName(): string {
  const view = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  return view.profile?.displayName ?? '无名散修';
}
