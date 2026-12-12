import { useEffect, useRef, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight,
  BookOpenText,
  ChevronRight,
  Gamepad2,
  LayoutDashboard,
  LogOut,
  Mail,
  MailPlus,
  Menu,
  PanelLeft,
  Plus,
  Radio,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  UsersRound,
  UserRoundMinus,
  X,
} from 'lucide-react';
import type { OpsReport, OpsCampaignView } from '@xianxia/shared';
import { api, Brand, clearToken, errorText, Loading, login, sandbox, type Edit, type Page } from './base';
import { AccountDeletion } from './AccountDeletion';
import { Players, PlayerDrawer } from './Players';
import { Overview } from './Overview';
import { CampaignDrawer, Campaigns } from './Campaigns';
import { Editor } from './Editor';
import { Content, Logs } from './Content';
import './style.css';

const sections = [
  {
    group: '工作台',
    items: [
      ['overview', '运营总览', LayoutDashboard],
      ['players', '玩家账号', UsersRound],
      ['content', '游戏内容', BookOpenText],
    ],
  },
  {
    group: '运营管理',
    items: [
      ['release', '版本推送', Radio],
      ['mail', '邮件发放', Mail],
    ],
  },
  { group: '系统', items: [['logs', '操作记录', ScrollText], ['delete-account', '账号删除', UserRoundMinus]] },
] as const;
const pages = sections.flatMap((g) => g.items.map(([key, name, icon]) => ({ key, name, icon, group: g.group })));
const roles = { admin: '管理员', operator: '运营员', viewer: '只读观察员' };
const titles = {
  players: '查找账号，查看角色存档或选择多个玩家进行操作',
  release: '按玩家名单或编号区间测试，逐批扩大范围',
  mail: '向角色投递游戏内邮件，查看附件领取情况',
  content: '查阅当前配置、管理游戏公告',
  'delete-account': '删除后可用原账号名重新注册，新角色将从楔子开始。',
  logs: '近期登录、玩家查询与运营变更记录',
};
const readPage = () => pages.find((p) => p.key === location.hash.slice(1)) ?? pages[0];
function Console() {
  const lastReport = useRef(0);
  const [report, setReport] = useState<OpsReport>();
  const [busy, setBusy] = useState(sandbox);
  const [error, fail] = useState('');
  const [revision, bump] = useState(0);
  const [info, show] = useState('');
  const [page, setPage] = useState(readPage);
  const [menu, toggle] = useState(false);
  const [compact, collapse] = useState(false);
  const [player, inspect] = useState<number>();
  const [campaign, select] = useState<OpsCampaignView>();
  const [editor, edit] = useState<Edit>();
  const [q, search] = useState('');
  const [initial, find] = useState('');
  const [key, setKey] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const name = page.key;
  function reset() {
    request.current++;
    clearToken();
    setReport(undefined);
    edit(undefined);
    inspect(undefined);
    select(undefined);
    find('');
    search('');
    setKey('');
    setBusy(false);
    toggle(false);
  }
  async function refresh(silent = false, announce = false) {
    const seq = ++request.current;
    if (!silent) setBusy(true);
    try {
      const next = await api<OpsReport>('report');
      if (request.current !== seq) return;
      lastReport.current = performance.now();
      setReport(next);
      bump((r) => r + 1);
      fail('');
      if (announce) show('数据已刷新');
    } catch (e) {
      if (request.current === seq) fail(errorText(e));
    } finally {
      if (request.current === seq) setBusy(false);
    }
  }
  async function access(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    fail('');
    try {
      await login(key);
      setKey('');
      await refresh();
    } catch (e) {
      fail(errorText(e));
      setBusy(false);
    }
  }
  function go(p: Page, query = '') {
    find(query);
    toggle(false);
    search('');
    edit(undefined);
    select(undefined);
    inspect(undefined);
    location.hash = p;
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    if (sandbox) void access();
    const navigate = () => {
      setPage(readPage());
      toggle(false);
      inspect(undefined);
      select(undefined);
      edit(undefined);
    };
    const keyboard = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggle(false);
      if ((e.metaKey || e.ctrlKey) && e.key === 'k' && !document.querySelector('dialog[open]')) {
        e.preventDefault();
        field.current?.focus();
      }
    };
    const expired = () => {
      reset();
      fail('会话已过期，请重新登录');
    };
    window.addEventListener('hashchange', navigate);
    window.addEventListener('keydown', keyboard);
    window.addEventListener('ops:expired', expired);
    return () => {
      window.removeEventListener('hashchange', navigate);
      window.removeEventListener('keydown', keyboard);
      window.removeEventListener('ops:expired', expired);
    };
  }, []);
  useEffect(() => {
    if (!info) return;
    const timer = setTimeout(() => show(''), 3600);
    return () => clearTimeout(timer);
  }, [info]);
  useEffect(() => {
    if (!report) return;
    const refreshView = () => {
      if (performance.now() - lastReport.current > 30000 && !document.hidden && !document.querySelector('dialog[open]')) void refresh(true);
    };
    window.addEventListener('focus', refreshView);
    return () => window.removeEventListener('focus', refreshView);
  }, [!!report]);
  if (!report)
    return (
      <main className="login">
        <form onSubmit={access}>
          <Brand />
          {sandbox ? (
            <p>本地沙盒 · 仅使用独立测试数据</p>
          ) : (
            <label>
              管理密钥
              <input
                type="password"
                required
                value={key}
                onChange={(e) => setKey(e.target.value)}
                autoComplete="off"
              />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={busy}>
            {busy ? '正在连接…' : '进入管理台'}
          </button>
        </form>
      </main>
    );
  const canEdit = report.role !== 'viewer',
    admin = report.role === 'admin';
  const active = report.campaigns.find((c) => c.id === campaign?.id) ?? campaign;
  const close = () => {
    inspect(undefined);
    select(undefined);
  };
  const done = (text: string) => {
    edit(undefined);
    close();
    show(text);
    void refresh();
  };
  return (
    <div className={'frame' + (menu ? ' show-menu' : '') + (compact ? ' compact' : '')}>
      {menu && <button className="scrim" aria-label="收起导航" onClick={() => toggle(false)} />}
      <aside>
        <Brand />
        <button className="icon mobile menu-close" aria-label="关闭菜单" onClick={() => toggle(false)}>
          <X />
        </button>
        <nav>
          {sections.map((g) => (
            <section key={g.group}>
              <small>{g.group}</small>
              {g.items.filter(([key]) => key !== 'delete-account' || admin).map(([key, label, Icon]) => (
                <button
                  key={key}
                  title={label}
                  aria-current={key === name ? 'page' : undefined}
                  onClick={() => go(key)}
                >
                  <Icon />
                  <span>{label}</span>
                </button>
              ))}
            </section>
          ))}
        </nav>
        <div className="operator">
          <span>
            <ShieldCheck />
          </span>
          <div>
            {report.actor}
            <small>{roles[report.role]}权限</small>
          </div>
          <button
            title="退出登录"
            aria-label="退出登录"
            className="icon"
            onClick={async () => {
              try {
                await api('logout', {});
              } catch {
                fail('本地会话已清除，服务端未能确认注销');
              } finally {
                reset();
              }
            }}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      <div className="desk">
        <header className="top">
          <button className="icon desktop" aria-label="折叠导航" onClick={() => collapse(!compact)}>
            <PanelLeft />
          </button>
          <button className="icon mobile" aria-label="展开导航" onClick={() => toggle(true)}>
            <Menu />
          </button>
          <div className="crumb">
            {page.group}
            <ChevronRight />
            <b>{page.name}</b>
          </div>
          <div className="spacer" />
          <form
            className="field-search"
            onSubmit={(e) => {
              e.preventDefault();
              go('players', q.trim());
              field.current?.blur();
            }}
          >
            <Search />
            <input
              type="search"
              ref={field}
              value={q}
              onChange={(e) => search(e.target.value)}
              aria-label="全局搜索玩家"
              placeholder="搜索道号、账号或编号"
            />
            <kbd>⌘ K</kbd>
          </form>
          <span className="environment">
            <i />
            <span className="env-label">{report.local ? '本地沙盒' : '正式环境'}</span>
            <span className="mobile">{report.local ? '沙盒' : '正式'}</span>
          </span>
          <button
            className="icon"
            aria-label="刷新数据"
            title="刷新数据"
            disabled={busy}
            onClick={() => void refresh(false, true)}
          >
            <RefreshCw className={busy ? 'spin' : ''} />
          </button>
          {report.local && sandbox && (
            <a
              className="button play"
              href="./admin.html?play=1"
              target="_blank"
              rel="noopener"
              title="进入试玩 · 沈青岚 #10001"
            >
              <Gamepad2 />
              进入试玩 <ArrowUpRight />
            </a>
          )}
        </header>
        <main>
          <header className="page-heading">
            <div>
              <h1>{page.name}</h1>
              <p>
                {name === 'overview'
                  ? new Date().toLocaleDateString('zh-CN', {
                      weekday: 'long',
                      year: 'numeric',
                      month: 'long',
                      day: 'numeric',
                    })
                  : titles[name]}
              </p>
            </div>
            <div className="actions">
              {admin && (name === 'overview' || name === 'release') && (
                <button
                  className={name === 'release' ? 'primary' : ''}
                  onClick={() => edit({ action: 'release' })}
                >
                  {name === 'overview' ? <Radio /> : <Plus />}新建推送
                </button>
              )}
              {canEdit && (name === 'overview' || name === 'mail' || name === 'players') && (
                <button className="primary" onClick={() => edit({ action: 'mail' })}>
                  <MailPlus />
                  新建邮件
                </button>
              )}
            </div>
          </header>
          {error && (
            <div role="alert" className="error">
              {error}
            </div>
          )}
          {name === 'overview' && <Overview report={report} go={go} open={select} />}
          {(name === 'players' || name === 'overview') && (
            <Players
              key={name + initial}
              initial={initial}
              role={report.role}
              revision={revision}
              edit={edit}
              open={inspect}
              overview={name === 'overview'}
              all={() => go('players')}
            />
          )}
          {name === 'content' && <Content report={report} open={select} edit={edit} />}
          {(name === 'mail' || name === 'release') && (
            <Campaigns key={name} report={report} kind={name} open={select} edit={edit} />
          )}
          {name === 'delete-account' && (admin
            ? <AccountDeletion revision={revision} edit={edit} />
            : <p role="alert">仅管理员可删除账号。</p>)}
          {name === 'logs' && <Logs report={report} />}
        </main>
      </div>
      {player && <PlayerDrawer no={player} role={report.role} revision={revision} close={close} edit={edit} />}
      {active && <CampaignDrawer row={active} report={report} edit={edit} close={close} revision={revision} />}
      {editor && <Editor draft={editor} report={report} close={() => edit(undefined)} done={done} />}
      {info && (
        <div className="toast" role="status">
          <ShieldCheck />
          {info}
        </div>
      )}
    </div>
  );
}
function Play() {
  const [error, fail] = useState('');
  useEffect(() => {
    void (async () => {
      await login();
      try {
        const { username, password } = await api<{ username: string; password: string }>('demo', {});
        const { SyncClient } = await import('../services/syncClient');
        const client = new SyncClient(localStorage, window.fetch.bind(window));
        if (client.getApiBaseUrl()) throw Error('请先将试玩端切回本地默认服务器');
        await client.login(username, password);
      } finally {
        await api('logout', {});
        clearToken();
      }
      location.replace('/');
    })().catch((e) => fail(errorText(e)));
  }, []);
  return (
    <main className="login">
      <section>
        <Brand />
        <p>沈青岚 · #10001</p>
        <Loading error={error} />
      </section>
    </main>
  );
}
createRoot(document.getElementById('ops')!).render(
  sandbox && location.search === '?play=1' ? <Play /> : <Console />,
);
