import { useState, type ComponentPropsWithoutRef } from 'react';
import { resolveGongfaArtwork, type GongfaArtSize } from '../../lib/gongfaAssets';

type ImageProps = Omit<ComponentPropsWithoutRef<'img'>, 'src' | 'srcSet' | 'alt' | 'onError'>;

export function GongfaArtwork({ skillId, size, ...props }: ImageProps & {
  skillId: string;
  size: GongfaArtSize;
}) {
  const artwork = resolveGongfaArtwork(skillId, size);
  if (!artwork) return null;
  return <ResolvedArtwork key={`${skillId}:${artwork.src}:${artwork.fallback ?? ''}`}
    artwork={artwork} skillId={skillId} {...props} />;
}

function ResolvedArtwork({ artwork, skillId, style, ...props }: ImageProps & {
  artwork: NonNullable<ReturnType<typeof resolveGongfaArtwork>>;
  skillId: string;
}) {
  const [failure, setFailure] = useState<'none' | 'primary' | 'unavailable'>('none');
  if (failure === 'unavailable') return null;
  const src = failure === 'primary' ? artwork.fallback! : artwork.src;

  return <img {...props} data-gongfa-art={skillId} src={src} alt=""
    style={{ ...style, aspectRatio: '1 / 1', objectFit: 'contain',
      ...(artwork.isV2 && failure === 'none' ? {backgroundColor:'#f0e7d7'} : {}) }}
    onError={() => {
      if (import.meta.env.DEV && artwork.isV2)
        console.error(`[功法典籍] ${skillId} 图片加载失败：${src}`);
      setFailure(failure === 'none' && artwork.fallback ? 'primary' : 'unavailable');
    }} />;
}
