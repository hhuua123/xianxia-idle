import {injuryMs,hasTitle,renownRank} from '@xianxia/shared';
import {Renown,seal} from './renown/Renown';
import { GameButton } from './game/GameButton';
import { PhoneScrollArea } from './phone/PhonePages';
import {LobbyGuide} from './LobbyGuide';
import {availableLessons,fishingPaidLeft,fishingUnlocked,moduleUnlocked} from '@xianxia/shared';
import { GameInbox } from './GameInbox';
import { useActionNotice } from './game/ActionNotice';
import { InfoPopover } from './game/InfoPopover';
import { fmtInt, lifespanRemainingRatio } from '../lib/format';
import { formatCompactNumber } from '../utils/formatNumber';
import { useState, useSyncExternalStore, type Ref, type CSSProperties } from 'react';
import {
  TITLES,
  SECT_RANKS,
  getSectConfig,
  getCultivationPeriodCapPoints,
  getCultivationProgress,
  resourceUnits,
  formatPlayerTag,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type TabId } from '../stores/gameStore';
import { RealmLabel } from './game/RealmGrade';
import { realmDisplayName } from './shell';
import { CultivationScene } from '../pages/CultivatePage';
import { SystemSprite } from './system/SystemSprite';
import { ScrollModal, SealButton } from './game';
import { AuthModal, SettingsButton } from './AuthModal';
import { CycleHud } from './events/WorldPanels';
import { EncounterEntry } from './GameEvents';
import { syncClient } from '../services/syncClient';
import { usePlayerName } from '../hooks/usePlayerName';
import { exactCultivationMicro, formatCultivationCompact, formatCultivationMicro } from '../lib/cultivationPresentation';
import {
  chineseNumeral,
  formatJourneyCalendar,
  lobbyActionMode,
  visibleLobbyResources,
} from '../lib/lobbyPresentation';
import { JOURNAL } from '../lib/lobbyJournal';
import { useLobbyJournal } from '../stores/lobbyJournal';
import { LOBBY_SCENE, lobbyAsset, lobbyBackdrop, propState } from '../lib/lobbyScene';
export const LOBBY_ENTRIES: {
  id: TabId;
  name: string;
  /** 随身玉简图标（lobby_v2 素材路径）；四个主入口用场景地标，留空。 */
  icon: string;
  primary?: boolean;
  /** 系统尚未开放：不在首页出现，避免点进“待开启”空页。 */
  comingSoon?: boolean;
}[] = [
  { id: 'skills', name: '功法', icon: '', primary: true },
  { id: 'cave', name: '洞府', icon: '', primary: true },
  { id: 'map', name: '地图', icon: '', primary: true },
  { id: 'sect', name: '师门', icon: '', primary: true },
  { id: 'market', name: '坊市', icon: 'icons/quick_market.png' },
  { id: 'bag', name: '纳戒', icon: 'icons/quick_inventory.png' },
  { id: 'inventory', name: '内视', icon: 'icons/quick_neishi.png' },
  { id: 'roots', name: '灵根', icon: 'icons/quick_root.png' },
  { id: 'beasts', name: '灵兽', icon: 'icons/quick_beast.png' },
  { id: 'friends', name: '道友', icon: 'icons/quick_bestiary.png' },
];
/**
 * 通用系统栏。大厅自带天时 HUD 与同步点；大厅显示时传 `lobbyActive`，
 * 让隐藏的系统栏让出"云端同步状态""修行纪年"这些可访问名称，避免同一状态被读出两次。
 */
export function SystemBar({ hidden = false, lobbyActive = false }: { hidden?: boolean; lobbyActive?: boolean }) {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const calendar = useGameStore((s) => formatJourneyCalendar(s.player.age).text);
  return (
    <header className="lobby-system" hidden={hidden}>
      <div className="lobby-clock">
        <span
          className={`sync-dot ${status.online ? 'is-online' : ''}`}
          aria-label={lobbyActive ? undefined : '云端同步状态'}
          title={status.message}
        >
          <span className="sr-only">
            {status.profile ? formatPlayerTag(status.profile) : status.username} {status.message}{' '}
            {status.pending ? `待存 ${status.pending}` : ''}
          </span>
        </span>
        <span className="lobby-calendar" aria-label={lobbyActive ? undefined : `修行纪年 ${calendar}`}>
          {calendar}
        </span>
      </div>
      <h1>凡人修行路</h1>
      <div className="lobby-system-actions">
        <CycleHud />
        <AuthModal />
      </div>
    </header>
  );
}
/** 大厅上方天时 HUD：天时 · 游戏名 · 资源、天象与设置。 */
function LobbyTopbar({showRenown}:{showRenown:()=>void}) {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const player = useGameStore((s) => s.player);
  const calendar = formatJourneyCalendar(player.age);
  const resources = visibleLobbyResources(
    (
      [
        ['spiritQi', player.qiV2 ? '主阵灵气' : player.qiEconomyRulesVersion ? '基础灵气' : '灵气储备', lobbyAsset('icons/stat_qi.png'), player.spiritQi],
        ['spiritStone', '灵石', lobbyAsset('icons/stat_spirit_stone.png'), resourceUnits(player.resources.spiritStone)],
        ['reputation', '声望', '/assets/ui/stat_reputation.png', player.reputation],
      ] as const
    ).map(([id, name, icon, value]) => ({ id, name, icon, value })),
  );
  return (
    <header className="lv2-topbar">
      <div className="lv2-time">
        <span
          className={`lv2-sync ${status.online ? 'is-online' : ''}`}
          aria-label="云端同步状态"
          title={status.message}
        >
          <span className="sr-only">
            {status.profile ? formatPlayerTag(status.profile) : status.username} {status.message}{' '}
            {status.pending ? `待存 ${status.pending}` : ''}
          </span>
        </span>
        <span aria-label={`修行纪年 ${calendar.text}`}>
          <span className="lv2-time-prefix">仙途 · </span>第{chineseNumeral(calendar.year)}年 · {calendar.monthName}
        </span>
      </div>
      <h1 className="lv2-title">凡人修行路</h1>
      <div className="lv2-resources">
        {resources.length > 0 && (
          <ul className="lv2-resource-list" aria-label="随身资源">
            {resources.map((r) => (
              <li
                className="lv2-resource"
                data-stat={r.id}
                key={r.id}
                title={r.id === 'spiritQi' ? `${fmtInt(r.value)} · 用于升级灵根与功法` : fmtInt(r.value)}
              >
                {r.id==='reputation'?<GameButton skin="custom" className="rn-stat" aria-label="查看川国声望" onClick={showRenown}>
                  <img src={seal(renownRank(player.reputation))} alt=""/><span className="lv2-resource-name">声望</span><strong>{formatCompactNumber(r.value)}</strong>
                </GameButton>:<><img src={r.icon} alt="" />
                <span className="lv2-resource-name">{r.name}</span>
                <strong>{formatCompactNumber(r.value)}</strong></>}
              </li>
            ))}
          </ul>
        )}
        <div className="lv2-weather">
          <CycleHud />
        </div>
        <GameInbox />
        <SettingsButton />
      </div>
    </header>
  );
}
/** 最底修行见闻：单行最新日志，展开修行录。 */
function LobbyLog() {
  const entries = useLobbyJournal((s) => s.entries);
  const [open, setOpen] = useState(false);
  const latest = entries.at(-1);
  const recent = entries.slice(-JOURNAL.visibleEntries * 2).reverse();
  return (
    <>
      <footer className="lv2-log" aria-label="修行日志">
        <span className="lv2-log-dot" aria-hidden="true" />
        <span className="lv2-log-name">修行见闻</span>
        <span className={`lv2-log-entry${latest ? ` is-${latest.tone}` : ''}`} aria-live="polite">
          {latest?.text ?? '山中清寂，静待见闻。'}
        </span>
        <GameButton skin="custom"
          type="button"
          className="lv2-log-toggle"
          aria-expanded={open}
          aria-controls="lv2-log-drawer"
          onClick={() => setOpen((v) => !v)}
        >
          {open ? '收起' : '修行录'}
          <span aria-hidden="true">{open ? '⌄' : '⌃'}</span>
        </GameButton>
      </footer>
      <section
        id="lv2-log-drawer"
        className="lv2-log-drawer"
        aria-label="修行录"
        hidden={!open}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            setOpen(false);
          }
        }}
      >
        <h3>修行录</h3>
        <PhoneScrollArea label="修行录">{recent.length ? (
          <ol>
            {recent.map((e) => (
              <li key={e.id} className={`is-${e.tone}`}>{e.text}</li>
            ))}
          </ol>
        ) : (
          <p>尚无见闻。</p>
        )}</PhoneScrollArea>
      </section>
    </>
  );
}
export function Lobby({ characterTitleRef }: { characterTitleRef?: Ref<HTMLHeadingElement> }) {
  const playerName = usePlayerName();
  const player = useGameStore((s) => s.player),
    setTab = useGameStore((s) => s.setActiveTab),
    equip = useGameStore((s) => s.equipPlayerTitle),
    dark = useGameStore((s) => s.isDark);
  const [renownOpen,showRenown]=useState(false);
  const [titlesOpen, setTitlesOpen] = useState(false),
    [notice, setNotice] = useActionNotice('');
  const sect = player.sect.currentSectId && getSectConfig(player.sect.currentSectId),
    cap = player.lifespan.base + player.lifespan.bonusYears;
  const cultivation = getCultivationProgress(player);
  const balance = cultivation.balanceMicro;
  const backdrop = lobbyBackdrop(dark);
  const mode = lobbyActionMode(player);
  const title = TITLES.find((t) => t.id === player.equippedTitleId)?.name ?? '初入仙途';
  const unlocked = new Set<string>(availableLessons(player).filter(id=>player.mapProgress.lessons?.includes(id)));
  const landmarks = LOBBY_SCENE.props.filter(prop=>unlocked.has(prop.tab));
  const remainingYears = Math.max(0, Math.floor(cap - player.age));
  const rest=Math.ceil(injuryMs(player)/1000);
  const timer=Math.floor(rest/60)+'分'+String(rest%60).padStart(2,'0')+'秒';
  const navigate = (id: TabId) => {
    if (id==='market' && rest) {
      setNotice('重伤未愈，战斗属性降低90%，无法渡劫。'+timer+'后可重返坊市。');
      return;
    }
    if (id === 'skills')
      useGameStore.setState({ neishiPanel: 'skills' });
    if (id === 'inventory')
      useGameStore.setState({ neishiPanel: 'gear' });
    setTab(id);
  };
  const fishing = fishingUnlocked(player) && moduleUnlocked(player, 'map');
  const casts = fishing ? fishingPaidLeft(player, syncClient.now()) : 0;
  const goFishing = () => { setTab('map'); useGameStore.setState({ fishingEntry: true }); };
  return (
    <main
      className="lobby-v2"
      aria-label="云山大厅"
      data-backdrop={backdrop}
      data-mode={mode}
      data-night={dark || undefined}
    >
      <div className="lv2-stage">
        {/* 背景 → 天象 → 云雾：纯装饰，不拦截点击 */}
        <div className="lv2-scene" aria-hidden="true">
          {(['day', 'night'] as const).map((b) => (
            <picture className={`lv2-bg is-${b}`} key={b}>
              <source media={LOBBY_SCENE.portraitMedia} srcSet={lobbyAsset(LOBBY_SCENE.portraitBackdrops[b])} />
              <img
                src={lobbyAsset(LOBBY_SCENE.backdrops[b])}
                alt=""
                loading={b === 'night' && !dark ? 'lazy' : 'eager'}
              />
            </picture>
          ))}
          <span className="lv2-shade" />
          {mode === 'tribulation' && (
            <img className="lv2-cloud" src={lobbyAsset('fx/tribulation_cloud_overlay.webp')} alt="" />
          )}
          <img className="lv2-mist" src={lobbyAsset('fx/lobby_fog.webp')} alt="" />
        </div>

        <LobbyTopbar showRenown={()=>showRenown(true)}/>

        <aside className="lv2-ledger" aria-label="修士命笺">
          <div className="lv2-eyebrow">
            <span className="lobby-title" style={{ '--title-length': Array.from(title).length } as CSSProperties}>
              <span>{title}</span>
            </span>
            <GameButton skin="custom" type="button" className="lv2-title-seal" onClick={() => setTitlesOpen(true)}>称号</GameButton>
            <GameButton skin="custom" className="lv2-title-seal rn-shortcut" aria-label="声望详情" onClick={()=>showRenown(true)}>声望</GameButton>
          </div>
          <div className="lv2-identity">
            <h2 className="lobby-character-name" tabIndex={-1} ref={characterTitleRef}>{playerName}</h2>
            <span className="lv2-fate" data-stat="fate" title={`仙缘 ${player.immortalFate} · 可在天机系统的任务商店兑换`}>
              <img src="/assets/ui/stat_fate.png" alt="" />仙缘 <b>{formatCompactNumber(player.immortalFate)}</b>
            </span>
          </div>
          <div className="lv2-sectline">
            {rest ? '重伤 · '+timer : sect ? `${sect.name} · ${SECT_RANKS[player.sect.rank ?? 0].name}` : '无门无派 · 散修'}
          </div>
          <img className="lv2-divider" src={lobbyAsset('panels/panel_mingjian_divider.png')} alt="" />
          <div className="lv2-realm-label">
            <img src={lobbyAsset('icons/stat_realm.png')} alt="" />
            当前境界
          </div>
          <div className="lv2-realm" data-stat="realm">
            <RealmLabel realmId={player.realm.realmId}>{realmDisplayName(player)}</RealmLabel>
          </div>
          <div
            className="lv2-stat-row"
            data-age={player.age >= cap ? 'decay' : lifespanRemainingRatio(player.age, cap) <= 0.15 ? 'warning' : 'healthy'}
            data-stat="lifespan"
          >
            <span className="lv2-stat-label">
              <img src={lobbyAsset('icons/stat_lifespan.png')} alt="" />
              年龄
              <InfoPopover label="寿元详情">
                <b>寿元详情</b><span>年龄：{Math.floor(player.age)} 岁</span>
                <span>基础寿元：{fmtInt(player.lifespan.base)} 岁</span>
                <span>延寿增益：{fmtInt(player.lifespan.bonusYears)} 岁</span>
                <span>寿元上限：{fmtInt(cap)} 岁</span>
                <span>剩余寿元：{remainingYears} 岁</span>
              </InfoPopover>
            </span>
            <strong>
              {Math.floor(player.age)} <small>岁</small>
            </strong>
          </div>
          <div className="lv2-stat-row" data-stat="cultivation">
            <span className="lv2-stat-label">
              <img src={lobbyAsset('icons/stat_cultivation.png')} alt="" />
              修为
              <InfoPopover label="修为详情">
                <b>修为详情</b><span>已积累：{formatCultivationMicro(balance)}</span>
                {cultivation.nextCostMicro && <span>本层晋升所需：{formatCultivationMicro(cultivation.nextCostMicro)}</span>}
                <span>储量上限：{BigInt(getCultivationPeriodCapPoints(player)).toLocaleString('zh-CN')}</span>
                <span>达到突破需求后继续积攒，超出储量上限的修为散失。</span>
              </InfoPopover>
            </span>
            <strong title={exactCultivationMicro(balance)}>{formatCultivationCompact(balance)}</strong>
          </div>
          {/* 机缘入口常驻挂载，选择后的结果弹窗才不会随待办清空而消失；无待办时隐藏。 */}
          <div className="lv2-encounter" data-pending-count={player.encounter.pending.length}>
            <EncounterEntry />
          </div>
        </aside>

        <CultivationScene onInspect={moduleUnlocked(player, 'inventory') ? () => navigate('inventory') : undefined} />

        <SystemSprite />
        <LobbyGuide visit={navigate} />

        <nav aria-label="主导航" className="lv2-landmarks" data-count={landmarks.length}>
          {landmarks.map((prop) => {
            const state = propState(player, prop);
            return (
              <GameButton skin="custom"
                key={prop.id}
                type="button"
                className={`lv2-landmark is-${prop.id}${state.locked ? ' is-locked' : ''}`}
                disabled={state.locked}
                title={state.locked ? state.hint : undefined}
                onClick={() => navigate(prop.tab)}
              >
                <img src={lobbyAsset(`landmarks/hall_landmark_${prop.id}.webp`)} alt="" />
                {state.locked && <img className="lv2-landmark-veil" src="/assets/lobby/veil_mist.webp" alt="" />}
                <span className="lv2-landmark-label">{prop.name}</span>
                <span className="lv2-landmark-desc">{state.locked ? state.hint : prop.desc}</span>
              </GameButton>
            );
          })}
        </nav>

        <nav className="lv2-quick" aria-label="随身玉简">
          {LOBBY_ENTRIES.filter((e) => !e.primary && !e.comingSoon && moduleUnlocked(player,e.id)).map((e) => (
            <GameButton skin="custom" type="button" className="lv2-quick-item" key={e.id} onClick={() => navigate(e.id)}>
              <span className="lv2-slip">
                <img src={lobbyAsset(e.icon)} alt="" />
              </span>
              <span className="lv2-quick-label">{e.name}</span>
            </GameButton>
          ))}
          {fishing && <GameButton skin="custom" type="button" className="lv2-quick-item" onClick={goFishing}
            aria-label={casts ? `垂钓 今日有奖还剩 ${casts} 竿` : '垂钓'}>
            <span className="lv2-slip"><img src="/assets/fishing/jade-fish.webp" alt="" /></span>
            <span className="lv2-quick-label">垂钓</span>
            {casts > 0 && <span className="lv2-quick-badge" aria-hidden="true">{casts}</span>}
          </GameButton>}
        </nav>

        <LobbyLog />
      </div>

      {renownOpen&&<Renown onClose={()=>showRenown(false)}/>}
      <ScrollModal open={titlesOpen} title="仙途称号" onClose={() => setTitlesOpen(false)}>
        <p className="sect-intro">一次可佩戴一个称号。声望待遇常驻，论剑加成仅在佩戴时生效。</p>

        <ul className="space-y-3">
          {TITLES.filter((t) => hasTitle(player,t.id)).map((t) => (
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
