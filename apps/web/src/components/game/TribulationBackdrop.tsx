import { useMusicScene } from '../../music/backgroundMusic';
import { useEffect, useRef } from 'react';
export type TribulationMode = 'process' | 'success' | 'fail';
/** Spec §4.4: painted stills + separate motion layers; no random game logic here. */
export function TribulationBackdrop({ mode, beat }: { mode: TribulationMode; beat: number }) {
  useMusicScene(mode === 'process' && 'battle');
  const sceneRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!beat || mode !== 'process' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const motion = sceneRef.current?.animate([
      {transform:'translate(0,0)'},{transform:'translate(2px,0)'},
      {transform:'translate(-2px,1px)'},{transform:'translate(0,0)'},
    ], {duration:120});
    return () => motion?.cancel();
  },[beat,mode]);
  return <div ref={sceneRef} className="tribulation-scene" aria-hidden="true" data-scene={mode}>
    {(['process', 'success', 'fail'] as const).map(scene => <picture key={scene}
      className={`tribulation-painting ${scene === mode ? 'is-visible' : ''}`}>
      <source media="(max-width: 700px)" srcSet={`/assets/tribulation/${scene}_tall.webp`} />
      <img src={`/assets/tribulation/${scene}_wide.webp`} alt="" fetchPriority={scene === 'process' ? 'high' : 'auto'} />
    </picture>)}
    <div className="tribulation-mist" />
    {mode === 'success' && <div className="tribulation-golden-air">{Array.from({length:12},(_,i) =>
      <i key={i} style={{left:`${52 + i * 3}%`,animationDelay:`${-i * .6}s`}} />)}</div>}
    {mode === 'fail' && <div className="tribulation-rain" />}
    <div className="tribulation-legibility" />
    {mode === 'process' && beat > 0 && <div key={beat} className="tribulation-strike">
      <svg viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice"><path d="M1430 0 1320 87 1340 110 1200 202 1222 224 1088 302 1100 325 980 397 M1320 87 1206 92 1150 140 M1200 202 1260 248 1240 285" /></svg>
      <span className="tribulation-flash" />
    </div>}
  </div>;
}
