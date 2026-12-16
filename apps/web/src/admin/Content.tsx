import { inventoryCategories } from '../lib/inventoryCategories';
import { useState } from 'react';
import { Search, MailPlus, ChevronRight, Megaphone } from 'lucide-react';
import {
  ITEMS,
  ITEM_QUALITIES,
  STORY_SCRIPTS,
  REALMS,
  giftLimit,
  type OpsCampaignView,
  type OpsReport,
} from '@xianxia/shared';
import { getInventoryArtwork } from '../lib/inventoryAssets';
import { Art } from './Art';
import { Campaigns } from './Campaigns';
import { dt, Drawer, Pager, Pill, type Edit } from './base';
import { Facts } from './Players';

export function Content({
  report,
  edit,
  open,
}: {
  report: OpsReport;
  edit: (d: Edit) => void;
  open: (r: OpsCampaignView) => void;
}) {
  const [tab, change] = useState('物品图鉴');
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [page, setPage] = useState(1);
  const [item, select] = useState<(typeof ITEMS)[number]>();
  const rows = ITEMS.filter((i) => (!cat || i.group === cat) && (i.no + i.id + i.name).toLowerCase().includes(q.toLowerCase()));
  const size = 16;
  return (
    <>
      <div className="tabs">
        {['物品图鉴', '图片资源', '剧情脚本', '境界配置', '游戏公告'].map((t) => (
          <button key={t} className={tab === t ? 'on' : ''} onClick={() => change(t)}>
            {t}
          </button>
        ))}
      </div>
      {tab === '游戏公告' ? (
        <>
          <div className="bar">
            <small>公告以无附件信件投递至游戏邮箱，可随时撤下。</small>
            {report.role !== 'viewer' && (
              <button className="primary" onClick={() => edit({ action: 'notice' })}>
                <Megaphone />
                发布公告
              </button>
            )}
          </div>
          <Campaigns kind="notice" report={report} open={open} edit={edit} />
        </>
      ) : (
        <>
          <div className="bar">
            <small>当前游戏配置只读。图片、玩法、剧情和数值调整随签名版本推送。</small>
          </div>
          {tab === '图片资源' ? (
            report.packages.length ? (
              <Art report={report} edit={edit} />
            ) : (
              <div className="panel empty">暂无可查看的签名版本</div>
            )
          ) : tab === '物品图鉴' ? (
            <section className="panel collection">
              <div className="bar toolbar">
                <div className="field-search">
                  <Search />
                  <input
                    placeholder="查找编号、名称或 ID"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setPage(1);
                    }}
                  />
                </div>
                <select
                  aria-label="物品分类"
                  value={cat}
                  onChange={(e) => {
                    setCat(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">全部分类</option>
                  {inventoryCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="gallery">
                {rows.slice((page - 1) * size, page * size).map((i) => (
                  <button key={i.id} onClick={() => select(i)}>
                    <img className="item-image" src={getInventoryArtwork(i)} alt="" />
                    <span>
                      {i.name}
                      <small>{i.no} · {inventoryCategories.find((c) => c.id === i.group)?.name}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
              </div>
              {!rows.length && <p className="empty">没有匹配的物品</p>}
              <Pager total={rows.length} size={size} page={page} change={setPage} />
            </section>
          ) : tab === '境界配置' ? (
            <section className="panel cultivation">
              {REALMS.map((r) => (
                <article key={r.id}>
                  <h3>{r.name}</h3>
                  <Facts
                    data={{
                      基础寿元: r.baseLifespan + ' 年',
                      每期层数: r.layersPerPeriod,
                      每层修为: r.expPerLayer,
                      阶段: r.periodNames.join('、'),
                    }}
                  />
                </article>
              ))}
            </section>
          ) : (
            Object.values(STORY_SCRIPTS).map((s) => (
              <article className="panel story" key={s.id}>
                <h2>{s.title}</h2>
                <p>
                  {Object.keys(s.scenes).length} 个场景 · {s.steps.length} 步 · {Object.keys(s.endings).length}{' '}
                  个结局
                </p>
                <div>
                  {Object.values(s.scenes).map((v) => (
                    <figure key={v.image}>
                      <img src={v.image} alt="" />
                      <figcaption>{v.name}</figcaption>
                    </figure>
                  ))}
                </div>
                <details>
                  <summary>查看剧情与分支</summary>
                  {s.steps.map((step, i) => (
                    <p key={i}>
                      {step.t === 'say'
                        ? (s.characters[step.who]?.name ?? '玩家') + ' · ' + step.text
                        : step.t === 'narrate'
                          ? step.text
                          : step.t === 'choice'
                            ? '选择　' + step.options.map((o) => o.text).join(' / ')
                            : step.t === 'end'
                              ? '结局　' + s.endings[step.ending]
                              : null}
                    </p>
                  ))}
                </details>
              </article>
            ))
          )}
        </>
      )}
      {item && (
        <Drawer title="物品详情" close={() => select(undefined)}>
          <div className="drawer-body">
            <div className="identity">
              <img src={getInventoryArtwork(item)} alt="" />
              <div>
                <h2>{item.name}</h2>
                <small>{item.no} · {item.id}</small>
              </div>
            </div>
            <p className="message">{item.description}</p>
            <Facts
              data={{
                分类: inventoryCategories.find((c) => c.id === item.group)!.name,
                品质: ITEM_QUALITIES.find((c) => c.id === item.quality)!.name,
                出售价格: item.sellPrice + ' 灵石',
                可叠加: item.stackable ? '是' : '否',
                发放上限: giftLimit(item.id) || '不可通过邮件发放',
              }}
            />
          </div>
          {giftLimit(item.id) > 0 && report.role !== 'viewer' && (
            <footer>
              <button
                className="primary"
                onClick={() => {
                  select(undefined);
                  edit({ action: 'mail', gift: { id: item.id, quantity: 1 } });
                }}
              >
                <MailPlus />
                作为邮件附件
              </button>
            </footer>
          )}
        </Drawer>
      )}
    </>
  );
}
export function Logs({ report }: { report: OpsReport }) {
  const [filter, set] = useState('');
  const [page, go] = useState(1);
  const rows = report.logs.filter((l) => [l.actor, l.reason, l.title, l.action].join(' ').includes(filter));
  return (
    <div className="panel logs">
      <div className="bar">
        <h2>审计日志</h2>
        <div className="field-search">
          <Search />
          <input
            placeholder="搜索操作人、事件或原因"
            value={filter}
            onChange={(e) => {
              set(e.target.value);
              go(1);
            }}
          />
        </div>
      </div>
      {rows.slice((page - 1) * 12, page * 12).map((l) => (
        <details key={l.id}>
          <summary>
            <Pill tone={l.action === '冻结账号' ? 'red' : 'jade'}>{l.action}</Pill>
            <b>{l.title}</b>
            <span>{l.actor}</span>
            <small>{dt(l.createdAt, true)}</small>
            <ChevronRight />
          </summary>
          <div>
            <p>操作原因　{l.reason}</p>
            <Facts
              data={Object.fromEntries(
                Object.entries(l.detail)
                  .filter(([k]) => k !== 'token')
                  .map(([k, v]) => [
                    (
                      {
                        id: '对象编号',
                        count: '人数',
                        scope: '操作范围',
                        total: '操作内容',
                        digest: '版本摘要',
                        role: '角色',
                        playerNo: '玩家编号',
                      } as Record<string, string>
                    )[k] || k,
                    String(v),
                  ]),
              )}
            />
            <small>记录编号　{l.id}</small>
          </div>
        </details>
      ))}
      {!rows.length && <div className="empty">没有匹配的操作记录</div>}
      <Pager total={rows.length} size={12} page={page} change={go} />
    </div>
  );
}
