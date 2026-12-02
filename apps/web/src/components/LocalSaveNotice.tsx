import { useState } from 'react';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import { ScrollModal, SealButton } from './game';

function downloadBackup(raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
  const download = document.createElement('a');
  download.href = url;
  download.download = '川国修仙录-本地存档备份.json';
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function LocalSaveNotice({ message, temporary }: { message: string | null; temporary: boolean }) {
  const [original, setOriginal] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const read = async (mode: 'export' | 'restart') => {
    setFeedback('');
    try {
      const raw = await useGameStore.getState().readRecovery();
      if (!raw) throw new Error();
      if (mode === 'export') {
        downloadBackup(raw);
        setFeedback('已请求下载原存档。');
      } else {
        setConfirmed(false);
        setOriginal(raw);
      }
    } catch { setFeedback('无法读取本地备份，请检查浏览器存储后重试。'); }
  };
  return <aside className="lobby-storage-message" aria-label="本地存档">
    {temporary && <strong className="lobby-temporary">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7.5v5m0 3v1" strokeLinecap="round" />
      </svg>
      临时进度 · 不保存
    </strong>}
    {message && <p role="alert">{message}</p>}
    {temporary && <>
      <div className="lobby-storage-actions">
        <SealButton variant="ink" onClick={() => read('export')}>导出原存档</SealButton>
        <SealButton variant="ink" onClick={() => read('restart')}>重新开始…</SealButton>
      </div>
      {!original && feedback && <p role="status">{feedback}</p>}
      <ScrollModal open={original !== null} title="确认重新开始" focusTitle closeLabel="取消"
        onClose={() => { if (!busy) setOriginal(null); }}>
        <p>游戏会先在本机持久备份原档及关联备份，再创建新角色。本页的临时进度会清空。你可以先导出一份下载文件。</p>
        <label className="lobby-recovery-confirm">
          <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.currentTarget.checked)} />
          我已了解并愿意创建新角色
        </label>
        {original && feedback && <p role="alert">{feedback}</p>}
        <SealButton disabled={!confirmed || busy} onClick={async () => {
          if (!original || !confirmed || busy) return;
          setFeedback('');
          setBusy(true);
          try {
            const result = await settledLocalAction(useGameStore.getState().resetPlayer(original));
            if (result.ok) setOriginal(null);
            else setFeedback(result.message);
          } finally { setBusy(false); }
        }}>{busy ? '正在保存备份' : '备份并创建新角色'}</SealButton>
      </ScrollModal>
    </>}
  </aside>;
}
