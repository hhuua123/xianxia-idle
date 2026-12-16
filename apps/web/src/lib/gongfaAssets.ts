import { getGongfaArt, getItemConfig } from '@xianxia/shared';
import map from './gongfa_art_map_v2.json';

export type GongfaArtSize = 'main' | 'thumb';
const overrides: Readonly<Partial<Record<string, Record<'main', string>>>> = map;

function publicAssetUrl(path: string) {
  return `${import.meta.env.BASE_URL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export function resolveGongfaArtwork(skillId: string, size: GongfaArtSize) {
  const original = getGongfaArt(skillId, size);
  const entry = Object.hasOwn(overrides, skillId) ? overrides[skillId] : undefined;
  const replacement = size === 'main' ? entry?.main : getItemConfig('book_' + skillId)?.icon;
  const path = replacement ?? original;
  if (!path) return undefined;
  return {
    src: publicAssetUrl(path),
    fallback: replacement && original ? publicAssetUrl(original) : undefined,
    isV2: replacement !== undefined,
  };
}
