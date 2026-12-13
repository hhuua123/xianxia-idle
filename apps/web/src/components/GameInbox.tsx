import { GameButton } from './game/GameButton';
import { ActionStatus } from './game/ActionStatus';
import { ActionNotice } from './game/ActionNotice';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Mail, MailOpen, Gift, RotateCw, Megaphone } from 'lucide-react';
import { getItemConfig, giftName, type InboxLetter } from '@xianxia/shared';
import { getInventoryArtwork } from '../lib/inventoryAssets';
import { syncClient } from '../services/syncClient';
import { ScrollModal, SealButton } from './game';
import './gameInbox.css';

export function GameInbox() {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  if (!status.authenticated || !status.profile || !syncClient.mailEnabled) return null;
  return (
    <Inbox
      key={status.generation + '-' + status.playerNo}
      syncing={status.busy}
      waiting={!!status.inboxAttention}
    />
  );
}
function Inbox({ syncing, waiting }: { syncing: boolean; waiting: boolean }) {
  const [open, setOpen] = useState(false);
  const [letters, setLetters] = useState<InboxLetter[]>([]);
  const [id, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const seq = useRef(0);
  const [loading, setLoading] = useState(false);
  const update = useCallback((mail: InboxLetter[]) => {
    setLetters(mail);
    syncClient.setInboxAttention(mail.some((l) => !l.readAt || (l.gifts.length > 0 && !l.claimedAt)));
  }, []);
  const refresh = useCallback(async () => {
    const request = ++seq.current;
    setLoading(true);
    try {
      const mail = await syncClient.getInbox();
      if (seq.current === request) update(mail);
    } catch {
      if (seq.current === request) setMessage('暂时无法收取来信，请稍后刷新');
    } finally {
      if (seq.current === request) setLoading(false);
    }
  }, [update]);
  useEffect(() => {
    if (open) void refresh();
    return () => {
      seq.current++;
    };
  }, [open, refresh]);
  const current = letters.find((l) => l.id === id);
  async function read(l: InboxLetter) {
    select(l.id);
    setMessage('');
    if (l.readAt) return;
    const request = seq.current;
    setBusy(true);
    try {
      const { readAt } = await syncClient.readLetter(l.id);
      if (seq.current === request) update(letters.map((row) => (row.id === l.id ? { ...row, readAt } : row)));
    } catch {
      setMessage('暂时无法标为已读，请重试');
    } finally {
      setBusy(false);
    }
  }
  async function claim(l: InboxLetter) {
    setBusy(true);
    setMessage('');
    try {
      await syncClient.claimLetter(l.id);
      setMessage('附件已收入云端存档');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : '请刷新后查看领取结果');
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  return (
    <>
      <GameButton skin="custom"
        type="button"
        className="inbox-trigger"
        aria-label="游戏邮箱"
        title={waiting ? '有未读邮件或待领附件' : '游戏邮箱'}
        onClick={() => {
          setOpen(true);
          select('');
          setMessage('');
        }}
      >
        <Mail size={21} />
        {waiting && <i />}
      </GameButton>
      <ScrollModal
        title="游戏邮箱"
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        closePosition="top-right"
        className="game-inbox"
      >
        <section className="inbox-panel">
          <header>
            <span>
              {letters.length} 封来信 · {letters.filter((l) => !l.readAt).length} 封未读
            </span>
            <GameButton skin="custom"
              disabled={busy || loading}
              onClick={() => {
                setMessage('');
                void refresh();
              }}
            >
              <RotateCw size={14} />
              收信
            </GameButton>
          </header>
          {loading && <ActionStatus waiting>收信中…</ActionStatus>}
          {!loading && !message && !letters.length && <p>山静云闲，暂无来信。</p>}
          {current ? (
            <article>
              <GameButton skin="custom"
                disabled={busy || loading}
                onClick={() => {
                  select('');
                  setMessage('');
                }}
              >
                ‹ 返回信笺
              </GameButton>
              <h3>{current.title}</h3>
              <small>传书 · {when(current.createdAt)}</small>
              <p>{current.body}</p>
              {!!current.gifts.length && (
                <div className="inbox-gifts">
                  {current.gifts.map((g) => {
                    const item = getItemConfig(g.id);
                    return (
                      <span key={g.id}>
                        {item ? (
                          <img src={getInventoryArtwork(item)} alt="" />
                        ) : g.id === 'spiritStone' ? (
                          <img src="/assets/lobby_v2/icons/stat_spirit_stone.png" alt="" />
                        ) : (
                          <Gift size={19} />
                        )}
                        {giftName(g.id)} × {g.quantity}
                      </span>
                    );
                  })}
                </div>
              )}
              <footer>
                <small>有效至 {when(current.expiresAt)}</small>
                {!!current.gifts.length && (
                  <SealButton
                    disabled={busy || loading || syncing || !!current.claimedAt}
                    onClick={() => void claim(current)}
                  >
                    {current.claimedAt ? '已领取' : busy ? '入账中…' : '领取附件'}
                  </SealButton>
                )}
              </footer>
            </article>
          ) : (
            letters.map((l) => (
              <GameButton skin="custom"
                type="button"
                disabled={busy || loading}
                className="inbox-row"
                key={l.id}
                onClick={() => void read(l)}
              >
                {l.kind === 'notice' ? (
                  <Megaphone size={22} />
                ) : l.readAt ? (
                  <MailOpen size={22} />
                ) : (
                  <Mail size={22} />
                )}
                <span>
                  <b>{l.title}</b>
                  <small>
                    {l.readAt ? '已读' : '未读'} · {when(l.createdAt)}
                  </small>
                </span>
                {!!l.gifts.length && <em>{l.claimedAt ? '已领取' : '待领取'}</em>}
              </GameButton>
            ))
          )}
          <ActionNotice message={message}/>
        </section>
      </ScrollModal>
    </>
  );
}
const when = (value: string) =>
  new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
