import { fmtInt, fmtCultivation } from '../lib/format';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  TITLES,
  SECT_RANKS,
  getSectConfig,
  getCultivationStorageCap,
  cultivationPoints,
  resourceUnits,
} from '@xianxia/shared';
import { useGameStore, type TabId } from '../stores/gameStore';
import { realmDisplayName } from './shell';
import { CultivationScene } from '../pages/CultivatePage';
import { ScrollModal, SealButton, SealBadge } from './game';
import { AuthModal } from './AuthModal';
import { CycleHud } from './events/WorldPanels';
import { syncClient } from '../services/syncClient';
export const LOBBY_ENTRIES: {
  id: TabId;
  name: string;
  icon: string;
  primary?: boolean;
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
  { id: 'friends', name: '道友', icon: 'sub_companion' },
];
export function SystemBar() {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot),
    [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <header className="lobby-system">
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
        <time dateTime={now.toISOString()}>
          {now.toLocaleTimeString('zh-CN', { hour12: false })}
        </time>
      </div>
      <h1>川国修仙录</h1>
      <div className="lobby-system-actions">
        <CycleHud />
        <AuthModal settingsOnly />
      </div>
    </header>
  );
}
export function Lobby() {
  const player = useGameStore((s) => s.player),
    setTab = useGameStore((s) => s.setActiveTab),
    equip = useGameStore((s) => s.equipPlayerTitle);
  const [titlesOpen, setTitlesOpen] = useState(false),
    [notice, setNotice] = useState('');
  const sect = player.sect.currentSectId && getSectConfig(player.sect.currentSectId),
    cap = player.lifespan.base + player.lifespan.bonusYears;
  const stats = [
    {
      id: 'realm',
      name: '境界',
      icon: '/assets/ui/stat_realm.png',
      value: realmDisplayName(player),
    },
    {
      id: 'lifespan',
      name: '年龄',
      icon: '/assets/ui/stat_lifespan.png',
      value: `${player.age.toFixed(1)}岁`,
      lifespanLimit: `${fmtInt(cap)}岁`,
      warn: (cap - player.age) / cap < 0.15,
    },
    {
      id: 'cultivation',
      name: '修为',
      tooltip: `${fmtInt(cultivationPoints(player.realm.cultivationMicro))} / ${fmtInt(cultivationPoints(getCultivationStorageCap(player)))}`,
      icon: '/assets/ui/stat_cultivation.png',
      value: `${fmtCultivation(cultivationPoints(player.realm.cultivationMicro))} / ${fmtCultivation(cultivationPoints(getCultivationStorageCap(player)))}`,
      hint:
        player.realm.cultivationMicro >= getCultivationStorageCap(player) * 0.9
          ? player.realm.cultivationMicro >= getCultivationStorageCap(player)
            ? '修为已蓄满，请尽快破境'
            : '修为将蓄满，请尽快破境'
          : undefined,
    },
    {
      id: 'spiritQi',
      name: '灵气储备',
      tooltip: '用于升级灵根与功法',
      icon: '/assets/ui/stat_spirit_qi.svg',
      value: player.spiritQi.toLocaleString('zh-CN'),
    },
    {
      id: 'spiritStone',
      name: '灵石',
      icon: '/assets/ui/stat_spirit_stone.svg',
      value: fmtInt(resourceUnits(player.resources.spiritStone)),
    },
    {
      id: 'fate',
      name: '仙缘',
      icon: '/assets/ui/stat_fate.png',
      value: player.immortalFate.toLocaleString('zh-CN'),
    },
    {
      id: 'reputation',
      name: '声望',
      icon: '/assets/ui/stat_reputation.png',
      value: player.reputation.toLocaleString('zh-CN'),
    },
  ];
  const navigate = (id: TabId) => {
    if (id === 'skills')
      useGameStore.setState({ neishiPanel: 'skills', neishiView: 'overview' });
    if (id === 'inventory')
      useGameStore.setState({ neishiPanel: 'gear', neishiView: 'overview' });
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
        <strong>无名散修</strong>
        <SealButton variant="ink" onClick={() => setTitlesOpen(true)}>
          称号
        </SealButton>
      </div>
      <div className="lobby-stat-column lobby-stats-left">
        {stats.slice(0, 4).map((s) => (
          <div
            className={`lobby-stat lobby-stat--${s.id}`}
            data-stat={s.id}
            key={s.name}
            title={s.tooltip ?? s.hint}
          >
            <img src={s.icon} alt="" />
            <div>
              {s.id === 'lifespan' ? (
                <div className="lobby-lifespan-pairs">
                  <div>
                    <span>年龄</span>
                    <strong>{s.value}</strong>
                  </div>
                  <div>
                    <span>寿元上限</span>
                    <strong className={s.warn ? 'lifespan-warning' : ''}>
                      {s.lifespanLimit}
                    </strong>
                  </div>
                </div>
              ) : (
                <>
                  <span>{s.name}</span>
                  <strong>{s.value}</strong>
                </>
              )}
              {s.hint && <small>{s.hint}</small>}
            </div>
          </div>
        ))}
      </div>
      <CultivationScene />
      <div className="lobby-stat-column lobby-stats-right">
        {stats.slice(4).map((s) => (
          <div className={`lobby-stat lobby-stat--${s.id}`} data-stat={s.id} key={s.name}>
            <img src={s.icon} alt="" />
            <div>
              <span>{s.name}</span>
              <strong>{s.value}</strong>
            </div>
          </div>
        ))}
      </div>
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
          {LOBBY_ENTRIES.filter((e) => !e.primary).map((e) => (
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
          {TITLES.map((t) => (
            <li className="title-option" key={t.id}>
              <div>
                <strong>{t.name}</strong>
                <p>{t.description}</p>
              </div>
              {player.unlockedTitleIds.includes(t.id) ? (
                <SealButton
                  disabled={player.equippedTitleId === t.id}
                  onClick={() => setNotice(equip(t.id).message)}
                >
                  {player.equippedTitleId === t.id ? '已佩戴' : '佩戴'}
                </SealButton>
              ) : (
                <SealBadge variant="ink">未解锁</SealBadge>
              )}
            </li>
          ))}
        </ul>
      </ScrollModal>
    </main>
  );
}
