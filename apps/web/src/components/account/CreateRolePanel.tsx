import { GameInput } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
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
import { SealButton } from '../game';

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
  const previewName = check.ok ? check.value : name.trim() || '静候落笔';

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
      <form
        className="role-layout"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <section className="role-preview" aria-label="角色预览">
          <img src={avatarId ? playerAvatarPath(avatarId) : '/assets/lobby/scene_dawn_portrait.webp'} alt="" />
          <p aria-live="polite">{previewName}<small>{gender && PLAYER_GENDER_LABEL[gender]} {tagNo}</small></p>
        </section>
        <div className="role-form">
          <header>
            <h1>定道号 · 入仙途</h1>
            <GameButton skin="custom" type="button" disabled={busy}
              onClick={() => void signOut().catch((e) => setError(e instanceof Error ? e.message : '暂无法退出'))}>
              换个账号
            </GameButton>
          </header>
          <label htmlFor={ids.name} className="gate-field">
            <span className="role-field-head">
              道号
              <small aria-hidden="true" className={length > DISPLAY_NAME_MAX ? 'is-over' : ''}>{length}/{DISPLAY_NAME_MAX}</small>
            </span>
            <span className="role-name-input">
              <GameInput
                id={ids.name}
                value={name}
                placeholder="写下你的道号"
                maxLength={16}
                autoComplete="off"
                spellCheck={false}
                aria-invalid={showNameError || undefined}
                aria-describedby={ids.nameHint}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => setTouched(true)}
              />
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
                  <GameButton skin="custom"
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={avatarId === id}
                    aria-label={`头像 ${index + 1}`}
                    className={`role-avatar${avatarId === id ? ' is-selected' : ''}`}
                    onClick={() => setAvatarId(id)}
                  >
                    <img src={playerAvatarPath(id)} alt="" loading="lazy" draggable={false} />
                  </GameButton>
                ))}
              </div>
            ) : <p className="role-avatars-empty">请先选择性别</p>}
          </fieldset>

          {error && <p className="gate-error" role="alert">{error}</p>}
          <p className="gate-hint">道号可重名，以编号区分。创建后无法更改性别。</p>
          <SealButton type="submit" variant="gold" className="gate-submit" disabled={!ready || busy}>
            {busy ? '正在入籍' : '踏入仙途'}
          </SealButton>
        </div>
      </form>
    </div>
  );
}
