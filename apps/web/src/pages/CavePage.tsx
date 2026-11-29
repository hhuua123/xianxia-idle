import { MaterialPanel } from '../components/growth/PreservationPanels';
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
import {
  SealButton,
  ScrollCard,
  ScrollModal,
  SealBadge,
  JadeProgressBar,
  floatText,
} from '../components/game';
import { Icon } from '../components/ui';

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
  const [refineView, setRefineView] = useState<'ore' | 'materials'>('ore');
  const used = Object.values(player.caveServants).reduce((a, b) => a + b, 0);
  const idle = CAVE_SERVANTS_TOTAL_MAX - used,
    net = getFoodNetMicroPerSecond(player);
  return (
    <div className="space-y-5 tabular-nums">
      <div className="game-page-title">
        <h1 className="font-title text-xl font-semibold">洞府经营</h1>
        <span className="text-sm text-[var(--text-secondary)]">
          闲置灵仆 {idle} / {CAVE_SERVANTS_TOTAL_MAX}
        </span>
      </div>
      <ScrollCard variant="jade">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
          <span>灵粮 {resourceUnits(player.resources.food).toFixed(1)}</span>
          <span
            className={net < 0 ? 'text-[var(--accent-cinnabar)]' : 'text-[var(--accent-jade)]'}
          >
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
      </ScrollCard>
      <section className="space-y-3" aria-label="快捷经营">
        <SealButton
          variant="jade"
          className="w-full"
          onClick={() => {
            setMessage(store.balance());
            floatText('灵粮已配平', 'jade');
          }}
        >
          一键配平灵粮
        </SealButton>
        <div className="grid grid-cols-3 gap-2">
          {CAVE_PRESETS.map((p) => (
            <SealButton
              key={p.id}
              variant="ink"
              className="px-1 text-xs"
              onClick={() => setMessage(store.preset(p.id))}
            >
              {p.name}
            </SealButton>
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
            <ScrollCard key={f.id} variant={paused ? 'cinnabar' : 'default'}>
              <div className="mb-2 flex items-baseline justify-between">
                <h2 className="font-title text-base font-semibold">{f.name}</h2>
                <SealBadge variant={paused ? 'cinnabar' : 'jade'}>
                  {plan.level} 级{paused ? ' · 停产' : ''}
                </SealBadge>
              </div>
              <JadeProgressBar
                className="mb-3"
                variant={paused ? 'cinnabar' : 'jade'}
                label={`${f.name}灵仆`}
                valueText={`${count} / ${f.maxServants}`}
                ratio={count / f.maxServants}
              />
              <p className="text-xs text-[var(--text-secondary)]">
                产{names[f.output]}{' '}
                {resourceUnits((paused ? 0 : plan.outputMicroPerSecond) * 3600).toFixed(1)} /
                小时 · 耗粮{' '}
                {resourceUnits(
                  (paused ? 0 : facilityFoodMicroPerSecond(f) * count) * 3600,
                ).toFixed(1)}{' '}
                / 小时{paused ? ' · 已停产' : ''}
              </p>
              <div className="my-3 grid grid-cols-4 gap-2">
                {[-10, -1, 1, 10].map((delta) => {
                  const target = Math.max(
                    0,
                    Math.min(count + delta, f.maxServants, count + idle),
                  );
                  return (
                    <SealButton
                      variant="ink"
                      key={delta}
                      type="button"
                      aria-label={`${f.name}灵仆${delta > 0 ? '+' : ''}${delta}`}
                      disabled={target === count}
                      className="px-1 text-sm"
                      onClick={() => setMessage(store.assign(f.id, target - count))}
                    >
                      {delta > 0 ? '+' : ''}
                      {delta}
                    </SealButton>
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
                <SealButton
                  variant="ink"
                  disabled={!plan.affordable}
                  onClick={() => {
                    const before = store.player.caveFacilityLevels[f.id];
                    setMessage(store.upgradeFacility(f.id));
                    if (useGameStore.getState().player.caveFacilityLevels[f.id] > before)
                      floatText(`${f.name}升级`, 'gold');
                  }}
                >
                  升级{plan.upgrade && !plan.affordable ? ' · 材料不足' : ''}
                </SealButton>
              </div>
            </ScrollCard>
          );
        })}
      </div>
      <nav className="neishi-tabs" aria-label="洞府精炼方式">
        <SealButton
          variant={refineView === 'ore' ? 'jade' : 'ink'}
          onClick={() => setRefineView('ore')}
        >
          原石精炼
        </SealButton>
        <SealButton
          variant={refineView === 'materials' ? 'jade' : 'ink'}
          onClick={() => setRefineView('materials')}
        >
          灵材提纯（十合一）
        </SealButton>
      </nav>
      {refineView === 'materials' ? (
        <MaterialPanel mode="refine" />
      ) : (
        <ScrollCard variant="gold">
          <h2 className="font-title mb-2 text-base font-semibold">原石精炼</h2>
          <p className="mb-4 text-sm text-[var(--text-secondary)]">
            整颗原石 {Math.floor(resourceUnits(player.resources.rawOre))} ·
            不足一颗的余量保留。切出灵髓后自动折算灵石。
          </p>
          <SealButton
            className="w-full"
            disabled={resourceUnits(player.resources.rawOre) < 1}
            onClick={() => {
              const before = store.player.resources.rawOre;
              const text = store.refineAll();
              setRefinement(text);
              if (useGameStore.getState().player.resources.rawOre < before)
                floatText(
                  text.includes('极品灵髓') ? '切出极品灵髓！' : '原石炼成灵石',
                  'gold',
                );
            }}
          >
            一键全部精炼
          </SealButton>
        </ScrollCard>
      )}
      <ScrollModal
        open={!!refinement}
        title={refinement.includes('极品灵髓') ? '石中藏玉 · 极品灵髓' : '精炼收获'}
        onClose={() => setRefinement('')}
      >
        <p className="text-center text-sm leading-7 text-[var(--accent-gold)]" role="status">
          {refinement}
        </p>
      </ScrollModal>
    </div>
  );
}
