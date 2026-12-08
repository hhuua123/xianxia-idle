import { ActionNotice, useActionNotice } from './game/ActionNotice';
import { useCallback, useEffect, useRef, useState } from 'react';
import { syncClient } from '../services/syncClient';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import { sameSaveIdentity, type LocalSaveIdentity, type LocalSaveProblem } from '../stores/localSave';
import { ScrollModal, SealButton } from './game';

function downloadBackup(raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const download = document.createElement('a');
  download.href = url;
  download.download = '川国修仙录-本地存档备份.json';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LocalSaveNotice({ message, problem, onRecovery }: {
  message: string | null;
  problem: LocalSaveProblem | null;
  onRecovery: (message: string) => void;
}) {
  const [original, setOriginal] = useState<{ raw: string; source: LocalSaveIdentity } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useActionNotice('');
  const [retryResult, setRetryResult] = useState<{ count: number; message: string } | null>(null);
  const restart = useRef<HTMLButtonElement>(null);
  const restoreRestartFocus = useCallback(() => restart.current?.focus(), []);
  const source = problem?.damaged;
  const open = !!original && sameSaveIdentity(original.source, source);
  useEffect(() => {
    if (original && !open) {
      setOriginal(null);
      setConfirmed(false);
    }
  }, [open, original]);
  const read = async (mode: 'export' | 'restart') => {
    if (!source || busy) return;
    setFeedback('');
    setRetryResult(null);
    setBusy(true);
    try {
      const result = await useGameStore.getState().readRecovery(source);
      if (!result.ok) { setFeedback(result.error); return; }
      if (mode === 'export') {
        downloadBackup(result.raw);
        setFeedback('已请求下载原存档。');
      } else {
        setConfirmed(false);
        setOriginal({ raw: result.raw, source });
      }
    } finally { setBusy(false); }
  };
  return <aside className="lobby-storage-message" aria-label="本地存档">
    {problem && <strong className="lobby-temporary">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5m0 3v1" strokeLinecap="round" />
      </svg>
      临时进度 · 不保存
    </strong>}
    <p role="alert">
      {message ?? problem?.error}
      {problem && !source && ' 当前为临时角色。此次失败期间，游戏未改写原存档。读回原存档后会接续原角色。'}
    </p>
    {problem && <>
      <div className="lobby-storage-actions">
        {source && <>
          <SealButton variant="ink" disabled={busy} onClick={() => read('export')}>导出原存档</SealButton>
          <SealButton ref={restart} variant="ink" disabled={busy} onClick={() => read('restart')}>重新开始…</SealButton>
        </>}
        <SealButton variant="ink" disabled={busy} onClick={async () => {
          setBusy(true);
          setOriginal(null);
          setFeedback('');
          try {
            const resumed = await useGameStore.getState().retryReadLocalSave();
            if (resumed) {
              setRetryResult(null);
              onRecovery(resumed === 'same-character' ? '已读回原存档，接续原角色。' : '已读取当前本地角色。');
            } else {
              const failed = useGameStore.getState().localSaveProblem;
              if (failed) setRetryResult((previous) => ({
                count: (previous?.count ?? 0) + 1,
                message: failed.damaged ? '原存档仍无法正常载入。' : '仍无法接续本地存档。',
              }));
            }
          } finally { setBusy(false); }
        }}>重试读取本地存档</SealButton>
      </div>
      <ActionNotice message={retryResult ? `第 ${retryResult.count} 次重试：${retryResult.message}` : ''} announceInitial={false}/>
      <ScrollModal open={open} title="确认重新开始" focusTitle closeLabel="取消" restoreFocus={restoreRestartFocus}
        onClose={() => { if (!busy) setOriginal(null); }}>
        <p>游戏会先在本机持久备份原档及关联备份，再创建新角色。本页的临时进度会清空。你可以先导出一份下载文件。</p>
        <label className="lobby-recovery-confirm">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.currentTarget.checked)} />
          我已了解并愿意创建新角色
        </label>

        <SealButton disabled={!confirmed || busy} onClick={async () => {
          if (!original || !confirmed || busy) return;
          setFeedback('');
          setBusy(true);
          try {
            const result = await settledLocalAction(useGameStore.getState().resetPlayer(original));
            if (result.ok || result.invalidated) setOriginal(null);
            if (!result.ok) setFeedback(result.message);
            else if (!syncClient.isOnline() && !useGameStore.getState().localSaveProblem) onRecovery(result.message);
          } finally { setBusy(false); }
        }}>{busy ? '正在保存备份' : '备份并创建新角色'}</SealButton>
      </ScrollModal>
    </>}
  </aside>;
}
