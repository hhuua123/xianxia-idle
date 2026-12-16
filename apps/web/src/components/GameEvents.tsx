import { GameButton } from './game/GameButton';
import { useActionNotice } from './game/ActionNotice';
import { useEffect, useRef, useState } from 'react';
import { formatEncounterReceipt, isEncounterReceipt } from '../lib/encounterPresentation';
import {
  type SyncResponse,
  ENCOUNTERS,
  isEncounterChoiceAvailable,
  canDismissEncounter,
  resourceUnits,
  LONGEVITY_PILLS,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import {
  SealButton,
  ScrollModal,
  SealBadge,
  GameNumber,
  ItemName,
  ItemGrade,
  floatText,
} from './game';
import { exactCultivationMicro, formatCultivationMicro } from '../lib/cultivationPresentation';

export function EncounterEntry() {
  const pending = useGameStore((s) => s.player.encounter.pending),
    numericVersion = useGameStore((s) => s.player.numericVersion),
    choose = useGameStore((s) => s.chooseEncounter);
  const [open, setOpen] = useState(false),
    [result, setResult] = useState(''),
    [notice, setNotice] = useActionNotice(''),
    submittedId = useRef<number | null>(null);
  useEffect(() => {
    const receipt = (event: Event) => {
      const id = submittedId.current;
      if (id === null) return;
      const response = (event as CustomEvent<SyncResponse>).detail;
      const detail = response.actionResults.find((value) => isEncounterReceipt(value, id));
      if (isEncounterReceipt(detail, id)) {
        submittedId.current = null;
        setNotice('');
        setResult(formatEncounterReceipt(detail));
      } else {
        submittedId.current = null;
        setNotice(response.message ?? '本次机缘未确认，请核对当前进度。');
      }
    };
    window.addEventListener('xianxia-sync-results', receipt);
    return () => window.removeEventListener('xianxia-sync-results', receipt);
  }, []);
  const current = pending[0],
    config = ENCOUNTERS.entries.find((e) => e.id === current?.encounterId);
  const submit = async (instanceId: number, choice: number | null) => {
    if (submittedId.current !== null) return;
    const feedback = await settledLocalAction(choose(instanceId, choice));
    if (feedback.pending) {
      submittedId.current = instanceId;
      setNotice(feedback.message);
    } else if (feedback.ok) {
      setNotice('');
      setResult(feedback.message);
      if (choice !== null) floatText('机缘入怀', 'gold');
    } else setNotice(feedback.message);
  };
  return (
    <>
      <GameButton skin="custom"
        type="button"
        className="encounter-beacon"
        aria-label={
          pending.length
            ? `闭关偶得 · 查看机缘（${pending.length}）`
            : `静候机缘 · ${ENCOUNTERS.intervalSeconds / 3600} 小时一遇`
        }
        disabled={pending.length === 0}
        onClick={() => {
          setOpen(true);
          setResult('');
          if (submittedId.current === null) setNotice('');
        }}
      >
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        >
          <path d="M5 4h14v16H5zM3 3v18m18-18v18M9 8h6m-6 4h6m-6 4h3" />
        </svg>
        <span>{pending.length ? '机缘玉简' : '静候机缘'}</span>
        {pending.length > 0 && <SealBadge>{pending.length}</SealBadge>}
      </GameButton>
      <ScrollModal
        open={open}
        title={result ? '机缘已了' : (config?.title ?? '机缘已了')}
        onClose={() => setOpen(false)}
      >
        {result ? (
          <div className="space-y-4">
            <p role="status" className="text-sm leading-7">
              {result}
            </p>
            {pending.length > 0 && (
              <SealButton className="w-full" onClick={() => setResult('')}>
                查看下一条机缘
              </SealButton>
            )}
          </div>
        ) : config && current ? (
          <div className="space-y-4">
            <p className="text-sm leading-7 text-[var(--text-secondary)]">{config.text}</p>
            {canDismissEncounter({ numericVersion }, config) ? (
              <>
                <p className="text-sm">旧修为奖励已停用，可以无奖励了结这段见闻。</p>
                <SealButton
                  variant="ink"
                  className="w-full"
                  disabled={submittedId.current !== null}
                  onClick={() => submit(current.instanceId, null)}
                >
                  无奖励关闭
                </SealButton>
              </>
            ) : config.choices.map((choice, index) => {
              const available = isEncounterChoiceAvailable({ numericVersion }, choice);
              return (
                <SealButton
                  key={choice.label}
                  variant="ink"
                  className="w-full"
                  disabled={!available || submittedId.current !== null}
                  onClick={() => submit(current.instanceId, index)}
                >
                  {choice.label}
                </SealButton>
              );
            })}

          </div>
        ) : (
          <p>当前没有待处理奇遇。</p>
        )}
      </ScrollModal>
    </>
  );
}
export function OfflineReport() {
  const summary = useGameStore((s) => s.offlineSummary),
    dismiss = useGameStore((s) => s.dismissOffline);
  const elapsed = summary?.cultivationElapsedMs;
  const modern = elapsed !== undefined;
  const legacyPrefix = summary?.legacyCultivationElapsedMs;
  const duration = (milliseconds: number | undefined) => {
    if (milliseconds === undefined) return '—';
    const seconds = Math.floor(milliseconds / 1000);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const remainder = seconds % 60;
    const tail = milliseconds % 1000;
    const fraction = tail ? `.${String(tail).padStart(3, '0')}` : '';
    return `${hours ? `${hours.toLocaleString('zh-CN')} 小时 ` : ''}${minutes} 分 ${remainder}${fraction} 秒`;
  };
  const cultivation = (value: number | string | undefined) => value === undefined ? '—' : (
    <span title={exactCultivationMicro(value)}>{formatCultivationMicro(value)}</span>
  );
  return (
    <ScrollModal open={!!summary} title="出关纪要" onClose={dismiss}>
      {summary && (
        <div className="space-y-4 tabular-nums">
          <p className="text-center font-title text-xl">
            闭关 {summary.closedYears.toFixed(2)} 年
          </p>
          {!modern && summary.appliedSeconds >= 86400 && (
            <p className="text-center text-sm text-[var(--accent-gold)]">
              已达单次闭关上限 12 年
            </p>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[
              [
                legacyPrefix ? '新版自然修为入账' : modern ? '自然修为入账' : '修为增量',
                cultivation(summary.cultivationAppliedMicro),
              ],
              ...(modern ? [
                ['晋升消耗', cultivation(summary.cultivationSpentMicro)],
                ['当前修为余额', cultivation(summary.cultivationBalanceMicro)],
                [legacyPrefix ? '新版修为结算时间' : '修为结算时间', duration(elapsed)],
                ...(summary.qiV1ElapsedMs !== undefined ? [
                  [summary.qiCutover ? '切版后灵气结算时间' : '灵气结算时间', duration(summary.qiV1ElapsedMs)],
                  ...(summary.qiCutover ? [['切版前灵气计收益时间', duration(summary.legacyQiElapsedMs)]] : []),
                  ['洞府、奇遇及差事计收益时间', duration(summary.nonCultivationElapsedMs)],
                ] : [['其他资源计收益时间', duration(summary.nonCultivationElapsedMs)]]),
              ] : []),
              ...(legacyPrefix ? [['切换前计收益时间', duration(legacyPrefix)]] : []),
              ['自动突破', `${summary.layersAdvanced} 层`],
              ...((summary.qiRoundWork !== undefined || summary.caveRounds !== undefined) && summary.qiIncome ? [
                [summary.caveRounds !== undefined ? '主阵灵气入账' : '基础灵气入账', <GameNumber value={summary.qiIncome.base} />],
                [summary.caveRounds !== undefined ? '灵池入账' : '灵池储备入账', <GameNumber value={summary.qiIncome.reserve} />],
                ['灵气溢出损失', <GameNumber value={summary.qiIncome.lost} />],
              ] : [['灵气入账', <GameNumber value={summary.qiGained} />]]),
              ...(summary.caveRounds ? [['洞府付薪', `${summary.cavePaidRounds} / ${summary.caveRounds} 轮`]] : []),
              ...(summary.puppetGains??[]).map(({name,gain})=>['傀儡 · '+name,<GameNumber value={gain} prefix="+"/>]),
              ['消耗寿元', `${summary.lifespanConsumedYears.toFixed(2)} 年`],
              ['剩余寿元', `${summary.lifespanRemainingYears.toFixed(2)} 年`],
              ['新触发奇遇', `${summary.newEncounterCount} 条`],
              ...(['food', 'wood', 'iron', 'herb', 'rawOre'] as const).map((id) => [
                {
                  food: '灵粮净变动',
                  wood: '灵木',
                  iron: '玄铁',
                  herb: '灵草',
                  rawOre: '原石',
                }[id],
                <>
                  <GameNumber value={resourceUnits(summary.resourcesGainedMicro[id])} />
                  {!!summary.materialsLostMicro?.[id] && <small> 溢出 {resourceUnits(summary.materialsLostMicro[id]!)}</small>}
                </>,
              ]),
            ].map(([label, value]) => (
              <div key={String(label)}>
                <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
                <dd className="mt-1">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-[var(--text-secondary)]">
            {summary.qiV1ElapsedMs !== undefined
              ? (summary.qiCutover
                ? '切版前的灵气与修为按当时规则结清。新版灵气、修为与差事按完整适用时段结算。洞府与奇遇最多计前 24 小时。'
                : '灵气、修为与差事按完整闭关时间结算。洞府与奇遇最多计前 24 小时。')
              : modern
              ? legacyPrefix
                ? '切换前修为按当时规则结清，计入迁移后的余额。切换后修为与差事按完整时间结算。洞府与奇遇最多计前 24 小时。'
                : '修为与差事按完整闭关时间结算。洞府与奇遇最多计前 24 小时。'
              : '修为、灵气均为实际入账；满层与满池溢出不计入。'}
            {' '}奇遇最多保留{' '}
            {ENCOUNTERS.maxPending} 条。
          </p>
          <SealButton className="w-full" onClick={dismiss}>
            拂衣出关
          </SealButton>
        </div>
      )}
    </ScrollModal>
  );
}
export function LongevityControl() {
  const store = useGameStore(),
    [message, setMessage] = useActionNotice('');
  const pill = LONGEVITY_PILLS.find((p) => p.realmId === store.player.realm.realmId)!;
  const count = store.pills[pill.id] ?? 0;
  return (
    <div className="space-y-2">
      <SealButton
        variant="ink"
        className="w-full"
        disabled={!count}
        onClick={async () => setMessage(await store.takeLongevity())}
      >
        服用<ItemName itemId={pill.id} /> <ItemGrade itemId={pill.id} /> · 持有 {count}
      </SealButton>

    </div>
  );
}
