import type { BattleSide } from '@xianxia/shared';
import config from './battle_scenes.json';

/** 由入口传入的场景引用：id 对应 battle_scenes.json，kind 决定阵营称谓模板。 */
export interface BattleSceneRef {
  id: string;
  kind?: 'battle' | 'ambush' | 'boss' | 'trial' | 'commerce' | 'hunt' | 'arena';
  /** 覆盖副标题（例如具体层数）。 */
  subtitle?: string;
}

export interface BattleSceneView {
  id: string;
  name: string;
  subtitle: string;
  background: string;
  fallbackBackground: string;
  label: (side: BattleSide, leader: string, count: number) => string;
}

type SceneRow = { name: string; subtitle: string; file: string; ready: boolean };
type LabelPair = { solo: string; group: string };
type KindRow = { subtitle?: string; ally?: LabelPair; enemy?: LabelPair };
const scenes = config.scenes as Record<string, SceneRow>;
const kinds = config.labels.kinds as Record<string, KindRow>;

const fill = (template: string, leader: string, count: number) =>
  template.replaceAll('{leader}', leader).replaceAll('{count}', String(count));

export function resolveBattleScene(ref?: BattleSceneRef | null): BattleSceneView {
  const id = ref && scenes[ref.id] ? ref.id : 'generic';
  const row = scenes[id];
  const kind = ref?.kind ? kinds[ref.kind] : undefined;
  return {
    id,
    name: row.name,
    subtitle: ref?.subtitle ?? kind?.subtitle ?? row.subtitle,
    background: row.ready ? `${config.basePath}${row.file}` : config.fallbackBackground,
    fallbackBackground: config.fallbackBackground,
    label: (side, leader, count) => {
      const pair = (side === 'ally' ? kind?.ally : kind?.enemy) ?? config.labels[side];
      return fill(count > 1 ? pair.group : pair.solo, leader, count);
    },
  };
}

export const BATTLE_SCENE_IDS = Object.keys(scenes);

/** 场景背景是否已交付（未交付时 resolveBattleScene 会用兜底背景）。 */
export function isBattleSceneReady(id: string): boolean {
  return !!scenes[id]?.ready;
}
