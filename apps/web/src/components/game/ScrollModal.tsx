import { GameButton } from './GameButton';
import { ScrollArea, usePhone } from '../phone/PhonePages';
import { useEffect, useRef, type ReactNode } from 'react';
import { SealButton } from './SealButton';
import { createPortal } from 'react-dom';
export interface ScrollModalProps {
  open: boolean;
  scene?: boolean;
  /** 固定标题和关闭按钮，宽屏也让正文独立滚动。 */
  scrollBody?: boolean;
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
  /** 主操作放在正文滚动区域之外，查看长列表时仍可直接操作。 */
  footer?: ReactNode;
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
  scene = false,
  scrollBody = false,
  closeLabel = '关闭',
  closePosition = 'bottom',
  focusTitle = false,
  titleClassName = '',
  titleAdornment,
  footer,
  restoreFocus,
}: ScrollModalProps) {
  const compact = usePhone() && !scene;
  const closeTop = closePosition === 'top-right' || compact;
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
      data-scroll-dialog={scrollBody && !compact || undefined}
      data-phone-dialog={compact || undefined}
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
        {closeTop && <GameButton skin="custom" type="button" className="scroll-modal-close" aria-label={closeLabel} onClick={onClose}>×</GameButton>}
        {open && (compact || scrollBody ? <ScrollArea label={title}>{children}</ScrollArea> : children)}
        {open && footer}
        {!closeTop && <SealButton variant="ink" onClick={onClose} className="mt-5 w-full">
          {closeLabel}
        </SealButton>}
      </div>
      <div className="scroll-rod rod-bottom" aria-hidden="true" />
    </dialog>,
    document.body,
  );
}
