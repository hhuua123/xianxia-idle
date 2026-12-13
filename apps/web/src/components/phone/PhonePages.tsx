import { GameSelect } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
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

/** 长清单可以直接选页。保持页号从 0 开始，界面从 1 开始。 */
export function PageTurns({ index, count, change, label }: {
  index: number; count: number; change: (index: number) => void; label: string;
}) {
  if (count < 2) return null;
  return <nav className="phone-turns" aria-label={label + '翻页'}>
    <GameButton skin="secondary" type="button" disabled={!index} onClick={() => change(index - 1)}>‹ 上一页</GameButton>
    <label>
      <span aria-live="polite">{index + 1} / {count}</span>
      {count > 3 && <GameSelect overlay aria-label={label + '跳页'} value={index} onChange={e => change(Number(e.target.value))}>
        {Array.from({ length: count }, (_, i) => <option key={i} value={i}>第 {i + 1} 页</option>)}
      </GameSelect>}
    </label>
    <GameButton skin="secondary" type="button" disabled={index + 1 >= count} onClick={() => change(index + 1)}>下一页 ›</GameButton>
  </nav>;
}

/** 固定每页数量，适合展开后高度变化的行。展开数量框时保留同一批选项。 */
export function usePhoneList<T>(entries: readonly T[], size: number, label: string, initialIndex = 0) {
  const phone = usePhone();
  const [page, setPage] = useState(() => Math.floor(Math.max(0, initialIndex) / size));
  const count = Math.max(1, Math.ceil(entries.length / size));
  const index = Math.min(page, count - 1);
  return {
    visible: phone ? entries.slice(index * size, (index + 1) * size) : entries,
    reset: () => setPage(0),
    controls: phone && <PageTurns index={index} count={count} label={label} change={setPage} />,
  };
}

/** 规则网格只渲染当前页。依据实际剩余高度决定行数，避免依赖特定机型。 */
export function useGridSize(row: number, columns = 1) {
  const ref = useRef<HTMLDivElement>(null);
  const phone = usePhone();
  const [size, setSize] = useState(columns);
  useLayoutEffect(() => {
    const area = ref.current;
    if (!phone || !area) return;
    const measure = () => setSize(columns * Math.max(1, Math.floor(area.clientHeight / row)));
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    measure();
    return () => observer.disconnect();
  }, [phone, row, columns]);
  return { ref, size: phone ? size : null };
}

type Part = { element: HTMLElement; top: number; bottom: number; children: Part[] };

/**
 * 操作面板中的内容不等高。先以自然排版测量，优先整组放入一页，只有
 * 高于整页的组才继续细分。表单和选中项始终留在 React 树里，翻页不重置。
 */
function measureParts(root: HTMLElement, limit: number): Part[] {
  const rows: Part[] = [];
  for (const element of root.children) {
    if (!(element instanceof HTMLElement)) continue;
    const { height, top, bottom } = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    if (style.display === 'contents') {
      rows.push(...measureParts(element, limit));
      continue;
    }
    if (!height || style.position === 'absolute' || style.position === 'fixed') continue;
    const split = height > limit &&
      !element.matches('button, label, select, p, a, .phone-pages') &&
      !Array.from(element.childNodes).some(n => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
    const children = split ? measureParts(element, limit - 8) : [];
    rows.push({ element, top, bottom, children });
  }
  return rows;
}

function paginate(sheet: HTMLElement, limit: number) {
  const parts = measureParts(sheet, limit);
  const spans = new Map<HTMLElement, [number, number]>();
  // 以实际行高分页，避免把同一行中较高的格子拆到下一页。
  const rows: { top: number; bottom: number; cells: HTMLElement[] }[] = [];
  function collect(items: Part[]) {
    for (const { element, top, bottom, children } of items) {
      if (children.length) {
        collect(children);
        continue;
      }
      const last = rows.at(-1);
      if (!last || top >= last.bottom - 1) rows.push({ top, bottom, cells: [element] });
      else {
        last.bottom = Math.max(last.bottom, bottom);
        last.cells.push(element);
      }
    }
  }
  collect(parts);
  let index = 0;
  let start = rows[0]?.top ?? 0;
  for (const row of rows) {
    if (row.top > start && row.bottom - start > limit) {
      index++;
      start = row.top;
    }
    for (const cell of row.cells) spans.set(cell, [index, index]);
  }
  // 容器只在有可见子项时保留，不给下一页留下空框和内边距。
  function group(part: Part): [number, number] {
    if (!part.children.length) return spans.get(part.element)!;
    const children = part.children.map(group);
    const span: [number, number] = [children[0][0], children.at(-1)![1]];
    spans.set(part.element, span);
    return span;
  }
  parts.forEach(group);
  return { spans, count: index + 1 };
}

interface PagesProps { children: ReactNode; label: string; className?: string }
function PagedContent({ children, label, className = '' }: PagesProps) {
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ index: 0, count: 1 });
  const go = useRef<(page: number) => void>(() => {});
  useLayoutEffect(() => {
    const area = frame.current!, page = sheet.current!;
    let index = 0;
    let raf = 0;
    function layout() {
      if (!area.clientWidth) return;
      page.querySelectorAll('[data-phone-away]').forEach(el => {
        if (el.closest('.phone-sheet') === page) el.removeAttribute('data-phone-away');
      });
      area.removeAttribute('data-paged');
      const full = page.clientHeight;
      const { spans, count } = page.scrollHeight <= full + 1
        ? { spans: new Map<HTMLElement, [number, number]>(), count: 1 }
        : paginate(page, Math.max(60, full - 64));
      if (count > 1) area.setAttribute('data-paged', '');
      const show = (next: number) => {
        index = Math.min(next, count - 1);
        spans.forEach(([first, last], element) => {
          element.toggleAttribute('data-phone-away', index < first || index > last);
        });
        page.scrollTop = 0;
        setPosition(old => old.index === index && old.count === count ? old : { index, count });
      };
      go.current = show;
      show(index);
    }
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(layout);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(area);
    window.addEventListener('resize', schedule);
    document.fonts.addEventListener('loadingdone', schedule);
    const updates = new MutationObserver(schedule);
    updates.observe(page, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'hidden'] });
    page.addEventListener('load', schedule, true);
    layout();
    return () => {
      cancelAnimationFrame(raf);
      resize.disconnect();
      window.removeEventListener('resize', schedule);
      document.fonts.removeEventListener('loadingdone', schedule);
      updates.disconnect();
      page.removeEventListener('load', schedule, true);
    };
  }, [label]);
  return <div ref={frame} className={'phone-pages ' + className}>
    <div className="phone-sheet" ref={sheet}>{children}</div>
    <PageTurns {...position} label={label} change={next => go.current(next)} />
  </div>;
}

export function PhonePages(props: PagesProps) {
  return usePhone() ? <PagedContent {...props} /> : <>{props.children}</>;
}
