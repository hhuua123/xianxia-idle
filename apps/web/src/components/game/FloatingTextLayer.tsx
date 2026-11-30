import { useEffect, useRef, type CSSProperties } from 'react';
import { create } from 'zustand';
export type FloatingTone = 'jade' | 'gold' | 'cinnabar';
interface FloatingText {
  id: number;
  text: string;
  tone: FloatingTone;
  meditation: boolean;
}
interface FloatingStore {
  entries: FloatingText[];
  show: (text: string, tone?: FloatingTone, meditation?: boolean) => void;
  remove: (id: number) => void;
  clear: () => void;
  clearMeditation: () => void;
}
let nextId = 0;
/** 纯展示状态，不持久化、不修改玩家数据；队列有界，动画结束与卸载均清理。 */
export const useFloatingText = create<FloatingStore>((set) => ({
  entries: [],
  show: (text, tone = 'jade', meditation = false) =>
    set((s) => ({
      entries: [...s.entries.slice(-3), { id: ++nextId, text, tone, meditation }],
    })),
  remove: (id) => set((s) => ({ entries: s.entries.filter((e) => e.id !== id) })),
  clear: () => set({ entries: [] }),
  clearMeditation: () =>
    set((s) =>
      s.entries.some((entry) => entry.meditation)
        ? { entries: s.entries.filter((entry) => !entry.meditation) }
        : s,
    ),
}));
export function floatText(text: string, tone: FloatingTone = 'jade') {
  useFloatingText.getState().show(text, tone);
}
export function FloatingTextLayer({
  allowMeditation = true,
}: {
  allowMeditation?: boolean;
}) {
  const entries = useFloatingText((s) => s.entries);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const hideMeditation = () => {
      if (!allowMeditation || document.querySelector('dialog[open]')) {
        useFloatingText.getState().clearMeditation();
      }
    };
    hideMeditation();
    const observer = new MutationObserver(hideMeditation);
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
    const timers = entries.map((entry) =>
      setTimeout(() => useFloatingText.getState().remove(entry.id), 1800),
    );
    return () => timers.forEach(clearTimeout);
  }, [entries]);
  useEffect(() => () => useFloatingText.getState().clear(), []);
  return (
    <div ref={ref} popover="manual" className="floating-text-layer" aria-hidden="true">
      {entries
        .filter((entry) => allowMeditation || !entry.meditation)
        .map((entry, i) => (
          <span
            key={entry.id}
            className={`floating-text tone-${entry.tone}${entry.meditation ? ' is-meditation' : ''}`}
            style={{ '--float-lane': i } as CSSProperties}
            onAnimationEnd={() => useFloatingText.getState().remove(entry.id)}
          >
            {entry.text}
          </span>
        ))}
    </div>
  );
}
