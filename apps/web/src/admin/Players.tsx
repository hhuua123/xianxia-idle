import { useState } from 'react';
import { ArrowRight, Send, Search, MailPlus, Snowflake, Sun, Gem, ChevronRight } from 'lucide-react';
import {
  getItemConfig,
  mailResources,
  RESOURCE_IDS,
  type OpsPlayer,
  type OpsDetails,
  type OpsRole,
} from '@xianxia/shared';
import { getInventoryArtwork } from '../lib/inventoryAssets';
import { ago, Avatar, Drawer, dt, Loading, num, Pager, Pill, useResult, type Edit } from './base';

interface Props {
  revision: number;
  role: OpsRole;
  edit: (value: Edit) => void;
  open: (n: number) => void;
}
export function Players({
  revision,
  role,
  edit,
  open,
  overview,
  all,
  initial = '',
}: Props & { overview?: boolean; all: () => void; initial?: string }) {
  const [q, search] = useState(initial);
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [picked, set] = useState<number[]>([]);
  const size = overview ? 6 : 12;
  const { value, error } = useResult<{ total: number; rows: OpsPlayer[] }>(
    'players?page=' + page + '&size=' + size + '&filter=' + filter + '&q=' + encodeURIComponent(q),
    revision,
  );
  const canPick = !overview && role !== 'viewer';
  return (
    <section className="panel players">
      {overview ? (
        <div className="bar">
          <h2>最近同步玩家</h2>
          <button className="link" onClick={all}>
            全部玩家 <ArrowRight />
          </button>
        </div>
      ) : (
        <div className="bar toolbar">
          <div className="field-search">
            <Search />
            <input
              placeholder="搜索道号、账号或编号"
              value={q}
              onChange={(e) => {
                search(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="账号状态"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">全部账号</option>
            <option value="active">正常角色</option>
            <option value="pending">未创角</option>
            <option value="frozen">已冻结</option>
          </select>
          {canPick && <small>勾选角色可批量发信{role === 'admin' ? '或推送' : ''}</small>}
        </div>
      )}
      {picked.length > 0 && (
        <div className="bar selected">
          <strong>已选 {picked.length} 人</strong>
          <button className="link" onClick={() => set([])}>
            清空
          </button>
          {role === 'admin' && (
            <button onClick={() => edit({ action: 'release', numbers: picked })}>
              <Send /> 指定推送
            </button>
          )}
          <button className="primary" onClick={() => edit({ action: 'mail', numbers: picked })}>
            <MailPlus /> 批量发信
          </button>
        </div>
      )}
      {!value ? (
        <Loading error={error} />
      ) : !value.rows.length ? (
        <div className="empty">没有匹配的玩家</div>
      ) : (
        <table className="player-table">
          <thead>
            <tr>
              {canPick && <th />}
              <th>玩家</th>
              <th>玩家编号</th>
              <th>境界</th>
              <th>灵石</th>
              <th>最近同步</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {value.rows.map((p) => {
              const disabled = p.status !== 'active' || !p.displayName;
              const checked = picked.includes(p.playerNo);
              return (
                <tr key={p.playerNo} onClick={() => open(p.playerNo)}>
                  {canPick && (
                    <td className="check" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={'选择 ' + p.playerNo}
                        disabled={disabled}
                        checked={checked}
                        onChange={() =>
                          set(checked ? picked.filter((n) => n !== p.playerNo) : [...picked, p.playerNo])
                        }
                      />
                    </td>
                  )}
                  <td className="person">
                    <Avatar p={p} />
                    <span>
                      {p.displayName || p.username}
                      <small className="mobile">#{p.playerNo}</small>
                    </span>
                  </td>
                  <td className="number">#{p.playerNo}</td>
                  <td className="realm">{p.realm}</td>
                  <td className="stones">
                    <Gem />
                    {num(p.stones)}
                  </td>
                  <td className="synced" title={dt(p.synced, true)}>
                    {ago(p.synced)}
                  </td>
                  <td className="account-status">
                    <AccountStatus p={p} />
                  </td>
                  <td className="cell-action">
                    <button
                      className="link"
                      onClick={(e) => {
                        e.stopPropagation();
                        open(p.playerNo);
                      }}
                    >
                      详情 <ChevronRight />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {!overview && value && <Pager total={value.total} size={size} page={page} change={setPage} />}
    </section>
  );
}
function AccountStatus({ p }: { p: OpsPlayer }) {
  return p.status !== 'active' ? (
    <Pill tone="red">已冻结</Pill>
  ) : p.displayName ? (
    <Pill>正常</Pill>
  ) : (
    <Pill tone="muted">未创角</Pill>
  );
}
export function PlayerDrawer({
  no,
  revision,
  edit,
  role,
  close,
}: Omit<Props, 'open'> & { no: number; close: () => void }) {
  const { value: p, error } = useResult<OpsDetails>('players/' + no, revision);
  const [tab, change] = useState('角色资料');
  return (
    <Drawer title="玩家详情" close={close}>
      {!p ? (
        <Loading error={error} />
      ) : (
        <>
          <div className="drawer-body">
            <div className="identity">
              <Avatar p={p} />
              <div>
                <h2>
                  {p.displayName ?? '未创角'} <AccountStatus p={p} />
                </h2>
                <small>
                  #{p.playerNo} · {p.username}
                </small>
              </div>
            </div>
            <div className="tabs">
              {['角色资料', '纳戒与装备', '邮件与推送', '游戏操作'].map((t) => (
                <button className={tab === t ? 'on' : ''} key={t} onClick={() => change(t)}>
                  {t}
                </button>
              ))}
            </div>
            {tab === '角色资料' ? (
              <>
                <Facts
                  data={{
                    注册时间: dt(p.createdAt, true),
                    最近同步: dt(p.synced, true),
                    当前境界: p.realm,
                    所在门派: p.sect,
                  }}
                />
                {p.displayName && (
                  <>
                    <h3>
                      随身资源 <small>存档 v{p.version}</small>
                    </h3>
                    <div className="wallet">
                      {RESOURCE_IDS.map((k) => (
                        <span key={k}>
                          {mailResources[k]}
                          <b>{num(p.resources[k])}</b>
                        </span>
                      ))}
                    </div>
                    <h3>修行与成长</h3>
                    <Facts data={{ ...p.attributes, ...p.growth }} />
                  </>
                )}
              </>
            ) : tab === '纳戒与装备' ? (
              p.inventory.length ? (
                p.inventory.map((entry) => {
                  const item = getItemConfig(entry.itemId);
                  return (
                    <div className="listline" key={entry.instanceId}>
                      {item && <img className="item-image" src={getInventoryArtwork(item)} alt="" />}
                      <b>{item?.name || entry.itemId}</b>
                      {entry.enhanceLevel > 0 && ' +' + entry.enhanceLevel}
                      {p.equipped.includes(entry.instanceId) && <Pill>已装备</Pill>}
                      {entry.locked && <Pill tone="amber">锁定</Pill>}
                      <span>× {entry.quantity}</span>
                    </div>
                  );
                })
              ) : (
                <p className="empty">暂无物品</p>
              )
            ) : tab === '游戏操作' ? (
              p.actions.length ? (
                p.actions.map((a, i) => (
                  <div className="listline" key={i}>
                    {a.name}
                    <small>{dt(a.at)}</small>
                  </div>
                ))
              ) : (
                <p className="empty">暂无已结算的操作记录</p>
              )
            ) : p.mail.length ? (
              p.mail.map((m) => (
                <div className="listline" key={m.id}>
                  {m.title}
                  <Pill tone="muted">{m.status}</Pill>
                  <small>{dt(m.at)}</small>
                </div>
              ))
            ) : (
              <p className="empty">暂无投递记录</p>
            )}
          </div>
          <footer>
            {role === 'admin' && (
              <button
                className={p.status === 'active' ? 'danger' : ''}
                onClick={() => edit({ action: p.status === 'active' ? 'freeze' : 'unfreeze', player: p })}
              >
                {p.status === 'active' ? (
                  <>
                    <Snowflake />
                    冻结账号
                  </>
                ) : (
                  <>
                    <Sun />
                    解冻账号
                  </>
                )}
              </button>
            )}
            <div className="spacer" />
            {role === 'admin' && p.displayName && p.status === 'active' && (
              <button onClick={() => edit({ action: 'release', numbers: [no] })}>
                <Send />
                推送测试
              </button>
            )}
            {role !== 'viewer' && p.displayName && p.status === 'active' && (
              <button className="primary" onClick={() => edit({ action: 'mail', numbers: [no] })}>
                <MailPlus />
                发邮件
              </button>
            )}
          </footer>
        </>
      )}
    </Drawer>
  );
}
export function Facts({ data }: { data: Record<string, string | number> }) {
  return (
    <dl className="facts">
      {Object.entries(data).map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
