import { useSyncExternalStore } from 'react';
import { applyUpdate, checkUpdate, useHotUpdate } from '../../services/hotUpdate';
import { syncClient } from '../../services/syncClient';
import { SealButton } from '../game';

export function UpdateControls({ login = false, disabled = false }: { login?: boolean; disabled?: boolean }) {
  const release = useHotUpdate();
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const { ready, phase, notice, error } = release;
  const locked = disabled || sync.busy || phase !== 'idle';
  if (!release.enabled && !error) return login
    ? <p className="gate-footnote">进度只保存在云端 · v{release.current}</p> : null;
  return (
    <section className="game-update" aria-label="游戏更新">
      <div className="game-update-copy">
        <span>游戏 v{release.current} · 客户端 v{release.shell}</span>
        <div role="status" aria-live="polite">
          {phase === 'applying' ? '正在保存并重新载入…' : phase === 'checking' ? '正在检查并下载更新…' :
            ready ? <strong>v{ready} 已就绪，下次启动自动生效</strong> :
            notice || (login ? '进度只保存在云端' : '后台自动检查更新')}
        </div>
        {sync.needsUpdate && sync.pending > 0 && <div>保留 {sync.pending} 项待办，更新后核对云端进度</div>}
        {error && <div className="game-update-error" role="alert">{error}</div>}
      </div>
      {release.enabled && <div className="game-update-actions">
        {ready && <SealButton disabled={locked} variant="jade" onClick={() => void applyUpdate()}>更新并重载</SealButton>}
        {(!ready || error || sync.needsUpdate) &&
          <SealButton disabled={locked} variant="ink" onClick={() => void checkUpdate()}>检查更新</SealButton>}
      </div>}
    </section>
  );
}
