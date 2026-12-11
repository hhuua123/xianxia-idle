import { useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { signOut } from '../../services/accountSession';
import { syncClient } from '../../services/syncClient';
import { useGameStore } from '../../stores/gameStore';
import { ScrollCard, SealButton } from '../game';
import { CreateRolePanel } from './CreateRolePanel';
import { LoginPanel } from './LoginPanel';
import './account.css';

/**
 * 纯云端关卡：未登录 → 登录页；未创角 → 创角页；云端存档未到 → 读取页；之后才进入游戏。
 * 登录失效时退回登录页，原队列保留，同一账号重新登录后继续同步。
 */
export function AccountGate({ children }: { children: ReactNode }) {
  const view = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const loaded = useGameStore((s) => s.clockAtMs > 0);
  const dark = useGameStore((s) => s.isDark);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  const stage = !view.online || view.needsReauth ? 'login' : !view.profile ? 'role' : !loaded ? 'loading' : 'game';
  if (stage === 'game') return <>{children}</>;
  return (
    <main className={`gate-shell is-${stage}`} aria-busy={view.busy || undefined}>
      <div className="gate-backdrop" aria-hidden="true" />
      {stage === 'login' ? <LoginPanel key="login" /> : stage === 'role' ? <CreateRolePanel key={view.username} /> : (
        <div className="gate-stage">
          <ScrollCard variant="jade" className="gate-card gate-loading" role="status" aria-live="polite">
            <span className="gate-loading-mark" aria-hidden="true" />
            <p className="gate-loading-text">{view.needsUpdate ? '需要更新客户端后才能继续修行' : view.message || '正在读取云端存档'}</p>
            {!view.busy && !view.needsUpdate && (
              <SealButton variant="jade" onClick={() => void syncClient.syncNow()}>重新连接</SealButton>
            )}
            <SealButton variant="ink" disabled={view.busy} onClick={() => void signOut().catch(() => syncClient.logout())}>
              退出登录
            </SealButton>
          </ScrollCard>
        </div>
      )}
    </main>
  );
}
