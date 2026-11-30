import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  computeCombatStats,
  getRealmConfig,
  SECRET_REALMS,
  TRIAL_CONFIG,
  CRAFTING_CONFIG,
  SECT_CONFIG,
} from '@xianxia/shared';
import {
  BREAKTHROUGH_EVENT,
  type BreakthroughPresentation,
} from '../../services/breakthroughPresentation';
import { SealButton } from './SealButton';
import { realmDisplayName } from '../shell';
const HOLD_MS = 2500,
  EXIT_MS = 300;
export function BreakthroughCelebrationOverlay() {
  const [event, setEvent] = useState<BreakthroughPresentation | null>(null),
    [leaving, setLeaving] = useState(false),
    [ready, setReady] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const receive = (e: Event) => {
      setEvent((e as CustomEvent<BreakthroughPresentation>).detail);
      setLeaving(false);
      setReady(false);
    };
    window.addEventListener(BREAKTHROUGH_EVENT, receive);
    return () => window.removeEventListener(BREAKTHROUGH_EVENT, receive);
  }, []);
  useEffect(() => {
    if (!event) {
      dialog.current?.close();
      return;
    }
    if (!dialog.current?.open) dialog.current?.showModal();
    if (event.major) {
      setReady(true);
      return;
    }
    let fade: ReturnType<typeof setTimeout> | undefined;
    const hold = setTimeout(() => {
      setReady(true);
      setLeaving(true);
      fade = setTimeout(() => setEvent(null), EXIT_MS);
    }, HOLD_MS);
    return () => {
      clearTimeout(hold);
      if (fade) clearTimeout(fade);
    };
  }, [event]);
  const old = event && computeCombatStats(event.before),
    next = event && computeCombatStats(event.after);
  const unlocks = event
    ? [
        ...SECRET_REALMS.filter((r) => r.requiredRealm === event.after.realm.realmId).map(
          (r) => `${r.name}历练`,
        ),
        event.after.realm.realmId === SECT_CONFIG.ranks[0].realmId
          ? '川国六派拜师'
          : null,
        event.after.realm.realmId === CRAFTING_CONFIG.artifact.unlockRealm
          ? '本命法宝温养'
          : null,
        event.after.realm.realmId === TRIAL_CONFIG.forbidden.requiredRealm
          ? '宗门禁地'
          : null,
        event.after.realm.realmId === TRIAL_CONFIG.portal.requiredRealm
          ? '大晋古阵筹备'
          : null,
      ].filter(Boolean)
    : [];
  return createPortal(
    <dialog
      ref={dialog}
      className={`breakthrough-celebration ${event?.major ? 'is-major' : 'is-mid'} ${leaving ? 'is-leaving' : ''}`}
      aria-label={event?.major ? '境界晋升' : '破境成功'}
      onCancel={(e) => {
        e.preventDefault();
        if (ready) setEvent(null);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !event?.major && ready) setEvent(null);
      }}
    >
      {event && old && next && (
        <article className="celebration-content">
          <div className="celebration-aura" aria-hidden="true" />
          <div className="celebration-seal" aria-hidden="true">
            {event.major ? '晋' : '成'}
          </div>
          <h1>
            {event.major ? (
              <>
                <span>
                  {getRealmConfig(event.before.realm.realmId).tribulation
                    ? '天雷散尽'
                    : '引气入体'}
                </span>
                <span>境界晋升</span>
              </>
            ) : (
              '破境成功'
            )}
          </h1>
          <p className="celebration-path">
            <span>{realmDisplayName(event.before)}</span>
            <span aria-hidden="true">→</span>
            <strong>{realmDisplayName(event.after)}</strong>
          </p>
          <dl className="celebration-stats">
            {(['health', 'attack', 'spirit', 'speed'] as const).map((id, i) => (
              <div key={id}>
                <dt>{['生命', '攻击', '神识', '速度'][i]}</dt>
                <dd>
                  {Math.floor(old[id]).toLocaleString('zh-CN')} →{' '}
                  <strong className={next[id] < old[id] ? 'stat-neutral' : undefined}>
                    {Math.floor(next[id]).toLocaleString('zh-CN')}
                  </strong>
                </dd>
              </div>
            ))}
          </dl>
          {event.major && (
            <>
              <p className="celebration-lifespan">
                寿元上限{' '}
                <span>
                  {event.before.lifespan.base + event.before.lifespan.bonusYears} →{' '}
                  <strong>
                    {event.after.lifespan.base + event.after.lifespan.bonusYears} 岁
                  </strong>
                </span>
              </p>
              <p className="celebration-unlocks">
                {unlocks.length
                  ? `新境界开启：${unlocks.join('、')}`
                  : `${getRealmConfig(event.after.realm.realmId).name}已至，继续锤炼道基。`}
              </p>
              <SealButton variant="jade" autoFocus onClick={() => setEvent(null)}>
                稳固道心
              </SealButton>
            </>
          )}
          {!event.major && <p className="celebration-hint">气机渐稳，仙途再进一程</p>}
        </article>
      )}
    </dialog>,
    document.body,
  );
}
