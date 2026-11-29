/** 占位页：洞府（Ticket 1.3）/ 宗门 / 大地图 / 内视纳戒（Phase 2 实装） */

import { ScrollCard } from '../components/game';

export function PlaceholderPage({
  title,
  hint,
  extra,
}: {
  title: string;
  hint: string;
  extra?: string;
}) {
  return (
    <div className="space-y-4">
      <ScrollCard className="game-placeholder text-center">
        <h2 className="font-title mb-2 text-base font-semibold">{title}</h2>
        <p className="text-sm text-[var(--text-secondary)]">{hint}</p>
        {extra && <p className="mt-2 text-xs text-[var(--text-secondary)]">{extra}</p>}
      </ScrollCard>
    </div>
  );
}

export function SectPage() {
  return (
    <PlaceholderPage
      title="宗门 · 尚未拜入"
      hint="练气之后方可拜入川国六大门派（青云剑宗、霸刀门、御灵谷、镇岳宗、星罗阁、影月派）。"
      extra="Phase 2 开放：月俸、宗门悬赏、职务晋升与叛门恩仇。"
    />
  );
}

export function MapPage() {
  return (
    <PlaceholderPage
      title="大地图 · 雾锁川国"
      hint="天川主城的 MUD 街区、境界秘境与问鼎碑将在 Phase 2 开放探索。"
    />
  );
}

export function InventoryPage() {
  return (
    <PlaceholderPage
      title="内视 · 纳戒"
      hint="装备法宝、丹药、功法图纸、材料原石与奇物信物的纳戒整理将在 Phase 2 开放。"
    />
  );
}
