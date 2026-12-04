import { describe, expect, it } from 'vitest';
import { createInitialPlayerState, INITIAL } from '@xianxia/shared';
import { LOBBY_SCENE, propState, realmFigure, scenePhase } from '../lib/lobbyScene';

describe('大厅场景', () => {
  const at = (fraction: number) => INITIAL.startAge + LOBBY_SCENE.phaseCycleYears * fraction;

  it('深色主题固定为夜；浅色按仙途年岁在昼、暮、晨之间循环，开局为昼', () => {
    expect(scenePhase(at(0.3), true)).toBe('night');
    expect(scenePhase(INITIAL.startAge, false)).toBe('day');
    expect(scenePhase(at(0.65), false)).toBe('dusk');
    expect(scenePhase(at(0.9), false)).toBe('dawn');
    expect(scenePhase(at(1.1), false)).toBe('day');
    expect(scenePhase(Number.NaN, false)).toBe('day');
  });

  it('有抠图的境界用抠图，其余沿用完整插画', () => {
    expect(realmFigure('mortal')).toEqual({ cutout: true, src: '/assets/realm/cutout/realm_mortal.webp' });
    expect(realmFigure('qi')).toEqual({ cutout: false, src: '/assets/realm/realm_qi.webp' });
  });

  it('入口默认全部开放；配置了境界门槛时按境界判断并给出提示', () => {
    const player = createInitialPlayerState();
    for (const prop of LOBBY_SCENE.props) expect(propState(player, prop).locked).toBe(false);
    const gated = { ...LOBBY_SCENE.props[0], unlockRealm: 'qi' as const };
    expect(propState(player, gated)).toEqual({ locked: true, hint: '练气可启' });
    player.realm.realmId = 'qi';
    expect(propState(player, gated).locked).toBe(false);
  });

  it('每个入口在横竖两种构图下都落在画面之内', () => {
    for (const prop of LOBBY_SCENE.props)
      for (const p of [prop.landscape, prop.portrait]) {
        expect(p.x - p.w / 2).toBeGreaterThanOrEqual(0);
        expect(p.x + p.w / 2).toBeLessThanOrEqual(1);
        expect(p.y).toBeLessThanOrEqual(1);
      }
  });
});
