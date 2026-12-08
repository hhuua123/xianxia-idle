import { useActionNotice } from './game/ActionNotice';
import { setBattleMotion, useBattleMotion, type BattleMotionPref } from './battle/battlePrefs';
import { useGameStore } from '../stores/gameStore';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { syncClient } from '../services/syncClient';
import { ScrollModal, SealButton, SealBadge, BattleReportModal, floatText } from './game';
import { getCommerceGolem, type MapReward, type BattleResult, type SyncResponse } from '@xianxia/shared';

type SyncBattle = { report: BattleResult; title?: string; reward?: MapReward };
const OPEN_SETTINGS_EVENT = 'xianxia-open-settings';
/**
 * 全局只挂一份 AuthModal（系统栏里，不随大厅重挂而卸载）。
 * 别处的齿轮只发这个事件打开它，避免同步回执的飘字与战报被多份实例重复处理。
 */
export function openSettings() {
  window.dispatchEvent(new Event(OPEN_SETTINGS_EVENT));
}
/** 设置齿轮印章。大厅顶栏等处直接用它，点击打开全局唯一的系统设置。 */
export function SettingsButton({ onClick = openSettings }: { onClick?: () => void }) {
  return (
    <SealButton
      className="lobby-settings"
      aria-label="设置"
      variant="ink"
      onClick={onClick}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="3" />
        <path d="M9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z" />
      </svg>
    </SealButton>
  );
}
export function AuthModal({ settingsOnly = false }: { settingsOnly?: boolean }) {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot),
    [open, setOpen] = useState(false),
    [serverUrl, setServerUrl] = useState(syncClient.getApiBaseUrl),
    [mode, setMode] = useState<'login' | 'register'>('login'),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useActionNotice(''),
    [busy, setBusy] = useState(false),
    [reports, setReports] = useState<SyncBattle[]>([]);
  useEffect(() => {
    if (!settingsOnly) return;
    const show = () => setOpen(true);
    window.addEventListener(OPEN_SETTINGS_EVENT, show);
    return () => window.removeEventListener(OPEN_SETTINGS_EVENT, show);
  }, [settingsOnly]);
  useEffect(() => {
    const listener = (event: Event) => {
      const response = (event as CustomEvent<SyncResponse>).detail;
      const battles: SyncBattle[] = [];
      for (const value of response.actionResults) {
        if (!value || typeof value !== 'object') continue;
        const r = value as {
          report?: BattleResult;
          battles?: { report: BattleResult }[];
          reward?: MapReward;
          text?: string;
          success?: boolean;
          patterned?: boolean;
          kind?: string;
          golemId?: string;
          fateRemark?: string;
        };
        if (r.report) {
          const guard = r.kind === 'commerce_golem' && r.golemId ? getCommerceGolem(r.golemId) : undefined;
          battles.push({ report: r.report, title: guard ? `${guard.name}战报` : undefined });
        }
        if (r.battles) battles.push(...r.battles.map(({ report }, i) => ({ report,
          reward: i === r.battles!.length - 1 && r.reward && Number.isSafeInteger(r.reward.spiritStones) && Array.isArray(r.reward.items) ? r.reward : undefined,
        })));
        if (r.text) floatText(r.text, 'jade');
        else if (r.fateRemark) floatText(r.fateRemark, 'gold');
        else if (r.patterned) floatText('丹纹凝成，极品入戒', 'gold');
        else if (r.success === true && !r.kind?.startsWith('realm-'))
          floatText(
            '结算成功 · 云籍已存',
            'gold',
          );
        else if (r.success === false) floatText('本次未成，请调整后再试', 'cinnabar');
      }
      if (battles.length) setReports(battles);
    };
    window.addEventListener('xianxia-sync-results', listener);
    return () => window.removeEventListener('xianxia-sync-results', listener);
  }, []);
  return (
    <>
      {settingsOnly ? (
        <SettingsButton onClick={() => setOpen(true)} />
      ) : (
        <SealButton variant="ink" onClick={() => setOpen(true)}>
          登录 / 注册
        </SealButton>
      )}
      <ScrollModal open={open} title="系统设置" onClose={() => setOpen(false)}>
        <div className="sync-strip" aria-label="账号与同步状态">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
            className={status.busy ? 'animate-spin' : ''}
          >
            {status.busy ? (
              <path d="M20 12a8 8 0 1 1-8-8m0-2v4" />
            ) : (
              <>
                <circle cx="12" cy="12" r="9" />
                {status.online && <path d="m7 12 3 3 7-7" />}
              </>
            )}
          </svg>
          <SealBadge variant={status.online ? 'jade' : 'ink'}>
            {status.online ? status.username : '本地单机'}
          </SealBadge>
          <span role="status">
            {status.message}
            {status.pending ? ` · 待存 ${status.pending}` : ''}
          </span>
          <SealButton
            variant="ink"
            disabled={status.busy}
            onClick={async () => {
              if (status.online) await syncClient.syncNow();
              else {
                const error = await useGameStore.getState().saveLocal();
                setError(error ?? '');
                if (!error) floatText('本地进度已保存', 'jade');
              }
            }}
          >
            手动保存
          </SealButton>
        </div>
        <SealButton
          variant="ink"
          aria-label="切换昼夜主题"
          onClick={() => useGameStore.getState().toggleTheme()}
        >
          切换昼夜主题
        </SealButton>
        <BattleMotionSetting />
        <p className="sect-intro">云端账号独立保存进度，本地单机存档仍保留在此设备。</p>
        <div className="auth-form" role="group" aria-label="后端服务器设置">
          <label>
            后端服务器地址
            <input
              type="url"
              placeholder="留空使用当前网站"
              value={serverUrl}
              disabled={busy || status.busy}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setServerUrl(e.target.value)}
            />
          </label>
          <p className="sect-intro">
            填写 http(s)://主机:端口，留空使用当前网站。切换会退出原云籍；待同步操作须先保存。
          </p>
          <SealButton
            variant="ink"
            disabled={busy || status.busy}
            onClick={() => {
              setError('');
              try {
                syncClient.setApiBaseUrl(serverUrl);
                setServerUrl(syncClient.getApiBaseUrl());
                setPassword('');
              } catch (e) {
                setError(e instanceof Error ? e.message : '服务器切换失败');
              }
            }}
          >
            保存服务器地址
          </SealButton>
        </div>
        <form
          className="auth-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setError('');
            setBusy(true);
            try {
              syncClient.setApiBaseUrl(serverUrl);
              setServerUrl(syncClient.getApiBaseUrl());
              await syncClient.authenticate(mode, username, password);
              setPassword('');
              if (syncClient.getSnapshot().authenticated) setOpen(false);
              else setError(syncClient.getSnapshot().message);
            } catch (e) {
              setError(e instanceof Error ? e.message : '连接失败');
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            账号
            <input
              autoComplete="username"
              required
              minLength={3}
              maxLength={32}
              pattern="[a-zA-Z0-9_]+"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </label>
          <label>
            密码
            <input
              type="password"
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              required
              minLength={10}
              maxLength={64}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <p className="sect-intro">账号 3–32 位字母、数字或下划线；密码 10–64 位。</p>
          <SealButton type="submit" variant="gold" disabled={busy || status.busy}>
            {busy ? '正在连接' : mode === 'login' ? '登录云籍' : '注册云籍'}
          </SealButton>
          <SealButton
            type="button"
            variant="ink"
            onClick={() => setMode(mode === 'login' ? 'register' : 'login')}
          >
            {mode === 'login' ? '创建新账号' : '已有账号，去登录'}
          </SealButton>
        </form>

        <SealButton
          variant="ink"
          onClick={() => {
            try {
              if (status.online) syncClient.logout();
              setOpen(false);
            } catch (e) {
              setError(e instanceof Error ? e.message : '暂无法切换');
            }
          }}
        >
          本地单机体验
        </SealButton>
      </ScrollModal>
      <BattleReportModal
        report={reports[0]?.report ?? null}
        title={reports[0]?.title ?? '天道回执 · 战报'}
        reward={reports[0]?.reward}
        settlementNote="结果已由服务端结算，回放不重复发奖。"
        onClose={() => setReports((r) => r.slice(1))}
      />
    </>
  );
}

function BattleMotionSetting() {
  const { pref } = useBattleMotion();
  const options: [BattleMotionPref, string][] = [['system', '跟随系统'], ['full', '完整演出'], ['reduced', '减少动态']];
  return (
    <div className="auth-form" role="radiogroup" aria-label="战斗演出动态">
      <span>战斗演出动态</span>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        {options.map(([value, label]) => (
          <SealButton key={value} variant={pref === value ? 'jade' : 'ink'} role="radio" aria-checked={pref === value}
            onClick={() => setBattleMotion(value)}>{label}</SealButton>
        ))}
      </div>
      <small className="sect-intro">减少动态时头像不再突进，仍显示出手者、招式和数值。只保存在本机。</small>
    </div>
  );
}
