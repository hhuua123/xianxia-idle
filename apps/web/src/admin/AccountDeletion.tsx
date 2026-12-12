import { useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import type { OpsPlayer } from '@xianxia/shared';
import { Avatar, dt, Loading, Pager, useResult, type Edit } from './base';

export function AccountDeletion({ revision, edit }: { revision: number; edit: (value: Edit) => void }) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  return (
    <section className="panel account-removal">
      <div className="bar">
        <h2>查找要删除的账号</h2>
        <div className="field-search">
          <Search />
          <input aria-label="查找要删除的账号" placeholder="账号名、道号或玩家编号" maxLength={64}
            value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} />
        </div>
      </div>
      {query.trim() ? (
        <Matches key={JSON.stringify([query, page, revision])} query={query.trim()} page={page} change={setPage} edit={edit} />
      ) : (
        <p className="hint">每次只能删除一个账号。请先退出游戏，再核对账号名和玩家编号。删除会清除云端存档、快照和邮件，后台操作记录会保留。</p>
      )}
    </section>
  );
}

function Matches({ query, page, change, edit }: {
  query: string; page: number; change: (page: number) => void; edit: (value: Edit) => void;
}) {
  const size = 8;
  const { value, error } = useResult<{ total: number; rows: OpsPlayer[] }>(
    'players?page=' + page + '&size=' + size + '&q=' + encodeURIComponent(query),
  );
  if (!value) return <Loading error={error} />;
  return (
    <>
      {!value.rows.length && <p className="hint">没有找到匹配的账号。</p>}
      {value.rows.map((p) => (
        <article key={p.playerNo}>
          <Avatar p={p} />
          <div>
            <strong>{p.username}</strong>
            <p>#{p.playerNo} · {p.displayName ?? '未创角'}{p.displayName && ' · ' + p.realm}</p>
            <small>{p.status === 'frozen' ? '已冻结 · ' : ''}注册于 {dt(p.createdAt, true)}</small>
          </div>
          <button className="danger" onClick={() => edit({ action: 'deleteAccount', player: p })}>
            <Trash2 />删除账号
          </button>
        </article>
      ))}
      {value.total > size && <Pager page={page} size={size} total={value.total} change={change} />}
    </>
  );
}
