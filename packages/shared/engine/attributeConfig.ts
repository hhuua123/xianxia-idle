import file from '../config/realm_attributes_v1.json';
import { COMBAT_STAT_IDS, type CombatStats } from '../types/combat';
import type { RealmProgress } from '../types/player';
import { REALMS } from './config';

type RealmNode = Pick<RealmProgress, 'realmId' | 'periodIndex' | 'layer'>;

const nodeKey = ({ realmId, periodIndex, layer }: RealmNode) => `${realmId}/${periodIndex}/${layer}`;
const expected = new Set(REALMS.flatMap((realm) =>
  realm.periodNames.flatMap((_, periodIndex) =>
    Array.from({ length: realm.id === 'mortal' || realm.id === 'body' ? 1 : realm.layersPerPeriod },
      (_, layer) => nodeKey({ realmId: realm.id, periodIndex, layer: layer + 1 })),
  ),
));
const probability = new Set(['crit', 'accuracy', 'critResist', 'evade']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateRealmAttributesFile(raw: unknown): Readonly<Record<string, Readonly<CombatStats>>> {
  if (!isRecord(raw)) throw new Error('[realm_attributes_v1.json] invalid schema');
  const { rows, statIds } = raw;
  if (raw.schemaVersion !== 1 || raw.balanceVersion !== 'realm-attributes-v1' ||
    raw.precisionDecimals !== 6 || !Array.isArray(rows) || !Array.isArray(statIds) ||
    statIds.length !== COMBAT_STAT_IDS.length || COMBAT_STAT_IDS.some((id, i) => statIds[i] !== id))
    throw new Error('[realm_attributes_v1.json] invalid schema');

  const table: Record<string, Readonly<CombatStats>> = {};
  for (const row of rows as unknown[]) {
    if (!isRecord(row) || Object.keys(row).length !== 4 || typeof row.realmId !== 'string' ||
      !Number.isInteger(row.periodIndex) || !Number.isInteger(row.layer))
      throw new Error('[realm_attributes_v1.json] invalid node');
    const key = nodeKey(row as unknown as RealmNode);
    if (!expected.has(key) || Object.hasOwn(table, key))
      throw new Error(`[realm_attributes_v1.json] unknown or duplicate node ${key}`);
    const stats = row.stats;
    if (!isRecord(stats) || Object.keys(stats).length !== COMBAT_STAT_IDS.length)
      throw new Error(`[realm_attributes_v1.json] invalid stats at ${key}`);
    for (const id of COMBAT_STAT_IDS) {
      const value = stats[id];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 ||
        !Number.isSafeInteger(Math.round(value * 1e6)) || value !== Math.round(value * 1e6) / 1e6 ||
        (probability.has(id) && value > 100) || ((id === 'health' || id === 'spirit' || id === 'speed') && value === 0))
        throw new Error(`[realm_attributes_v1.json] invalid ${id} at ${key}`);
    }
    table[key] = Object.freeze({ ...stats }) as Readonly<CombatStats>;
  }
  const missing = [...expected].find((key) => !Object.hasOwn(table, key));
  if (missing) throw new Error(`[realm_attributes_v1.json] missing node ${missing}`);
  return Object.freeze(table);
}

const realmAttributes = validateRealmAttributesFile(file);

export function getRealmBaseAttributes(node: RealmNode): Readonly<CombatStats> {
  if (!node || !Number.isInteger(node.periodIndex) || !Number.isInteger(node.layer))
    throw new RangeError('Invalid realm attribute node');
  const key = nodeKey(node);
  const stats = realmAttributes[key];
  if (!stats) throw new RangeError(`Unknown realm attribute node ${key}`);
  return stats;
}
