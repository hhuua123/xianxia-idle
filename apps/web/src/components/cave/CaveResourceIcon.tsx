import type { ReactElement } from 'react';

type ResourceId = 'food' | 'wood' | 'iron' | 'herb' | 'rawOre' | 'spiritStone';

const PATHS: Record<ResourceId, ReactElement> = {
  // 稻穗
  food: <>
    <path d="M12 21V8" />
    <path d="M12 8c0-2.5 1.2-4.2 3-5-.2 2.4-1.2 4.2-3 5Z" fill="currentColor" fillOpacity=".25" />
    <path d="M12 12c-2.6-.2-4.3-1.6-5-3.6 2.4 0 4.2 1.2 5 3.6Z" fill="currentColor" fillOpacity=".25" />
    <path d="M12 12c2.6-.2 4.3-1.6 5-3.6-2.4 0-4.2 1.2-5 3.6Z" fill="currentColor" fillOpacity=".25" />
    <path d="M12 16.5c-2.6-.2-4.3-1.6-5-3.6 2.4 0 4.2 1.2 5 3.6Z" fill="currentColor" fillOpacity=".25" />
    <path d="M12 16.5c2.6-.2 4.3-1.6 5-3.6-2.4 0-4.2 1.2-5 3.6Z" fill="currentColor" fillOpacity=".25" />
  </>,
  // 原木
  wood: <>
    <path d="M5 9.5h11.5a3.5 3.5 0 0 1 0 7H5" fill="currentColor" fillOpacity=".18" />
    <ellipse cx="5" cy="13" rx="2.5" ry="3.5" fill="currentColor" fillOpacity=".3" />
    <path d="M5 11.6v2.8" />
    <path d="M9.5 9.5V8M14 16.5V18" />
  </>,
  // 铁锭
  iron: <>
    <path d="M7 9h10l3 7H4Z" fill="currentColor" fillOpacity=".22" />
    <path d="M7 9l1.5-3h7L17 9" />
    <path d="M4 16v2h16v-2" />
  </>,
  // 灵草叶
  herb: <>
    <path d="M6 19c0-7 4-12 13-13-1 8-5 13-13 13Z" fill="currentColor" fillOpacity=".22" />
    <path d="M6 19 15 10" />
    <path d="M10 15h3.5M12.5 12.5V10" />
  </>,
  // 原石
  rawOre: <>
    <path d="M4 15 7 8l5-2 6 3 2 7-5 3H8Z" fill="currentColor" fillOpacity=".2" />
    <path d="M7 8l3 4 2-6M10 12l-2 7M10 12l5 7M10 12l8-3" strokeOpacity=".6" />
  </>,
  // 灵石
  spiritStone: <>
    <path d="M12 3 18 9l-6 12L6 9Z" fill="currentColor" fillOpacity=".25" />
    <path d="M6 9h12M9.5 9 12 21l2.5-12M9.5 9 12 3l2.5 6" strokeOpacity=".7" />
  </>,
};

export function CaveResourceIcon({ id }: { id: ResourceId }) {
  return (
    <svg className={`cave-resource-icon cave-resource-icon-${id}`} viewBox="0 0 24 24" aria-hidden="true"
      fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {PATHS[id]}
    </svg>
  );
}
