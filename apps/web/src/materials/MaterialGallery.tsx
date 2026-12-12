import { useEffect, useMemo, useRef, useState } from 'react';
import catalog from 'virtual:material-catalog';
import type { MaterialAsset } from './catalogTypes';

const PAGE_SIZE = 60;
const usageLabels = { referenced: '检测到引用', inferred: '动态引用推测', unconfirmed: '目录收录' };
const initialQuery = new URLSearchParams(location.search);
type Surface = 'paper' | 'ink' | 'checker';
function assetUrl(asset: MaterialAsset) {
  return `${import.meta.env.BASE_URL.replace(/\/$/, '')}${asset.path.split('/').map(encodeURIComponent).join('/')}`;
}
function fileSize(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function AssetImage({ asset, eager = false, onDimensions }: {
  asset: MaterialAsset; eager?: boolean; onDimensions?: (value: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  return failed ? <span className="mg-image-error" role="status">图片加载失败<br /><small>可打开原图检查</small></span> :
    <img src={assetUrl(asset)} alt={asset.name} loading={eager ? 'eager' : 'lazy'} decoding="async"
      onError={() => setFailed(true)} onLoad={(event) => {
        const image = event.currentTarget;
        onDimensions?.(`${image.naturalWidth} × ${image.naturalHeight} px`);
      }} />;
}

function AssetDetail({ asset, onClose }: { asset: MaterialAsset; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dimensions, setDimensions] = useState('读取中…');
  const [copyState, setCopyState] = useState('复制路径');
  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);
  async function copyPath() {
    try {
      await navigator.clipboard.writeText(asset.path);
      setCopyState('已复制');
    } catch {
      setCopyState('复制失败，请选择下方路径复制');
    }
  }
  return <dialog className="mg-detail" ref={dialog} aria-labelledby="mg-detail-title" onCancel={onClose}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="mg-detail-layout">
      <div className="mg-detail-image mg-surface"><AssetImage asset={asset} eager onDimensions={setDimensions} /></div>
      <div className="mg-detail-info">
        <div className="mg-detail-top"><span>{asset.categoryLabel}</span><button type="button" onClick={onClose} autoFocus>关闭 <kbd>Esc</kbd></button></div>
        <h2 id="mg-detail-title">{asset.name}</h2>
        <p className="mg-filename">{asset.filename}</p>
        <dl><div><dt>尺寸</dt><dd>{dimensions}</dd></div><div><dt>文件</dt><dd>{asset.format} · {fileSize(asset.bytes)}</dd></div>
          <div><dt>子目录</dt><dd>{asset.subcategory || '分类根目录'}</dd></div><div><dt>收录状态</dt><dd>{usageLabels[asset.usage]}</dd></div></dl>
        <label className="mg-path-label" htmlFor="mg-asset-path">素材路径</label>
        <textarea id="mg-asset-path" readOnly value={asset.path} rows={3} onFocus={(event) => event.target.select()} />
        <div className="mg-detail-actions"><button type="button" onClick={() => void copyPath()}>{copyState}</button>
          <a href={assetUrl(asset)} target="_blank" rel="noreferrer">打开原图</a></div>
        <p className="mg-copy-status" role="status">{copyState === '复制路径' ? '' : copyState}</p>
        <h3>引用线索</h3>
        {asset.references.length > 0 ? <ul className="mg-references">{asset.references.map((file) => <li key={file}><code>{file}</code></li>)}</ul> :
          <p className="mg-note">未检测到直接引用。通过动态路径加载的图片也可能正在使用，不能据此删除。</p>}
        {asset.usage === 'inferred' && <p className="mg-note">根据配置名称和代码中的素材目录推测，需结合实际页面确认。</p>}
      </div>
    </div>
  </dialog>;
}

export default function MaterialGallery() {
  const [query, setQuery] = useState(initialQuery.get('q') ?? '');
  const [category, setCategory] = useState(initialQuery.get('category') ?? 'all');
  const [usage, setUsage] = useState(initialQuery.get('usage') ?? 'all');
  const [surface, setSurface] = useState<Surface>('checker');
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [selected, setSelected] = useState<MaterialAsset | null>(null);
  const categories = useMemo(() => [...new Map(catalog.assets.map((asset) =>
    [asset.category, { key: asset.category, label: asset.categoryLabel }])).values()]
    .map((entry) => ({ ...entry, count: catalog.assets.filter((asset) => asset.category === entry.key).length })), []);
  const filtered = useMemo(() => {
    const tokens = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return catalog.assets.filter((asset) => (category === 'all' || asset.category === category) &&
      (usage === 'all' || asset.usage === usage) && tokens.every((token) =>
        `${asset.name} ${asset.filename} ${asset.path} ${asset.categoryLabel} ${asset.subcategory}`.toLocaleLowerCase().includes(token)));
  }, [query, category, usage]);
  const groups = useMemo(() => {
    const result = new Map<string, MaterialAsset[]>();
    for (const asset of filtered.slice(0, limit)) {
      const group = result.get(asset.categoryLabel) ?? [];
      group.push(asset);
      result.set(asset.categoryLabel, group);
    }
    return [...result];
  }, [filtered, limit]);
  useEffect(() => { setLimit(PAGE_SIZE); }, [query, category, usage]);
  useEffect(() => {
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (category !== 'all') params.set('category', category);
    if (usage !== 'all') params.set('usage', usage);
    history.replaceState(null, '', `${location.pathname}${params.size ? `?${params}` : ''}`);
  }, [query, category, usage]);
  function reset() { setQuery(''); setCategory('all'); setUsage('all'); }
  return <div className={`mg-app mg-preview-${surface}`}>
    <header className="mg-header"><div><h1>素材图鉴<span>凡人修行路</span></h1>
      <p>从一枚灵石，到一卷山河。所有图片，在此查阅。</p></div><a href={import.meta.env.BASE_URL}>返回游戏</a></header>
    <div className="mg-layout">
      <aside className="mg-sidebar" aria-label="素材分类"><h2>素材分类</h2>
        <nav><button type="button" aria-pressed={category === 'all'} onClick={() => setCategory('all')}><span>全部素材</span><span>{catalog.assets.length}</span></button>
          {categories.map((entry) => <button type="button" key={entry.key} aria-pressed={category === entry.key} onClick={() => setCategory(entry.key)}><span>{entry.label}</span><span>{entry.count}</span></button>)}</nav>
        <p className="mg-auto-note">自动收录<br /><span>目录新增图片自动展示；配置中的名称同步更新。</span></p>
      </aside>
      <main className="mg-main" id="materials">
        <div className="mg-toolbar"><div className="mg-search"><label htmlFor="mg-search">查找素材</label><div><input id="mg-search" type="search" value={query} placeholder="搜索名称、文件名或路径…" onChange={(event) => setQuery(event.target.value)} />
          {query && <button type="button" onClick={() => setQuery('')}>清空</button>}</div></div>
          <label className="mg-filter">引用线索<select value={usage} onChange={(event) => setUsage(event.target.value)}><option value="all">全部收录</option><option value="referenced">检测到引用</option><option value="inferred">动态引用推测</option><option value="unconfirmed">仅目录收录</option></select></label>
          <label className="mg-filter">预览底色<select value={surface} onChange={(event) => setSurface(event.target.value as Surface)}><option value="checker">透明棋盘</option><option value="paper">宣纸浅色</option><option value="ink">深墨底色</option></select></label>
        </div>
        <div className="mg-results"><p role="status">{category === 'all' ? '全部素材' : categories.find((entry) => entry.key === category)?.label ?? category}<strong>{filtered.length}</strong><span>张 · 已展示 {Math.min(limit, filtered.length)} 张</span></p><span>点击图片，查看原图与引用线索</span></div>
        {filtered.length === 0 ? <div className="mg-empty"><h2>没有找到匹配的素材</h2><p>试试更短的名称，或清除分类与引用筛选。</p><button type="button" onClick={reset}>清除全部筛选</button></div> :
          groups.map(([label, assets]) => <section className="mg-group" key={label} aria-label={label}><div className="mg-group-heading"><h2>{label}</h2><span>{filtered.filter((asset) => asset.categoryLabel === label).length} 张</span></div>
            <div className="mg-grid">{assets.map((asset) => <button type="button" className="mg-tile" key={asset.path} onClick={() => setSelected(asset)} aria-label={`查看 ${asset.name}（${asset.filename}）`}>
              <span className="mg-tile-image mg-surface"><AssetImage asset={asset} /><span className="mg-format">{asset.format}</span></span>
              <span className="mg-tile-name">{asset.name}</span><span className="mg-tile-file" title={asset.path}>{asset.filename}</span>
              <span className={`mg-usage mg-usage-${asset.usage}`}>{usageLabels[asset.usage]}<span>{fileSize(asset.bytes)}</span></span>
            </button>)}</div></section>)}
        {limit < filtered.length && <div className="mg-load-more"><button type="button" onClick={() => setLimit((value) => value + PAGE_SIZE)}>继续展示 {Math.min(PAGE_SIZE, filtered.length - limit)} 张</button><span>还有 {filtered.length - limit} 张</span></div>}
        <footer className="mg-footer">素材与名称来自项目目录和配置，开发时自动更新，构建时重新扫描。引用线索为静态检测结果，不代表运行时使用情况。</footer>
      </main>
    </div>
    {selected && <AssetDetail key={selected.path} asset={selected} onClose={() => setSelected(null)} />}
  </div>;
}
