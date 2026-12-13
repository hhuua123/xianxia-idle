import { GameSearch } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { useMemo, useState } from 'react';
import {
  getSectRoster,
  getSectRosterSummary,
  NPC_ROSTER_REALMS,
  type RosterNpc,
  type SectId,
} from '@xianxia/shared';
import { formatRealmNode } from '../../lib/realmPresentation';
import { ScrollModal, SealBadge } from '../game';

const PAGE = 30;
const REALM_NAMES: Record<(typeof NPC_ROSTER_REALMS)[number], string> = {
  yuanying: '元婴',
  jindan: '金丹',
  foundation: '筑基',
  qi: '练气',
};
const AGE_NAMES: Record<RosterNpc['ageBand'], string> = { youth: '青年', mid: '中年', elder: '老成' };
const TIER_TONE = { strong: 'gold', middle: 'jade', weak: 'ink' } as const;
type Filter = 'all' | (typeof NPC_ROSTER_REALMS)[number];

/** 内务执事掌管的同门名录：全服共用名册，只读展示。 */
export function SectRosterBook({ sectId, sectName }: { sectId: SectId; sectName: string }) {
  const roster = getSectRoster(sectId);
  const summary = getSectRosterSummary(sectId);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [selected, setSelected] = useState<RosterNpc | null>(null);
  const keyword = query.trim();
  const list = useMemo(
    () =>
      roster.filter(
        (npc) => (filter === 'all' || npc.realm.realmId === filter) && (!keyword || npc.name.includes(keyword)),
      ),
    [roster, filter, keyword],
  );
  const shown = list.slice(0, limit);
  const reset = (next: () => void) => {
    next();
    setLimit(PAGE);
  };
  const tabs: { id: Filter; label: string; count: number }[] = [
    { id: 'all', label: '全部', count: summary.total },
    ...NPC_ROSTER_REALMS.map((id) => ({ id, label: REALM_NAMES[id], count: summary.counts[id] })),
  ];
  return (
    <section className="sect-mingce" aria-label="同门名录">
      <header className="sect-mingce-head">
        <h3>
          {sectName}同门名录 <SealBadge variant={TIER_TONE[summary.tier]}>{summary.tierName}</SealBadge>
        </h3>
        <p>
          在册弟子 <strong data-roster-total>{summary.total}</strong> 人。名录由内务堂誊录，按境界高低排列。
        </p>
      </header>
      <div className="sect-mingce-tools">
        <div className="sect-mingce-tabs" role="group" aria-label="按境界筛选">
          {tabs.map((tab) => (
            <GameButton skin="tab" fit
              key={tab.id}
              type="button"
              aria-pressed={filter === tab.id}
              onClick={() => reset(() => setFilter(tab.id))}
            >
              {tab.label}
              <small>{tab.count}</small>
            </GameButton>
          ))}
        </div>
        <GameSearch
          className="sect-mingce-search"
          placeholder="查找姓名"
          aria-label="查找同门姓名"
          value={query}
          onChange={(event) => reset(() => setQuery(event.target.value))}
        />
      </div>
      {list.length === 0 ? (
        <p className="sect-mingce-empty">名录中查无此人。</p>
      ) : (
        <ul className="sect-mingce-list">
          {shown.map((npc) => (
            <li key={npc.id}>
              <GameButton skin="custom" type="button" onClick={() => setSelected(npc)} aria-label={`${npc.name}，${formatRealmNode(npc.realm)}`}>
                <img src={npc.avatar} alt="" loading="lazy" />
                <span>
                  <strong>{npc.name}</strong>
                  <small data-realm={npc.realm.realmId}>{formatRealmNode(npc.realm)}</small>
                  <em>{npc.style.name}</em>
                </span>
              </GameButton>
            </li>
          ))}
        </ul>
      )}
      {list.length > shown.length && (
        <GameButton skin="secondary" fit type="button" className="sect-mingce-more" onClick={() => setLimit((n) => n + PAGE)}>
          续翻名录（余 {list.length - shown.length} 人）
        </GameButton>
      )}
      <ScrollModal
        open={selected !== null}
        title={selected?.name ?? ''}
        onClose={() => setSelected(null)}
        className="sect-mingce-dialog"
      >
        {selected && (
          <div className="sect-mingce-profile">
            <img src={selected.avatar} alt="" />
            <div>
              <p className="sect-mingce-realm">{formatRealmNode(selected.realm)}</p>
              <p className="sect-mingce-tags">
                <SealBadge variant="ink">{selected.gender === 'male' ? '男' : '女'}</SealBadge>
                <SealBadge variant="ink">{AGE_NAMES[selected.ageBand]}</SealBadge>
                <SealBadge variant="jade">{selected.style.name}</SealBadge>
              </p>
              <dl className="sect-service-rules">
                <div>
                  <dt>性情</dt>
                  <dd>
                    {selected.traits[0]}、{selected.traits[1]}
                  </dd>
                </div>
                <div>
                  <dt>出身</dt>
                  <dd>{selected.origin.text}</dd>
                </div>
                <div>
                  <dt>小传</dt>
                  <dd>{selected.bio}</dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </ScrollModal>
    </section>
  );
}
