import type { FishingScene } from '@xianxia/shared';

const WATER = 236;
type Point = readonly [number, number];
/** 沿曲线取点，向两侧撑开，画出根粗梢细的竿身。 */
function rodShape(a: Point, b: Point, c: Point, d: Point) {
  const up: string[] = [], down: string[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18, u = 1 - t;
    const at = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k];
    const slope = (k: 0 | 1) => 3 * u * u * (b[k] - a[k]) + 6 * u * t * (c[k] - b[k]) + 3 * t * t * (d[k] - c[k]);
    const x = at(0), y = at(1), dx = slope(0), dy = slope(1), n = (0.8 + 4.6 * u) / Math.hypot(dx, dy);
    up.push(`${(x - dy * n).toFixed(1)} ${(y + dx * n).toFixed(1)}`);
    down.unshift(`${(x + dy * n).toFixed(1)} ${(y - dx * n).toFixed(1)}`);
  }
  return `M${[...up, ...down].join('L')}Z`;
}
/** 竿、线、鱼漂与水下鱼影。x 为鱼漂位置，sink 为下沉量，strain 为竿梢受力。 */
export function Tackle({ x = 190, sink = 0, lean = 0, strain = 0, line = true, cast, splash, shadow }: {
  x?: number; sink?: number; lean?: number; strain?: number; line?: boolean; cast?: boolean;
  splash?: 'soft' | 'hard'; shadow?: { x: number; y: number; scale: number; left: boolean; opacity: number };
}) {
  const tipX = 268 - strain * 22, tipY = 74 + strain * 44, top = WATER - 48 + sink;
  const float = <image href="/assets/fishing/float.webp" x={-18} y={-10} width={36} height={104} />;
  return <svg className="fishing-tackle" viewBox="0 30 400 290" aria-hidden="true" data-cast={cast || undefined}>
    <defs>
      <clipPath id="fishing-above"><rect x="-200" y="-200" width="800" height={200 + WATER} /></clipPath>
      <clipPath id="fishing-below"><rect x="-200" y={WATER} width="800" height="200" /></clipPath>
      <linearGradient id="fishing-bamboo" x1="0" y1="0" x2="1" y2="1">
        <stop stopColor="#8a6a36" /><stop offset=".5" stopColor="#5b4122" /><stop offset="1" stopColor="#3a2814" />
      </linearGradient>
      <filter id="fishing-soft"><feGaussianBlur stdDeviation="2.2" /></filter>
    </defs>
    {shadow && <g className="fishing-shadow" opacity={shadow.opacity} filter="url(#fishing-soft)"
      transform={`translate(${shadow.x} ${shadow.y}) scale(${shadow.left ? shadow.scale : -shadow.scale} ${shadow.scale * 0.72})`}>
      <path d="M-34 0C-22 -13 4 -14 22 -3L40 -13C37 -4 37 4 40 13L22 3C4 14 -22 13 -34 0Z" fill="#0a2422" />
    </g>}
    <path className="fishing-rod" d={rodShape([690, 610], [470 + strain * 6, 330 - strain * 12], [338 + strain * 14, 146 - strain * 26], [tipX, tipY])} />
    {line && <g className="fishing-float">
      <path className="fishing-thread" d={`M${tipX} ${tipY}Q${(tipX + x) / 2 - 8} ${(tipY + top) / 2 + (1 - Math.min(1, strain * 2.2)) * 42} ${x} ${Math.min(top - 8, WATER)}`} />
      <g className="fishing-rings" data-splash={splash}>
        <ellipse cx={x} cy={WATER} rx="15" ry="4" /><ellipse cx={x} cy={WATER} rx="28" ry="7.5" /><ellipse cx={x} cy={WATER} rx="44" ry="11.5" />
      </g>
      {/* 水上部分清晰，水下只透出一点影子。 */}
      <g clipPath="url(#fishing-below)" opacity=".28"><g transform={`translate(${x} ${top}) rotate(${lean} 0 48)`}>{float}</g></g>
      <g clipPath="url(#fishing-above)"><g transform={`translate(${x} ${top}) rotate(${lean} 0 48)`}>{float}</g></g>
      {splash === 'hard' && <g className="fishing-drops">{[-24, -13, -4, 7, 17, 27].map((dx, i) =>
        <circle key={dx} cx={x + dx * 0.4} cy={WATER - 2} r={1.6 + (i % 3) * 0.7} style={{ '--dx': dx + 'px', '--dy': -18 - (i * 7) % 17 + 'px' } as never} />)}</g>}
    </g>}
  </svg>;
}

const CX = 200, CY = 350, SPREAD = 34;
const on = (p: number, r: number) => {
  const a = (p - 50) / 50 * SPREAD * Math.PI / 180;
  return [CX + Math.sin(a) * r, CY - Math.cos(a) * r] as const;
};
const arc = (from: number, to: number, r: number) => {
  const [x0, y0] = on(Math.max(0, from), r), [x1, y1] = on(Math.min(100, to), r);
  return `M${x0} ${y0}A${r} ${r} 0 0 1 ${x1} ${y1}`;
};
/** 水弧：金圈是鱼，玉钩归玩家。外侧金线为上岸进度，内侧青线为灵竿蓄势。 */
export function ReelArc({ scene, left, flow }: { scene: FishingScene; left: boolean; flow: -1 | 0 | 1 }) {
  const [hx, hy] = on(scene.hook, 300), [fx, fy] = on(scene.fish, 300), power = scene.powerMs > 0;
  const turn = (p: number) => (p - 50) / 50 * SPREAD;
  return <svg className="fishing-arc" viewBox="14 16 372 104" data-hook={scene.hook.toFixed(1)} data-fish={scene.fish.toFixed(1)}
    data-inside={scene.inside} data-power={power || undefined} data-dash={scene.dashing || undefined}
    role="progressbar" aria-label="上岸进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(scene.progress)}>
    <path className="arc-bed" d={arc(0, 100, 300)} />
    <path className="arc-water" d={arc(0, 100, 300)} />
    {flow !== 0 && <g className="arc-flow" data-on={scene.flow !== 0 || undefined}>{[0, 1, 2, 3, 4, 5].map(i => {
      const at = (((i * 100 / 6 + flow * scene.elapsedMs * 0.045) % 100) + 100) % 100, [x, y] = on(at, 300);
      return <path key={i} transform={`translate(${x} ${y}) rotate(${turn(at)}) scale(${flow} 1)`} d="M-7 -8L3 0L-7 8M2 -8L12 0L2 8" />;
    })}</g>}
    <path className="arc-ring-edge" d={arc(scene.fish - scene.half, scene.fish + scene.half, 300)} />
    <path className="arc-ring" d={arc(scene.fish - scene.half, scene.fish + scene.half, 300)} />
    <path className="arc-core" d={arc(scene.fish - scene.half * 0.5, scene.fish + scene.half * 0.5, 300)} />
    <g transform={`translate(${fx} ${fy}) rotate(${turn(scene.fish)}) scale(${left ? 1 : -1} 1)`}>
      <image href="/assets/fishing/jade-fish.webp" x="-17" y="-11" width="34" height="22" /></g>
    <path className="arc-track" d={arc(0, 100, 326)} />
    <path className="arc-progress" d={arc(0, Math.max(0.1, scene.progress), 326)} />
    <path className="arc-track arc-track--thin" d={arc(12, 88, 277)} />
    <path className="arc-charge" d={arc(12, 12 + 76 * Math.max(0.001, power ? 1 : scene.charge / 100), 277)} />
    <g className="arc-hook" transform={`translate(${hx} ${hy}) rotate(${turn(scene.hook)})`}>
      <path d="M0 -17V17" /><image href="/assets/fishing/jade-hook.webp" x="-20" y="-24" width="40" height="52" />
    </g>
  </svg>;
}
