import { useState, useSyncExternalStore } from 'react';
import { applyUpdate, checkUpdate, useHotUpdate } from '../../services/hotUpdate';
import { syncClient } from '../../services/syncClient';
import { SealButton } from '../game';

export function UpdateControls({ login = false, disabled = false }: { login?: boolean; disabled?: boolean }) {
  const release = useHotUpdate();
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const { ready, phase, notice, error } = release;
  const locked = disabled || sync.busy || phase !== 'idle';
  if (import.meta.env.DEV && location.origin==='http://localhost:5191' && !login &&
      !release.enabled && syncClient.managedUpdates && !syncClient.getApiBaseUrl()) {
    return <SandboxUpdateProbe />;
  }
  if (!release.enabled && !error) return login
    ? <p className="gate-footnote">进度只保存在云端 · v{release.current}</p> : null;
  return (
    <section className="game-update" aria-label="游戏更新">
      <div className="game-update-copy">
        <span>游戏 v{release.current} · {release.shell === 'Web' ? '网页版' : '客户端 v' + release.shell}</span>
        <div role="status" aria-live="polite">
          {phase === 'applying' ? '正在保存并重新载入…' : phase === 'checking' ? '正在检查并下载更新…' :
            ready ? <strong>{release.shell === 'Web' ? '新版' : 'v' + ready} 已就绪，下次启动自动生效</strong> :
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

// Only the isolated Web preview probes audience selection. The native shell alone installs signed content.
function SandboxUpdateProbe() {
  const [text,show]=useState('检查当前角色是否入选，仅查看清单');
  const [busy,setBusy]=useState(false);
  async function probe(){
    setBusy(true);
    try {
      const {ticket}=await syncClient.rolloutTicket();
      if(!ticket) return show('当前角色暂未入选推送');
      const result=await fetch('/api/updates/dev.json',{cache:'no-store',headers:{'X-Rollout-Ticket':ticket}});
      if(result.status===204) return show('当前无可用推送');
      if(!result.ok) throw Error();
      const manifest=JSON.parse((await result.json()).payload);
      show('已收到 v'+manifest.version+' 清单 · '+manifest.files.length+' 个文件，浏览器不安装');
    } catch { show('检查失败，请稍后重试') }
    finally { setBusy(false) }
  }
  return <section className="game-update" aria-label="游戏更新">
    <div className="game-update-copy"><span>本地沙盒 · 版本推送</span><div role="status">{text}</div></div>
    <div className="game-update-actions"><SealButton variant="ink" disabled={busy} onClick={()=>void probe()}>检查推送</SealButton></div>
  </section>;
}
