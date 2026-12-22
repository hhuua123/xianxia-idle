import { MuteButton } from './AudioControls';
import { GameChoice, GameInput } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { PhonePanel } from '../phone/PhonePanel';
import { isDesktopApp } from '../../services/deviceVault';
import { UpdateControls } from './UpdateControls';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { accountMemory, type RememberedAccount } from '../../services/accountMemory';
import { normalizeUsername, signIn, signUp, switchTo, takeBlankLoginRequest } from '../../services/accountSession';
import { syncClient } from '../../services/syncClient';
import { ScrollCard, ScrollModal, SealButton } from '../game';
import { AccountList } from './AccountList';

const USERNAME = /^[a-zA-Z0-9_]{3,32}$/;
const errorText = (error: unknown) => (error instanceof Error && error.message ? error.message : '无法连接服务器，请检查线路设置或稍后重试');

export function LoginPanel() {
  const view = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  useSyncExternalStore(accountMemory.subscribe, accountMemory.snapshot);
  const [apiBaseUrl, setApiBaseUrl] = useState(syncClient.getApiBaseUrl);
  const accounts = accountMemory.list(apiBaseUrl);
  const [username, setUsername] = useState(() => {
    if (view.needsReauth) return view.username;
    return takeBlankLoginRequest() ? '' : accounts[0]?.username ?? '';
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [createIfMissing, setCreateIfMissing] = useState(true);
  const allowRemember = import.meta.env.DEV || isDesktopApp();
  const [keepPassword, setKeepPassword] = useState(allowRemember);
  const [error, setError] = useState(view.needsReauth ? '登录已失效，请重新登录' : '');
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmName, setConfirmName] = useState<string | null>(null);
  const [routeOpen,setRouteOpen] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [accountOpen,setAccountOpen] = useState(false);
  const [serverDraft, setServerDraft] = useState(apiBaseUrl);
  const passwordRef = useRef<HTMLInputElement>(null);
  const ids = { user: useId(), pass: useId(), hint: useId(), error: useId() };

  // 有记住密码的上次账号时预填，玩家仍需点「登入云籍」，不自动登录。
  useEffect(() => {
    const last = accounts.find((a) => a.username === username);
    if (!last?.hasPassword || password) return;
    let alive = true;
    void accountMemory.password(last.apiBaseUrl, last.username).then((saved) => {
      if (alive && saved) setPassword(saved);
    });
    return () => { alive = false; };
    // 只在初次与切换账号名时尝试预填。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, apiBaseUrl]);

  const run = async (label: string, task: () => Promise<void>) => {
    setError('');
    setBusy(label);
    try {
      await task();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  };

  const submit = () => run('submit', async () => {
    const result = await signIn(username, password, { createIfMissing, keepPassword });
    if (result === 'not_found') setConfirmName(normalizeUsername(username));
    else setPassword('');
  });

  const register = () => run('register', async () => {
    setConfirmName(null);
    await signUp(username, password, keepPassword);
    setPassword('');
  });

  const pick = (account: RememberedAccount) => {
    setUsername(account.username);
    setPassword('');
    if (!account.hasPassword) {
      requestAnimationFrame(() => passwordRef.current?.focus());
      return;
    }
    void run(account.username, async () => {
      if ((await switchTo(account)) === 'needs_password') {
        setError('保存的密码已失效，请重新输入');
        requestAnimationFrame(() => passwordRef.current?.focus());
      }
    });
  };

  const valid = USERNAME.test(username.trim()) && password.length >= 10 && password.length <= 64;
  const offline = !navigator.onLine;

  return (
    <div className="gate-stage">
      <header className="gate-title">
        <MuteButton />
        <span className="gate-seal" aria-hidden="true">凡</span>
        <h1>凡人修行路</h1>
        <p>登入云籍，续写仙途</p>
      </header>
      <ScrollCard variant="jade" className="gate-card login-card" aria-labelledby={ids.user}>
        {accounts.length > 0 && (
          <PhonePanel title="本机云籍" trigger={`切换账号 · ${accounts.length}`} open={accountOpen} onOpenChange={setAccountOpen}>
          <section className="gate-accounts" aria-label="选择账号">
            <h2 className="gate-section-title">本机云籍</h2>
            <AccountList
              accounts={accounts}
              current={view.online && !view.needsReauth ? view.username : undefined}
              busy={busy && busy !== 'submit' && busy !== 'register' ? busy : null}
              onPick={account=>{setAccountOpen(false);void pick(account);}}
              onForget={(account) => accountMemory.forget(account.apiBaseUrl, account.username)}
            />
            <div className="gate-divider" aria-hidden="true"><span>或登入其他账号</span></div>
          </section></PhonePanel>
        )}
        <form
          className="gate-form"
          aria-label="登入云籍"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (valid && !busy) void submit();
          }}
        >
          <label htmlFor={ids.user} className="gate-field">
            <span>账号</span>
            <GameInput
              id={ids.user}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
              minLength={3}
              maxLength={32}
              value={username}
              aria-describedby={ids.hint}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label htmlFor={ids.pass} className="gate-field">
            <span>密码</span>
            <span className="gate-password">
              <GameInput
                id={ids.pass}
                ref={passwordRef}
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                minLength={10}
                maxLength={64}
                value={password}
                aria-describedby={ids.hint}
                onChange={(e) => setPassword(e.target.value)}
              />
              <GameButton skin="custom"
                type="button"
                className="gate-reveal"
                aria-label={showPassword ? '隐藏密码' : '显示密码'}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((v) => !v)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" />
                  <circle cx="12" cy="12" r="2.6" />
                  {!showPassword && <path d="M4 20 20 4" />}
                </svg>
              </GameButton>
            </span>
          </label>
          <p id={ids.hint} className="gate-hint">账号 3–32 位字母、数字或下划线；密码 10–64 位。</p>
          <div className="gate-options">
            <label className="gate-check">
              <GameChoice type="checkbox" checked={createIfMissing} onChange={(e) => setCreateIfMissing(e.target.checked)} />
              <span>账号不存在时直接创建</span>
            </label>
            {allowRemember && <label className="gate-check">
              <GameChoice type="checkbox" checked={keepPassword} onChange={(e) => setKeepPassword(e.target.checked)} />
              <span>记住密码</span>
            </label>}
          </div>
          {error && <p id={ids.error} className="gate-error" role="alert">{error}</p>}
          {offline && !error && <p className="gate-error" role="status">当前网络不可用，联网后才能登入云籍</p>}
          <SealButton type="submit" variant="gold" className="gate-submit" disabled={!valid || !!busy}>
            {busy === 'submit' || busy === 'register' ? '正在连接' : '登入云籍'}
          </SealButton>
        </form>
        <PhonePanel title="线路设置" trigger="线路设置" open={routeOpen} onOpenChange={next => { setRouteError(''); setRouteOpen(next); }}>
        <details className="gate-route" open={routeOpen || undefined}>
          <summary>线路设置</summary>
          <div className="gate-route-body">
            <label className="gate-field">
              <span>后端服务器地址</span>
              <GameInput
                type="url"
                placeholder="留空使用当前网站"
                value={serverDraft}
                autoComplete="off"
                spellCheck={false}
                disabled={!!busy}
                onChange={(e) => { setRouteError(''); setServerDraft(e.target.value); }}
              />
            </label>
            <p className="gate-hint">填写 http(s)://主机:端口，留空使用当前网站。不同线路的账号互不相通。</p>
            {routeError && <p className="gate-error" role="alert">{routeError}</p>}
            <SealButton
              variant="ink"
              disabled={!!busy}
              onClick={() => {
                setError('');
                setRouteError('');
                try {
                  syncClient.setApiBaseUrl(serverDraft);
                  const next = syncClient.getApiBaseUrl();
                  setServerDraft(next);
                  setApiBaseUrl(next);
                  setUsername(accountMemory.list(next)[0]?.username ?? '');
                  setPassword('');
                  setRouteOpen(false);
                } catch (e) {
                  setRouteError(errorText(e));
                }
              }}
            >
              保存线路
            </SealButton>
          </div>
        </details></PhonePanel>
      </ScrollCard>
      <UpdateControls login disabled={!!busy} />
      <ScrollModal
        open={confirmName !== null}
        title="开辟新洞府"
        closeLabel="返回修改"
        onClose={() => setConfirmName(null)}
        className="gate-confirm"
      >
        <p className="gate-confirm-text">
          账号 <strong>{confirmName}</strong> 尚未注册。确认以此账号创建新角色？
        </p>
        <p className="gate-hint">请核对拼写，账号名创建后不可更改。</p>
        <div className="gate-confirm-actions">
          <SealButton variant="jade" disabled={!!busy} onClick={() => void register()}>
            {busy === 'register' ? '正在开辟' : '确认创建'}
          </SealButton>
        </div>
      </ScrollModal>
    </div>
  );
}
