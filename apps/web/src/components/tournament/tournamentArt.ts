import type { CSSProperties } from 'react';
import config from './tournamentArt.json';
import { isBattleSceneReady } from '../../lib/battleScenes';

export type TournamentArtKey = keyof typeof config.assets;
const assets: Record<string, { file: string; ready: boolean }> = config.assets;

/** 已交付素材的地址；未就绪返回 undefined，调用方保留 CSS 占位。 */
export function tournamentArt(key: TournamentArtKey): string | undefined {
  const row = assets[key];
  return row?.ready ? `${config.basePath}${row.file}` : undefined;
}

/** 以背景图挂素材：返回 className 标记与内联样式，未就绪时两者皆空。 */
export function artBackground(key: TournamentArtKey): { className: string; style?: CSSProperties } {
  const url = tournamentArt(key);
  return url ? { className: ' has-art', style: { backgroundImage: `url(${url})` } } : { className: '' };
}

export const RANK_TOKENS: readonly TournamentArtKey[] = ['tokenGold', 'tokenSilver', 'tokenBronze'];

/** 川国大比会场（A1）就绪前沿用通用演武场。 */
export const CHUANGUO_SCENE_ID = isBattleSceneReady('tournament.chuanguo') ? 'tournament.chuanguo' : 'arena';
