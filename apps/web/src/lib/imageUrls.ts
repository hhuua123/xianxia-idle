declare const __GAME_IMAGE_REVISIONS__: Record<string, string>;
declare const __GAME_IMAGE_ORIGIN__: string;

export const versions = typeof __GAME_IMAGE_REVISIONS__ === 'undefined' ? {} : __GAME_IMAGE_REVISIONS__;
const origin = typeof __GAME_IMAGE_ORIGIN__ === 'undefined' ? '' : __GAME_IMAGE_ORIGIN__;
const stored = new Map<string, Blob>();
const urls = new Map<string, string>();

export function versionedImage(path: string) {
  const key = versions[path];
  if (!key) return path;
  return key.startsWith('@') ? key.slice(1) : origin + key;
}
export function registerImage(key: string, blob: Blob) { stored.set(key, blob); }
export function image(path: string) {
  const key = versionedImage(path);
  const blob = stored.get(key);
  if (!blob) return key;
  if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob));
  return urls.get(key)!;
}
