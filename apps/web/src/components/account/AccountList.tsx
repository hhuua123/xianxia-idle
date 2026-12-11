import { useState } from 'react';
import { formatPlayerTag, playerAvatarPath, type PlayerProfile } from '@xianxia/shared';
import type { RememberedAccount } from '../../services/accountMemory';
import { SealBadge, SealButton } from '../game';

/** 圆形头像：未创角时显示剪影。装饰性边框不进入辅助技术树。 */
export function PlayerAvatar({ profile, avatarId, size = 'md' }: {
  profile?: PlayerProfile | null;
  avatarId?: string | null;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  const id = avatarId ?? profile?.avatarId ?? null;
  return (
    <span className={`player-avatar is-${size}`} aria-hidden="true">
      {id ? (
        <img src={playerAvatarPath(id)} alt="" draggable={false} />
      ) : (
        <svg viewBox="0 0 48 48" className="player-avatar-blank">
          <circle cx="24" cy="18" r="8" fill="currentColor" opacity="0.35" />
          <path d="M9 42c2-9 8-13 15-13s13 4 15 13" fill="currentColor" opacity="0.35" />
        </svg>
      )}
    </span>
  );
}

export function AccountList({ accounts, current, busy, onPick, onForget }: {
  accounts: readonly RememberedAccount[];
  current?: string;
  busy?: string | null;
  onPick: (account: RememberedAccount) => void;
  onForget: (account: RememberedAccount) => void;
}) {
  const [confirming, setConfirming] = useState<string | null>(null);
  if (!accounts.length) return null;
  return (
    <ul className="account-list" aria-label="本机记住的账号">
      {accounts.map((account) => {
        const isCurrent = account.username === current;
        const title = account.profile ? formatPlayerTag(account.profile) : '未定道号';
        return (
          <li key={account.username} className={`account-row${isCurrent ? ' is-current' : ''}`}>
            {confirming === account.username ? (
              <div className="account-row-confirm" role="group" aria-label={`移除账号 ${account.username}`}>
                <span>移除 <b>{account.username}</b> 及其保存的密码？</span>
                <SealButton variant="cinnabar" onClick={() => { setConfirming(null); onForget(account); }}>移除</SealButton>
                <SealButton variant="ink" onClick={() => setConfirming(null)}>取消</SealButton>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className="account-row-pick"
                  disabled={!!busy}
                  aria-current={isCurrent || undefined}
                  aria-label={`${isCurrent ? '当前账号' : '切换到'} ${title}，账号 ${account.username}${account.hasPassword ? '，已存密码' : ''}`}
                  onClick={() => onPick(account)}
                >
                  <PlayerAvatar profile={account.profile} size="sm" />
                  <span className="account-row-text">
                    {account.profile ? (
                      <strong title={title}>
                        <span className="account-row-name">{account.profile.displayName}</span>
                        <span className="account-row-no">#{account.profile.playerNo}</span>
                      </strong>
                    ) : <strong className="is-blank">未定道号</strong>}
                    <small>
                      {account.username}
                      {account.hasPassword && !isCurrent && <span className="account-row-saved"> · 已存密码</span>}
                    </small>
                  </span>
                  {(isCurrent || busy === account.username) && (
                    <span className="account-row-badges">
                      {busy === account.username ? <SealBadge variant="gold">登入中</SealBadge> : <SealBadge variant="jade">当前</SealBadge>}
                    </span>
                  )}
                </button>
                {!isCurrent && (
                  <button
                    type="button"
                    className="account-row-forget"
                    aria-label={`移除账号 ${account.username}`}
                    disabled={!!busy}
                    onClick={() => setConfirming(account.username)}
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" /></svg>
                  </button>
                )}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
