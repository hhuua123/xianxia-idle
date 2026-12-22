import { useLayoutEffect, useRef } from 'react';
import { create } from 'zustand';
import { lobbyAsset } from '../../lib/lobbyScene';
import './page-transition.css';

/** 页面淡入与云雾散开的时长。全程不拦截点击，操作不必等动画结束。 */
export const PAGE_FADE_MS = 240;
export const PAGE_MIST_MS = 380;

const useInnerScene = create<{ scene: string }>(() => ({ scene: '' }));

/** 页面内部切到另一处整屏场景（如地图里的秘境）时登记，空字符串表示页面首屏。 */
export function usePageScene(scene: string) {
  useLayoutEffect(() => {
    useInnerScene.setState({ scene });
    return () => useInnerScene.setState({ scene: '' });
  }, [scene]);
}

/** 云开见页：进入更深一层时云往两侧散，返回时向中间收。page 为当前页，depth 为离大厅的层数。 */
export function PageTransition({ page, depth }: { page: string; depth: number }) {
  const inner = useInnerScene((s) => s.scene);
  const mist = useRef<HTMLDivElement>(null);
  const key = `${page}/${inner}`;
  const level = depth + (inner ? 1 : 0);
  const last = useRef({ key, level });
  useLayoutEffect(() => {
    const from = last.current;
    last.current = { key, level };
    const veil = mist.current;
    if (from.key === key || !veil?.animate) return;
    const target = veil.parentElement?.querySelector(':scope > .lobby-subview, :scope > .lobby-v2');
    const running = [target?.animate({ opacity: [0.2, 1] }, { duration: PAGE_FADE_MS, easing: 'ease-out' })];
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const back = level < from.level;
      const timing = { duration: PAGE_MIST_MS, easing: 'cubic-bezier(.3,.1,.4,1)' };
      running.push(veil.animate({ opacity: [1, 0.85, 0], visibility: ['visible', 'visible'] }, timing));
      [...veil.children].forEach((cloud, i) => {
        const side = i === 0 ? -1 : 1;
        const near = `translateX(${side * 3}vw)`;
        const far = `translateX(${side * 48}vw)`;
        running.push(cloud.animate({ transform: back ? [far, near] : [near, far] }, timing));
      });
    }
    return () => running.forEach((a) => a?.cancel());
  }, [key, level]);
  const image = `url("${lobbyAsset('fx/lobby_fog.webp')}")`;
  return (
    <div ref={mist} className="page-mist" aria-hidden="true">
      <i style={{ backgroundImage: image }} />
      <i style={{ backgroundImage: image }} />
    </div>
  );
}
