import { useId, useState, useSyncExternalStore } from 'react';
import {
  DISPLAY_NAME_MAX,
  PLAYER_GENDERS,
  PLAYER_GENDER_LABEL,
  getPlayerAvatars,
  playerAvatarPath,
  validateDisplayName,
  type PlayerGender,
} from '@xianxia/shared';
import { signOut } from '../../services/accountSession';
import { syncClient } from '../../services/syncClient';
import { ScrollCard, SealBadge, SealButton } from '../game';
import { PlayerAvatar } from './AccountList';

export function CreateRolePanel() {
  const view = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [gender, setGender] = useState<PlayerGender | null>(null);
  const [avatarId, setAvatarId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ids = { name: useId(), nameHint: useId(), gender: useId(), avatars: useId() };

  const check = validateDisplayName(name);
  const length = [...name.trim()].length;
  const showNameError = touched && name.length > 0 && !check.ok;
  const ready = check.ok && gender !== null && avatarId !== null;
  const tagNo = view.playerNo ? `#${view.playerNo}` : '';
  const previewName = check.ok ? check.value : name.trim() || '道号';

  const submit = async () => {
    setTouched(true);
    if (!ready || busy) return;
    setError('');
    setBusy(true);
    try {
      await syncClient.createProfile({ displayName: check.value, gender, avatarId });
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : '创建角色失败，请稍后重试');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="gate-stage role-stage">
      <header className="gate-title is-compact">
        <span className="gate-seal" aria-hidden="true">名</span>
        <h1>定道号 · 入仙途</h1>
        <p>此名将随你行走川国，道友以此相称</p>
      </header>
      <form
        className="role-layout"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <ScrollCard variant="gold" className="gate-card role-preview" aria-label="角色预览">
          <div className="role-portrait">
            <span className="role-portrait-ring" aria-hidden="true" />
            <PlayerAvatar avatarId={avatarId} size="xl" />
          </div>
          <p className="role-name" aria-live="polite">
            <span className={check.ok ? '' : 'is-placeholder'}>{previewName}</span>
            {tagNo && <span className="role-tag">{tagNo}</span>}
          </p>
          <div className="role-meta">
            {gender ? <SealBadge variant="jade">{PLAYER_GENDER_LABEL[gender]}</SealBadge> : <SealBadge variant="ink">未择性别</SealBadge>}
            <SealBadge variant="ink">{view.username}</SealBadge>
          </div>
          <p className="gate-hint role-lock-note">道号可与他人相同，以编号区分。性别创建后不可更改。</p>
        </ScrollCard>

        <ScrollCard variant="jade" className="gate-card role-form">
          <label htmlFor={ids.name} className="gate-field">
            <span className="role-field-head">
              道号
              <small aria-hidden="true" className={length > DISPLAY_NAME_MAX ? 'is-over' : ''}>{length}/{DISPLAY_NAME_MAX}</small>
            </span>
            <span className="role-name-input">
              <input
                id={ids.name}
                value={name}
                maxLength={16}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={showNameError || undefined}
                aria-describedby={ids.nameHint}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setTouched(true)}
              />
              {tagNo && <span className="role-name-suffix" aria-hidden="true">{tagNo}</span>}
            </span>
          </label>
          <p id={ids.nameHint} className={showNameError ? 'gate-error' : 'gate-hint'} role={showNameError ? 'alert' : undefined}>
            {showNameError && !check.ok ? check.reason : '2–8 个字，可用汉字、字母或数字'}
          </p>

          <fieldset className="role-fieldset">
            <legend id={ids.gender}>性别</legend>
            <div className="role-gender" role="radiogroup" aria-labelledby={ids.gender}>
              {PLAYER_GENDERS.map((g) => (
                <SealButton
                  key={g}
                  role="radio"
                  aria-checked={gender === g}
                  variant={gender === g ? 'jade' : 'ink'}
                  onClick={() => {
                    if (gender !== g) setAvatarId(null);
                    setGender(g);
                  }}
                >
                  {PLAYER_GENDER_LABEL[g]}
                </SealButton>
              ))}
            </div>
          </fieldset>

          <fieldset className="role-fieldset">
            <legend id={ids.avatars}>头像</legend>
            {gender ? (
              <div className="role-avatars" role="radiogroup" aria-labelledby={ids.avatars}>
                {getPlayerAvatars(gender).map((id, index) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={avatarId === id}
                    aria-label={`头像 ${index + 1}`}
                    className={`role-avatar${avatarId === id ? ' is-selected' : ''}`}
                    onClick={() => setAvatarId(id)}
                  >
                    <img src={playerAvatarPath(id)} alt="" loading="lazy" draggable={false} />
                  </button>
                ))}
              </div>
            ) : (
              <p className="role-avatars-empty">请先选择性别</p>
            )}
          </fieldset>

          {error && <p className="gate-error" role="alert">{error}</p>}
          <div className="role-actions">
            <SealButton type="submit" variant="gold" className="gate-submit" disabled={!ready || busy}>
              {busy ? '正在入籍' : '踏入仙途'}
            </SealButton>
            <SealButton
              variant="ink"
              disabled={busy}
              onClick={() => void signOut().catch((e) => setError(e instanceof Error ? e.message : '暂无法退出'))}
            >
              换个账号
            </SealButton>
          </div>
        </ScrollCard>
      </form>
    </div>
  );
}
