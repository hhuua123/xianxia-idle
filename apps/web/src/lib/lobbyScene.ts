/** 大厅场景：时段、入口物件与境界人物。全部为展示推导，不参与结算。 */
import { INITIAL, getRealmConfig, realmMeets, type PlayerState, type RealmId } from '@xianxia/shared';
import scene from './lobby_scene.json';

export type ScenePhase = 'dawn' | 'day' | 'dusk' | 'night';
export interface PropPlacement {
  x: number;
  y: number;
  w: number;
}
export interface LobbyProp {
  id: 'gate' | 'manual' | 'cave' | 'map';
  tab: 'sect' | 'skills' | 'cave' | 'map';
  name: string;
  /** 为空表示始终开放；解锁节点由总策划定稿后写入此处。 */
  unlockRealm: RealmId | null;
  landscape: PropPlacement;
  portrait: PropPlacement;
}

export const LOBBY_SCENE = scene as {
  phaseCycleYears: number;
  phases: { id: Exclude<ScenePhase, 'night'>; until: number }[];
  darkPhase: ScenePhase;
  cutouts: string[];
  props: LobbyProp[];
};

/**
 * 场景时段：深色主题固定为夜；浅色主题按仙途年岁在昼、暮、晨之间循环（开局为昼）。
 * 一个循环 = phaseCycleYears 游戏年（默认一季，约现实 30 分钟）。
 */
export function scenePhase(age: number, dark: boolean, startAge: number = INITIAL.startAge): ScenePhase {
  if (dark) return LOBBY_SCENE.darkPhase;
  const elapsed = Number.isFinite(age) ? Math.max(0, age - startAge) : 0;
  const cycle = LOBBY_SCENE.phaseCycleYears;
  const t = cycle > 0 ? (elapsed / cycle) % 1 : 0.5;
  return (LOBBY_SCENE.phases.find((p) => t < p.until) ?? LOBBY_SCENE.phases.at(-1)!).id;
}

/** 有透明抠图的境界站在场景平台上；其余境界暂用完整插画。 */
export function realmFigure(realmId: string) {
  const cutout = LOBBY_SCENE.cutouts.includes(realmId);
  return {
    cutout,
    src: cutout ? `/assets/realm/cutout/realm_${realmId}.webp` : `/assets/realm/realm_${realmId}.webp`,
  };
}

export function propState(player: PlayerState, prop: LobbyProp) {
  if (prop.unlockRealm === null || realmMeets(player, prop.unlockRealm))
    return { locked: false as const, hint: '' };
  return { locked: true as const, hint: `${getRealmConfig(prop.unlockRealm).name}可启` };
}
