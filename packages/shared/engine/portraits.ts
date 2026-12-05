/** 战斗头像素材键：主图 /assets/portraits/battle/<key>.webp，缩略图在 thumb/ 下同名。
 * 只用于战报展示，不参与结算。各玩法在自己的静态配置里引用素材键。 */
export const PORTRAIT_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
export const isPortraitKey = (value: unknown): value is string =>
  typeof value === 'string' && PORTRAIT_KEY_PATTERN.test(value);
export const battlePortraitPath = (key: string) => `/assets/portraits/battle/${key}.webp`;
