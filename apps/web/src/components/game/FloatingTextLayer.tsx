import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { create } from 'zustand';
export type FloatingTone = 'jade' | 'gold' | 'cinnabar';
interface FloatingText {
  id: number;
  text: ReactNode;
  duration: number;
  scope: string;
  tone: FloatingTone;
  meditation: boolean;
}
interface FloatingStore {
  entries: FloatingText[];
  show: (text: ReactNode, tone?: FloatingTone, meditation?: boolean, eventKey?: object) => void;
  remove: (id: number) => void;
  clear: () => void;
  clearMeditation: () => void;
  clearScope: (scope: string) => void;
}
let nextId = 0;
let readScope = () => 'default';
let announcedEvents = new WeakMap<object, string>();
// Keep transport acknowledgements in settings. Match complete messages only,
// so a warning that includes a successful earlier step stays visible.
const quietStatus = /^(?:同步中|已同步|待同步|处理中…|已记录|已完成|操作已确认|已核对云端规则|(?:请求|操作|保存|提交|上传|同步|出售|购买|领取|锁定|解锁|装备|穿戴|卸下|切换|升级|招募|兑换|取回|调配)?已?成功)[。！!]?$/;
// Only bare acknowledgements. Do not swallow rewards, combat outcomes or partial failures.
const quietReceipt = /^(?:(?!.*(?:失败|未能|未成功|异常|不足|拒绝|错误|未通过|无法|取消|部分|警告))[^，。！？；：、,;:!?+\n]{1,64}(?:已成功|请求成功|操作成功|提交成功|保存成功|已提交|已同步|已确认|已保存|已处理|已更新|已锁定|已解锁|已穿戴|已卸下)|(?:穿戴|装备|卸下|出售|锁定|解锁|领取|购买|保存|切换|分解|升级|提交|调配)成功)[。！!]?$/;
/** 各作用域当前挂载的浮层数：卸载时延后一拍再清，同作用域的浮层若已重新挂载（StrictMode 双调用、同键重挂）则保留提示。 */
const mountedScopes = new Map<string, number>();
/** 宿主提供展示归属，不持有/修改角色或存档。 */
export function configureFloatingScope(provider: () => string) { readScope = provider; }

/** 纯展示状态，不持久化、不修改玩家数据；队列有界，动画结束与卸载均清理。 */
export const useFloatingText = create<FloatingStore>((set) => ({
  entries: [],
  show: (text, tone = 'jade', meditation = false, eventKey) => {
    if (text === null || text === undefined || text === false || text === '' || (typeof text === 'string' && !text.trim())) return;
    if (!meditation && tone !== 'cinnabar' && typeof text === 'string' && (quietStatus.test(text.trim()) || quietReceipt.test(text.trim()))) return;
    const scope=readScope();
    if(eventKey&&announcedEvents.get(eventKey)===scope)return;
    if(eventKey)announcedEvents.set(eventKey,scope);
    set((s) => {
      const current=s.entries.filter(e=>e.scope===scope);
      if((meditation&&current.some(e=>!e.meditation))||(!meditation&&current.some(e=>!e.meditation&&e.text===text)))return s;
      return {entries:[...(meditation?current.slice(-3):current.filter(e=>!e.meditation).slice(-2)),
        {id:++nextId,text,tone,meditation,scope,duration:meditation?1800:typeof text==='string'?Math.min(6000,Math.max(3000,text.length*70)):4000}]};
    });
  },
  remove: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
  clear: () => { announcedEvents=new WeakMap();set({entries:[]}); },
  clearScope: (scope) => set(s=>({entries:s.entries.filter(e=>e.scope!==scope)})),
  clearMeditation: () =>
    set((s) =>
      s.entries.some((entry) => entry.meditation)
        ? { entries: s.entries.filter((entry) => !entry.meditation) }
        : s,
    ),
}));
export function floatText(text: ReactNode, tone: FloatingTone = 'jade', eventKey?: object) {
  useFloatingText.getState().show(text, tone, false, eventKey);
}
export function FloatingTextLayer({
  allowMeditation = true,
  scope = 'default',
}: {
  allowMeditation?: boolean;
  scope?: string;
}) {
  const allEntries = useFloatingText((s) => s.entries);
  const entries = allEntries.filter(entry=>entry.scope===scope);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const hideMeditation = () => {
      if (!allowMeditation || document.querySelector('dialog[open]')) {
        useFloatingText.getState().clearMeditation();
      }
    };
    const update = () => {
      hideMeditation();
      const node = ref.current;
      if (useFloatingText.getState().entries.length && node?.showPopover) {
        if (node.matches(':popover-open')) node.hidePopover();
        node.showPopover();
      }
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    });
    return () => observer.disconnect();
  }, [allowMeditation]);
  useEffect(() => {
    if (!entries.length) {
      if (ref.current?.matches(':popover-open')) ref.current.hidePopover();
      return;
    }
    // 手动 popover 进入 top layer，奇遇/渡劫 dialog 内的反馈也能看到；不夺取焦点。
    const node = ref.current;
    if (node?.showPopover) {
      if (node.matches(':popover-open')) node.hidePopover();
      node.showPopover();
    }
  }, [allEntries, scope]);
  useEffect(() => {
    mountedScopes.set(scope, (mountedScopes.get(scope) ?? 0) + 1);
    return () => {
      mountedScopes.set(scope, (mountedScopes.get(scope) ?? 1) - 1);
      setTimeout(() => { if (!mountedScopes.get(scope)) useFloatingText.getState().clearScope(scope); }, 0);
    };
  }, [scope]);
  return (
    <div ref={ref} popover="manual" className="floating-text-layer">
      <div className="action-notice-stack" aria-label="操作提示">
        {entries.filter(entry => !entry.meditation).map(entry => <FloatingMessage key={entry.id} entry={entry}/>) }
      </div>
      {entries.filter(entry => allowMeditation && entry.meditation).map((entry, i) => <FloatingMessage key={entry.id} entry={entry} lane={i}/>) }
    </div>
  );
}
function FloatingMessage({entry, lane = 0}: {entry: FloatingText; lane?: number}) {
  useEffect(() => {
    const timer = setTimeout(() => useFloatingText.getState().remove(entry.id), entry.duration + 200);
    return () => clearTimeout(timer);
  }, [entry.id, entry.duration]);
  return <span
    className={`floating-text tone-${entry.tone}${entry.meditation ? ' is-meditation' : ' is-action-notice'}`}
    role={entry.meditation ? undefined : 'status'} aria-live={entry.meditation ? undefined : 'polite'} aria-atomic="true" aria-hidden={entry.meditation || undefined}
    style={{'--float-lane': lane, '--notice-duration': `${entry.duration}ms`} as CSSProperties}
    onAnimationEnd={() => useFloatingText.getState().remove(entry.id)}
  >{entry.text}</span>;
}
