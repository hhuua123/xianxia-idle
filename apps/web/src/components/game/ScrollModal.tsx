import { useEffect, useRef, type ReactNode } from 'react';
import { SealButton } from './SealButton';
import { createPortal } from 'react-dom';
export interface ScrollModalProps {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
  className?: string;
  closeLabel?: string;
}
/** 原生 dialog 保留焦点圈定、Escape 与关闭后焦点恢复，装饰轴杆不进入辅助技术树。 */
export function ScrollModal({
  open,
  title,
  children,
  onClose,
  className = '',
  closeLabel = '关闭',
}: ScrollModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return createPortal(
    <dialog
      ref={ref}
      aria-label={title}
      className={`scroll-modal ${className}`}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="scroll-rod rod-top" aria-hidden="true" />
      <div className="scroll-modal-page">
        <h2 className="scroll-modal-title">{title}</h2>
        {open && children}
        <SealButton variant="ink" onClick={onClose} className="mt-5 w-full">
          {closeLabel}
        </SealButton>
      </div>
      <div className="scroll-rod rod-bottom" aria-hidden="true" />
    </dialog>,
    document.body,
  );
}
