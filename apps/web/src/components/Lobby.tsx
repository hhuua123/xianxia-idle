import { fmtInt, lifespanRemainingRatio } from '../lib/format';
import { formatGameNumber } from '../utils/formatNumber';
import { useState, useSyncExternalStore, type Ref } from 'react';
import {
  TITLES,
  SECT_RANKS,
  getSectConfig,
  getCultivationStorageCap,
  getCultivationProgress,
  getCultivationTutorial,
  resourceUnits,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type TabId } from '../stores/gameStore';
import { RealmLabel } from './game/RealmGrade';
import { realmDisplayName } from './shell';
import { CultivationScene } from '../pages/CultivatePage';
import { ScrollModal, SealButton } from './game';
import { AuthModal } from './AuthModal';
import { CycleHud } from './events/WorldPanels';
import { syncClient } from '../services/syncClient';
import { exactCultivationMicro, formatCultivationMicro } from '../lib/cultivationPresentation';
import {
  formatJourneyCalendar,
  formatLobbyAge,
  visibleLobbyResources,
} from '../lib/lobbyPresentation';
export const LOBBY_ENTRIES: {
  id: TabId;
  name: string;
  icon: string;
  primary?: boolean;
  /** 系统尚未开放：不在首页出现，避免点进“待开启”空页。 */
  comingSoon?: boolean;
}[] = [
  { id: 'skills', name: '功法', icon: 'nav_gongfa', primary: true },
  { id: 'cave', name: '洞府', icon: 'nav_dongfu', primary: true },
  { id: 'map', name: '地图', icon: 'nav_map', primary: true },
  { id: 'sect', name: '师门', icon: 'nav_sect', primary: true },
  { id: 'market', name: '坊市', icon: 'sub_market' },
  { id: 'bag', name: '纳戒', icon: 'sub_bag' },
  { id: 'inventory', name: '内视', icon: 'sub_neishi' },
  { id: 'roots', name: '灵根', icon: 'sub_root' },
  { id: 'beasts', name: '灵兽', icon: 'sub_beast' },
  { id: 'friends', name: '道友', icon: 'sub_companion', comingSoon: true },
];
export function SystemBar({ hidden = false }: { hidden?: boolean }) {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const calendar = useGameStore((s) => formatJourneyCalendar(s.player.age).text);
  return (
    <header className="lobby-system" hidden={hidden}>
      <div className="lobby-clock">
        <span
          className={`sync-dot ${status.online ? 'is-online' : ''}`}
          aria-label="云端同步状态"
          title={status.message}
        >
          <span className="sr-only">
            {status.online ? status.username : '本地单机'} {status.message}{' '}
            {status.pending ? `待存 ${status.pending}` : ''}
          </span>
        </span>
        <span className="lobby-calendar" aria-label={`川国纪年 ${calendar}`}>
          {calendar}
        </span>
      </div>
      <h1>川国修仙录</h1>
      <div className="lobby-system-actions">
        <CycleHud />
        <AuthModal settingsOnly />
      </div>
    </header>
  );
}
export function Lobby({ characterTitleRef }: { characterTitleRef?: Ref<HTMLHeadingElement> }) {
  const player = useGameStore((s) => s.player),
    setTab = useGameStore((s) => s.setActiveTab),
    equip = useGameStore((s) => s.equipPlayerTitle);
  const [titlesOpen, setTitlesOpen] = useState(false),
    [notice, setNotice] = useState('');
  const sect = player.sect.currentSectId && getSectConfig(player.sect.currentSectId),
    cap = player.lifespan.base + player.lifespan.bonusYears;
  const cultivation = getCultivationProgress(player);
  const balance = cultivation.balanceMicro;
  const modern = player.numericVersion === 3;
  const threshold = modern
    ? cultivation.nextCostMicro
    : getCultivationStorageCap(player).toString();
  let cultivationHint: string | undefined;
  if (modern) {
    cultivationHint = getCultivationTutorial(player) ? '余额 / 本阶段晋升所需' : '余额 / 本层晋升所需';
    if (threshold === null) cultivationHint = '已至川国之巅 · 修为继续积存';
    else if (!getCultivationTutorial(player) && cultivation.manual === 'realm' && cultivation.ready)
      cultivationHint = '大境界待突破 · 修为继续积存';
  } else if (threshold !== null && BigInt(balance) * 10n >= 9n * BigInt(threshold)) {
    cultivationHint = BigInt(balance) >= BigInt(threshold)
      ? '修为已蓄满，请尽快破境'
      : '修为将蓄满，请尽快破境';
  }
  const stones = resourceUnits(player.resources.spiritStone);
  const age = formatLobbyAge(player.age);
  const resources = [
    ['spiritQi', player.qiEconomyRulesVersion ? '基础灵气' : '灵气储备', 'stat_spirit_qi.svg', player.spiritQi],
    ['spiritStone', '灵石', 'stat_spirit_stone.svg', stones],
    ['fate', '仙缘', 'stat_fate.png', player.immortalFate],
    ['reputation', '声望', 'stat_reputation.png', player.reputation],
  ] as const;
  const stats = [
    [
      {
        id: 'realm',
        name: '境界',
        icon: 'stat_realm.png',
        value: <RealmLabel realmId={player.realm.realmId}>{realmDisplayName(player)}</RealmLabel>,
      },
      {
        id: 'age',
        name: '年龄',
        icon: 'stat_lifespan.png',
        value: age.text,
        tooltip: age.exact,
      },
      {
        id: 'lifespan',
        name: '寿元上限',
        icon: 'stat_lifespan.png',
        value: `${formatGameNumber(cap)} 岁`,
        tooltip: `${fmtInt(cap)} 岁`,
        warn: lifespanRemainingRatio(player.age, cap) < 0.15,
      },
      {
        id: 'cultivation',
        name: '修为',
        icon: 'stat_cultivation.png',
        tooltip: threshold === null ? exactCultivationMicro(balance)
          : `${exactCultivationMicro(balance)} / ${exactCultivationMicro(threshold)}`,
        value: threshold === null ? formatCultivationMicro(balance)
          : `${formatCultivationMicro(balance)} / ${formatCultivationMicro(threshold)}`,
        hint: cultivationHint,
      },
    ],
    visibleLobbyResources(
      resources.map(([id, name, icon, value]) => ({ id, name, icon, value })),
    ).map(({ id, name, icon, value }) => ({
      id,
      name,
      icon,
      value: formatGameNumber(value),
      tooltip: id === 'spiritQi' ? `${fmtInt(value)} · 用于升级灵根与功法` : fmtInt(value),
    })),
  ];
  const navigate = (id: TabId) => {
    if (id === 'skills')
      useGameStore.setState({ neishiPanel: 'skills' });
    if (id === 'inventory')
      useGameStore.setState({ neishiPanel: 'gear' });
    setTab(id);
  };
  return (
    <main className="lobby" aria-label="四象大厅">
      <div className="lobby-identity">
        <span className="lobby-title">
          {TITLES.find((t) => t.id === player.equippedTitleId)?.name}
        </span>
        <span className="lobby-role">
          【{sect ? `${sect.name}·${SECT_RANKS[player.sect.rank ?? 0].name}` : '无门无派'}】
        </span>
        <h2 className="lobby-character-name" tabIndex={-1} ref={characterTitleRef}>无名散修</h2>
        <SealButton variant="ink" onClick={() => setTitlesOpen(true)}>
          称号
        </SealButton>
      </div>
      <CultivationScene />
      {stats.map((column, index) => (
        <div
          key={index}
          className={`lobby-stat-column lobby-stats-${index === 0 ? 'left' : 'right'}`}
        >
          {column.map((stat) => (
            <div
              className={`lobby-stat lobby-stat--${stat.id}${'warn' in stat && stat.warn ? ' is-warning' : ''}`}
              data-stat={stat.id}
              key={stat.id}
              title={stat.tooltip}
            >
              <img src={`/assets/ui/${stat.icon}`} alt="" />
              <div>
                <span>{stat.name}</span>
                <strong>{stat.value}</strong>
                {'hint' in stat && stat.hint && <small>{stat.hint}</small>}
              </div>
            </div>
          ))}
        </div>
      ))}
      <nav aria-label="主导航" className="lobby-navigation">
        <div className="lobby-primary">
          {LOBBY_ENTRIES.filter((e) => e.primary).map((e, i) => (
            <button
              className={`lobby-plaque plaque-${i}`}
              key={e.id}
              onClick={() => navigate(e.id)}
            >
              <img src={`/assets/ui/${e.icon}.png`} alt="" />
              <span>{e.name}</span>
            </button>
          ))}
        </div>
        <div className="lobby-tray">
          {LOBBY_ENTRIES.filter((e) => !e.primary && !e.comingSoon).map((e) => (
            <button className="lobby-token" key={e.id} onClick={() => navigate(e.id)}>
              <img src={`/assets/ui/${e.icon}.png`} alt="" />
              <span>{e.name}</span>
            </button>
          ))}
        </div>
      </nav>
      <ScrollModal open={titlesOpen} title="仙途称号" onClose={() => setTitlesOpen(false)}>
        <p className="sect-intro">称号记载仙途见证，主动与被动效果待后续开启。</p>
        {notice && <p role="status">{notice}</p>}
        <ul className="space-y-3">
          {TITLES.filter((t) => player.unlockedTitleIds.includes(t.id)).map((t) => (
            <li className="title-option" key={t.id}>
              <div>
                <strong>{t.name}</strong>
                <p>{t.description}</p>
              </div>
              <SealButton
                disabled={player.equippedTitleId === t.id}
                onClick={async () => setNotice((await settledLocalAction(equip(t.id))).message)}
              >
                {player.equippedTitleId === t.id ? '已佩戴' : '佩戴'}
              </SealButton>
            </li>
          ))}
        </ul>
      </ScrollModal>
    </main>
  );
}
