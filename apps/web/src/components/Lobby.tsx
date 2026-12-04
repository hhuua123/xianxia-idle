import { InfoPopover } from './game/InfoPopover';
import { fmtInt, lifespanRemainingRatio } from '../lib/format';
import { formatGameNumber } from '../utils/formatNumber';
import { useState, useSyncExternalStore, type CSSProperties, type Ref } from 'react';
import {
  TITLES,
  SECT_RANKS,
  getSectConfig,
  getCultivationPeriodCapPoints,
  getCultivationProgress,
  resourceUnits,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type TabId } from '../stores/gameStore';
import { RealmLabel } from './game/RealmGrade';
import { realmDisplayName } from './shell';
import { CultivationScene } from '../pages/CultivatePage';
import { ScrollModal, SealButton } from './game';
import { AuthModal } from './AuthModal';
import { CycleHud } from './events/WorldPanels';
import { EncounterEntry } from './LocalLoop';
import { syncClient } from '../services/syncClient';
import { exactCultivationMicro, formatCultivationMicro } from '../lib/cultivationPresentation';
import {
  formatJourneyCalendar,
  formatLifespan,
  pathGuide,
  visibleLobbyResources,
} from '../lib/lobbyPresentation';
import { JOURNAL } from '../lib/lobbyJournal';
import { useLobbyJournal } from '../stores/lobbyJournal';
import { LOBBY_SCENE, propState, scenePhase, type ScenePhase } from '../lib/lobbyScene';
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
/** 全屏山水场景：按时段换底图，切换时新图淡入盖住旧图。 */
function LobbyScene({ phase }: { phase: ScenePhase }) {
  const [layers, setLayers] = useState<ScenePhase[]>([phase]);
  if (layers.at(-1) !== phase) setLayers([...layers.slice(-1), phase]);
  return (
    <div className="lobby-scene" data-phase={phase} aria-hidden="true">
      {layers.map((p) => (
        <div
          key={p}
          className="lobby-scene-layer"
          data-phase={p}
          onAnimationEnd={() => setLayers((l) => (l.length > 1 ? l.slice(-1) : l))}
        />
      ))}
    </div>
  );
}
function LobbyJournal() {
  const entries = useLobbyJournal((s) => s.entries);
  const visible = entries.slice(-JOURNAL.visibleEntries);
  return (
    <section className="lobby-journal" aria-label="修行日志">
      <ol>
        {visible.map((e, i) => (
          <li
            key={e.id}
            className={`is-${e.tone}`}
            style={{ '--journal-age': visible.length - 1 - i } as CSSProperties}
          >
            {e.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
export function Lobby({ characterTitleRef }: { characterTitleRef?: Ref<HTMLHeadingElement> }) {
  const player = useGameStore((s) => s.player),
    setTab = useGameStore((s) => s.setActiveTab),
    equip = useGameStore((s) => s.equipPlayerTitle),
    dark = useGameStore((s) => s.isDark);
  const [titlesOpen, setTitlesOpen] = useState(false),
    [notice, setNotice] = useState('');
  const sect = player.sect.currentSectId && getSectConfig(player.sect.currentSectId),
    cap = player.lifespan.base + player.lifespan.bonusYears;
  const cultivation = getCultivationProgress(player);
  const balance = cultivation.balanceMicro;
  const stones = resourceUnits(player.resources.spiritStone);
  const lifespan = formatLifespan(player.age, cap);
  const guide = pathGuide(player);
  const phase = scenePhase(player.age, dark);
  const resources = visibleLobbyResources(
    (
      [
        ['spiritQi', player.qiV2 ? '主阵灵气' : player.qiEconomyRulesVersion ? '基础灵气' : '灵气储备', 'stat_spirit_qi.svg', player.spiritQi],
        ['spiritStone', '灵石', 'stat_spirit_stone.svg', stones],
        ['fate', '仙缘', 'stat_fate.png', player.immortalFate],
        ['reputation', '声望', 'stat_reputation.png', player.reputation],
      ] as const
    ).map(([id, name, icon, value]) => ({ id, name, icon, value })),
  );
  const stats = [
    {
      id: 'realm',
      name: '境界',
      icon: <img src="/assets/ui/stat_realm.png" alt="" />,
      value: <RealmLabel realmId={player.realm.realmId}>{realmDisplayName(player)}</RealmLabel>,
    },
    {
      id: 'lifespan',
      name: '寿元',
      icon: (
        <span
          className="lifespan-incense"
          style={{ '--incense-remain': lifespan.remaining } as CSSProperties}
          aria-hidden="true"
        >
          <img className="lifespan-incense-stick" src="/assets/lobby/lifespan_incense.png" alt="" />
          <img className="lifespan-incense-censer" src="/assets/lobby/lifespan_censer.png" alt="" />
        </span>
      ),
      value: `${Math.max(0, Math.floor(cap - player.age))} 岁`,
      tooltip: lifespan.exact,
      warn: lifespanRemainingRatio(player.age, cap) < 0.15,
    },
    {
      id: 'cultivation',
      name: '修为',
      icon: <img src="/assets/ui/stat_cultivation.png" alt="" />,
      tooltip: exactCultivationMicro(balance),
      value: formatCultivationMicro(balance),
    },
  ];
  const navigate = (id: TabId) => {
    if (id === 'skills')
      useGameStore.setState({ neishiPanel: 'skills' });
    if (id === 'inventory')
      useGameStore.setState({ neishiPanel: 'gear' });
    setTab(id);
  };
  return (
    <main className="lobby" aria-label="四象大厅" data-phase={phase}>
      <LobbyScene phase={phase} />
      <div className="lobby-top">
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
        {resources.length > 0 && (
          <ul className="lobby-resources" aria-label="随身资源">
            {resources.map((r) => (
              <li
                className="lobby-resource"
                data-stat={r.id}
                key={r.id}
                title={r.id === 'spiritQi' ? `${fmtInt(r.value)} · 用于升级灵根与功法` : fmtInt(r.value)}
              >
                <img src={`/assets/ui/${r.icon}`} alt="" />
                <span>{r.name}</span>
                <strong>{formatGameNumber(r.value)}</strong>
              </li>
            ))}
          </ul>
        )}
        {/* 机缘入口常驻挂载，选择后的结果弹窗才不会随待办清空而消失。 */}
        <div className="lobby-encounter" data-pending-count={player.encounter.pending.length}>
          <EncounterEntry />
        </div>
        {guide.icon !== 'encounter' && (
          <p className={`lobby-guide is-${guide.tone}`} data-guide={guide.icon}>
            <img src={`/assets/lobby/hint_${guide.icon}.png`} alt="" />
            <span>{guide.text}</span>
          </p>
        )}
      </div>
      <CultivationScene stage />
      <div className="lobby-stat-column lobby-stats-left">
        {stats.map((stat) => (
          <div
            className={`lobby-stat lobby-stat--${stat.id}${'warn' in stat && stat.warn ? ' is-warning' : ''}`}
            data-stat={stat.id}
            key={stat.id}
            title={stat.tooltip}
          >
            {stat.icon}
            <div>
              <span className="lobby-stat-label"><span>{stat.name}</span>
                {stat.id === 'lifespan' && <InfoPopover label="寿元详情">
                  <b>寿元详情</b><span>年龄：{Math.floor(player.age)} 岁</span>
                  <span>基础寿元：{fmtInt(player.lifespan.base)} 岁</span>
                  <span>延寿增益：{fmtInt(player.lifespan.bonusYears)} 岁</span>
                  <span>寿元上限：{fmtInt(cap)} 岁</span>
                  <span>剩余寿元：{Math.max(0, Math.floor(cap - player.age))} 岁</span>
                </InfoPopover>}
                {stat.id === 'cultivation' && <InfoPopover label="修为详情">
                  <b>修为详情</b><span>已积累：{formatCultivationMicro(balance)}</span>
                  {cultivation.nextCostMicro && <span>本层晋升所需：{formatCultivationMicro(cultivation.nextCostMicro)}</span>}
                  <span>储量上限：{BigInt(getCultivationPeriodCapPoints(player)).toLocaleString('zh-CN')}</span>
                  <span>达到突破需求后继续积攒，超出储量上限的修为散失。</span>
                </InfoPopover>}</span>
              <strong>{stat.value}</strong>
            </div>
          </div>
        ))}
      </div>
      <LobbyJournal />
      <nav aria-label="主导航" className="lobby-navigation">
        <div className="lobby-props">
          {LOBBY_SCENE.props.map((prop) => {
            const state = propState(player, prop);
            const at = (k: 'landscape' | 'portrait', p: string) => ({
              [`--${p}x`]: prop[k].x,
              [`--${p}y`]: prop[k].y,
              [`--${p}w`]: prop[k].w,
            });
            return (
              <button
                key={prop.id}
                className={`lobby-prop lobby-prop--${prop.id}${state.locked ? ' is-locked' : ''}`}
                style={{ ...at('landscape', 'l'), ...at('portrait', 'p') } as CSSProperties}
                disabled={state.locked}
                title={state.locked ? state.hint : undefined}
                onClick={() => navigate(prop.tab)}
              >
                <img src={`/assets/lobby/prop_${prop.id}.webp`} alt="" />
                {state.locked && <img className="lobby-prop-veil" src="/assets/lobby/veil_mist.webp" alt="" />}
                <span>{prop.name}</span>
                {state.locked && <small>{state.hint}</small>}
              </button>
            );
          })}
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
