import { jsx as render, jsxs as renderMany } from 'react/jsx-runtime';
export { Fragment } from 'react/jsx-runtime';

// Supplied by the web build only. Unknown URLs and data URIs pass through unchanged.
declare const __GAME_IMAGE_REVISIONS__: Record<string, string>;
declare const __GAME_IMAGE_ORIGIN__: string;
const revisions = __GAME_IMAGE_REVISIONS__;
const origin = __GAME_IMAGE_ORIGIN__;
function image(path: string) {
  return revisions[path] ? origin + path + '?v=' + revisions[path] : path;
}

function assets(value: string) {
  return value.replace(/\/assets\/[\w./-]+\.(?:png|webp|svg|jpe?g|avif|gif)(?=["')\s,]|$)/gi, image);
}

function withImages(create: typeof render): typeof render {
  return (type, raw, key) => {
    if (typeof type !== 'string' || !raw || typeof raw !== 'object') return create(type, raw, key);
    let props = raw as Record<string, unknown>;
    for (const field of ['src', 'srcSet', 'poster', 'href']) {
      const value = props[field];
      if (typeof value === 'string' && value.startsWith('/assets/'))
        props = { ...props, [field]: assets(value) };
    }
    if (props.style && typeof props.style === 'object') {
      let style = props.style;
      for (const [name, value] of Object.entries(style)) {
        if (typeof value === 'string' && value.includes('/assets/'))
          style = { ...style, [name]: assets(value) };
      }
      if (props.style !== style) props = { ...props, style };
    }
    return create(type, props, key);
  };
}
export const jsx = withImages(render);
export const jsxs = withImages(renderMany);
