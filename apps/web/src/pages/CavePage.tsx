import { useState } from 'react';
import {
  CAVE_FACILITIES,
  CAVE_PRESETS,
  CAVE_SERVANTS_TOTAL_MAX,
  getFoodNetMicroPerSecond,
  getFacilityUpgradePlan,
  facilityFoodMicroPerSecond,
  resourceUnits,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { ActionButton, Card, Icon, Modal } from '../components/ui';

const names: Record<string, string> = {
  food: '灵粮',
  wood: '灵木',
  iron: '玄铁',
  herb: '灵草',
  rawOre: '原石',
  spiritStone: '灵石',
};
export function CavePage() {
  const store = useGameStore(),
    player = store.player;
  const [message, setMessage] = useState('');
  const [refinement, setRefinement] = useState('');
  const used = Object.values(player.caveServants).reduce((a, b) => a + b, 0);
  const idle = CAVE_SERVANTS_TOTAL_MAX - used,
    net = getFoodNetMicroPerSecond(player);
  return (
    <div className="space-y-5 tabular-nums">
      <div className="flex items-baseline justify-between">
        <h1 className="font-title text-xl font-semibold">洞府经营</h1>
        <span className="text-sm text-[var(--text-secondary)]">
          闲置灵仆 {idle} / {CAVE_SERVANTS_TOTAL_MAX}
        </span>
      </div>
      <Card>
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <span>灵粮 {resourceUnits(player.resources.food).toFixed(1)}</span>
          <span className={net < 0 ? 'text-[#B83B32]' : 'text-[var(--accent-jade)]'}>
            净产速 {resourceUnits(net * 3600).toFixed(1)} / 小时
          </span>
        </div>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {(['wood', 'iron', 'herb', 'rawOre', 'spiritStone'] as const).map((id) => (
            <div key={id} className="flex items-center gap-2">
              {['herb', 'rawOre', 'spiritStone'].includes(id) && (
                <Icon
                  src={`/assets/icons/${{ herb: 'item_herb', rawOre: 'item_raw_ore', spiritStone: 'item_spirit_stone' }[id as 'herb' | 'rawOre' | 'spiritStone']}.png`}
                  alt=""
                  className="h-7 w-7 shrink-0"
                />
              )}
              <div>
                <dt className="text-xs text-[var(--text-secondary)]">{names[id]}</dt>
                <dd className="text-sm">{resourceUnits(player.resources[id]).toFixed(1)}</dd>
              </div>
            </div>
          ))}
        </dl>
      </Card>
      <section className="space-y-3" aria-label="快捷经营">
        <ActionButton
          variant="secondary"
          className="w-full"
          onClick={() => setMessage(store.balance())}
        >
          一键配平灵粮
        </ActionButton>
        <div className="grid grid-cols-3 gap-2">
          {CAVE_PRESETS.map((p) => (
            <ActionButton
              key={p.id}
              variant="ghost"
              className="px-1 text-xs"
              onClick={() => setMessage(store.preset(p.id))}
            >
              {p.name}
            </ActionButton>
          ))}
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          缺粮后非灵田设施持续停产；调整人力使净产速非负即可复产。
        </p>
        {player.caveHalted && (
          <p role="status" className="text-sm text-[var(--accent-cinnabar)]">
            缺粮停产中 · 请配平灵粮恢复经营
          </p>
        )}
        {message && (
          <p role="status" className="text-sm text-[var(--accent-jade)]">
            {message}
          </p>
        )}
      </section>
      <div className="space-y-3">
        {CAVE_FACILITIES.map((f) => {
          const count = player.caveServants[f.id],
            plan = getFacilityUpgradePlan(player, f.id);
          const paused = player.caveHalted && f.id !== 'farm';
          return (
            <Card key={f.id}>
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-title text-base font-semibold">{f.name}</h2>
                <span className="text-xs text-[var(--text-secondary)]">
                  {plan.level} 级 · 灵仆 {count} / {f.maxServants}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                产{names[f.output]}{' '}
                {resourceUnits((paused ? 0 : plan.outputMicroPerSecond) * 3600).toFixed(1)} / 小时 ·
                耗粮{' '}
                {resourceUnits((paused ? 0 : facilityFoodMicroPerSecond(f) * count) * 3600).toFixed(
                  1,
                )}{' '}
                / 小时{paused ? ' · 已停产' : ''}
              </p>
              <div className="my-3 grid grid-cols-4 gap-2">
                {[-10, -1, 1, 10].map((delta) => {
                  const target = Math.max(0, Math.min(count + delta, f.maxServants, count + idle));
                  return (
                    <button
                      key={delta}
                      type="button"
                      aria-label={`${f.name}灵仆${delta > 0 ? '+' : ''}${delta}`}
                      disabled={target === count}
                      className="min-h-10 rounded-lg border border-[var(--border-subtle)] text-sm hover:bg-[var(--bg-canvas)] disabled:opacity-40"
                      onClick={() => setMessage(store.assign(f.id, target - count))}
                    >
                      {delta > 0 ? '+' : ''}
                      {delta}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
                <p className="text-xs text-[var(--text-secondary)]">
                  {plan.upgrade
                    ? `升至 ${plan.upgrade.level} 级：${Object.entries(plan.upgrade.cost)
                        .map(([id, n]) => `${names[id]} ${n}`)
                        .join(' · ')}`
                    : '本期设施已满级'}
                </p>
                <ActionButton
                  variant="ghost"
                  disabled={!plan.affordable}
                  onClick={() => setMessage(store.upgradeFacility(f.id))}
                >
                  升级{plan.upgrade && !plan.affordable ? ' · 材料不足' : ''}
                </ActionButton>
              </div>
            </Card>
          );
        })}
      </div>
      <Card>
        <h2 className="font-title mb-2 text-base font-semibold">原石精炼</h2>
        <p className="mb-4 text-sm text-[var(--text-secondary)]">
          整颗原石 {Math.floor(resourceUnits(player.resources.rawOre))} ·
          不足一颗的余量保留。切出灵髓后自动折算灵石。
        </p>
        <ActionButton
          className="w-full"
          disabled={resourceUnits(player.resources.rawOre) < 1}
          onClick={() => setRefinement(store.refineAll())}
        >
          一键全部精炼
        </ActionButton>
      </Card>
      <Modal
        open={!!refinement}
        title={refinement.includes('极品灵髓') ? '石中藏玉 · 极品灵髓' : '精炼收获'}
        onClose={() => setRefinement('')}
      >
        <p className="text-center text-sm leading-7 text-[var(--accent-gold)]" role="status">
          {refinement}
        </p>
      </Modal>
    </div>
  );
}
