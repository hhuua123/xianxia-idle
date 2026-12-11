import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  containsSensitiveWord,
  formatPlayerTag,
  getPlayerAvatars,
  isAvatarForGender,
  validateDisplayName,
  validateProfileInput,
} from '../index';

describe('道号校验', () => {
  it('长度边界按字计算', () => {
    expect(validateDisplayName('青').ok).toBe(false);
    expect(validateDisplayName('青云')).toEqual({ ok: true, value: '青云' });
    expect(validateDisplayName('青云子青云子青云').ok).toBe(true);
    expect(validateDisplayName('青云子青云子青云子').ok).toBe(false);
  });
  it('去首尾空白，全角字母数字转半角', () => {
    expect(validateDisplayName('  Ｌｉ９ 　')).toEqual({ ok: true, value: 'Li9' });
  });
  it('拒绝中间空格、符号与表情', () => {
    for (const bad of ['青 云', '青云!', '青云😀', '青_云', '', 42])
      expect(validateDisplayName(bad).ok).toBe(false);
  });
  it('混合中英文数字可用', () => {
    expect(validateDisplayName('李逍遥2').ok).toBe(true);
  });
});

describe('敏感词', () => {
  it('直接命中', () => {
    expect(containsSensitiveWord('官方客服')).toBe(true);
    expect(validateDisplayName('傻逼道人')).toEqual({ ok: false, reason: '道号含有不当用语，请换一个' });
  });
  it('大小写、全角、分隔与繁体写法都能拦截', () => {
    expect(containsSensitiveWord('GM小助手')).toBe(true);
    expect(containsSensitiveWord('ＡＤＭＩＮ')).toBe(true);
    expect(containsSensitiveWord('习 近 平')).toBe(true);
    expect(containsSensitiveWord('習近平')).toBe(true);
    expect(containsSensitiveWord('共產黨')).toBe(true);
  });
  it('正常道号不误伤', () => {
    for (const ok of ['青云子', '凌霄', '李逍遥', '赵灵儿', '剑心', 'Ayla', '紫霞仙子', '玄冥'])
      expect(validateDisplayName(ok).ok).toBe(true);
  });
});

describe('头像与资料', () => {
  it('男女各 16 张，互不重叠，文件存在', () => {
    const male = getPlayerAvatars('male'), female = getPlayerAvatars('female');
    expect(male).toHaveLength(16);
    expect(female).toHaveLength(16);
    expect(male.some((id) => female.includes(id))).toBe(false);
    for (const id of [...male, ...female]) {
      const file = fileURLToPath(new URL(`../../../apps/web/public/assets/npc/${id}.webp`, import.meta.url));
      expect(existsSync(file), id).toBe(true);
    }
  });
  it('头像必须属于所选性别', () => {
    expect(isAvatarForGender('npc_youth_m1', 'male')).toBe(true);
    expect(isAvatarForGender('npc_youth_m1', 'female')).toBe(false);
    expect(validateProfileInput({ displayName: '青云', gender: 'female', avatarId: 'npc_youth_m1' }).ok).toBe(false);
    expect(validateProfileInput({ displayName: '青云', gender: 'other', avatarId: 'npc_youth_m1' }).ok).toBe(false);
    expect(validateProfileInput({ displayName: '青云', gender: 'male', avatarId: 'npc_youth_m1' }))
      .toEqual({ ok: true, value: { displayName: '青云', gender: 'male', avatarId: 'npc_youth_m1' } });
  });
  it('显示名为道号#编号', () => {
    expect(formatPlayerTag({ displayName: '青云子', playerNo: 10234 })).toBe('青云子#10234');
  });
});
