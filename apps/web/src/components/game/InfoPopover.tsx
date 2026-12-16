import { GameButton } from './GameButton';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
/** Viewport-constrained game detail sheet, independent of the scene's transforms. */
export function InfoPopover({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 12, top: 12 });
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = trigger.current?.getBoundingClientRect();
      const box = panel.current?.getBoundingClientRect();
      if (!anchor || !box) return;
      const width = window.innerWidth, height = window.innerHeight;
      const preferredTop = anchor.top - box.height - 10;
      const top = preferredTop >= 12 ? preferredTop : anchor.bottom + 10;
      setPosition({ left: Math.max(12, Math.min(anchor.left, width - box.width - 12)),
        top: Math.max(12, Math.min(top, height - box.height - 12)) });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); };
  }, [open, children]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!trigger.current?.contains(event.target as Node) && !panel.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape, true); };
  }, [open]);
  return <span className="game-info">
    <GameButton skin="custom" ref={trigger} type="button" className="game-info-trigger" aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
      <img src="/assets/ui/details_jade_icon.webp" alt="" />
    </GameButton>
    {open && createPortal(<div ref={panel} className="game-info-panel" role="dialog" aria-label={label}
      style={{ position: 'fixed', left: position.left, top: position.top, bottom: 'auto' }}>{children}</div>, trigger.current?.closest('dialog')??document.body)}
  </span>;
}
