import { CycleHud } from './events/WorldPanels';
import { useGameStore } from '../stores/gameStore';
import { fmtInt, fmtUnits, lifespanRemainingRatio } from '../lib/format';
import { RESOURCE_MICROS_PER_UNIT, type PlayerState } from '@xianxia/shared';
import { getRealmConfig } from '@xianxia/shared';
import { JadeProgressBar, SealButton } from './game';
import { Icon } from './ui';
export function realmDisplayName(state: Pick<PlayerState, 'realm'>): string {
  const realm = getRealmConfig(state.realm.realmId),
    period = realm.periodNames[state.realm.periodIndex] ?? '';
  return state.realm.realmId === 'mortal'
    ? realm.name
    : `${realm.name}·${period} 第 ${state.realm.layer} 层`;
}
const hudNumber = new Intl.NumberFormat('zh-CN', {
  notation: 'compact',
  maximumFractionDigits: 1,
});
export function StatusBar() {
  const player = useGameStore((s) => s.player),
    isDark = useGameStore((s) => s.isDark),
    toggle = useGameStore((s) => s.toggleTheme);
  const cap = player.lifespan.base + player.lifespan.bonusYears,
    remaining = lifespanRemainingRatio(player.age, cap);
  return (
    <header className="game-hud" aria-label="修行状态">
      <div className="hud-identity">
        <span className="hud-name">无名散修</span>
        <h1 className="hud-realm">{realmDisplayName(player)}</h1>
      </div>
      <div className="hud-resources">
        <div className="hud-resource">
          <Icon src="/assets/icons/item_spirit_stone.png" alt="" />
          <div>
            <small>灵石</small>
            <span title={fmtUnits(player.resources.spiritStone, RESOURCE_MICROS_PER_UNIT)}>
              {hudNumber.format(
                Math.floor(player.resources.spiritStone / RESOURCE_MICROS_PER_UNIT),
              )}
            </span>
          </div>
        </div>
        <div className="hud-resource">
          <Icon src="/assets/icons/spirit_array.png" alt="" />
          <div>
            <small>灵气</small>
            <span title={fmtInt(player.spiritQi)}>{hudNumber.format(player.spiritQi)}</span>
          </div>
        </div>
        <SealButton variant="ink" aria-label="切换昼夜主题" onClick={toggle}>
          {isDark ? '晨' : '夜'}
        </SealButton>
      </div>
      <CycleHud />
      <div className="hud-life">
        <JadeProgressBar
          variant="cinnabar"
          label="寿元"
          valueText={`${fmtInt(player.age)} / ${fmtInt(cap)} 岁`}
          ratio={remaining}
        />
      </div>
    </header>
  );
}
export const TABS = [
  { id: 'cultivate', label: '修炼' },
  { id: 'cave', label: '洞府' },
  { id: 'sect', label: '宗门' },
  { id: 'map', label: '大地图' },
  { id: 'inventory', label: '内视' },
] as const;
const NAV_PATHS = {
  cultivate: 'M12 4a2 2 0 1 0 0 .1M12 9v5m-4-5-3 5 7 5 7-5-3-5M4 20h16',
  cave: 'm2 12 5-8 5 8 4-6 6 12H2l4-6m3 6v-5h5v5',
  sect: 'M3 8h18M5 8l7-5 7 5M6 10v10m12-10v10M10 11v9m4-9v9M3 21h18',
  map: 'm12 2 8 10-8 10L4 12Zm0 5v10m-4-5h8',
  inventory: 'M7 7h10l3 13H4Zm2 0V4h6v3M9 12h6m-5 4h4',
};
export function NavTabs({ layout }: { layout: 'bottom' | 'header' }) {
  const active = useGameStore((s) => s.activeTab),
    set = useGameStore((s) => s.setActiveTab);
  return (
    <nav aria-label="主导航" className={`game-navigation game-navigation-${layout}`}>
      {TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          className="game-nav-button"
          aria-current={active === tab.id ? 'page' : undefined}
          onClick={() => set(tab.id)}
        >
          <svg
            className="game-nav-glyph"
            viewBox="0 0 24 24"
            aria-hidden="true"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d={NAV_PATHS[tab.id]} />
          </svg>
          <span>{tab.label}</span>
        </button>
      ))}
    </nav>
  );
}
