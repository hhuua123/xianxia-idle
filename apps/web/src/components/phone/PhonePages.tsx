import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

const query = '(max-width: 760px)';
function subscribe(update: () => void) {
  const media = window.matchMedia(query);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

export function usePhone() {
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

/** 规则网格只渲染当前页。依据实际剩余高度决定行数，避免依赖特定机型。 */
export function useGridSize(row: number, columns = 1) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(columns);
  useLayoutEffect(() => {
    const area = ref.current;
    if (!area) return;
    const measure = () => {
      const style = getComputedStyle(area);
      const rowHeight = parseFloat(style.getPropertyValue('--grid-pitch')) || row;
      const cols = Number(style.getPropertyValue('--grid-columns')) || columns;
      setSize(cols * Math.max(1, Math.floor(area.clientHeight / rowHeight)));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    measure();
    return () => observer.disconnect();
  }, [row, columns]);
  return { ref, size };
}

interface ScrollAreaProps { children: ReactNode; label: string; className?: string; initialSelector?: string }

/** 外层占满分配的空间，只让正文滚动。内容更新时保留当前位置。 */
export function ScrollArea({ children, label, className = '', initialSelector }: ScrollAreaProps) {
  const sheet = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const area = sheet.current!;
    area.scrollTop = 0;
    if (!initialSelector) return;
    // 等弹窗打开后再测量，且只移动当前面板。
    const frame = requestAnimationFrame(() => {
      const active = area.querySelector<HTMLElement>(initialSelector);
      if (active) area.scrollTop += active.getBoundingClientRect().top - area.getBoundingClientRect().top;
    });
    return () => cancelAnimationFrame(frame);
  }, [label, initialSelector]);
  return <div className={'phone-pages ' + className}>
    <div className="phone-sheet" ref={sheet} role="group" aria-label={label}>{children}</div>
  </div>;
}

export function PhoneScrollArea(props: ScrollAreaProps) {
  return usePhone() ? <ScrollArea {...props} /> : <>{props.children}</>;
}

// 手机的外层抽屉已有滚动区，避免在里面再套一层。
export function DesktopScrollArea(props: ScrollAreaProps) {
  return usePhone() ? <>{props.children}</> : <ScrollArea {...props} />;
}
