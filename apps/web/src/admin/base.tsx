import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X, UserRound, LoaderCircle } from 'lucide-react';
import {
  GAME_RULES_VERSION,
  playerAvatarPath,
  type Gift,
  type OpsPlayer,
  type OpsCampaignView,
} from '@xianxia/shared';

export type Page = 'overview' | 'players' | 'content' | 'release' | 'mail' | 'logs' | 'delete-account';
export type Composer = {
  action: 'mail' | 'notice' | 'release';
  numbers?: number[];
  gift?: Gift;
  version?: string;
};
export type Change =
  | { action: 'revoke' | 'resume' | 'pause' | 'expand'; row: OpsCampaignView }
  | { action: 'freeze' | 'unfreeze' | 'deleteAccount'; player: OpsPlayer };
export type Edit = Composer | Change;
export const sandbox = import.meta.env.DEV && location.origin === 'http://localhost:5191';
let token = '';
export async function api<T>(url: string, body?: object): Promise<T> {
  const res = await fetch('/api/ops/' + url, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(20000),
    headers: {
      'X-Ops-Client': 'console',
      'X-Game-Rules': GAME_RULES_VERSION,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && url !== 'login') window.dispatchEvent(new Event('ops:expired'));
  const data = await res.json().catch(() => null);
  if (!res.ok || data === null) throw Error(data?.message || '无法连接运营服务，请检查服务是否开启');
  return data;
}
export async function login(key = '') {
  token = (await api<{ token: string }>('login', { key })).token;
}
export function clearToken() {
  token = '';
}
export const errorText = (e: unknown) => (e instanceof Error ? e.message : '请求失败，请重试');
export const num = (n: number) => n.toLocaleString('zh-CN');
export const dt = (v: string | null, full = false) =>
  v
    ? new Date(v).toLocaleString('zh-CN', {
        year: full ? 'numeric' : undefined,
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
    : '—';
export const ago = (v: string | null) => {
  if (!v) return '未同步';
  const diff = Math.floor((Date.now() - Date.parse(v)) / 60000);
  return diff < 1
    ? '刚刚'
    : diff < 60
      ? diff + ' 分钟前'
      : diff < 1440
        ? Math.floor(diff / 60) + ' 小时前'
        : dt(v);
};
export const shown = (row: OpsCampaignView) => Math.ceil((row.total * row.percent) / 100);
export const expired = (row: OpsCampaignView) => row.expiresAt && Date.parse(row.expiresAt) <= Date.now();
export function useResult<T>(path: string, revision = 0) {
  const [value, set] = useState<T>();
  const [error, fail] = useState('');
  useEffect(() => {
    let active = true;
    fail('');
    set(undefined);
    const timer = setTimeout(
      () =>
        void api<T>(path)
          .then((data) => {
            if (active) set(data);
          })
          .catch((e) => {
            if (active) fail(errorText(e));
          }),
      100,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [path, revision]);
  return { value, error };
}
export function Drawer({
  title,
  close,
  children,
  small = false,
  locked = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  small?: boolean;
  locked?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const modal = ref.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  return (
    <dialog
      className={'drawer' + (small ? ' small' : '')}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && e.clientX < ref.current.getBoundingClientRect().left && !locked) close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon" disabled={locked} aria-label="关闭" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Loading({ error }: { error?: string }) {
  return (
    <div className="empty" role="status">
      {error || (
        <>
          <LoaderCircle className="spin" /> 正在读取
        </>
      )}
    </div>
  );
}
export function Pager({
  page,
  total,
  size,
  change,
}: {
  page: number;
  total: number;
  size: number;
  change: (n: number) => void;
}) {
  const n = Math.max(1, Math.ceil(total / size));
  return (
    <div className="pager">
      共 {num(total)} 条{' '}
      <button aria-label="上一页" disabled={page <= 1} onClick={() => change(page - 1)}>
        <ChevronLeft />
      </button>
      {page} / {n}
      <button aria-label="下一页" disabled={page >= n} onClick={() => change(page + 1)}>
        <ChevronRight />
      </button>
    </div>
  );
}
export function Avatar({ p }: { p: OpsPlayer }) {
  return (
    <span className="avatar">
      {p.avatarId ? <img src={playerAvatarPath(p.avatarId)} alt="" /> : <UserRound />}
    </span>
  );
}
export function Pill({ children, tone = 'jade' }: { children: ReactNode; tone?: string }) {
  return <span className={'pill ' + tone}>{children}</span>;
}
export function Status({ row }: { row: OpsCampaignView }) {
  if (row.status === 'revoked' || expired(row))
    return <Pill tone="muted">{row.status === 'revoked' ? '已撤回' : '已过期'}</Pill>;
  if (row.status === 'paused') return <Pill tone="amber">已暂停</Pill>;
  return (
    <Pill>
      {row.kind === 'release'
        ? row.percent === 100
          ? '名单已覆盖'
          : '分批推送中'
        : row.kind === 'notice'
          ? '展示中'
          : '已发送'}
    </Pill>
  );
}
export function Brand() {
  return (
    <div className="brand">
      <svg
        viewBox="0 0 48 48"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 32A20 20 0 1 1 42 32M10 38Q24 50 38 38" />
        <path d="M3 34 14 20 19 26 26 14 43 35M12 34 23 20M23 32 29 24 37 35M6 35Q17 32 24 35T42 35" />
        <circle cx="16" cy="14" r="3" fill="currentColor" stroke="none" />
      </svg>
      <div>
        川国修仙录<small>运营管理台</small>
      </div>
    </div>
  );
}
