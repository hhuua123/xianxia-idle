import { describe, expect, it } from 'vitest';
import { createInitialPlayerState } from '@xianxia/shared';
import { LOBBY_SCENE, lobbyBackdrop, propState, realmActor, realmFx } from '../lib/lobbyScene';

describe('大厅场景', () => {
  it('昼夜只跟随深浅主题', () => {
    expect(lobbyBackdrop(true)).toBe('night');
    expect(lobbyBackdrop(false)).toBe('day');
  });

  it('男修按境界使用专属图或基础立绘', () => {
    expect(realmActor('body', 'male')).toEqual({ cutout: true, src: '/assets/realm/cutout/realm_body.webp' });
    expect(realmActor('qi', 'male')).toEqual({ cutout: false, src: '/assets/lobby_v2/actors/actor_base.webp' });
    expect(realmActor('mortal', 'male').cutout).toBe(false);
  });

  it.each(['mortal', 'body', 'qi', 'foundation', 'jindan', 'yuanying'])('女修在 %s 境界保持女修立绘', (realm) => {
    expect(realmActor(realm, 'female')).toEqual({ cutout: false, src: '/assets/lobby_v2/actors/actor_female.webp' });
  });

  it('未配置的境界没有额外灵气特效', () => {
    expect(realmFx('mortal')).toEqual([]);
    expect(realmFx('qi')).toEqual(['ring']);
    expect(realmFx('foundation')).toContain('platform');
  });

  it('入口默认全部开放；配置了境界门槛时按境界判断并给出提示', () => {
    const player = createInitialPlayerState();
    for (const prop of LOBBY_SCENE.props) expect(propState(player, prop).locked).toBe(false);
    const gated = { ...LOBBY_SCENE.props[0], unlockRealm: 'qi' as const };
    expect(propState(player, gated)).toEqual({ locked: true, hint: '练气可启' });
    player.realm.realmId = 'qi';
    expect(propState(player, gated).locked).toBe(false);
  });

  it('四个入口固定为师门、洞府、地图、功法，横竖两种构图都落在画面之内', () => {
    expect(LOBBY_SCENE.props.map((p) => p.tab).sort()).toEqual(['cave', 'map', 'sect', 'skills']);
    for (const prop of LOBBY_SCENE.props)
      for (const p of [prop.landscape, prop.portrait]) {
        expect(p.x - p.w / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w / 2).toBeLessThanOrEqual(1);
        expect(p.y).toBeLessThanOrEqual(1);
      }
  });
});

describe('大厅竖屏底图', () => {
  it('昼夜各有一张竖图，竖屏条件与样式一致', () => {
    expect(Object.keys(LOBBY_SCENE.portraitBackdrops).sort()).toEqual(['day', 'night']);
    expect(LOBBY_SCENE.portraitMedia).toBe('(max-width: 900px) and (max-aspect-ratio: 4/3)');
  });
});
