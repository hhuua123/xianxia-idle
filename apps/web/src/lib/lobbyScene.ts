/** 大厅场景：底图、入口地标与中央人物。全部为展示推导，不参与结算。 */
import { getRealmConfig, realmMeets, type PlayerGender, type PlayerState, type RealmId } from '@xianxia/shared';
import scene from './lobby_scene.json';

export type LobbyBackdrop = 'day' | 'night';
export type RealmFx = 'ring' | 'platform' | 'glow';
export interface PropPlacement {
  x: number;
  y: number;
  w: number;
}
export interface LobbyProp {
  id: 'sect' | 'cave' | 'map' | 'gongfa';
  tab: 'sect' | 'skills' | 'cave' | 'map';
  name: string;
  desc: string;
  /** 为空表示始终开放；解锁节点由总策划定稿后写入此处。 */
  unlockRealm: RealmId | null;
  /** 桌面横屏与手机竖屏的锚点（中心点，占画面比例）。 */
  landscape: PropPlacement;
  portrait: PropPlacement;
}

export const LOBBY_SCENE = scene as {
  assetBase: string;
  backdrops: Record<LobbyBackdrop, string>;
  /** 手机竖屏的独立竖图；portraitMedia 与样式里的竖屏布局条件一致。 */
  portraitBackdrops: Record<LobbyBackdrop, string>;
  portraitMedia: string;
  actor: Record<PlayerGender, { default: string; cutouts: Record<string, string> }>;
  realmFx: Record<string, RealmFx[]>;
  props: LobbyProp[];
};

export const lobbyAsset = (path: string) =>
  path.startsWith('/') ? path : `${LOBBY_SCENE.assetBase}/${path}`;

/** 昼夜只跟随深浅主题：夜间是同构调色底图，不影响修炼。 */
export function lobbyBackdrop(dark: boolean): LobbyBackdrop {
  return dark ? 'night' : 'day';
}

/**
 * 中央打坐人物：有境界专属透明抠图时用抠图（画幅留白较多，需放大对齐），
 * 其余境界使用同性别的基础立绘，不把带背景的境界插画叠在场景上。
 */
export function realmActor(realmId: string, gender: PlayerGender) {
  const actor = LOBBY_SCENE.actor[gender];
  const cutout = actor.cutouts[realmId];
  return cutout
    ? { src: cutout, cutout: true as const }
    : { src: lobbyAsset(actor.default), cutout: false as const };
}

/** 境界灵气特效：未配置的境界不加额外特效。 */
export function realmFx(realmId: string): RealmFx[] {
  return LOBBY_SCENE.realmFx[realmId] ?? [];
}

export function propState(player: PlayerState, prop: LobbyProp) {
  if (prop.unlockRealm === null || realmMeets(player, prop.unlockRealm))
    return { locked: false as const, hint: '' };
  return { locked: true as const, hint: `${getRealmConfig(prop.unlockRealm).name}可启` };
}
