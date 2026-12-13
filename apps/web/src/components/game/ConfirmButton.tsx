import { useEffect, useState, type ReactNode } from 'react';
import { GameButton, type GameButtonProps } from './GameButton';
import { SealButton, type SealTone } from './SealButton';
import { ScrollModal } from './ScrollModal';
import './confirm-button.css';

const delays = { permanent: 5, change: 3, none: 0 } as const;
type Risk = keyof typeof delays;
type ConfirmProps = Omit<GameButtonProps, 'type'> & {
  risk: Risk;
  resetKey: string | number;
  variant?: SealTone;
};

/** 仅在二次确认打开时挂载。换对象或报价立即重新禁用，计时结束仍须手动点击。 */
export function ConfirmButton({ resetKey, ...props }: ConfirmProps) {
  return <TimedButton key={props.risk + ':' + resetKey} {...props} />;
}

function TimedButton({
  risk,
  variant,
  busy,
  disabled,
  onClick,
  children,
  skin,
  fit,
  ...rest
}: Omit<ConfirmProps, 'resetKey'>) {
  const [left, setLeft] = useState<number>(delays[risk]);
  useEffect(() => {
    if (!left) return;
    const timer = window.setTimeout(() => setLeft(left - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [left]);

  const blocked = !!(left || busy || disabled);
  const props: GameButtonProps = {
    ...rest,
    type: 'button',
    disabled: blocked,
    'aria-busy': busy || rest['aria-busy'],
    'aria-description': left ? left + ' 秒后可确认' : rest['aria-description'],
    onClick: (event) => {
      if (!blocked) onClick?.(event);
    },
    children: (
      <>
        {children}
        {left > 0 && (
          <span className="confirm-seconds" aria-hidden="true">
            （{left} 秒）
          </span>
        )}
      </>
    ),
  };
  return variant ? (
    <SealButton variant={variant} {...props} />
  ) : (
    <GameButton skin={skin} fit={fit} {...props} />
  );
}

/** 无专用核对页的场景使用此弹窗，children 写明具体损失与保留项。 */
export function ConfirmDialog({
  title,
  label,
  risk,
  resetKey,
  children,
  onCancel,
  onConfirm,
  disabled,
}: {
  title: string;
  label: string;
  risk: Risk;
  resetKey: string | number;
  children: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
  disabled?: boolean;
}) {
  return (
    <ScrollModal
      open
      title={title}
      className="confirm-dialog"
      closePosition="top-right"
      onClose={onCancel}
      footer={
        <div className="confirm-actions">
          <GameButton onClick={onCancel}>取消</GameButton>
          <ConfirmButton
            skin={risk === 'none' ? 'primary' : 'danger'}
            risk={risk}
            resetKey={resetKey}
            disabled={disabled}
            onClick={onConfirm}
          >
            {label}
          </ConfirmButton>
        </div>
      }
    >
      <div className="confirm-details">{children}</div>
    </ScrollModal>
  );
}
