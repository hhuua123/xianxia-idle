import { GameButton } from '../game/GameButton';
import { PhoneScrollArea } from '../phone/PhonePages';
import { AttributeNumber } from '../game/AttributeNumber';
import { ItemName, ItemGrade, ItemGradeFrame } from '../game/RealmGrade';
import { useId, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { getEquipmentStatContribution, getItemConfig, SKILL_CONFIG, type InventoryEntry, type StatBonuses } from '@xianxia/shared';
import { getInventoryArtwork } from '../../lib/inventoryAssets';
import { formatGameNumber } from '../../utils/formatNumber';

const digits = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 4 });
export function NeishiNumber({ value, suffix = '', signed = false, compact = false }: {
  value: number; suffix?: string; signed?: boolean; compact?: boolean;
}) {
  const prefix = value > 0 && signed ? '+' : '';
  const formatted = Math.abs(value) > 0 && Math.abs(value) < 0.0001
    ? value.toExponential(2) : compact && Number.isInteger(value) ? formatGameNumber(value) : digits.format(value);
  return <span className="ns-number" title={prefix + String(value) + suffix}>{prefix}{formatted}{suffix}</span>;
}

export function GearArt({ entry, emptyIcon, thumbnail = false }: {
  entry?: InventoryEntry | null; emptyIcon?: string; thumbnail?: boolean;
}) {
  const item = entry && getItemConfig(entry.itemId);
  if (!item && !emptyIcon) return null;
  if (!item) return <img alt="" className="ns-empty-gear" src={emptyIcon} />;
  return <ItemGradeFrame itemId={item.id} className="ns-gear-frame">
    <img alt="" src={thumbnail ? item.icon : getInventoryArtwork(item)} />
  </ItemGradeFrame>;
}

export function BonusList({ bonuses, factor = 1, primary = false }: {
  bonuses: StatBonuses; factor?: number; primary?: boolean;
}) {
  const stats = SKILL_CONFIG.statMeta.filter(({id}) => (bonuses[id] ?? 0) !== 0);
  return <>{(primary ? stats.slice(0, 2) : stats).map(({id, name, percent}) => (
    <span key={id} className="ns-bonus">{id === 'crit' ? '暴击几率' : name} <AttributeNumber value={bonuses[id]! * factor} signed suffix={percent ? '%' : ''} /></span>
  ))}</>;
}

export function GearName({ entry }: { entry: InventoryEntry }) {
  return <span className="ns-item-name">
    <ItemName itemId={entry.itemId} /> <ItemGrade itemId={entry.itemId} /> {entry.enhanceLevel === 0 ? <span className="ns-number">+0</span> : <NeishiNumber value={entry.enhanceLevel} signed />}
  </span>;
}

export function ItemBase({ entry }: { entry: InventoryEntry }) {
  return <BonusList bonuses={getEquipmentStatContribution(entry.itemId, 0, entry.forgedRolls, entry.soulMix).base} />;
}

export function NeishiDialog({ title, subtitle, className, style, close, children }: {
  title: string; subtitle?: string; className: string; style?: CSSProperties; close: () => void; children: ReactNode;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.showModal();
    titleRef.current?.focus({preventScroll:true});
    return () => {
      dialog.close();
      if (trigger?.isConnected) trigger.focus({preventScroll:true});
    };
  }, []);
  return <dialog ref={ref} aria-labelledby={id} className={`ns-dialog ${className}`} style={style}
    onCancel={(e) => { e.preventDefault(); close(); }}
    onClick={(e) => {
      if (e.target !== e.currentTarget) return;
      const box = e.currentTarget.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) close();
    }}
    onKeyDown={(e) => {
      if (e.key === 'Escape' && (e.repeat || e.nativeEvent.isComposing)) e.preventDefault();
    }}>
    <header className="ns-dialog-head">
      <div><h2 id={id} tabIndex={-1} ref={titleRef}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
      <GameButton skin="custom" className="ns-close" aria-label="关闭" type="button" onClick={close}>×</GameButton>
    </header>
    <PhoneScrollArea label={title}>{children}</PhoneScrollArea>
  </dialog>;
}
