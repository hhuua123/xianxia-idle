import { useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './action-status.css';

// 同一时刻只维护一个浮层。原生模态框外的控件不可交互，核对按钮须随最上层弹窗移动。
let stack: HTMLDivElement | undefined;
let observer: MutationObserver | undefined;
let users = 0;

function attachStack() {
  if (!stack) return;
  const dialogs = document.querySelectorAll('dialog[open]');
  // 嵌套购买确认框有时在父弹窗之前挂载。提交按钮变为 disabled 后焦点也可能已回到 body。
  const target = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('dialog[open]')
    ?? document.activeElement?.closest('dialog[open]') ?? dialogs[dialogs.length - 1] ?? document.body;
  if (stack.parentElement !== target) target.append(stack);
}

function acquireStack() {
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'action-status-stack';
    attachStack();
    observer = new MutationObserver(records => {
      if (!stack?.isConnected || records.some(r => r.type === 'attributes' && r.target instanceof HTMLDialogElement)) attachStack();
    });
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['open'], childList: true });
  }
  users++;
  return stack;
}

function releaseStack() {
  if (--users) return;
  observer?.disconnect();
  stack?.remove();
  observer = stack = undefined;
}

/** 需持续显示或带操作的反馈。短暂结果使用 ActionNotice，普通请求在途时传 waiting 避免闪现。 */
export function ActionStatus({ children, waiting = false, className = '', role = 'status' }: {
  children: ReactNode;
  waiting?: boolean;
  className?: string;
  role?: 'status' | 'alert';
}) {
  const [ready, setReady] = useState(!waiting);
  const [host, setHost] = useState<HTMLDivElement>();
  useLayoutEffect(() => {
    if (ready) return;
    if (!waiting) { setReady(true); return; }
    const timer = window.setTimeout(() => setReady(true), 350);
    return () => window.clearTimeout(timer);
  }, [ready, waiting]);
  useLayoutEffect(() => {
    if (!ready) return;
    setHost(acquireStack());
    return releaseStack;
  }, [ready]);
  return host && createPortal(
    <div className={`action-status ${className}`} role={role} aria-atomic="true"
      onClick={event => event.stopPropagation()}>{children}</div>,
    host,
  );
}
