import { RealmLabel } from './RealmGrade';
import { AttributeNumber } from './AttributeNumber';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  computeCombatStats,
  getRealmConfig,
  getCultivationTutorial,
  getRealmNodeStatus,
  getVisibleRealmNodes,
  TRIAL_CONFIG,
  CRAFTING_CONFIG,
  SECT_CONFIG,
  TRIBULATION,
} from '@xianxia/shared';
import {
  BREAKTHROUGH_EVENT,
  TRIBULATION_FAILURE_EVENT,
  TRIBULATION_PROCESS_EVENT,
  TRIBULATION_UNRESOLVED_EVENT,
  type BreakthroughPresentation,
  type TribulationFailure,
} from '../../services/breakthroughPresentation';
import { fmtPercent } from '../../lib/format';
import { SealButton } from './SealButton';
import { GameBackButton } from './GameBackButton';
import { realmDisplayName } from '../shell';
import { exactCultivationMicro, formatCultivationMicro } from '../../lib/cultivationPresentation';
import './tribulation.css';

const STORY = [
  '浓云压境，灵息归于一脉。',
  '天雷落下，护身法阵摇动。',
  '雷声渐远，静候道种回响。',
];

type Result = BreakthroughPresentation | TribulationFailure;
interface Ceremony {
  process: boolean;
  result?: Result;
  unresolved?: string;
}

function Success({ event }: { event: BreakthroughPresentation }) {
  const old = computeCombatStats(event.before);
  const next = computeCombatStats(event.after);
  const realm = event.after.realm.realmId;
  const oldLife = event.before.lifespan.base + event.before.lifespan.bonusYears;
  const newLife = event.after.lifespan.base + event.after.lifespan.bonusYears;
  const unlocks = [
    ...getVisibleRealmNodes(event.after)
      .filter(
        (r) =>
          r.status === 'unlocked' && getRealmNodeStatus(event.before, r.id) !== 'unlocked',
      )
      .map((r) => `${r.name}历练`),
    realm === SECT_CONFIG.ranks[0].realmId ? '川国六派拜师' : null,
    realm === CRAFTING_CONFIG.artifact.unlockRealm ? '本命法宝温养' : null,
    realm === TRIAL_CONFIG.forbidden.requiredRealm ? '宗门禁地' : null,
    realm === TRIAL_CONFIG.portal.requiredRealm ? '大晋古阵筹备' : null,
  ].filter(Boolean);
  const tribulation =
    event.major && !getCultivationTutorial(event.before) && !!getRealmConfig(event.before.realm.realmId).tribulation;
  const remaining = event.after.realm.cultivationMicro;
  return (
    <>
      <span className="tribulation-seal" aria-hidden="true">
        {tribulation ? '渡' : '成'}
      </span>
      <h1>{tribulation ? '渡劫成道' : event.major ? '境界晋升' : '破境成功'}</h1>
      <p className="tribulation-path">
        <RealmLabel realmId={event.before.realm.realmId}>{realmDisplayName(event.before)}</RealmLabel> <span aria-hidden>→</span>{' '}
        <strong><RealmLabel realmId={event.after.realm.realmId}>{realmDisplayName(event.after)}</RealmLabel></strong>
      </p>
      <p>
        寿元上限{' '}
        <strong>
          {oldLife} → {newLife} 岁
        </strong>
        {newLife > oldLife && <> · +{newLife - oldLife} 岁</>}
      </p>
      {event.after.numericVersion === 3 && event.spentCultivationMicro !== undefined && (
        <p>
          本关扣除{' '}
          <span title={exactCultivationMicro(event.spentCultivationMicro)}>
            {formatCultivationMicro(event.spentCultivationMicro)}
          </span>
          {' · 结余 '}
          <strong title={exactCultivationMicro(remaining)}>
            {formatCultivationMicro(remaining)}
          </strong>
        </p>
      )}
      <dl className="tribulation-stats">
        {(['health', 'attack', 'spirit', 'speed'] as const).map((id, i) => (
          <div key={id}>
            <dt>{['生命', '攻击', '神识', '速度'][i]}</dt>
            <dd>
              <AttributeNumber value={old[id]} /> →{' '}
              <strong>
                <AttributeNumber value={next[id]} />
              </strong>
            </dd>
          </div>
        ))}
      </dl>
      <p className="tribulation-note">
        {event.major && unlocks.length
          ? `新境界开启 · ${unlocks.join('、')}`
          : event.major
            ? '气机渐稳，且以此境继续锤炼道基。'
            : '气机渐稳，下一大境尚待天劫开启。'}
      </p>
    </>
  );
}

function Failure({ result }: { result: TribulationFailure }) {
  const gained = result.after.breakthroughFailCount <= TRIBULATION.maxFailBonusStacks;
  const remaining = result.after.realm.cultivationMicro;
  return (
    <>
      <span className="tribulation-seal" aria-hidden="true">
        伤
      </span>
      <h1>渡劫受挫 · 道体受损</h1>
      <p>
        修为扣除{' '}
        <strong title={exactCultivationMicro(result.lostCultivationMicro)}>
          {formatCultivationMicro(result.lostCultivationMicro)}
        </strong>
      </p>
      {result.after.numericVersion === 3 && (
        <p>
          剩余修为{' '}
          <strong title={exactCultivationMicro(remaining)}>
            {formatCultivationMicro(remaining)}
          </strong>
        </p>
      )}
      <p className="tribulation-note">已陷入重伤，静养期间修炼速度减半。</p>
      <p className="tribulation-pity">
        {gained
          ? `历劫悟道：下次渡劫基础成功率永久 +${fmtPercent(TRIBULATION.failBonusPerFail)}`
          : `历劫悟道已圆满，下次渡劫保留 +${fmtPercent(TRIBULATION.failBonusPerFail * TRIBULATION.maxFailBonusStacks)} 保底。`}
      </p>
    </>
  );
}

export function BreakthroughCelebrationOverlay() {
  const [ceremony, setCeremony] = useState<Ceremony | null>(null);
  const [beat, setBeat] = useState(0);
  const [delayed, setDelayed] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const active = ceremony !== null;
  const process = ceremony?.process === true;
  const result =
    ceremony && (!process || beat === STORY.length) ? ceremony.result : undefined;
  const failure = result && 'lostCultivationMicro' in result ? result : undefined;
  const success = result && 'major' in result ? result : undefined;
  const canReturn = process && beat === STORY.length && (!!ceremony?.unresolved || delayed);
  const close = () => setCeremony(null);

  useEffect(() => {
    const start = () => {
      setBeat(0);
      setDelayed(false);
      setCeremony({ process: true });
    };
    const receive = (e: Event) => {
      const detail = (e as CustomEvent<Result>).detail;
      setCeremony((current) => ({ process: current?.process ?? false, result: detail }));
    };
    const unresolved = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setCeremony((current) =>
        current?.process && !current.result ? { ...current, unresolved: detail } : current,
      );
    };
    window.addEventListener(TRIBULATION_PROCESS_EVENT, start);
    window.addEventListener(TRIBULATION_UNRESOLVED_EVENT, unresolved);
    window.addEventListener(BREAKTHROUGH_EVENT, receive);
    window.addEventListener(TRIBULATION_FAILURE_EVENT, receive);
    return () => {
      window.removeEventListener(TRIBULATION_PROCESS_EVENT, start);
      window.removeEventListener(TRIBULATION_UNRESOLVED_EVENT, unresolved);
      window.removeEventListener(BREAKTHROUGH_EVENT, receive);
      window.removeEventListener(TRIBULATION_FAILURE_EVENT, receive);
    };
  }, []);
  useEffect(() => {
    const node = dialog.current;
    if (active && !node?.open) node?.showModal();
    if (!active && node?.open) node.close();
  }, [active]);
  useEffect(() => {
    if (!process) return;
    const timers = [820, 1640, 2500].map((ms, i) => setTimeout(() => setBeat(i + 1), ms));
    const waiting = setTimeout(() => setDelayed(true), 12000);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(waiting);
    };
  }, [process]);

  const mode = success ? 'success' : failure ? 'fail' : 'process';
  const label = success
    ? success.major
      ? '境界晋升'
      : '破境成功'
    : failure
      ? '渡劫受挫'
      : '渡劫天雷';
  return createPortal(
    <dialog
      ref={dialog}
      className={`tribulation-overlay tribulation-${mode}`}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        if (result || canReturn) close();
      }}
    >
      {active && (
        <article className="tribulation-content">
          {success && <Success event={success} />}
          {failure && <Failure result={failure} />}
          {result ? (
            <SealButton variant="jade" autoFocus onClick={close}>
              {failure ? '静心疗伤' : '稳固道心'}
            </SealButton>
          ) : (
            <>
              <div className="tribulation-array" aria-hidden="true">
                乾<span>坤</span>
              </div>
              <h1>天雷将至</h1>
              <p className="tribulation-broadcast" role="status">
                <span key={beat}>
                  {STORY[beat] ?? (ceremony.unresolved || '静候天道回执。')}
                </span>
              </p>
              {canReturn && <GameBackButton onClick={close} />}
            </>
          )}
        </article>
      )}
    </dialog>,
    document.body,
  );
}
