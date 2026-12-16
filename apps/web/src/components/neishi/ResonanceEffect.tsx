import { useEffect, useRef, type CSSProperties } from 'react';
import { resonanceStage } from '@xianxia/shared';
import { GameButton } from '../game/GameButton';

export type Ceremony = {
  kind: 'success' | 'fail' | 'breakthrough' | 'three' | 'six';
  level: number;
  nodes: number[];
  headline: string;
  subline: string;
};
const tau = 2 * Math.PI;
export const point = (index: number, radius = 38) => [
  Math.sin((index * tau) / 6) * radius,
  -Math.cos((index * tau) / 6) * radius,
];
export const tone = (level: number) =>
  ({ 0: '#f6d899', 5: '#54ffbb', 10: '#71d7ff', 15: '#d6a1ff', 20: '#ffcf54' })[resonanceStage(level).level];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const duration = { fail: 550, success: 640, breakthrough: 2150, three: 2360, six: 2750 };

// 圆心为原点，阵盘半径 250。光路端点和器座使用同一组极坐标。
function paint(ctx: CanvasRenderingContext2D, scene: Ceremony, t: number) {
  const { kind, nodes, level } = scene;
  const joining = kind === 'three' || kind === 'six',
    strong = joining || kind === 'breakthrough',
    failed = kind === 'fail';
  const light = failed ? '#ff9568' : (tone(level) ?? '#ffe0a7');
  const surge = clamp((t - (joining ? 0.35 : strong ? 0.21 : 0)) / (joining ? 0.65 : strong ? 0.79 : 1));
  ctx.clearRect(-320, -320, 640, 640);
  ctx.globalCompositeOperation = 'lighter';
  ctx.lineCap = 'round';
  const dot = (x: number, y: number, size: number, color: string, alpha: number) => {
    ctx.fillStyle = color;
    ctx.globalAlpha = clamp(alpha);
    ctx.beginPath();
    ctx.arc(x, y, size, 0, tau);
    ctx.fill();
  };
  const stroke = (w: number, opacity: number, color = light) => {
    ctx.globalAlpha = clamp(opacity);
    ctx.lineWidth = w;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  if (strong) {
    const fade = clamp((1 - t) * 5);
    if (joining) {
      // 每一座向内凝出一段旋转灵轨，霞光错峰绕行。
      for (const [track, sign] of [1, -1].entries()) {
        const radius = track === 0 ? 155 : 118;
        for (let j = 0; j < nodes.length; j++) {
          const start = sign * t * tau * 0.36 + (j * tau) / nodes.length;
          const end = start + (clamp(t * 3) * 0.83 * tau) / nodes.length;
          ctx.beginPath();
          ctx.arc(0, 0, radius, start, end);
          stroke(6, 0.17 * fade);
          stroke(1, fade);
          dot(radius * Math.cos(end), radius * Math.sin(end), 2.8, '#fffccd', fade);
          for (let k = 0; k < 9; k++) {
            const angle = start + ((end - start) * k) / 9;
            dot(
              (radius - 6) * Math.cos(angle),
              (radius - 6) * Math.sin(angle),
              k % 3 ? 0.82 : 1.8,
              light,
              fade,
            );
          }
        }
      }
    } else {
      const beam = clamp(t * 5) * fade;
      for (let j = -7; j <= 7; j++) {
        const x = j * 10;
        const height = (260 - 2 * j * j) * beam;
        const offset = Math.cos(j * 4 + t * 8) * 8;
        ctx.beginPath();
        ctx.moveTo(x * 1.4, 55);
        ctx.quadraticCurveTo(x * 0.35 + offset, -45, x * 0.65, -height);
        stroke(j === 0 ? 6 : 1.3, beam * (1 - Math.abs(j) * 0.1) * 0.75, j % 2 ? '#fff2bc' : light);
        dot(x * 0.65, -height, 2.1, light, beam);
      }
    }
    for (const [j, i] of nodes.entries()) {
      const [x, y] = point(i, 190),
        [x2, y2] = point(nodes[(j + 1) % nodes.length], 190);
      const d = clamp((t - 0.014 * j) * 4.4);
      if (joining) {
        ctx.beginPath();
        ctx.arc(x, y, 52, -Math.PI / 2, d * tau - Math.PI / 2);
        stroke(8, 0.18 * fade);
        stroke(1.6, fade, '#fff8b7');
        dot(x, y, 35, light, 0.18 * fade);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (x2 - x) * d, y + (y2 - y) * d);
        stroke(7, 0.22 * fade);
        stroke(1.7, 0.94 * fade, '#ffedb8');
        dot(x + (x2 - x) * d, y + (y2 - y) * d, 4, '#ffffdd', fade * (1 - d));
      }
      for (let k = 0; k < 4; k++) {
        const front = clamp((t - (joining ? 0.11 : 0) - 0.017 * k) * 4.8);
        ctx.beginPath();
        for (let n = 0; n <= 32; n++) {
          const a = (front * n) / 32,
            bend = Math.sin(a * Math.PI) * (k - 1.5) * 0.072;
          const u = x * (1 - a) + y * bend,
            v = y * (1 - a) - x * bend;
          ctx.lineTo(u, v);
          if (n === 32 && front > 0 && front < 1) {
            stroke(1.6, fade * 0.86);
            dot(u, v, 4, light, 1);
          }
        }
        if (front === 1) stroke(1.15, fade * 0.64 * (1 - surge));
      }
    }
  }
  if (!surge) return;
  const glow = 1 - surge;
  if (!failed) {
    const r = strong ? 265 : 108;
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    gradient.addColorStop(0, '#fff8db');
    gradient.addColorStop(0.3, light);
    gradient.addColorStop(1, light + '00');
    ctx.globalAlpha = glow * 0.76;
    ctx.fillStyle = gradient;
    ctx.fillRect(-r, -r, 2 * r, 2 * r);
    for (let i = 0; i < (strong ? 3 : 1); i++) {
      const d = clamp(surge * 1.55 - i * 0.17);
      if (!d) continue;
      ctx.beginPath();
      ctx.arc(0, 0, 16 + (strong ? 254 : 106) * ease(d), 0, tau);
      stroke(8 * (1 - d) + 0.5, 0.24 * (1 - d));
      stroke(1.5, 0.96 * (1 - d), '#fff4cd');
    }
  }
  // 突破后向外喷射，末段受重力回落。失手时只留下下坠的余烬。
  for (let i = 0; i < (strong ? 154 : 32); i++) {
    const f = clamp((surge - (i % 7) * 0.016) * 1.15);
    const angle = i * 2.39996,
      speed = (0.35 + ((i * 37) % 131) / 175) * (strong ? 390 : 135);
    const x = Math.cos(angle) * speed * f,
      y = Math.sin(angle) * speed * f + f * f * (failed ? 170 : 56);
    const a = 1 - f * f;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x * (1 - 0.15 * a), y * (1 - 0.15 * a) - 5 * f);
    stroke(0.55 + (i % 3) * 0.42, a * 0.66);
    dot(x, y, 1 + (i % 5) * 0.39, i % 4 ? light : '#fffbe8', a);
  }
}

export function ResonanceEffect({ scene, finish }: { scene: Ceremony; finish: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const grand = scene.kind !== 'fail' && scene.kind !== 'success';
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const length = reduce ? (grand ? 1200 : 280) : duration[scene.kind];
    const start = performance.now();
    let id = 0;
    if (ctx) {
      ctx.setTransform(1.6, 0, 0, 1.6, 512, 512);
      const frame = (now: number) => {
        const t = clamp((now - start) / length);
        paint(ctx, scene, t);
        if (t < 1) id = requestAnimationFrame(frame);
      };
      if (reduce) paint(ctx, scene, 0.55);
      else id = requestAnimationFrame(frame);
    }
    const end = setTimeout(finish, length);
    return () => {
      clearTimeout(end);
      cancelAnimationFrame(id);
    };
  }, [scene, finish, grand]);
  return (
    <div
      className="res-effect"
      data-ceremony={scene.kind}
      style={{ '--aura': tone(scene.level) } as CSSProperties}
    >
      <canvas width="1024" height="1024" ref={ref} aria-hidden="true" />
      {grand && (
        <>
          {scene.kind === 'breakthrough' && (
            <img className="res-lotus" alt="" src="/assets/enhance/bloom.webp" />
          )}
          <div className="res-calligraphy" role="status">
            <b>{scene.headline}</b>
            <span>
              {scene.kind === 'breakthrough' ? (
                scene.subline
              ) : (
                <>
                  <em>{resonanceStage(scene.level).title}</em>
                  {scene.subline}
                </>
              )}
            </span>
          </div>
          <GameButton skin="custom" className="res-skip" onClick={finish}>
            跳过
          </GameButton>
        </>
      )}
    </div>
  );
}
