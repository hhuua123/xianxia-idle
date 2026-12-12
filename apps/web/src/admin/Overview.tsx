import { useState } from 'react';
import {
  ArrowRight,
  Activity,
  UsersRound,
  MailCheck,
  Gift,
  Radio,
  CalendarDays,
  ChevronRight,
} from 'lucide-react';
import type { OpsCampaignView, OpsReport } from '@xianxia/shared';
import { audienceText } from '@xianxia/shared';
import { num, shown, Status, type Page } from './base';

export function Hero({ row, open }: { row?: OpsCampaignView; open: () => void }) {
  return (
    <article className="hero panel">
      <div className="hero-title">
        <Radio /> 版本推送 {row && <Status row={row} />}
      </div>
      <div className="hero-name">
        <h2>{row?.title || '暂无推送'}</h2>
        {row && <span>v{row.version}</span>}
      </div>
      {row ? (
        <div className="hero-progress">
          <div>
            <span>
              {audienceText(row.audience)} · 已入选 <b>{shown(row)}</b> / {num(row.total)} 人
            </span>
            <strong>{row.percent}%</strong>
          </div>
          <div className="rail">
            <i style={{ width: row.percent + '%' }} />
          </div>
        </div>
      ) : (
        <p>选择已签名的版本，开始第一批测试。</p>
      )}
      <button className="hero-link" onClick={open}>
        {row ? '管理推送' : '查看版本'}
        <ArrowRight />
      </button>
      <svg className="birds" viewBox="0 0 120 48" aria-hidden="true">
        <path d="M4 20q10 0 14 7 1-6 12-10-12 1-13 6-4-4-13-3m28-9q7 0 10 6 2-6 10-7-6-1-10 4-5-4-10-3m40 12q14 0 22 10 2-8 18-14-15 2-20 10-6-6-20-6m-25 8q7-1 12 5 1-4 9-7-7 1-10 5-3-2-11-3" />
      </svg>
    </article>
  );
}
function Trend({ trend }: { trend: OpsReport['trend'] }) {
  const [hover, set] = useState<number | null>(null);
  const max = Math.max(...trend.map((t) => t.registered), 4);
  const ceiling = Math.ceil(max / 4) * 4;
  const y = (n: number) => 120 - (n / ceiling) * 112;
  const points = trend.map((d, i) => ({ x: 14 + 52 * i, y: y(d.registered) }));
  const path = points
    .map(({ x, y }, i) =>
      i
        ? 'C' + (x - 26) + ',' + points[i - 1].y + ' ' + (x - 26) + ',' + y + ' ' + x + ',' + y
        : 'M' + x + ',' + y,
    )
    .join(' ');
  return (
    <article className="panel trend">
      <div className="bar">
        <h2>新增注册</h2>
        <small>
          <CalendarDays /> 近 7 天
        </small>
      </div>
      <div className="chart-caption">
        <i /> 注册账号 <strong>{trend.reduce((n, t) => n + t.registered, 0)}</strong> 个
      </div>
      <div className="chart">
        <div className="axis">
          {[4, 3, 2, 1, 0].map((i) => (
            <span key={i}>{(ceiling * i) / 4}</span>
          ))}
        </div>
        <svg viewBox="0 0 340 126" preserveAspectRatio="none" aria-label="最近七日新增注册账号">
          <defs>
            <linearGradient id="area" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#3aa895" stopOpacity=".26" />
              <stop offset="100%" stopColor="#3aa895" stopOpacity=".015" />
            </linearGradient>
          </defs>
          {[8, 36, 64, 92, 120].map((n) => (
            <path key={n} d={'M0 ' + n + 'H340'} stroke="#e1e9e6" strokeDasharray="3 4" />
          ))}
          <path d={path + ' V120H14Z'} fill="url(#area)" />
          <path d={path} stroke="#188473" strokeWidth="2.4" vectorEffect="non-scaling-stroke" fill="none" />
        </svg>
        {trend.map((d, i) => (
          <button
            key={d.date}
            aria-label={d.date + ' 新增 ' + d.registered + ' 个账号'}
            onFocus={() => set(i)}
            onBlur={() => set(null)}
            onMouseEnter={() => set(i)}
            onMouseLeave={() => set(null)}
            style={{ left: points[i].x / 3.4 + '%', top: points[i].y / 1.26 + '%' }}
          >
            <i />
            {hover === i && <b>{d.registered}</b>}
          </button>
        ))}
        <div className="dates">
          {trend.map((d) => (
            <span key={d.date}>{d.date.replace('-', '/')}</span>
          ))}
        </div>
      </div>
    </article>
  );
}
export function Overview({
  report,
  go,
  open,
}: {
  report: OpsReport;
  go: (p: Page) => void;
  open: (row: OpsCampaignView) => void;
}) {
  const c = report.counts;
  const releases = report.campaigns.filter((r) => r.kind === 'release');
  const current = releases.find((r) => r.status === 'active') ?? releases[0];
  const cards = [
    {
      icon: UsersRound,
      label: '注册账号',
      value: c.all,
      sub: '今日新增',
      extra: '+' + c.newToday,
      page: 'players',
    },
    {
      icon: Activity,
      label: '24 小时活跃',
      value: c.active,
      sub: '活跃占比',
      extra: c.all ? Math.round((100 * c.active) / c.all) + '%' : '—',
      page: 'players',
    },
    { icon: MailCheck, label: '已发邮件', value: c.sent, sub: '已领取', extra: num(c.claimed), page: 'mail' },
    { icon: Gift, label: '待领奖励', value: c.pending, sub: '查看发放记录', extra: '', page: 'mail' },
  ] as const;
  return (
    <>
      <section className="panel metrics">
        {cards.map(({ icon: Icon, label, value, sub, extra, page }) => (
          <button key={label} onClick={() => go(page)}>
            <span className="metric-icon">
              <Icon />
            </span>
            <span>
              <small>{label}</small>
              <strong>{num(value)}</strong>
              <span>
                {sub} {extra ? <b>{extra}</b> : <ChevronRight />}
              </span>
            </span>
          </button>
        ))}
      </section>
      <section className="split">
        <Hero row={current} open={() => (current ? open(current) : go('release'))} />
        <Trend trend={report.trend} />
      </section>
    </>
  );
}
