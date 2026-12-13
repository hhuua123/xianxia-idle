import { GameButton } from '../game/GameButton';
import type { ReactNode } from 'react';
import { countUnlockedItem, resourceUnits, petV3Node, type PetInstance, type PetSpecies, type PlayerState, type getPetYard, type queryPetOffer } from '@xianxia/shared';
import { GameNumber, ItemName, RealmLabel } from '../game';
import {
  APTITUDE_LEVEL_NAMES, bloodStageInfo, itemName, petPortrait, realmPeriodName, type MaterialSource,
} from '../../lib/petPresentation';

export type PetYard = ReturnType<typeof getPetYard>;
export type PetEntry = PetYard['owned'][number];
export type PetOffer = ReturnType<typeof queryPetOffer>;

export function PetPortrait({ speciesId, bloodStage, size = 'main', className = '', alt, preview = false }: {
  speciesId: PetSpecies; bloodStage: PetInstance['bloodStage']; size?: 'main' | 'thumb'; className?: string; alt?: string; preview?: boolean;
}) {
  const art = petPortrait(speciesId, bloodStage, size);
  const stage = bloodStageInfo(bloodStage);
  return (
    <span className={`pet-portrait pet-portrait--${size} ${className}`} data-blood={stage.tone} data-preview={preview || undefined}>
      <img src={art.src} alt={alt ?? art.name} width={size === 'main' ? 512 : 128} height={size === 'main' ? 512 : 128}
        loading={size === 'thumb' ? 'lazy' : undefined} decoding="async" draggable={false} />
    </span>
  );
}

/** 血脉形态：独立的绿/蓝/紫/金语义，文字始终带阶名，不只靠颜色。 */
export function BloodTag({ stage, compact = false }: { stage: number; compact?: boolean }) {
  const info = bloodStageInfo(stage);
  return <span className="pet-blood-tag" data-blood={info.tone} title={`血脉第${stage}阶 · ${info.name}`}>
    {compact ? info.name : `${['一', '二', '三', '四'][stage - 1]}阶 · ${info.name}`}
  </span>;
}

export function PetRealmTag({ pet }: { pet: Pick<PetInstance, 'bloodStage' | 'periodIndex'> & { realmId?: string; v3?: PetInstance['v3'] } }) {
  const node = pet.v3 ? petV3Node(pet.v3.node) : undefined;
  const realmId = node?.realmId ?? pet.realmId ?? ['qi', 'foundation', 'jindan', 'yuanying'][pet.bloodStage - 1]!;
  return <span className="pet-realm-tag"><RealmLabel realmId={realmId}>{realmPeriodName(realmId, node?.periodIndex ?? pet.periodIndex)}{node && `${node.layer}阶`}</RealmLabel></span>;
}

/** 资质：菱形小印，白/绿/金，与血脉缎带区分形状。 */
export function AptitudeChip({ level }: { level: number }) {
  return <span className="pet-apt-chip" data-apt={level}>{APTITUDE_LEVEL_NAMES[level]}</span>;
}

/** 潜能：圆形朱印，王/皇。 */
export function PotentialSeal({ kind, active }: { kind: 'king' | 'emperor' | 'imperial'; active: boolean }) {
  return <span className="pet-potential-seal" data-potential={kind} data-active={active || undefined}
    title={`${kind === 'king' ? '王级' : kind === 'emperor' ? '皇级' : '帝级'}潜能${active ? '已激活' : '未激活'}`}>
    {kind === 'king' ? '王' : kind === 'emperor' ? '皇' : '帝'}
  </span>;
}

export function Check({ ok, children, action }: { ok: boolean; children: ReactNode; action?: ReactNode }) {
  return <li className="pet-check" data-ok={ok || undefined}>
    <span className="pet-check-mark" aria-hidden="true">{ok ? '✓' : '✗'}</span>
    <span className="pet-check-text"><span className="sr-only">{ok ? '已满足：' : '未满足：'}</span>{children}</span>
    {action && <span className="pet-check-action">{action}</span>}
  </li>;
}

/** 报价成本一览：灵气、灵石、材料各列持有。 */
export function OfferCost({ offer, player, showQiCapacity = true }: { offer: PetOffer; player: PlayerState; showQiCapacity?: boolean }) {
  const cost = offer.count > 0 ? offer.cost : offer.plan.cost;
  const rows: ReactNode[] = [];
  if (cost.qi > 0) rows.push(
    <div key="qi" className="pet-cost-row" data-short={offer.plan.qi.available < cost.qi || undefined}>
      <dt>灵气</dt><dd><GameNumber value={cost.qi} /> <small>主池 <GameNumber value={offer.plan.qi.available} />
        {showQiCapacity && <> / 容量 <GameNumber value={offer.plan.qi.capacity} /></>}
        {!!cost.qiRefund && <> · 返还 {cost.qiRefund}</>}
        {!!cost.qiSaved && <> · 共省 {cost.qiSaved}</>}</small></dd>
    </div>,
  );
  if (cost.stones > 0) rows.push(
    <div key="st" className="pet-cost-row" data-short={resourceUnits(player.resources.spiritStone) < cost.stones || undefined}>
      <dt>灵石</dt><dd><GameNumber value={cost.stones} /> <small>持有 <GameNumber value={resourceUnits(player.resources.spiritStone)} /></small></dd>
    </div>,
  );
  for (const [itemId, n] of Object.entries(cost.items)) {
    const have = countUnlockedItem(player, itemId);
    rows.push(
      <div key={itemId} className="pet-cost-row" data-short={have < n || undefined}>
        <dt><ItemName itemId={itemId} /></dt><dd>×{n} <small>持有 {have}</small></dd>
      </div>,
    );
  }
  if (!rows.length) return <p className="pet-muted">无需消耗</p>;
  return <dl className="pet-cost">{rows}</dl>;
}

export function GrantList({ grant }: { grant: Record<string, number> }) {
  const entries = Object.entries(grant).filter(([, n]) => n > 0);
  if (!entries.length) return null;
  return <span className="pet-grant">{entries.map(([id, n], i) => <span key={id}>{i > 0 && '、'}<ItemName itemId={id}>{itemName(id)}</ItemName> ×{n}</span>)}</span>;
}

export function SourceList({ sources, onGo }: { sources: MaterialSource[]; onGo: (source: MaterialSource) => void }) {
  return <ul className="pet-source-list">
    {sources.map((source) => (
      <li key={source.label}>
        <span>{source.label}</span>
        <GameButton skin="link" fit type="button" className="pet-link" onClick={() => onGo(source)}>
          {source.target.kind === 'tab' ? source.target.label : '去获取'}
        </GameButton>
      </li>
    ))}
  </ul>;
}

export function StatDelta({ before, after, suffix = '' }: { before: number; after: number; suffix?: string }) {
  const d = after - before;
  return <span className="pet-delta">
    <GameNumber value={before} suffix={suffix} />
    {d !== 0 && <> → <strong data-up={d > 0 || undefined}><GameNumber value={after} suffix={suffix} /></strong></>}
  </span>;
}
