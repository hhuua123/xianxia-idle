import { useState } from 'react';
import { ENCOUNTERS, cultivationPoints, resourceUnits, LONGEVITY_PILLS } from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { ActionButton, Modal } from './ui';

export function EncounterEntry() {
  const pending = useGameStore((s) => s.player.encounter.pending),
    choose = useGameStore((s) => s.chooseEncounter);
  const [open, setOpen] = useState(false),
    [result, setResult] = useState('');
  const current = pending[0],
    config = ENCOUNTERS.entries.find((e) => e.id === current?.encounterId);
  return (
    <>
      <button
        type="button"
        className="flex min-h-12 w-full items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 text-sm disabled:text-[var(--text-secondary)]"
        disabled={pending.length === 0}
        onClick={() => {
          setOpen(true);
          setResult('');
        }}
      >
        <span>
          {pending.length
            ? '闭关偶得 · 查看机缘'
            : `静候机缘 · ${ENCOUNTERS.intervalSeconds / 3600} 小时一遇`}
        </span>
        <span className="rounded-full bg-[var(--accent-jade)] px-2 py-0.5 tabular-nums text-white">
          {pending.length}
        </span>
      </button>
      <Modal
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
              <ActionButton className="w-full" onClick={() => setResult('')}>
                查看下一条机缘
              </ActionButton>
            )}
          </div>
        ) : config && current ? (
          <div className="space-y-4">
            <p className="text-sm leading-7 text-[var(--text-secondary)]">{config.text}</p>
            {config.choices.map((choice, index) => (
              <ActionButton
                key={choice.label}
                variant="ghost"
                className="w-full"
                onClick={() => setResult(choose(current.instanceId, index))}
              >
                {choice.label}
              </ActionButton>
            ))}
          </div>
        ) : (
          <p>当前没有待处理奇遇。</p>
        )}
      </Modal>
    </>
  );
}
export function OfflineReport() {
  const summary = useGameStore((s) => s.offlineSummary),
    dismiss = useGameStore((s) => s.dismissOffline);
  return (
    <Modal open={!!summary} title="出关纪要" onClose={dismiss}>
      {summary && (
        <div className="space-y-4 tabular-nums">
          <p className="text-center font-title text-xl">闭关 {summary.closedYears.toFixed(2)} 年</p>
          {summary.appliedSeconds >= 86400 && (
            <p className="text-center text-sm text-[var(--accent-gold)]">已达单次闭关上限 12 年</p>
          )}
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            {[
              ['修为增量', cultivationPoints(summary.cultivationAppliedMicro).toFixed(2)],
              ['自动突破', `${summary.layersAdvanced} 层`],
              ['灵气入账', summary.qiGained.toFixed(0)],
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
                resourceUnits(summary.resourcesGainedMicro[id]).toFixed(2),
              ]),
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
                <dd className="mt-1">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs text-[var(--text-secondary)]">
            修为、灵气均为实际入账；满层与满池溢出不计入。奇遇最多保留 {ENCOUNTERS.maxPending} 条。
          </p>
          <ActionButton className="w-full" onClick={dismiss}>
            拂衣出关
          </ActionButton>
        </div>
      )}
    </Modal>
  );
}
export function DevDebugger() {
  const store = useGameStore(),
    [open, setOpen] = useState(false),
    [notice, setNotice] = useState('');
  if (!import.meta.env.DEV) return null;
  return (
    <aside
      className="fixed bottom-20 right-3 z-40 max-w-[calc(100vw-24px)] lg:bottom-6"
      aria-label="开发期调试"
    >
      {open && (
        <div className="mb-2 w-72 max-w-full space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 shadow-lg">
          <p className="text-xs text-[var(--text-secondary)]">
            本地演示 · 时间与奖励可调，不作为线上结算依据
          </p>
          <div className="grid grid-cols-2 gap-2">
            {[2, 6, 24, 72].map((hours) => (
              <ActionButton
                key={hours}
                variant="ghost"
                onClick={() => {
                  store.simulateOffline(hours * 3600);
                  setOpen(false);
                }}
              >
                +{hours}小时
              </ActionButton>
            ))}
          </div>
          <ActionButton
            variant="ghost"
            className="w-full"
            onClick={() => {
              store.grantPills();
              setNotice('已发放各品阶测试丹药，可在修炼页服用');
            }}
          >
            发放测试破境丹 / 延寿丹
          </ActionButton>
          <ActionButton
            variant="ghost"
            className="w-full"
            onClick={() => {
              store.resetPlayer();
              setNotice('存档已重置');
            }}
          >
            一键重置存档
          </ActionButton>
          {notice && (
            <p role="status" className="text-xs">
              {notice}
            </p>
          )}
        </div>
      )}
      <div className="flex justify-end">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="min-h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 text-xs shadow-sm"
        >
          {open ? '收起调试器' : '天道调试器'}
        </button>
      </div>
    </aside>
  );
}
export function LongevityControl() {
  const store = useGameStore(),
    [message, setMessage] = useState('');
  const pill = LONGEVITY_PILLS.find((p) => p.realmId === store.player.realm.realmId)!;
  const count = store.pills[pill.id] ?? 0;
  return (
    <div className="space-y-2">
      <ActionButton
        variant="ghost"
        className="w-full"
        disabled={!count}
        onClick={() => setMessage(store.takeLongevity())}
      >
        服用{pill.name} · 持有 {count}
      </ActionButton>
      {message && (
        <p role="status" className="text-xs">
          {message}
        </p>
      )}
    </div>
  );
}
