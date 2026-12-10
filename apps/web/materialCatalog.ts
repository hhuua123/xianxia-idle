import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { MaterialAsset, MaterialCatalog } from './src/materials/catalogTypes';

const IMAGE = /\.(avif|gif|ico|jpe?g|png|svg|webp)$/i;
const SOURCE = /\.(css|json|[cm]?[jt]sx?)$/i;
const CATEGORY_NAMES: Record<string, string> = {
  alchemy: '炼丹工坊', battle: '战斗场景', gongfa: '功法典籍', icons: '物品与功能图标',
  inventory: '纳戒与装备', lobby: '修炼场景', lobby_v2: '修炼场景 · 新版',
  map: '山河地图', monsters: '妖兽图鉴', neishi: '内视', npc: '人物与道友',
  pets: '灵兽', portraits: '战斗肖像', realm: '境界修炼', sect_buildings: '宗门建筑',
  sects: '宗门徽记', tournament: '宗门大比', tribulation: '渡劫演出', ui: '界面元素',
};
const NAME_SOURCES: Record<string, string> = {
  realm: '/realms.json', sects: '/sects.json', monsters: '/bestiary.json',
  gongfa: '/gongfa_catalog_v1.json', icons: '/items.json',
};

interface SourceFile { file: string; text: string }
interface AssetReference { names: Set<string>; files: Set<string> }

async function filesIn(directory: string, excluded: string[] = []): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const groups = await Promise.all(entries.filter((entry) => !entry.name.startsWith('.') &&
    !['node_modules', ...excluded].includes(entry.name)).map((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? filesIn(file, excluded) : entry.isFile() ? [file] : [];
  }));
  return groups.flat().sort();
}

function strings(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Filesystem is the inventory; config supplies names, never a hand-maintained file list. */
export async function createMaterialCatalog(webRoot: string, sharedConfigRoot: string): Promise<MaterialCatalog> {
  const publicRoot = path.join(webRoot, 'public');
  const repoRoot = path.resolve(webRoot, '../..');
  const [publicFiles, webFiles, configFiles] = await Promise.all([
    filesIn(publicRoot), filesIn(path.join(webRoot, 'src'), ['__tests__', 'materials']), filesIn(sharedConfigRoot),
  ]);
  const imageFiles = publicFiles.filter((file) => IMAGE.test(file));
  const sources: SourceFile[] = await Promise.all([...webFiles, ...configFiles]
    .filter((file) => SOURCE.test(file) && !/\.(test|spec)\./.test(file))
    .map(async (file) => ({ file: path.relative(repoRoot, file).split(path.sep).join('/'), text: await readFile(file, 'utf8') })));
  const names = new Map<string, Set<string>>();
  const sourceNames = new Map<string, Map<string, string>>();
  function uniqueName(id: string) {
    const candidates = names.get(id);
    return candidates?.size === 1 ? [...candidates][0] : undefined;
  }
  function domainName(id: string, category: string) {
    const suffix = NAME_SOURCES[category];
    const preferred = suffix ? [...sourceNames].find(([file]) => file.endsWith(suffix))?.[1].get(id) : undefined;
    return preferred ?? uniqueName(id);
  }
  const references = new Map<string, AssetReference>();
  const reference = (assetPath: string, file: string, name?: string) => {
    const normalized = `/${assetPath.replace(/^\/+/, '')}`;
    const entry = references.get(normalized) ?? { names: new Set<string>(), files: new Set<string>() };
    if (name) entry.names.add(name);
    entry.files.add(file);
    references.set(normalized, entry);
  };
  function visit(value: unknown, file: string, collectNames: boolean, parentKey = '', inheritedBase = '', inheritedName?: string) {
    if (Array.isArray(value)) {
      value.forEach((child) => visit(child, file, collectNames, parentKey, inheritedBase, inheritedName));
      return;
    }
    if (!strings(value)) return;
    const title = [value.name, value.formName, value.displayName, value.title, value.label]
      .find((item): item is string => typeof item === 'string' && item.length > 0);
    const id = typeof value.id === 'string' ? value.id : parentKey;
    if (collectNames && title && id) {
      const candidates = names.get(id) ?? new Set<string>();
      candidates.add(title);
      names.set(id, candidates);
      const ownNames = sourceNames.get(file) ?? new Map<string, string>();
      ownNames.set(id, title);
      sourceNames.set(file, ownNames);
    }
    const name = title ?? sourceNames.get(file)?.get(id) ?? uniqueName(id) ?? inheritedName;
    const ownBase = [value.assetBase, value.basePath].find((item): item is string => typeof item === 'string' && /\/?assets\//.test(item));
    const base = ownBase ?? inheritedBase;
    for (const [key, child] of Object.entries(value)) {
      if (!collectNames && typeof child === 'string' && IMAGE.test(child)) {
        if (/^\/?assets\//.test(child)) reference(child, file, name);
        else if (base && !child.includes('://')) reference(`${base.replace(/\/$/, '')}/${child}`, file, name);
      }
      if (typeof child === 'object' && child !== null) visit(child, file, collectNames, key, base, name);
    }
  }
  // Two passes allow artwork maps to use names defined in other configuration files.
  const jsonSources = sources.filter((source) => source.file.endsWith('.json'));
  const jsonValues = jsonSources.map((source) => ({ ...source, value: JSON.parse(source.text) as unknown }));
  for (const source of jsonValues) visit(source.value, source.file, true);
  for (const source of jsonValues) visit(source.value, source.file, false);
  for (const source of sources) {
    for (const match of source.text.matchAll(/\/?assets\/[\w./-]+\.(?:avif|gif|ico|jpe?g|png|svg|webp)\b/gi)) {
      reference(match[0], source.file);
    }
  }
  const assets = await Promise.all(imageFiles.map(async (file): Promise<MaterialAsset> => {
    const relative = path.relative(publicRoot, file).split(path.sep).join('/');
    const assetPath = `/${relative}`;
    const filename = path.basename(file);
    const stem = path.basename(file, path.extname(file));
    const category = relative.startsWith('assets/') ? relative.split('/')[1] ?? 'other' : 'public';
    const subcategory = path.posix.dirname(relative).split('/').slice(relative.startsWith('assets/') ? 2 : 0).join('/');
    const direct = references.get(assetPath);
    const named = domainName(stem, category) ?? domainName(stem.replace(/^(realm_|sect_|root_|item_)/, ''), category);
    // A known config ID plus a runtime directory reference is useful evidence, but
    // remains visibly inferred: this is not a claim that a player reached the image.
    const directories = [path.posix.dirname(assetPath), `/${relative.split('/').slice(0, 2).join('/')}`];
    const inferred = !direct && named ? sources.filter((source) => source.text.includes('${') &&
      directories.some((directory) => ["'", '"', '`'].some((quote) => source.text.includes(`${quote}${directory}${quote}`)))) : [];
    const labels = direct ? [...direct.names] : [];
    return {
      path: assetPath, filename, name: named ?? (labels.length === 1 ? labels[0] : stem), category,
      categoryLabel: CATEGORY_NAMES[category] ?? category, subcategory,
      format: path.extname(file).slice(1).toUpperCase(), bytes: (await stat(file)).size,
      usage: direct ? 'referenced' : inferred.length > 0 ? 'inferred' : 'unconfirmed',
      references: direct ? [...direct.files].sort() : inferred.map((source) => source.file).sort(),
    };
  }));
  return { assets: assets.sort((a, b) => a.categoryLabel.localeCompare(b.categoryLabel, 'zh-CN') ||
    a.subcategory.localeCompare(b.subcategory) || a.name.localeCompare(b.name, 'zh-CN') || a.path.localeCompare(b.path)) };
}

export function materialCatalogPlugin(): Plugin {
  const virtualId = 'virtual:material-catalog';
  const resolvedId = `\0${virtualId}`;
  let webRoot = '';
  let sharedConfigRoot = '';
  return {
    name: 'material-catalog',
    configResolved(config) {
      webRoot = config.root;
      sharedConfigRoot = path.resolve(webRoot, '../../packages/shared/config');
    },
    resolveId(id) { if (id === virtualId) return resolvedId; },
    async load(id) {
      if (id !== resolvedId) return;
      return `export default ${JSON.stringify(await createMaterialCatalog(webRoot, sharedConfigRoot))};`;
    },
    configureServer(server) {
      // Public files and shared config live outside the module graph; watch both.
      const watched = [path.join(webRoot, 'public'), path.join(webRoot, 'src'), sharedConfigRoot];
      server.watcher.add(watched);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onChange = (event: string, file: string) => {
        if (!['add', 'unlink', 'change'].includes(event) ||
          !watched.some((root) => file.startsWith(`${root}${path.sep}`)) ||
          !(IMAGE.test(file) || SOURCE.test(file))) return;
        clearTimeout(timer);
        timer = setTimeout(() => {
          const module = server.moduleGraph.getModuleById(resolvedId);
          if (!module) return;
          server.moduleGraph.invalidateModule(module);
          // Reload only the independent gallery, never the active game tab.
          server.ws.send({ type: 'custom', event: 'material-catalog:changed' });
        }, 180);
      };
      server.watcher.on('all', onChange);
      server.httpServer?.once('close', () => {
        clearTimeout(timer);
        server.watcher.off('all', onChange);
      });
    },
  };
}
