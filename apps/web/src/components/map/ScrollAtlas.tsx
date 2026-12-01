import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import {
  getVisibleRealmNodes,
  getSecretRealmConfig,
  MAP_CONFIG,
  MAP_START_NODE_ID,
  type PlayerState,
} from '@xianxia/shared';
import { SealButton } from '../game';
import { AtlasSeal } from './AtlasSeal';

const { scroll } = MAP_CONFIG;
const nodeById = new Map(MAP_CONFIG.nodes.map((node) => [node.id, node]));
const dragThreshold = 7;
type Point = { x: number; y: number };
type Viewport = { width: number; height: number };
type Camera = Point & { scale: number };

function fit({ width, height }: Viewport) {
  return Math.min(width / scroll.width, height / scroll.height);
}

function bound(camera: Camera, viewport: Viewport): Camera {
  const axis = (position: number, available: number, content: number) =>
    content <= available
      ? (available - content) / 2
      : Math.max(available - content, Math.min(0, position));
  return {
    scale: camera.scale,
    x: axis(camera.x, viewport.width, scroll.width * camera.scale),
    y: axis(camera.y, viewport.height, scroll.height * camera.scale),
  };
}

function centerOn(point: Point, scale: number, viewport: Viewport) {
  return bound(
    {
      scale,
      x: viewport.width / 2 - point.x * scale,
      y: viewport.height / 2 - point.y * scale,
    },
    viewport,
  );
}

export function ScrollAtlas({
  player,
  selected,
  onSelect,
}: {
  player: PlayerState;
  selected: string;
  onSelect: (id: string) => void;
}) {
  const current = player.mapProgress.currentMapNodeId;
  const currentNode = nodeById.get(current) ?? nodeById.get(MAP_START_NODE_ID)!;
  const visible = getVisibleRealmNodes(player);
  const statuses = new Map(visible.map(({ id, status }) => [id as string, status]));
  const nodes = MAP_CONFIG.nodes.filter(
    (node) => node.kind !== 'secret' || statuses.has(node.id),
  );
  const route = [
    nodeById.get(MAP_START_NODE_ID)!,
    ...visible.map(({ id }) => nodeById.get(id)!),
  ];
  const fogStart =
    route.at(-1)!.x + (visible.at(-1)?.status === 'preview_locked' ? 95 : 165);
  const viewport = useRef<HTMLDivElement>(null);
  const dimensions = useRef({ width: 1, height: 1 });
  const initialPosition = useRef<Point>(currentNode);
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, scale: 0 });
  const parentGesture = useRef<{
    pointer: number;
    start: Point;
    last: Point;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  const focusScale = (size: Viewport) =>
    Math.max(fit(size), Math.min(0.85, size.height / scroll.height));
  useLayoutEffect(() => {
    const node = viewport.current!;
    const resize = () => {
      const old = dimensions.current;
      const size = { width: node.clientWidth, height: node.clientHeight };
      if (!size.width || !size.height) return;
      dimensions.current = size;
      setCamera((previous) => {
        if (!previous.scale)
          return centerOn(initialPosition.current, focusScale(size), size);
        if (Math.abs(previous.scale - fit(old)) < 0.00001)
          return centerOn({ x: scroll.width / 2, y: scroll.height / 2 }, fit(size), size);
        const center = {
          x: (old.width / 2 - previous.x) / previous.scale,
          y: (old.height / 2 - previous.y) / previous.scale,
        };
        return centerOn(center, Math.max(previous.scale, fit(size)), size);
      });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const zoom = (factor: number, anchor?: Point) =>
    setCamera((previous) => {
      const size = dimensions.current;
      const point = anchor ?? { x: size.width / 2, y: size.height / 2 };
      const scale = Math.max(fit(size), Math.min(1.3, previous.scale * factor));
      const ratio = scale / previous.scale;
      return bound(
        {
          scale,
          x: point.x - (point.x - previous.x) * ratio,
          y: point.y - (point.y - previous.y) * ratio,
        },
        size,
      );
    });
  useLayoutEffect(() => {
    const node = viewport.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = node.getBoundingClientRect();
      zoom(event.deltaY < 0 ? 1.13 : 1 / 1.13, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  }, []);
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    const point = { x: e.clientX, y: e.clientY };
    parentGesture.current = {
      pointer: e.pointerId,
      start: point,
      last: point,
      moved: false,
    };
    suppressClick.current = false;
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const gesture = parentGesture.current;
    if (!gesture || gesture.pointer !== e.pointerId) return;
    if (e.pointerType === 'mouse' && !(e.buttons & 1)) {
      end(e);
      return;
    }
    if (!gesture.moved) {
      if (
        Math.hypot(e.clientX - gesture.start.x, e.clientY - gesture.start.y) < dragThreshold
      )
        return;
      gesture.moved = true;
      suppressClick.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragging(true);
    }
    const dx = e.clientX - gesture.last.x;
    const dy = e.clientY - gesture.last.y;
    gesture.last = { x: e.clientX, y: e.clientY };
    setCamera((previous) =>
      bound({ ...previous, x: previous.x + dx, y: previous.y + dy }, dimensions.current),
    );
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (parentGesture.current?.pointer !== e.pointerId) return;
    parentGesture.current = null;
    setDragging(false);
  };
  const overview = camera.scale <= fit(dimensions.current) * 1.12;
  return (
    <section className="atlas-scroll" aria-label="天川山河卷">
      <div
        ref={viewport}
        className="atlas-viewport"
        data-dragging={dragging}
        role="region"
        aria-label="可拖动地图"
        tabIndex={0}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onClickCapture={(e) => {
          if (suppressClick.current && e.detail > 0) {
            e.preventDefault();
            e.stopPropagation();
            suppressClick.current = false;
          }
        }}
        onKeyDown={(e) => {
          if (e.currentTarget !== e.target) return;
          const shifts: Record<string, Point> = {
            ArrowLeft: { x: 72, y: 0 },
            ArrowRight: { x: -72, y: 0 },
            ArrowUp: { x: 0, y: 72 },
            ArrowDown: { x: 0, y: -72 },
          };
          const shift = shifts[e.key];
          if (!shift) return;
          e.preventDefault();
          setCamera((previous) =>
            bound(
              { ...previous, x: previous.x + shift.x, y: previous.y + shift.y },
              dimensions.current,
            ),
          );
        }}
      >
        <div
          className="atlas-world"
          data-overview={overview}
          style={
            {
              width: scroll.width,
              height: scroll.height,
              transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})`,
              '--atlas-marker-scale': 1 / Math.max(camera.scale, 0.01),
            } as CSSProperties
          }
        >
          {scroll.segments.map((src, index) => (
            <img
              key={src}
              alt=""
              draggable={false}
              className={`atlas-segment${index > 0 ? ' atlas-segment-blend' : ''}`}
              src={src}
              style={
                {
                  left: index * (scroll.segmentWidth - scroll.overlap),
                  width: scroll.segmentWidth,
                  '--atlas-overlap': `${scroll.overlap}px`,
                } as CSSProperties
              }
            />
          ))}
          {scroll.segments.slice(1).map((_, index) => (
            <img
              className="atlas-seam"
              alt=""
              draggable={false}
              key={index}
              src={scroll.fog}
              style={{
                left:
                  (index + 1) * (scroll.segmentWidth - scroll.overlap) + scroll.overlap / 2,
              }}
            />
          ))}
          {visible.length < MAP_CONFIG.realms.length && (
            <div
              className="atlas-fog"
              aria-hidden="true"
              style={
                { left: fogStart, '--atlas-cloud': `url("${scroll.fog}")` } as CSSProperties
              }
            >
              <div />
              <div />
              <div />
            </div>
          )}
          <div className="atlas-colophon" aria-hidden="true">
            <span>天川境 · 循山问道</span>
            <svg viewBox="0 0 80 80" fill="none" stroke="currentColor" strokeWidth="1.1">
              <circle cx="40" cy="40" r="36" />
              <circle cx="40" cy="40" r="29" />
              <path d="M40 8l7 25 25 7-25 7-7 25-7-25-25-7 25-7Z M21 21l38 38m0-38L21 59" />
              <path d="M40 16v48M16 40h48" />
              <circle cx="40" cy="40" r="5" />
            </svg>
          </div>
          <svg
            className="atlas-routes"
            width={scroll.width}
            height={scroll.height}
            aria-hidden="true"
          >
            {route.slice(1).map((to, index) => {
              const from = route[index];
              const middle = (from.x + to.x) / 2;
              return (
                <path
                  key={to.id}
                  data-status={statuses.get(to.id)}
                  d={`M${from.x} ${from.y} C${middle} ${from.y}, ${middle} ${to.y}, ${to.x} ${to.y}`}
                  vectorEffect="non-scaling-stroke"
                />
              );
            })}
          </svg>
          {nodes.map((node) => {
            const locked = statuses.get(node.id) === 'preview_locked';
            const realm = getSecretRealmConfig(node.id);
            const isHome = player.sect.currentSectId === node.id;
            const hostile =
              node.kind === 'sect' &&
              player.sect.sectRelations[
                node.id as keyof typeof player.sect.sectRelations
              ] === 'hostile';
            const here = current === node.id;
            return (
              <button
                type="button"
                key={node.id}
                data-node-id={node.id}
                data-kind={node.kind}
                data-locked={locked}
                data-hostile={hostile}
                className="atlas-node"
                title={node.name}
                aria-label={`查看${node.name}${locked ? ' · 未解锁' : ''}`}
                aria-pressed={selected === node.id}
                aria-current={current === node.id ? 'location' : undefined}
                style={{ left: node.x, top: node.y }}
                onClick={() => onSelect(node.id)}
                onFocus={(event) => {
                  if (!event.currentTarget.matches(':focus-visible')) return;
                  const box = viewport.current!.getBoundingClientRect();
                  const marker = event.currentTarget.getBoundingClientRect();
                  if (
                    marker.left < box.left ||
                    marker.right > box.right ||
                    marker.top < box.top ||
                    marker.bottom > box.bottom
                  ) {
                    setCamera((previous) =>
                      centerOn(node, previous.scale, dimensions.current),
                    );
                  }
                }}
              >
                <AtlasSeal node={node} locked={locked} />
                <span className="atlas-node-name">{node.name}</span>
                <span className="atlas-node-status">
                  {node.kind === 'city' && '起点'}
                  {node.kind === 'sect' &&
                    (isHome ? '本宗' : hostile ? '敌视' : '沿途宗门')}
                  {realm &&
                    (locked ? (
                      '尚未解锁'
                    ) : (
                      <>
                        今日 {player.mapProgress.dailyRunsByRealm[realm.id] ?? 0}/
                        {MAP_CONFIG.dailyRunLimit}
                        <span aria-hidden="true"> · </span>
                        {player.mapProgress.realms[realm.id].exploration}/
                        {MAP_CONFIG.explorationMax}
                      </>
                    ))}
                  {node.kind === 'trial' && '试炼'}
                </span>
                {here && <span className="atlas-here">此处</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="atlas-toolbar">
        <div className="atlas-legend">
          <span>已通山路</span>
          <span>待开山路</span>
        </div>
        <div className="atlas-buttons">
          <SealButton variant="ink" aria-label="缩小地图" onClick={() => zoom(1 / 1.25)}>
            −
          </SealButton>
          <SealButton variant="ink" aria-label="放大地图" onClick={() => zoom(1.25)}>
            +
          </SealButton>
          <SealButton
            variant="ink"
            onClick={() => {
              const size = dimensions.current;
              setCamera(
                centerOn({ x: scroll.width / 2, y: scroll.height / 2 }, fit(size), size),
              );
            }}
          >
            全图
          </SealButton>
          <SealButton
            variant="jade"
            onClick={() =>
              setCamera(
                centerOn(currentNode, focusScale(dimensions.current), dimensions.current),
              )
            }
          >
            定位当前
          </SealButton>
        </div>
      </div>
    </section>
  );
}
