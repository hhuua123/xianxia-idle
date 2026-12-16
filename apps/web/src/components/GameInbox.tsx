import { GameButton } from './game/GameButton';
import { ActionStatus } from './game/ActionStatus';
import { ActionNotice } from './game/ActionNotice';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Mail, MailOpen, Gift, RotateCw, Megaphone } from 'lucide-react';
import {useGameStore} from '../stores/gameStore';
import {worldLetters, type WorldLetterId, getItemConfig, giftName, type InboxLetter } from '@xianxia/shared';
import { getInventoryArtwork } from '../lib/inventoryAssets';
import { syncClient } from '../services/syncClient';
import { ScrollModal, SealButton } from './game';
import './gameInbox.css';
import {EstateEntry} from './cave/Estate';

export function GameInbox() {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  if (!status.authenticated || !status.profile) return null;
  return (
    <Inbox
      key={status.generation + '-' + status.playerNo}
      syncing={status.busy}
      waiting={!!status.inboxAttention}
    />
  );
}
function Inbox({ syncing, waiting }: { syncing: boolean; waiting: boolean }) {
  const player=useGameStore(s=>s.player);
  const personal=worldLetters(player);
  const [category,filter]=useState('全部');
  const enabled=syncClient.mailEnabled;
  const [open, setOpen] = useState(false);
  const [letters, setLetters] = useState<InboxLetter[]>([]);
  const [id, select] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const seq = useRef(0);
  const initialCheck=useRef(true);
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
    if (enabled && (open||initialCheck.current))void refresh();
    initialCheck.current=false;
    return () => {
      if(!open)initialCheck.current=true;
      seq.current++;
    };
  }, [open, enabled, refresh]);
  const current = letters.find((l) => l.id === id);
  const story=personal.find(l=>l.id===id);
  const unread=personal.filter(l=>!l.read).length+letters.filter(l=>!l.readAt).length;
  const attention=waiting||personal.some(l=>!l.read);
  const rows=[
    ...personal.map(l=>({id:l.id,title:l.title,kind:l.kind,sender:l.sender,read:l.read,world:l.id,remote:null})),
    ...letters.map(l=>({id:l.id,title:l.title,kind:'系统邮件',sender:(l.kind==='notice'?'公告':'传书')+' · '+when(l.createdAt),read:!!l.readAt,world:null,remote:l})),
  ].filter(l=>category==='全部'||l.kind===category).sort((a,b)=>Number(a.read)-Number(b.read));
  async function readPersonal(key:WorldLetterId){
    select(key);setMessage('');
    if(player.readWorldLetters?.includes(key))return;
    setBusy(true);
    try{
      const queued=syncClient.queue({kind:'growth',command:{type:'readWorldLetter',id:key}});
      const action=await (queued?.completion ?? queued);
      if(!action?.ok){setMessage(action?.message||'暂时无法标为已读');return;}
      await syncClient.syncNow();
      if(!useGameStore.getState().player.readWorldLetters?.includes(key))setMessage('已读尚未同步，请稍后重试');
    }finally{setBusy(false);}
  }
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
        title={attention ? '有未读邮件或待领附件' : '游戏邮箱'}
        onClick={() => {
          filter('全部');setOpen(true);
          select('');
          setMessage('');
        }}
      >
        <Mail size={21} />
        {attention && <i aria-label="有未读消息或待领附件" />}
      </GameButton>
      <ScrollModal
        scene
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
              {letters.length+personal.length} 封来信 · {unread} 封未读{letters.some(l=>l.gifts.length&&!l.claimedAt)&&' · 有附件待领'}
            </span>
            {enabled&&<GameButton skin="custom"
              disabled={busy || loading}
              onClick={() => {
                setMessage('');
                void refresh();
              }}
            >
              <RotateCw size={14} />
              收信
            </GameButton>}
          </header>
          {loading && <ActionStatus waiting>收信中…</ActionStatus>}
          {!current&&!story&&<nav className="inbox-categories" aria-label="来信分类">
            {['全部','市井传闻','人物来信','系统邮件'].map(c=><GameButton key={c} skin="custom" aria-pressed={category===c} onClick={()=>filter(c)}>{c}</GameButton>)}
          </nav>}
          {!loading&&!rows.length&&!message&&!story&&!current&&<p>山静云闲，暂无来信。</p>}
          {story?<article>
            <GameButton skin="custom" onClick={()=>{select('');setMessage('');}} disabled={busy}>‹ 返回信笺</GameButton>
            <h3>{story.title}</h3>
            <small>{story.sender} · {story.occasion}</small>
            <p>{story.body}</p>
            <footer>
               {story.id==='earthheart'&&<EstateEntry start="专拍" label="赴拍卖会"/>}
              <small>{busy?'正在收录…':story.read?'已收录':'未读'}</small>
              <SealButton disabled={busy} onClick={()=>{setOpen(false);useGameStore.getState().setActiveTab('cave');}}>
                {player.estate?.rank===2?'回山庄看药圃':'查看洞府筹备'}
              </SealButton>
            </footer>
          </article>:current ? (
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
            rows.map(l=>(
              <GameButton key={l.id} skin="custom" className="inbox-row" data-unread={!l.read}
                disabled={busy||!!l.remote&&loading}
                onClick={()=>l.remote?void read(l.remote):void readPersonal(l.world)}>
                {l.kind==='市井传闻'||l.remote?.kind==='notice'?<Megaphone size={22}/>:l.read?<MailOpen size={22}/>:<Mail size={22}/>}
                <span><b>{l.title}</b><small>{l.read?'已读':'未读'} · {l.sender}</small></span>
                {!!l.remote?.gifts.length&&<em>{l.remote.claimedAt?'已领取':'待领取'}</em>}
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
