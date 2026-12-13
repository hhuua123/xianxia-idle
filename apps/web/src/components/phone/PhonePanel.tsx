import { GameButton } from '../game/GameButton';
import { useState, type ReactNode } from 'react';
import { ScrollModal } from '../game/ScrollModal';
import { usePhone } from './PhonePages';

/** 同一份业务内容在宽屏并排展示，在手机由场景按钮或底栏打开。 */
export function PhonePanel({ title, children, trigger, className = '', open, onOpenChange }: {
  title: string; children: ReactNode; trigger?: ReactNode; className?: string;
  open?: boolean; onOpenChange?: (open: boolean) => void;
}) {
  const [visible, setVisible] = useState(false);
  const change = onOpenChange ?? setVisible;
  if (!usePhone()) return <>{children}</>;
  return <>
    {trigger && <GameButton skin="secondary" fit type="button" className="phone-action" aria-haspopup="dialog" onClick={() => change(true)}>{trigger}</GameButton>}
    <ScrollModal open={open ?? visible} title={title} onClose={() => change(false)}
      className={'phone-panel ' + className} focusTitle closePosition="top-right">{children}</ScrollModal>
  </>;
}
