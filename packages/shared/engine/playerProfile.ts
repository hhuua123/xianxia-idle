/**
 * 玩家角色资料：道号、编号、性别、头像（需求：docs/account-login-v1.md）。
 *
 * - 纯函数，零 DOM / 零 Node 依赖，前后端共用；服务端校验为准。
 * - 道号不唯一，靠全服递增编号区分，统一显示为「道号#编号」。
 * - 敏感词库与头像池都在静态配置里，扩充不改代码。
 */
import avatarFile from '../config/playerAvatars.json';
import wordFile from '../config/sensitiveWords.json';

export type PlayerGender = 'male' | 'female';
export const PLAYER_GENDERS: readonly PlayerGender[] = ['male', 'female'];
export const PLAYER_GENDER_LABEL: Record<PlayerGender, string> = { male: '男修', female: '女修' };

export interface PlayerProfile {
  playerNo: number;
  displayName: string;
  gender: PlayerGender;
  avatarId: string;
}

export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 8;
export const PLAYER_NO_START = 10001;

const AVATARS: Record<PlayerGender, readonly string[]> = {
  male: avatarFile.male,
  female: avatarFile.female,
};

export function getPlayerAvatars(gender: PlayerGender): readonly string[] {
  return AVATARS[gender];
}

export function isPlayerGender(value: unknown): value is PlayerGender {
  return value === 'male' || value === 'female';
}

export function isAvatarForGender(avatarId: unknown, gender: PlayerGender): avatarId is string {
  return typeof avatarId === 'string' && AVATARS[gender].includes(avatarId);
}

/** 头像资源路径（前端渲染用；服务端不依赖）。 */
export function playerAvatarPath(avatarId: string): string {
  return `/assets/npc/${avatarId}.webp`;
}

export function formatPlayerTag(profile: Pick<PlayerProfile, 'displayName' | 'playerNo'>): string {
  return `${profile.displayName}#${profile.playerNo}`;
}

const TRADITIONAL: Readonly<Record<string, string>> = wordFile.traditional;

/** 全角转半角、英文转小写、常见繁体转简体。 */
function foldChar(char: string): string {
  const code = char.codePointAt(0)!;
  if (code === 0x3000) return ' ';
  if (code >= 0xff01 && code <= 0xff5e) char = String.fromCodePoint(code - 0xfee0);
  return (TRADITIONAL[char] ?? char).toLowerCase();
}

/** 用于敏感词匹配：折叠字符后去掉一切非汉字、非字母数字的分隔。 */
export function normalizeForFilter(text: string): string {
  let out = '';
  for (const char of text) {
    const folded = foldChar(char);
    if (/[\p{Script=Han}a-z0-9]/u.test(folded)) out += folded;
  }
  return out;
}

const SENSITIVE_WORDS: readonly string[] = [
  ...new Set(
    Object.values(wordFile.categories)
      .flat()
      .map(normalizeForFilter)
      .filter((word) => word.length >= 2),
  ),
];

export function containsSensitiveWord(text: string): boolean {
  const normalized = normalizeForFilter(text);
  return SENSITIVE_WORDS.some((word) => normalized.includes(word));
}

export type DisplayNameCheck = { ok: true; value: string } | { ok: false; reason: string };

/** 道号规则：去首尾空白，全角字母数字转半角；2–8 字，只含汉字与字母数字；不含敏感词。 */
export function validateDisplayName(raw: unknown): DisplayNameCheck {
  if (typeof raw !== 'string') return { ok: false, reason: '请输入道号' };
  let value = '';
  for (const char of raw.trim()) {
    const code = char.codePointAt(0)!;
    value += code >= 0xff01 && code <= 0xff5e ? String.fromCodePoint(code - 0xfee0) : char;
  }
  const length = [...value].length;
  if (length === 0) return { ok: false, reason: '请输入道号' };
  if (length < DISPLAY_NAME_MIN || length > DISPLAY_NAME_MAX)
    return { ok: false, reason: `道号需 ${DISPLAY_NAME_MIN}–${DISPLAY_NAME_MAX} 个字` };
  if (!/^[\p{Script=Han}A-Za-z0-9]+$/u.test(value))
    return { ok: false, reason: '道号只能使用汉字、字母或数字' };
  if (containsSensitiveWord(value)) return { ok: false, reason: '道号含有不当用语，请换一个' };
  return { ok: true, value };
}

export type ProfileInputCheck =
  | { ok: true; value: { displayName: string; gender: PlayerGender; avatarId: string } }
  | { ok: false; reason: string };

export function validateProfileInput(input: unknown): ProfileInputCheck {
  if (!input || typeof input !== 'object') return { ok: false, reason: '角色资料不完整' };
  const { displayName, gender, avatarId } = input as Record<string, unknown>;
  const name = validateDisplayName(displayName);
  if (!name.ok) return name;
  if (!isPlayerGender(gender)) return { ok: false, reason: '请选择性别' };
  if (!isAvatarForGender(avatarId, gender)) return { ok: false, reason: '请选择头像' };
  return { ok: true, value: { displayName: name.value, gender, avatarId } };
}
