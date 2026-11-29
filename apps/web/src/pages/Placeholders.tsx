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

export function MapPage() {
  return (
    <PlaceholderPage
      title="大地图 · 雾锁川国"
      hint="天川主城的 MUD 街区、境界秘境与问鼎碑将在 Phase 2 开放探索。"
    />
  );
}
