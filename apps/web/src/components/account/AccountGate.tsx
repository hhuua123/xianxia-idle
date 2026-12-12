import { UpdateControls } from './UpdateControls';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { signOut } from '../../services/accountSession';
import { syncClient } from '../../services/syncClient';
import { useGameStore } from '../../stores/gameStore';
import { ScrollCard, SealButton } from '../game';
import { CreateRolePanel } from './CreateRolePanel';
import { LoginPanel } from './LoginPanel';
import { parseStoryScript } from '@xianxia/shared';
import { StoryScene } from '../story/StoryScene';
import opening from '../story/opening.json';
import './account.css';

// 创角前没有存档，楔子只在本次创角流程中推进，不提交剧情记录。
const openingScript = parseStoryScript(opening);

function NewRole() {
  const [naming, setNaming] = useState(false);
  return naming ? <CreateRolePanel /> :
    <StoryScene script={openingScript} profile={null} onFinish={() => setNaming(true)} />;
}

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

  const stage = !view.online || view.needsReauth ? 'login' : view.needsUpdate ? 'loading' : !view.profile ? 'role' : !loaded ? 'loading' : 'game';
  if (stage === 'game') return <>{children}</>;
  return (
    <main className={`gate-shell is-${stage}`} aria-busy={view.busy || undefined}>
      <div className="gate-backdrop" aria-hidden="true" />
      {stage === 'login' ? <LoginPanel key="login" /> : stage === 'role' ? <NewRole key={view.username} /> : (
        <div className="gate-stage">
          <ScrollCard variant="jade" className="gate-card gate-loading" role="status" aria-live="polite">
            <span className="gate-loading-mark" aria-hidden="true" />
            <p className="gate-loading-text">{view.message || '正在读取云端存档'}</p>
            {view.needsUpdate && <>
              <UpdateControls />
              <SealButton variant="ink" disabled={view.busy} onClick={() => void syncClient.retryRules()}>重新核对规则</SealButton>
            </>}
            {!view.busy && !view.needsUpdate && (
              <SealButton variant="jade" onClick={() => void syncClient.syncNow()}>重新连接</SealButton>
            )}
            <SealButton variant="ink" disabled={view.busy || (view.needsUpdate && view.pending > 0)} onClick={() => void signOut().catch(() => undefined)}>
              退出登录
            </SealButton>
          </ScrollCard>
        </div>
      )}
    </main>
  );
}
