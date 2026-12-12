import { useMemo, useState } from 'react';
import { Search, Send } from 'lucide-react';
import { ITEMS, type OpsReport } from '@xianxia/shared';
import { getInventoryArtwork } from '../lib/inventoryAssets';
import { Drawer, Loading, Pager, useResult, type Edit } from './base';
import { Facts } from './Players';

type Asset = { path: string; size: number; hash: string };
const url = (asset: Asset) => '/api/updates/objects/' + asset.hash;
const labels: Record<string, string> = {
  lobby: '大厅',
  lobby_v2: '大厅',
  alchemy: '炼丹',
  battle: '战斗',
  gongfa: '功法',
  icons: '物品图标',
  inventory: '纳戒',
  map: '地图',
  monsters: '妖兽',
  neishi: '内视',
  npc: '角色',
  pets: '灵兽',
  portraits: '立绘',
  realm: '境界',
  'secret-realms': '秘境',
  'sect-v3': '宗门',
  sect_buildings: '宗门',
  sects: '宗门',
  sumeru: '须弥',
  system: '系统',
  tournament: '大比',
  tribulation: '渡劫',
  ui: '通用界面',
  xuanlu: '玄炉',
};
const category = (a: Asset) => labels[a.path.split('/')[1]] ?? '其他';
const kb = (a: Asset) => (a.size / 1024).toFixed(1) + ' KB';
const itemNames = new Map(ITEMS.map((item) => [getInventoryArtwork(item).slice(1), item.name]));
const name = (a: Asset) =>
  itemNames.get(a.path) ??
  a.path
    .split('/')
    .at(-1)!
    .replace(/\.[^.]*$/, '');
export function Art({ report, edit }: { report: OpsReport; edit: (d: Edit) => void }) {
  const [ver, choose] = useState(report.packages.at(-1)?.version);
  const [filter, change] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [current, select] = useState<Asset>();
  const { value, error } = useResult<Asset[]>('art/' + ver);
  const rows = useMemo(
    () =>
      value?.filter(
        (a) =>
          (!filter || category(a) === filter) &&
          (name(a) + a.path + category(a)).toLowerCase().includes(q.trim().toLowerCase()),
      ) ?? [],
    [q, filter, value],
  );
  const size = 12;
  if (!ver) return <div className="panel empty">暂无可查看的签名版本</div>;
  return (
    <section className="panel collection">
      <div className="bar toolbar">
        <select
          aria-label="查看版本"
          value={ver}
          onChange={(e) => {
            choose(e.target.value);
            change('');
            setPage(1);
          }}
        >
          {report.packages.map((pkg) => (
            <option key={pkg.version} value={pkg.version}>
              v{pkg.version}
            </option>
          ))}
        </select>
        <select
          aria-label="图片类别"
          value={filter}
          onChange={(e) => {
            change(e.target.value);
            setPage(1);
          }}
        >
          <option value="">全部图片</option>
          {[...new Set(value?.map(category))].map((group) => (
            <option key={group}>{group}</option>
          ))}
        </select>
        <div className="field-search">
          <Search />
          <input
            placeholder="搜索名称、文件名或路径"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>
        {report.role === 'admin' && (
          <button className="link" onClick={() => edit({ action: 'release', version: ver })}>
            <Send />
            推送此版本
          </button>
        )}
      </div>
      {!value ? (
        <Loading error={error} />
      ) : !rows.length ? (
        <p className="empty">没有匹配的图片</p>
      ) : (
        <div className="art-grid">
          {rows.slice((page - 1) * size, page * size).map((a) => (
            <button key={a.path} onClick={() => select(a)}>
              <img loading="lazy" src={url(a)} alt="" />
              <span>{name(a)}</span>
              <small>
                {category(a)}　{kb(a)}
              </small>
            </button>
          ))}
        </div>
      )}
      <Pager page={page} change={setPage} total={rows.length} size={size} />
      {current && (
        <Drawer title="图片详情" close={() => select(undefined)}>
          <div className="drawer-body">
            <img className="art-full" src={url(current)} alt={name(current)} />
            <Facts
              data={{
                签名包版本: 'v' + ver,
                分类: category(current),
                文件大小: kb(current),
                文件路径: current.path,
              }}
            />
            <small>SHA-256</small>
            <p>{current.hash}</p>
          </div>
        </Drawer>
      )}
    </section>
  );
}
