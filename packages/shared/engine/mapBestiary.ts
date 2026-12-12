import file from '../config/mapBestiary.json';
import { BESTIARY, getMonster, type MonsterCategory } from './bestiary';
import { deepFreeze, isRecord } from './configValidate';
import type { MapConfig, MapEnemy, SecretRealmConfig, ExpeditionRewardPath } from './mapConfig';

interface MapBestiaryConfig {
  version: 1;
  note: string;
  reserved: { monsterId: string; reason: string }[];
  pathCategories: Record<ExpeditionRewardPath, MonsterCategory[]>;
  realms: { realmId: string; theme: string; enemies: string[]; bosses: string[] }[];
}

/** 同时校验覆盖率，防止素材已入库、却永远不进入任何川国遭遇池。 */
export function validateMapBestiary(raw: unknown, base: Readonly<MapConfig>): Readonly<MapBestiaryConfig> {
  const c = raw as MapBestiaryConfig;
  const fail = (): never => { throw new Error('[mapBestiary.json] invalid encounter mapping'); };
  const ids = (value: unknown): value is string[] => Array.isArray(value) && value.length > 0 &&
    value.every(id => typeof id === 'string' && !!getMonster(id)) && new Set(value).size === value.length;
  if (!isRecord(raw) || c.version !== 1 || !Array.isArray(c.reserved) ||
      !c.reserved.every(r => isRecord(r) && getMonster(r.monsterId)?.rank === 'forbidden' &&
        typeof r.reason === 'string' && r.reason.trim().length > 0) ||
      new Set(c.reserved.map(r => r.monsterId)).size !== c.reserved.length ||
      !isRecord(c.pathCategories) ||
      Object.keys(c.pathCategories).sort().join('/') !== Object.keys(base.expedition.paths).sort().join('/') ||
      !Object.values(c.pathCategories).every(categories => Array.isArray(categories) &&
        categories.every(category => Object.hasOwn(BESTIARY.labels.category, category))) ||
      !Array.isArray(c.realms) || c.realms.map(r => r?.realmId).join('/') !== base.realms.map(r => r.id).join('/')) fail();
  const reserved = new Set(c.reserved.map(r => r.monsterId));
  const used = new Set<string>();
  for (const [i, row] of c.realms.entries()) {
    const realm = base.realms[i];
    if (typeof row.theme !== 'string' || !row.theme.trim() ||
        !ids(row.enemies) || row.enemies.length < 6 || !ids(row.bosses) || row.bosses.length < 2 ||
        !row.bosses.includes(realm.boss.monsterId!)) fail();
    for (const id of [...row.enemies, ...row.bosses, ...realm.enemies.map(e => e.monsterId!)]) {
      const monster = getMonster(id);
      // 保留既有且已确认的霜崖首领例外；新增物种严格匹配秘境境界。
      if (!monster || reserved.has(id) || (monster.realm !== realm.requiredRealm && id !== realm.boss.monsterId)) fail();
      used.add(id);
    }
  }
  if (BESTIARY.monsters.some(m => !used.has(m.id) && !reserved.has(m.id))) fail();
  return deepFreeze(c);
}

/** 只从当前秘境的旧模板派生；物种不携带奖励或跨境界战力。 */
export function expandMapBestiary(base: Readonly<MapConfig>): MapConfig {
  const config = validateMapBestiary(file, base);
  return {
    ...base,
    realms: base.realms.map((realm, i) => {
      const row = config.realms[i];
      const spawn = (id: string, boss: boolean): MapEnemy => {
        const monster = getMonster(id)!;
        const template = boss ? realm.boss : realm.enemies[monster.category === 'cultivator' ? 1 : 0];
        return {
          ...template,
          id: `bestiary_${id}`,
          name: monster.name,
          monsterId: id,
          ...(!boss ? { templateEnemyId: template.id } : {}),
        };
      };
      const oldIds = new Set([...realm.enemies, realm.boss].map(e => e.monsterId));
      return {
        ...realm,
        enemies: [...realm.enemies, ...row.enemies.filter(id => !oldIds.has(id)).map(id => spawn(id, false))],
        bossPool: row.bosses.map(id => id === realm.boss.monsterId ? realm.boss : spawn(id, true)),
      };
    }),
  };
}

/** 路口偏好不改奖励；险地保留完整物种池，所有已分配物种均可实际遭遇。 */
export function getMapEncounterPool(realm: SecretRealmConfig, path?: ExpeditionRewardPath): MapEnemy[] {
  const categories: readonly string[] = path ? file.pathCategories[path] : [];
  const matching = categories.length
    ? realm.enemies.filter(e => categories.includes(getMonster(e.monsterId!)!.category)) : realm.enemies;
  return matching.length >= 3 ? matching : realm.enemies;
}

/** 同场不重复物种；随从使用独立随机通道，不挤占战斗或掉落种子。 */
export function pickMapEscorts(
  realm: SecretRealmConfig, leader: MapEnemy, count: number, roll: (index: number) => number,
  preferred: readonly MapEnemy[] = realm.enemies,
): MapEnemy[] {
  const available = [...preferred, ...realm.enemies].filter((e, i, all) =>
    e.monsterId !== leader.monsterId && all.findIndex(other => other.monsterId === e.monsterId) === i);
  const result: MapEnemy[] = [];
  for (let i = 0; i < count && available.length; i++) {
    const preferredCount = available.filter(e => preferred.includes(e)).length;
    const pool = preferredCount ? available.filter(e => preferred.includes(e)) : available;
    const picked = pool[Math.floor(roll(i) * pool.length)];
    result.push(picked);
    available.splice(available.indexOf(picked), 1);
  }
  return result;
}
