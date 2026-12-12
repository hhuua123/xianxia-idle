import { useState } from 'react';
import {
  ChevronRight,
  Pause,
  Play,
  TrendingUp,
  Mail,
  Undo2,
  Search,
  CheckCheck,
  PackageCheck,
  Radio,
} from 'lucide-react';
import { audienceText, giftText, type OpsCampaignView, type OpsReport } from '@xianxia/shared';
import { dt, expired, num, shown, Status, Drawer, Loading, Pager, useResult, type Edit } from './base';
import { Facts } from './Players';

type Props = { report: OpsReport; edit: (v: Edit) => void };
export function Campaigns({
  report,
  kind,
  open,
  edit,
}: Props & { kind: OpsCampaignView['kind']; open: (row: OpsCampaignView) => void }) {
  const release = kind === 'release';
  const [q, set] = useState('');
  const rows = report.campaigns.filter(
    (c) => c.kind === kind && (c.title + ' ' + (c.version ?? '')).includes(q.trim()),
  );
  return (
    <>
      {release && (
        <section className="panel versions">
          <div className="bar">
            <h2>可用版本</h2>
            <small>
              <CheckCheck /> 签名与资源已校验
            </small>
          </div>
          <div>
            {report.packages.map((pkg) => (
              <article key={pkg.version}>
                <PackageCheck />
                <div>
                  <h3>
                    v{pkg.version} <small>{pkg.channel === 'dev' ? '开发版' : '正式版'}</small>
                  </h3>
                  <small>
                    {(pkg.bytes / 1048576).toFixed(1)} MB · 底包 ≥ {pkg.minShell}
                  </small>
                </div>
                {report.role === 'admin' && (
                  <button className="link" onClick={() => edit({ action: 'release', version: pkg.version })}>
                    推送 <ChevronRight />
                  </button>
                )}
              </article>
            ))}
          </div>
          {!report.packages.length && <div className="empty">暂无有效的已签名版本</div>}
        </section>
      )}
      <section className="panel campaigns">
        <div className="bar">
          <h2>{release ? '推送任务' : kind === 'notice' ? '公告记录' : '发放记录'}</h2>
          <div className="field-search">
            <Search />
            <input
              placeholder={release ? '搜索标题或版本号' : '搜索标题'}
              value={q}
              onChange={(e) => set(e.target.value)}
            />
          </div>
        </div>
        {rows.map((row) => (
          <button className="campaign" key={row.id} onClick={() => open(row)}>
            <span className="metric-icon">{release ? <Radio /> : <Mail />}</span>
            <span>
              <b>
                {row.title} {row.version && ' · v' + row.version}
              </b>
              <small>
                {dt(row.createdAt)} · {audienceText(row.audience)}
              </small>
            </span>
            <span>
              <b>{release ? '入选 ' + shown(row) + ' / ' + row.total : '投递 ' + row.total + ' 人'}</b>
              <small>
                {release
                  ? '已请求 ' + row.offered + ' 人'
                  : '已读 ' + row.read + ' 人' + (row.gifts.length ? ' · 已领 ' + row.claimed + ' 人' : '')}
              </small>
            </span>
            <Status row={row} />
            <ChevronRight />
          </button>
        ))}
        {!rows.length && <div className="empty">暂无匹配的记录</div>}
      </section>
    </>
  );
}
interface Recipients {
  total: number;
  rows: {
    rank: number;
    user: { playerNo: number; displayName: string };
    claimedAt: string | null;
    readAt: string | null;
    offeredAt: string | null;
  }[];
}
export function CampaignDrawer({
  report,
  row,
  close,
  edit,
  revision,
}: Props & { row: OpsCampaignView; close: () => void; revision: number }) {
  const [page, setPage] = useState(1);
  const [q, set] = useState('');
  const { value, error } = useResult<Recipients>(
    'campaigns/' + row.id + '?page=' + page + '&q=' + encodeURIComponent(q),
    revision,
  );
  const release = row.kind === 'release';
  return (
    <Drawer title={release ? '推送详情' : row.kind === 'notice' ? '公告详情' : '邮件详情'} close={close}>
      <div className="drawer-body">
        <div className="bar">
          <h2>{row.title}</h2>
          <Status row={row} />
        </div>
        <p className="message">{row.body}</p>
        <Facts
          data={
            release
              ? {
                  目标版本: 'v' + row.version,
                  当前比例: row.percent + '%',
                  投放范围: audienceText(row.audience),
                  已入选: shown(row) + ' / ' + num(row.total) + ' 人',
                  已请求清单: row.offered + ' 人',
                  创建时间: dt(row.createdAt, true),
                }
              : {
                  发送范围: audienceText(row.audience),
                  送达人数: row.total,
                  已读人数: row.read,
                  已领人数: row.claimed,
                  发送时间: dt(row.createdAt, true),
                  到期时间: dt(row.expiresAt, true),
                }
          }
        />
        {!!row.gifts.length && <p className="message">每人附件　{giftText(row.gifts)}</p>}
        {release && (
          <p className="hint">
            入选玩家登录后检查更新。请求清单不代表安装完成。暂停后停止下发新清单，已下载的包仍可使用。
          </p>
        )}
        <div className="bar">
          <h3>名单明细</h3>
          <div className="field-search">
            <Search />
            <input
              placeholder="查玩家编号"
              inputMode="numeric"
              value={q}
              onChange={(e) => {
                set(e.target.value.replace(/\D/g, ''));
                setPage(1);
              }}
            />
          </div>
        </div>
        {!value ? (
          <Loading error={error} />
        ) : (
          <>
            {value.rows.map((r) => (
              <div className="listline" key={r.rank}>
                <b>{r.user.displayName}</b>
                <small>#{r.user.playerNo}</small>
                <span>
                  {release
                    ? r.offeredAt
                      ? '已请求'
                      : r.rank > shown(row)
                        ? '待扩批'
                        : row.status === 'paused'
                          ? '已暂停'
                          : '已入选'
                    : r.claimedAt
                      ? '已领取'
                      : row.status === 'revoked'
                        ? '已撤回'
                        : expired(row)
                          ? '已过期'
                          : r.readAt
                            ? '已读'
                            : '未读'}
                </span>
              </div>
            ))}
            <Pager page={page} change={setPage} total={value.total} size={12} />
          </>
        )}
      </div>
      {release
        ? report.role === 'admin' && (
            <footer>
              {row.status === 'active' ? (
                <>
                  <button onClick={() => edit({ action: 'pause', row })}>
                    <Pause />
                    暂停推送
                  </button>
                  {row.percent < 100 && (
                    <button className="primary" onClick={() => edit({ action: 'expand', row })}>
                      <TrendingUp />
                      扩大推送
                    </button>
                  )}
                </>
              ) : (
                <button className="primary" onClick={() => edit({ action: 'resume', row })}>
                  <Play />
                  恢复推送
                </button>
              )}
            </footer>
          )
        : report.role !== 'viewer' &&
          !expired(row) &&
          row.status === 'active' && (
            <footer>
              <button className="danger" onClick={() => edit({ action: 'revoke', row })}>
                <Undo2 />
                {row.kind === 'notice' ? '撤下公告' : '撤回未领取邮件'}
              </button>
            </footer>
          )}
    </Drawer>
  );
}
