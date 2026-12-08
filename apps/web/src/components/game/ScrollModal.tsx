import { useEffect, useRef, type ReactNode } from 'react';
import { SealButton } from './SealButton';
import { createPortal } from 'react-dom';
export interface ScrollModalProps {
  open: boolean;
  title: string;
  titleContent?: ReactNode;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  closeLabel?: string;
  closePosition?: 'bottom' | 'top-right';
  focusTitle?: boolean;
  titleClassName?: string;
  titleAdornment?: ReactNode;
  restoreFocus?: () => void;
}
/** 原生 dialog 保留焦点圈定、Escape 与关闭后焦点恢复，装饰轴杆不进入辅助技术树。 */
export function ScrollModal({
  open,
  title,
  titleContent,
  children,
  onClose,
  className = '',
  closeLabel = '关闭',
  closePosition = 'bottom',
  focusTitle = false,
  titleClassName = '',
  titleAdornment,
  restoreFocus,
}: ScrollModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      if (focusTitle) {
        heading.current?.focus({ preventScroll: true });
        dialog.scrollTop = 0;
      }
    }
    if (!open && dialog.open) {
      dialog.close();
      restoreFocus?.();
    }
  }, [open, focusTitle, restoreFocus]);
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      className={`scroll-modal ${className}`}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); onClose(); }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (event.repeat || event.nativeEvent.isComposing))
          event.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="scroll-rod rod-top" aria-hidden="true" />
      <div className="scroll-modal-page">
        <h2
          ref={heading}
          tabIndex={focusTitle ? -1 : undefined}
          className={`scroll-modal-title ${titleClassName}`}
        >
          {titleContent ?? title}{titleAdornment}
        </h2>
        {closePosition === 'top-right' && <button type="button" className="scroll-modal-close" aria-label={closeLabel} onClick={onClose}>×</button>}
        {open && children}
        {closePosition === 'bottom' && <SealButton variant="ink" onClick={onClose} className="mt-5 w-full">
          {closeLabel}
        </SealButton>}
      </div>
      <div className="scroll-rod rod-bottom" aria-hidden="true" />
    </dialog>,
    document.body,
  );
}
