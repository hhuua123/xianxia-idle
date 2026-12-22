import type { CSSProperties, ReactNode } from 'react';
import { unboundPetSpecies, sumeruTicket, getItemConfig, GONGFA_RULES, REALMS, getRealmGrade, getRealmGradeById, type RealmGrade, type ManualTier } from '@xianxia/shared';

export function ManualTierBadge({ tier }: { tier: ManualTier }) {
  const rule = GONGFA_RULES.tiers[tier];
  return <span className="grade-badge" data-manual-tier={tier}
    style={{ backgroundColor: rule.color, color: '#16181a', borderColor: '#555b60' }}>
    {rule.name}
  </span>;
}

export function ManualName({ tier, children }: { tier: ManualTier; children: ReactNode }) {
  return <span className="manual-tier-name" data-tier={tier}
    style={{color:GONGFA_RULES.tiers[tier].color}}>{children}</span>;
}

function gradeStyle(grade: RealmGrade | null | undefined): CSSProperties | undefined {
  const token = getRealmGrade(grade);
  if (!token) return undefined;
  return {
    '--grade-solid': token.solid, '--grade-on-solid': token.onSolid,
    '--grade-day-ink': token.light.ink, '--grade-night-ink': token.dark.ink,
    '--grade-day-surface': token.light.nameSurface ?? 'transparent',
    '--grade-night-surface': token.dark.nameSurface ?? 'transparent',
    '--grade-day-outline': token.light.outline, '--grade-night-outline': token.dark.outline,
  } as CSSProperties;
}

export function GradeBadge({ grade }: { grade: RealmGrade | null | undefined }) {
  const token = getRealmGrade(grade);
  return <span className="grade-badge" data-realm-grade={grade ?? undefined} style={gradeStyle(grade)}>
    {token?.gradeLabel ?? (grade === null ? '通用' : '品级未知')}
  </span>;
}

function GradeText({ grade, children }: { grade: RealmGrade | null | undefined; children: ReactNode }) {
  return <span className="grade-text" data-realm-grade={grade ?? undefined} style={gradeStyle(grade)}>{children}</span>;
}

export function RealmLabel({ realmId, children }: { realmId: string; children?: ReactNode }) {
  const token = getRealmGradeById(realmId);
  // Active names come from realm configuration; future ids are presentation-only.
  const fallback = REALMS.find((realm) => realm.id === realmId)?.name ?? token?.realmLabel;
  return <GradeText grade={token?.grade}>{children ?? fallback ?? '境界未知'}</GradeText>;
}

export function ItemName({ itemId, children }: { itemId: string; children?: ReactNode }) {
  const item = getItemConfig(itemId);
  const ticket = sumeruTicket(itemId);
  if (ticket) return <span style={{color:ticket.color}}>{children ?? ticket.name}</span>;
  if (item?.manualTier) return <ManualName tier={item.manualTier}>{children ?? item.name}</ManualName>;
  return <GradeText grade={item?.realmGrade}>{children ?? item?.name ?? '未知物品'}</GradeText>;
}

export function ItemGrade({ itemId }: { itemId: string }) {
  if (unboundPetSpecies(itemId)) return <span className="grade-badge" style={{color:'var(--accent-jade)',borderColor:'currentColor'}}>绿品</span>;
  const ticket=sumeruTicket(itemId);
  if(ticket)return <span className="grade-badge" style={{color:ticket.color,borderColor:ticket.color}}>{ticket.grade}</span>;
  const item = getItemConfig(itemId);
  return item?.manualTier ? <ManualTierBadge tier={item.manualTier} /> : <GradeBadge grade={item?.realmGrade} />;
}

export function ItemGradeFrame({ itemId, className = '', children }: { itemId: string; className?: string; children: ReactNode }) {
  const grade = getItemConfig(itemId)?.realmGrade;
  return <span className={`grade-frame ${className}`} data-realm-grade={grade ?? undefined} style={gradeStyle(grade)}>
    {children}
  </span>;
}
