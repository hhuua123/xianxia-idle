import { GameButton } from '../game/GameButton';
import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from 'react';
import {
  dailyRealmsUnlocked,
  fishingPaidLeft,
  fishingUnlocked,
  getVisibleRealmNodes,
  getSecretRealmConfig,
  MAP_CONFIG, PROGRESSION,
  MAP_START_NODE_ID,
  type PlayerState,
} from '@xianxia/shared';
import { SealButton } from '../game';
import { syncClient } from '../../services/syncClient';
import { AtlasSeal } from './AtlasSeal';

const { scroll } = MAP_CONFIG;
export function atlasDestinations(player: PlayerState) {
  const visible = getVisibleRealmNodes(player);
  return MAP_CONFIG.nodes.filter(node => node.kind === 'sect'
    ? player.mapProgress.lessons?.includes('sect')
    : node.kind !== 'secret' || visible.some(realm => realm.id === node.id));
}

const nodeById = new Map(MAP_CONFIG.nodes.map((node) => [node.id, node]));
const dragThreshold = 7;
type Point = { x: number; y: number };
type Viewport = { width: number; height: number };
type Camera = { x: number; scale: number };

function boundX(x: number, scale: number, width: number) {
  const mapWidth = scroll.width * scale;
  return mapWidth <= width
    ? (width - mapWidth) / 2
    : Math.max(width - mapWidth, Math.min(0, x));
}

function centerOn(x: number, { width, height }: Viewport): Camera {
  const scale = height / scroll.height;
  return { x: boundX(width / 2 - x * scale, scale, width), scale };
}

export function ScrollAtlas({
  player,
  selected,
  onSelect,
  onDailyRealms,
}: {
  player: PlayerState;
  selected: string;
  onSelect: (id: string) => void;
  onDailyRealms?: () => void;
}) {
  const current = player.mapProgress.currentMapNodeId;
  const currentNode = nodeById.get(current) ?? nodeById.get(MAP_START_NODE_ID)!;
  const visible = getVisibleRealmNodes(player);
  const statuses = new Map(visible.map(({ id, status }) => [id as string, status]));
  const nodes = atlasDestinations(player);
  const route = [
    nodeById.get(MAP_START_NODE_ID)!,
    ...visible.map(({ id }) => nodeById.get(id)!),
  ];
  const fogStart =
    route.at(-1)!.x + (visible.at(-1)?.status === 'preview_locked' ? 95 : 165);
  const viewport = useRef<HTMLDivElement>(null);
  const dimensions = useRef({ width: 1, height: 1 });

  const [camera, setCamera] = useState<Camera>({ x: 0, scale: 0 });
  const parentGesture = useRef<{
    pointer: number;
    start: Point;
    lastX: number;
    moved: boolean;
  } | null>(null);
  const suppressClick = useRef(false);
  const [dragging, setDragging] = useState(false);
  // Keep the atlas mounted. A move only changes the camera, not the image or drag surface.
  useLayoutEffect(() => {
    const node = viewport.current!;
    let moved = true;
    const resize = () => {
      const old = dimensions.current;
      const size = { width: node.clientWidth, height: node.clientHeight };
      if (!size.width || !size.height) return;
      dimensions.current = size;
      if (moved) {
        moved = false;
        setCamera(centerOn(currentNode.x, size));
        return;
      }
      setCamera((previous) =>
        centerOn(
          previous.scale ? (old.width / 2 - previous.x) / previous.scale : currentNode.x,
          size,
        ),
      );
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [currentNode]);
  const pan = (dx: number) =>
    setCamera((previous) => ({
      ...previous,
      x: boundX(previous.x + dx, previous.scale, dimensions.current.width),
    }));
  const start = (e: PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    const point = { x: e.clientX, y: e.clientY };
    parentGesture.current = {
      pointer: e.pointerId,
      start: point,
      lastX: point.x,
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
    const dx = e.clientX - gesture.lastX;
    gesture.lastX = e.clientX;
    pan(dx);
  };
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (parentGesture.current?.pointer !== e.pointerId) return;
    parentGesture.current = null;
    setDragging(false);
  };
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
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          pan(e.key === 'ArrowLeft' ? 72 : -72);
        }}
      >
        <div
          className="atlas-world"
          style={
            {
              width: scroll.width,
              height: scroll.height,
              transform: `translateX(${camera.x}px) scale(${camera.scale})`,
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
          {onDailyRealms && <GameButton skin="custom" type="button" className="atlas-node atlas-daily-entrance" style={{left:3455,top:320}} onClick={onDailyRealms} aria-label="进入秘境地图"><img src="/assets/secret-realms/v2/entrance.png" alt="" className="atlas-secret-portal"/><span className="atlas-node-name">四秘境</span><span className="atlas-node-status">{dailyRealmsUnlocked(player)?'七境洞天 · 每日挑战':'筑基后期开启'}</span></GameButton>}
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
            const cleared = !!realm && player.mapProgress.realms[realm.id].bossDefeated &&
              player.mapProgress.realms[realm.id].exploration >= MAP_CONFIG.explorationMax;
            return (
              <GameButton skin="custom"
                type="button"
                key={node.id}
                data-node-id={node.id}
                data-kind={node.kind}
                data-locked={locked}
                data-hostile={hostile}
                data-cleared={cleared}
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
                  if (marker.left < box.left || marker.right > box.right) {
                    setCamera(centerOn(node.x, dimensions.current));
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
                        {player.mapProgress.realms[realm.id].bossDefeated?'历练':'开荒'} {player.mapProgress.realms[realm.id].bossDefeated?player.mapProgress.dailySweepsByRealm?.[realm.id]??0:player.mapProgress.dailyRunsByRealm[realm.id]??0}/
                        {player.mapProgress.realms[realm.id].bossDefeated?PROGRESSION.mapSweepDailyLimit:MAP_CONFIG.dailyRunLimit}
                        <span aria-hidden="true"> · </span>
                        {player.mapProgress.realms[realm.id].exploration}/
                        {MAP_CONFIG.explorationMax}
                      </>
                    ))}
                  {node.kind === 'trial' && '试炼'}
                  {node.kind === 'leisure' && (!fishingUnlocked(player) ? '练气开放'
                    : fishingPaidLeft(player, syncClient.now()) ? `垂钓 · 有奖 ${fishingPaidLeft(player, syncClient.now())} 竿` : '垂钓')}
                </span>
                {cleared && <span className="atlas-cleared">✓ 已通关</span>}
                {here && <span className="atlas-here">◆ 当前所在</span>}
              </GameButton>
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
          <SealButton
            variant="jade"
            onClick={() => setCamera(centerOn(currentNode.x, dimensions.current))}
          >
            定位当前
          </SealButton>
        </div>
      </div>
    </section>
  );
}
