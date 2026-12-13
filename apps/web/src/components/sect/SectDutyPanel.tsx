import { ConfirmDialog } from '../game/ConfirmButton';
import { usePresentationElapsed } from '../../hooks/usePresentationElapsed';
import { useState } from 'react';
import { getSectDuty, getCurrentSectDuties, SECT_CONFIG, type SectDutyId, type SectState } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import './sect-affairs.css';
import type { SectCommand } from '../../stores/gameStore';
import { GameNumber, ScrollModal, SealBadge, SealButton } from '../game';

type Run = (command: SectCommand) => void;
type DutyDialog = 'record' | 'manage';

function countdown(seconds: number) {
  seconds = Math.ceil(seconds);
  return [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function SectDutyStrip({
  sect,
  onDesk,
  onOpen,
  run,
}: {
  sect: SectState;
  onDesk: () => void;
  onOpen: (dialog: DutyDialog) => void;
  run: Run;
}) {
  const elapsed = usePresentationElapsed();
  const current = sect.activeDuty;
  if (!current)
    return (
      <section className="sect-duty-strip" aria-label="挂机差事">
        <span>前往大殿找内务执事领取差事</span>
        <SealButton variant="jade" onClick={onDesk}>
          领取差事
        </SealButton>
        <SealButton variant="ink" onClick={() => onOpen('record')}>
          执役记录
        </SealButton>
      </section>
    );
  const def = getSectDuty(current.dutyId)!;
  const visualElapsed = current.paused ? current.elapsedSec :
    Math.min(def.roundSeconds, current.elapsedSec + elapsed / 1000);
  return (
    <section className="sect-duty-strip" aria-label="挂机差事">
      <strong>{def.name}</strong>
      <span className="sect-duty-rate">
        {def.roundSeconds / 60} 分钟/轮 · +<GameNumber value={def.contribution} /> 贡献
      </span>
      <div className="sect-duty-timer">
        <progress
          max={def.roundSeconds}
          value={visualElapsed}
          aria-label="本轮差事进度"
        />
        <span>
          {current.paused ? '已暂停' : countdown(def.roundSeconds - visualElapsed)}
        </span>
      </div>
      {current.pendingAction && <SealBadge variant="ink">已排队</SealBadge>}
      <SealButton variant="ink" onClick={() => onOpen('record')}>
        执役记录
      </SealButton>
      <SealButton variant="ink" onClick={() => onOpen('manage')}>
        管理差事
      </SealButton>
      <SealButton
        variant="ink"
        disabled={!!current.paused || current.pendingAction?.type === 'stop'}
        onClick={() =>
          run({ type: 'dutyChange', change: { type: 'stop' }, when: 'roundEnd' })
        }
      >
        本轮后停下
      </SealButton>
    </section>
  );
}

export function SectDutyOptions({ sect, run }: { sect: SectState; run: Run }) {
  const player = useGameStore((s) => s.player);
  const entries = getCurrentSectDuties(player);
  const duty = sect.activeDuty;
  const [review, setReview] = useState<{ from: SectDutyId; to?: SectDutyId } | null>(null);
  const [selected, setSelected] = useState<SectDutyId>(
    entries.find((d) => d.id === duty?.dutyId)?.id ?? entries[0]?.id ?? 'qi_basic',
  );
  const activeSelected = entries.find((d) => d.id === selected) ?? entries[0];
  const selectedId = activeSelected?.id ?? 'qi_basic';
  const switching = !!duty && selectedId !== duty.dutyId;
  const def = getSectDuty(selectedId)!;
  const pending = duty?.pendingAction;
  return (
    <div className="sect-duty-options">
      <p className="sect-intro">本境界差事分基础与五行进阶两类。到达境界即可领基础差事，单系灵根达标可转任进阶差事。</p>
      <div className="sect-duty-choices sect-duty-grid" role="group" aria-label="选择宗门差事">
        {entries.map((entry) => (
          <SealButton
            key={entry.id}
            variant={selectedId === entry.id ? 'jade' : 'ink'}
            aria-pressed={selectedId === entry.id}
            data-locked={!entry.eligible}
            onClick={() => setSelected(entry.id)}
          >
            <strong>{entry.name}</strong>
            <small>{entry.element ? `${({metal:'金',wood:'木',water:'水',fire:'火',earth:'土'})[entry.element]}灵根 ${entry.rootStage} 阶 · 进阶` : '达到境界即可上任 · 基础'}</small>
            <small>每 {entry.roundSeconds/60} 分钟 +{entry.contribution} 贡献{!entry.eligible?' · 未达条件':''}</small>
          </SealButton>
        ))}
      </div>
      <p>{def.description}</p>
      <p className="sect-meta">
        {def.roundSeconds / 60} 分钟/轮 · 每轮贡献 +<GameNumber value={def.contribution} />
      </p>
      {duty?.paused && (
        <p className="sect-notice" role="status">
          {duty.paused === 'offline_cap'
            ? '差事将在下次结算时恢复持续执役。'
            : '贡献已达记账上限，差事已暂停。'}
        </p>
      )}
      {pending && (
        <p>
          排队指令 ·{' '}
          {pending.type === 'stop'
            ? '本轮后停止'
            : `本轮后改做${getSectDuty(pending.nextDutyId)?.name}`}
        </p>
      )}
      <div className="sect-actions">
        {!duty && (
          <SealButton disabled={!activeSelected?.eligible} onClick={() => run({ type: 'dutyStart', dutyId: selectedId })}>
            开始差事
          </SealButton>
        )}
        {duty?.paused && (
          <SealButton disabled={!entries.some((e) => e.id === duty.dutyId && e.eligible)} onClick={() => run({ type: 'dutyStart', dutyId: duty.dutyId })}>
            继续{getSectDuty(duty.dutyId)?.name}
          </SealButton>
        )}
        {switching && (
          <>
            <SealButton
              disabled={!!duty.paused || !activeSelected?.eligible}
              onClick={() =>
                run({
                  type: 'dutyChange',
                  change: { type: 'switch', nextDutyId: selectedId },
                  when: 'roundEnd',
                })
              }
            >
              本轮后更换
            </SealButton>
            <SealButton
              variant="ink"
              disabled={!activeSelected?.eligible}
              onClick={() => setReview({ from: duty.dutyId, to: selectedId })}
            >
              立即调换
            </SealButton>
          </>
        )}
        {duty && !switching && (
          <SealButton
            variant="ink"
            disabled={!!duty.paused || pending?.type === 'stop'}
            onClick={() =>
              run({ type: 'dutyChange', change: { type: 'stop' }, when: 'roundEnd' })
            }
          >
            本轮后停止
          </SealButton>
        )}
        {duty && (
          <SealButton
            variant="ink"
            onClick={() => setReview({ from: duty.dutyId })}
          >
            立即停止
          </SealButton>
        )}
        {pending && (
          <SealButton variant="ink" onClick={() => run({ type: 'dutyCancel' })}>
            取消排队指令
          </SealButton>
        )}
      </div>
      {review && <ConfirmDialog title={review.to ? '立即调换差事' : '立即停止差事'}
        label={review.to ? '确认调换' : '确认停止'} risk="change" resetKey={JSON.stringify(review)}
        disabled={review.from !== duty?.dutyId || (!!review.to && !entries.some(e => e.id === review.to && e.eligible))}
        onCancel={() => setReview(null)} onConfirm={() => {
          setReview(null);
          run({ type: 'dutyChange', when: 'now', change: review.to
            ? { type: 'switch', nextDutyId: review.to } : { type: 'stop' } });
        }}>
        <p>立即停止「{getSectDuty(review.from)?.name}」{review.to && <>，改任「{getSectDuty(review.to)?.name}」</>}。</p>
        <p><strong>当前轮进度将清零，本轮贡献不结算。</strong>已到账贡献保留，原排队指令一并取消。</p>
        {review.from !== duty?.dutyId && <p role="alert">差事已变化，请取消后重新选择。</p>}
      </ConfirmDialog>}
      <p className="sect-meta">
        立即更换或停止只舍弃未结算的本轮进度。差事持续执役，离线时间与修为一同结算。
      </p>
    </div>
  );
}

export function SectDutyDialogs({
  dialog,
  sect,
  onClose,
  run,
  notice,
}: {
  dialog: DutyDialog | null;
  sect: SectState;
  onClose: () => void;
  run: Run;
  notice: string;
}) {
  const logs = sect.activeDuty?.logs ?? sect.dutyHistory;
  return (
    <ScrollModal
      open={!!dialog}
      title={dialog === 'record' ? '执役记录' : '管理差事'}
      onClose={onClose}
      focusTitle
    >
      {dialog === 'record' ? (
        logs.length ? (
          <ul className="sect-duty-log">
            {[...logs].reverse().map((log, index) => (
              <li key={index}>
                <strong>{getSectDuty(log.dutyId)?.name}</strong>
                <span>
                  <GameNumber value={log.rounds} suffix=" 轮" /> · 贡献 +
                  <GameNumber value={log.contribution} />
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p>暂无已结算轮次。</p>
        )
      ) : dialog === 'manage' ? (
        <SectDutyOptions sect={sect} run={run} />
      ) : null}

    </ScrollModal>
  );
}
