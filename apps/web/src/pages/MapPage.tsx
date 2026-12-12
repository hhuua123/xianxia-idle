import {SecretRealms} from '../components/secret-realms/SecretRealms';
import {AutoExpedition} from '../components/map/AutoExpedition';
import {XuanluRealm} from '../components/events/XuanluRealm';
import { useActionNotice } from '../components/game/ActionNotice';
import {TrialSanctuary} from '../components/events/TrialSanctuary';
import { ExpeditionModal } from '../components/map/ExpeditionModal';
import { ItemName, ItemGrade, RealmLabel } from '../components/game/RealmGrade';
import { ScrollAtlas } from '../components/map/ScrollAtlas';
import { AtlasSeal } from '../components/map/AtlasSeal';
import { SectItinerary } from '../components/map/SectItinerary';
import { SweepLootModal, type SweepLoot } from '../components/map/SweepLootModal';
import { EncounterBody, ExpeditionTrack } from '../components/map/ExpeditionPanel';
import './atlas.css';
import { formatGameNumber } from '../utils/formatNumber';
import { GameNumber } from '../components/game/GameNumber';
import { TrialPanel, FairPanel, PortalPanel } from '../components/events/WorldPanels';
import { GameBackButton } from '../components/game/GameBackButton';
import { useEffect, useRef, useState, type Ref } from 'react';
import {
  MAP_CONFIG, resourceUnits,
  isMonsterId,
  isItemForSale,
  MAP_START_NODE_ID,
  getMapNodeConfig,
  getRealmNodeStatus,
  getVisibleRealmNodes,
  getRemainingRealmRuns, getRemainingRealmSweeps, countUnlockedItem, PROGRESSION,
  meetsRealmNodeRequirement,
  isRealmNodeCleared,
  getSectConfig,
  type SecretRealmConfig,
  SECRET_REALMS,
  SECTS,
  SECT_CONFIG,
  getSecretRealmConfig,
  getSecretEncounter,
  getMudRoomConfig,
  getDailyWanderer,
  getAlternateGongfa, getGongfaOfferQuote,
  getItemConfig,
  getRealmConfig,
  type MapReward,
  type ExploreDetail,
  type SyncResponse,
  unitsToMicros as unitsPrice,
  realmMeets,
  getExpeditionStep,
  type PlayerState,
  type SectId,
  type ExploreBattle,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type MapCommand, type MapFeedback } from '../stores/gameStore';
import { SECT_RULE_LABELS } from '../lib/sectPresentation';
import {
  ScrollCard,
  SealButton,
  JadeProgressBar,
  SealBadge,
  ScrollModal,
  BattleReportModal,
  floatText,
} from '../components/game';
function requirementLabel(cfg: SecretRealmConfig) {
  const realm = getRealmConfig(cfg.requiredRealm);
  if (cfg.requiredRealm === 'yuanying' && !cfg.requiredPeriod) return realm.name;
  return `${realm.name}${cfg.requiredPeriod === 0 ? '初期' : realm.periodNames[cfg.requiredPeriod]}`;
}

function RewardItems({ items }: { items: MapReward['items'] }) {
  return <>{items.map(({itemId,quantity}, index) =>
    <span key={`${itemId}-${index}`}>{index > 0 && '、'}<ItemName itemId={itemId} /> ×{quantity}</span>
  )}</>;
}

// Only authoritative structured exploration receipts can supply the item IDs.
function explorationLoot(value: unknown): MapReward['items'] {
  if (typeof value !== 'object' || value === null || !('staminaSpent' in value) ||
      !('reward' in value) || typeof value.reward !== 'object' || value.reward === null ||
      !('items' in value.reward) || !Array.isArray(value.reward.items)) return [];
  return value.reward.items.filter((item: unknown): item is MapReward['items'][number] =>
    typeof item === 'object' && item !== null && 'itemId' in item && typeof item.itemId === 'string' &&
    !!getItemConfig(item.itemId) && 'quantity' in item && typeof item.quantity === 'number' &&
    Number.isSafeInteger(item.quantity) && item.quantity > 0);
}

// 联网时扫荡结算只在同步回执中到达，只认带 kind 'sweep' 的结构化回执。
function sweepReceipt(value: unknown): SweepLoot | null {
  if (typeof value !== 'object' || value === null || !('kind' in value) || value.kind !== 'sweep') return null;
  const items = explorationLoot(value);
  const reward = (value as { reward?: { spiritStones?: unknown } }).reward;
  const stones = typeof reward?.spiritStones === 'number' && Number.isSafeInteger(reward.spiritStones) ? reward.spiritStones : 0;
  const stamina = (value as { staminaSpent?: unknown }).staminaSpent;
  const spent = typeof stamina === 'number' && Number.isSafeInteger(stamina) ? stamina : 0;
  const sightings=(value as {bestiarySightings?:{seenIds?:unknown;newIds?:unknown}}).bestiarySightings;
  const bestiarySightings=sightings&&Array.isArray(sightings.seenIds)&&Array.isArray(sightings.newIds)&&sightings.seenIds.every(isMonsterId)&&sightings.newIds.every(isMonsterId)?{seenIds:sightings.seenIds,newIds:sightings.newIds}:undefined;
  // 扫荡改为消耗扫荡令、不耗精力：优先读回执里的次数，老回执才按精力推算。
  const times = (value as { times?: unknown }).times;
  return { times: typeof times === 'number' && Number.isSafeInteger(times) && times > 0 ? times : Math.round(spent / MAP_CONFIG.exploreCost), staminaSpent: spent, reward: { spiritStones: stones, items }, bestiarySightings };
}

export function MapPage({ backRef }: { backRef: Ref<HTMLButtonElement> }) {
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.mapAction),
    setTab = useGameStore((s) => s.setActiveTab);
  const [journeyLoot, setJourneyLoot] = useState<MapReward>({ spiritStones: 0, items: [] });
  const seenLootVersions = useRef(new Set<number>());
  const addJourneyLoot = (reward: MapReward) => setJourneyLoot(before => {
    const items = new Map(before.items.map(i => [i.itemId, i.quantity]));
    for (const item of reward.items) items.set(item.itemId, (items.get(item.itemId) ?? 0) + item.quantity);
    return { spiritStones: before.spiritStones + reward.spiritStones,
      items: [...items].map(([itemId, quantity]) => ({ itemId, quantity })) };
  });
  const pending = player.mapProgress.pendingSecretEncounter;
  const current = player.mapProgress.currentMapNodeId;
  const [view, setView] = useState<'atlas' | 'city' | 'tower' | 'arena' | 'xuanlu' | 'dailyRealms'>('atlas'),
    [selected, setSelected] = useState<string>(() => pending?.realmId ?? current),
    [openedPath, setOpenedPath] = useState<SecretRealmConfig | null>(null),
    [notice, setNotice] = useActionNotice<React.ReactNode>(''),
    [sweepLoot, setSweepLoot] = useState<SweepLoot | null>(null),
    [preview, setPreview] = useState(''),
    [expeditionId, setExpeditionId] = useState<string | null>(null),
    [shopOpen, setShopOpen] = useState(false),
    [appeaseOpen, setAppeaseOpen] = useState(false),
    [encounterOpen, setEncounterOpen] = useState(!!pending),
    [battles, setBattles] = useState<ExploreBattle[]>([]),
    [battleReward, setBattleReward] = useState<MapReward | null>(null),
    [reportKey, setReportKey] = useState(0);
  const currentStatus = getRealmNodeStatus(player, current);
  const activeId =
    getRealmNodeStatus(player, selected) === 'hidden'
      ? currentStatus === 'hidden'
        ? MAP_START_NODE_ID
        : current
      : selected;
  const node = getMapNodeConfig(activeId)!;
  const cfg = getSecretRealmConfig(activeId);
  const locked = getRealmNodeStatus(player, activeId) === 'preview_locked';
  const previous = cfg && SECRET_REALMS[cfg.order - 2];
  const next = cfg && SECRET_REALMS[cfg.order];
  const nextVisible = next && getRealmNodeStatus(player, next.id) !== 'hidden';
  const room = getMudRoomConfig(player.mapProgress.currentRoomId)!;
  const wanderer = getDailyWanderer(player);
  const wandererBook = wanderer && getAlternateGongfa(player, wanderer.trade.itemId);
  const visible = getVisibleRealmNodes(player);
  const nextStop = visible.find(({ id }) => !isRealmNodeCleared(player, id));
  const encounter =
    pending &&
    getSecretEncounter(pending.realmId, pending.encounterId)?.encounter;
  const lastPlayer = useRef(player);
  useEffect(() => {
    const before = lastPlayer.current;
    lastPlayer.current = player;
    if (before.mapProgress.currentMapNodeId !== player.mapProgress.currentMapNodeId) {
      setSelected((id) =>
        id === before.mapProgress.currentMapNodeId
          ? player.mapProgress.currentMapNodeId
          : id,
      );
    }
    const opened = getVisibleRealmNodes(player).find((realm) => {
      const predecessor = SECRET_REALMS[realm.order - 2];
      return (
        realm.status === 'unlocked' &&
        predecessor &&
        !isRealmNodeCleared(before, predecessor.id) &&
        isRealmNodeCleared(player, predecessor.id) &&
        getRealmNodeStatus(before, realm.id) !== 'unlocked'
      );
    });
    // During hydration the store is initialized from a save, not a newly defeated boss.
    if (
      opened &&
      before.mapProgress.currentMapNodeId === player.mapProgress.currentMapNodeId
    )
      setOpenedPath(opened);
  }, [player]);
  useEffect(() => {
    if (pending) {
      setSelected(pending.realmId);
      setView('atlas');
      setEncounterOpen(true);
    }
  }, [pending?.instanceId, pending?.realmId]);
  // 历练结果的飘字、战报与奇遇弹窗（云端回执的战报由全局天道回执统一呈现）。
  const presentDetail = useRef<(d: ExploreDetail) => void>(() => undefined);
  presentDetail.current = (d) => {
    if (d.domination) floatText('气势碾压', 'gold');
    if (d.reward.spiritStones)
      floatText(`灵石 +${formatGameNumber(d.reward.spiritStones)}`, 'gold');
    if (d.reward.items.length)
      floatText(
        `藏物入戒 · ${d.reward.items.reduce((s, i) => s + i.quantity, 0)} 件`,
        'jade',
      );
    if (d.chain?.completed) floatText('奇遇链圆满 · 下一品装备入戒', 'gold');
    if (d.setback && d.kind !== 'retreat')
      floatText(`负伤 · 退回 ${d.setback.toExploration}/${MAP_CONFIG.explorationMax}`, 'cinnabar');
    if (d.battles.length) {
      setBattles(d.battles);
      setBattleReward(d.reward);
      setReportKey((k) => k + 1);
    }
    if (d.pending) {
      setSelected(d.pending.realmId);
      setEncounterOpen(true);
    }
  };
  useEffect(() => {
    const receive = (event: Event) => {
      const { actionResults, version } = (event as CustomEvent<SyncResponse>).detail;
      if (!seenLootVersions.current.has(version)) {
        seenLootVersions.current.add(version);
        for (const result of actionResults) {
          if (typeof result !== 'object' || result === null || !('staminaSpent' in result) || !('reward' in result)) continue;
          const reward = result.reward as MapReward;
          if (reward && Number.isSafeInteger(reward.spiritStones) && reward.spiritStones >= 0)
            addJourneyLoot({ spiritStones: reward.spiritStones, items: explorationLoot(result) });
        }
      }
      const sweep = actionResults.map(sweepReceipt).find((x) => x);
      if (sweep) { setSweepLoot(sweep); return; }
      const items = actionResults.flatMap(explorationLoot);
      if (items.length) setNotice(<>藏物入戒 · <RewardItems items={items} /></>);
    };
    window.addEventListener('xianxia-sync-results', receive);
    return () => window.removeEventListener('xianxia-sync-results', receive);
  }, []);
  const run = async (command: MapCommand) => {
    const r = await settledLocalAction(act(command));
    if (r.pending) { setNotice(''); return r; }
    if (r.ok && r.detail) addJourneyLoot(r.detail.reward);
    const loot = r.detail?.reward.items;
    if (command.type === 'sweep' && r.ok && r.detail) {
      const d = r.detail;
      setSweepLoot({ realmName: getSecretRealmConfig(command.realmId)?.name, times: command.times,
        staminaSpent: d.staminaSpent, reward: d.reward, bestiarySightings:d.bestiarySightings });
      setNotice(`${r.message} · 藏物 ${d.reward.items.reduce((n, i) => n + i.quantity, 0)} 件`);
    } else setNotice(loot?.length
      ? <>{r.message} · <RewardItems items={loot} /></>
      : r.message);
    if (r.ok) {
      // 一键历练由结算单统一呈现，不再叠加飘字。
      if (command.type === 'sweep' && r.detail) {
        // 结算单已展示灵石与藏物。
      } else if (r.detail) {
        presentDetail.current(r.detail);
      } else floatText(r.message, 'jade');
    }
    return r;
  };
  const travel = async (id: string) => {
    if (current !== id && !(await run({ type: 'travel', nodeId: id })).ok) return;
    setSelected(id);
    setOpenedPath((path) => (path?.id === id ? null : path));
    const destination = getMapNodeConfig(id);
    if (destination?.kind === 'city') setView('city');
    else if (destination?.kind === 'trial') setView(id === 'xuanlu' ? 'xuanlu' : id === 'wending' ? 'tower' : 'arena');
    else if (destination?.kind === 'sect') setTab('sect');
  };
  const sect = node.kind === 'sect' ? getSectConfig(node.id) : undefined;
  if(view==='dailyRealms')return <SecretRealms onBack={()=>setView('atlas')}/>;
  if(view==='tower')return <TrialSanctuary kind="tower" onBack={()=>setView('atlas')}/>;
  if(view==='xuanlu')return <XuanluRealm onBack={()=>setView('atlas')}/>;
  return (
    <>
      <header className="atlas-header">
        <GameBackButton
          ref={backRef}
          label={view === 'atlas' ? '返回大厅' : '返回舆图'}
          onClick={() => (view === 'atlas' ? setTab('cultivate') : setView('atlas'))}
        />
        {view !== 'atlas' && (
          <GameBackButton className="atlas-home" onClick={() => setTab('cultivate')} />
        )}
        <h1>川国修仙录 · 山河舆图</h1>
        <div className="atlas-stamina" aria-label="远行资源">
          <span>灵石 <strong><GameNumber value={resourceUnits(player.resources.spiritStone)} /></strong></span>
          <span>
            当日精力{' '}
            <strong>
              {player.stamina.current}/{player.stamina.dailyMax}
            </strong>
          </span>
          <span>
            扫荡令{' '}
            <strong>
              {countUnlockedItem(player, 'map_token')} 枚
            </strong>
          </span>
        </div>
      </header>
      <main
        className={`map-page atlas-content${view === 'atlas' ? ' is-atlas' : ' space-y-5'}`}
      >
        {view === 'atlas' && (
          <>
            <section className="atlas-masthead" aria-label="天川行旅概况">
              <div className="atlas-title">
                <span className="atlas-title-stamp" aria-hidden="true">
                  天<br />川
                </span>
                <div>
                  <h2>天川山河卷</h2>
                  <p>山河初展 · 仙途渐开</p>
                </div>
              </div>
              <dl className="atlas-summary">
                <div>
                  <dt>当前所在</dt>
                  <dd>{getMapNodeConfig(current)?.name}</dd>
                </div>
                <div>
                  <dt>下一程</dt>
                  <dd>{nextStop?.name ?? '行遍天川'}</dd>
                </div>
                <div>
                  <dt>已访历练之地</dt>
                  <dd>
                    {player.mapProgress.visitedRealmIds.length}/{MAP_CONFIG.realms.length}{' '}
                    处
                  </dd>
                </div>
              </dl>
            </section>
            <div className="atlas-layout">
              <div className="atlas-stage">
                {openedPath && getRealmNodeStatus(player, openedPath.id) === 'unlocked' && (
                  <div className="atlas-opened" role="status">
                    <span>山路已通 · {openedPath.name}</span>
                    <SealButton onClick={() => travel(openedPath.id)}>启程</SealButton>
                  </div>
                )}
                <ScrollAtlas
                  key={current}
                  onDailyRealms={()=>setView('dailyRealms')}
                  player={player}
                  selected={activeId}
                  onSelect={(id) => {
                    setSelected(id);
                    setNotice('');
                  }}
                />
              </div>
              <ScrollCard className="atlas-itinerary" variant="jade">
                <p className="atlas-kicker">行程笺</p>
                <div className="atlas-itinerary-heading">
                  <div>
                    <p>
                      {node.kind === 'sect'
                        ? '川国六派'
                        : node.kind === 'secret'
                          ? '历练之地'
                          : node.kind === 'city'
                            ? '天川城邑'
                            : '川国试炼'}
                    </p>
                    <h2>{node.name}</h2>
                  </div>
                  <AtlasSeal node={node} locked={locked} />
                </div>

                {pending && !encounterOpen && (
                  <SealButton variant="gold" onClick={() => setEncounterOpen(true)}>
                    秘境传讯 · 继续抉择
                  </SealButton>
                )}
                {cfg ? (
                  <ItineraryRealm
                    cfg={cfg}
                    player={player}
                    locked={locked}
                    previous={previous}
                    next={nextVisible ? next : undefined}
                    hasNext={!!next}
                    pending={!!pending}
                    onTravel={travel}
                    onExpedition={() => { setNotice(''); setExpeditionId(cfg.id); }}
                    onAction={run}
                  />
                ) : sect ? (
                  <SectItinerary
                    key={sect.id}
                    player={player}
                    sect={sect}
                    onReturn={() => travel(sect.id)}
                  />
                ) : (
                  <>
                    <p className="mud-flavor">{node.preview}</p>
                    {node.kind !== 'city' && <div className="atlas-panel-actions">
                      <SealButton variant="jade" onClick={() => travel(node.id)}>
                        {`进入${node.name}`}
                      </SealButton>
                    </div>}
                  </>
                )}
              </ScrollCard>
            </div>
          </>
        )}
        {view !== 'atlas' && (
          <div className="game-page-title">
            <h2>{view === 'city' ? '天川主城' : '论剑台'}</h2>

          </div>
        )}
        {view === 'arena' && <TrialPanel kind={view} />}
        {view === 'city' && (
          <>
            <ScrollCard variant="jade">
              <h2 className="sect-subtitle">五街问路</h2>
              <nav className="mud-cross" aria-label="天川十字街区">
                {MAP_CONFIG.rooms.map((r) => {
                  const current = r.id === room.id,
                    connected = Object.values(room.links).includes(r.id);
                  return (
                    <SealButton
                      key={r.id}
                      className="mud-room"
                      variant={current ? 'gold' : connected ? 'jade' : 'ink'}
                      style={{ gridColumn: r.col + 1, gridRow: r.row + 1 }}
                      aria-current={current ? 'location' : undefined}
                      disabled={current || !connected}
                      aria-label={`前往${r.name}`}
                      onClick={() => run({ type: 'move', roomId: r.id })}
                    >
                      {r.name}
                      {current && <small>当前位置</small>}
                    </SealButton>
                  );
                })}
              </nav>
              <p className="sect-intro">只可沿相邻街路移动，回到商盟大门可转向其余街区。</p>
            </ScrollCard>
            <ScrollCard>
              <h2 className="sect-subtitle">{room.name}</h2>
              <p className="mud-flavor">{room.text}</p>
              <ul className="mud-npcs">
                {room.npcs.map((n) => (
                  <li key={n.name}>
                    <h3>{n.name}</h3>
                    <p className="sect-intro">{n.text}</p>
                    <SealButton
                      variant="jade"
                      onClick={() => {
                        if (n.action === 'shop') setShopOpen(true);
                        else if (n.action === 'appease') setAppeaseOpen(true);
                        else if (n.action === 'inventory') setTab('bag');
                        else if (n.action === 'sect') setTab('sect');
                        else if (room.id === 'ruins')
                          document
                            .getElementById('portal-place')
                            ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                        else setPreview(n.text);
                      }}
                    >
                      与{n.name}交谈
                    </SealButton>
                  </li>
                ))}
              </ul>
            </ScrollCard>
            {(room.id === 'gate' || room.id === 'market') && <FairPanel />}
            {room.id === 'ruins' && (
              <div id="portal-place">
                <PortalPanel />
              </div>
            )}
            {wanderer && (
              <ScrollCard variant="gold">
                <div className="game-page-title">
                  <h2>{wanderer.name}</h2>
                  <SealBadge variant="gold">每日云游散修</SealBadge>
                </div>
                <p className="sect-intro">
                  今日驻足：{getMudRoomConfig(wanderer.roomId)?.name}。{wanderer.text}
                </p>
                <div className="map-action-row">
                  <SealButton
                    variant="jade"
                    disabled={
                      room.id !== wanderer.roomId ||
                      player.mapProgress.wandererGiftDay === player.stamina.lastResetDayKey
                    }
                    onClick={() => run({ type: 'wandererGift' })}
                  >
                    {player.mapProgress.wandererGiftDay === player.stamina.lastResetDayKey
                      ? '今日见闻已叙'
                      : '交换今日见闻'}
                  </SealButton>
                  {isItemForSale(wanderer.trade.itemId) && <SealButton
                    variant="gold"
                    disabled={
                      room.id !== wanderer.roomId ||
                      player.mapProgress.wandererTradeDay ===
                        player.stamina.lastResetDayKey ||
                      (!!wandererBook && !wandererBook.eligible) ||
                      player.resources.spiritStone < unitsPrice(wanderer.trade.price)
                    }
                    onClick={() => run({ type: 'wandererTrade', inheritance: getGongfaOfferQuote(player, wanderer.trade.itemId) })}
                  >
                    散修特价 · {wandererBook && !wandererBook.itemId ? '拜入宗门后可见传承' : <>
                      <ItemName itemId={wandererBook?.itemId ?? wanderer.trade.itemId} /> <ItemGrade itemId={wandererBook?.itemId ?? wanderer.trade.itemId} />
                    </>} ·{' '}
                    <GameNumber value={wanderer.trade.price} suffix=" 灵石" />
                  </SealButton>}
                </div>
              </ScrollCard>
            )}
          </>
        )}
        <ScrollModal open={shopOpen} title="百宝坊市" onClose={() => setShopOpen(false)}>
          <p className="sect-intro">商盟通用货物，以灵石购入。</p>

          <ul className="map-city-goods">
            {MAP_CONFIG.cityShop.map((g) => {
              const alternate = getAlternateGongfa(player, g.itemId);
              const itemId = alternate?.itemId ?? g.itemId;
              return (
              <li key={g.itemId}>
                <div>
                  <h3>{alternate && !alternate.itemId ? '拜入宗门后可见传承' : <><ItemName itemId={itemId} /> <ItemGrade itemId={itemId} /></>}</h3>
                  <p>
                    <GameNumber value={g.price} suffix=" 灵石" />{alternate?.itemId && !alternate.eligible && <> · <RealmLabel realmId={alternate.realmGate} />解锁</>}
                  </p>
                </div>
                <SealButton
                  variant="jade"
                  disabled={player.resources.spiritStone < unitsPrice(g.price) || (!!alternate && !alternate.eligible)}
                  aria-label={`购买${getItemConfig(itemId)?.name ?? '宗门传承'}`}
                  onClick={() => run({ type: 'cityBuy', itemId, inheritance: getGongfaOfferQuote(player, g.itemId) })}
                >
                  购入
                </SealButton>
              </li>
              );
            })}
          </ul>
        </ScrollModal>
        <ScrollModal
          open={appeaseOpen}
          title="商盟解怨"
          onClose={() => setAppeaseOpen(false)}
        >
          <p className="sect-intro">
            仇恨坊市价格 {SECT_RULE_LABELS.hostileMultiplier}，核心禁售。赔罪或
            <RealmLabel realmId={SECT_CONFIG.intimidationRealm}>{SECT_RULE_LABELS.intimidationRealmName}</RealmLabel>威慑可恢复中立。
          </p>

          <ul className="map-relations">
            {SECTS.map((s) => (
              <li key={s.id}>
                <div>
                  <strong>{s.name}</strong>
                  <SealBadge
                    variant={
                      player.sect.sectRelations[s.id] === 'hostile' ? 'cinnabar' : 'jade'
                    }
                  >
                    {player.sect.sectRelations[s.id] === 'hostile'
                      ? '仇恨'
                      : player.sect.sectRelations[s.id] === 'friendly'
                        ? '友善'
                        : '中立'}
                  </SealBadge>
                </div>
                {player.sect.sectRelations[s.id] === 'hostile' && (
                  <div className="map-action-row">
                    <SealButton
                      variant="gold"
                      disabled={
                        player.resources.spiritStone <
                        unitsPrice(SECT_CONFIG.appeasementSpiritStones)
                      }
                      aria-label={`赔罪${s.name}`}
                      onClick={() =>
                        run({ type: 'appease', sectId: s.id, method: 'compensation' })
                      }
                    >
                      赔罪 ·{' '}
                      <GameNumber
                        value={SECT_CONFIG.appeasementSpiritStones}
                        suffix=" 灵石"
                      />
                    </SealButton>
                    <SealButton
                      variant="ink"
                      disabled={!realmMeets(player, SECT_CONFIG.intimidationRealm)}
                      aria-label={`威慑${s.name}`}
                      onClick={() =>
                        run({ type: 'appease', sectId: s.id, method: 'intimidation' })
                      }
                    >
                      <RealmLabel realmId={SECT_CONFIG.intimidationRealm}>{SECT_RULE_LABELS.intimidationRealmName}</RealmLabel>威慑
                    </SealButton>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </ScrollModal>
        <ScrollModal open={!!preview} title="川国传闻" onClose={() => setPreview('')}>
          <p className="mud-flavor">{preview}</p>
        </ScrollModal>
        <ExpeditionModal
          cfg={expeditionId ? getSecretRealmConfig(expeditionId) ?? null : null}
          player={player} onClose={() => setExpeditionId(null)} onAction={run}
          loot={journeyLoot} notice={notice} onEncounter={() => setEncounterOpen(true)}
        />
        <ScrollModal
          open={encounterOpen && !!encounter}
          title={encounter?.title ?? '秘境奇遇'}
          onClose={() => setEncounterOpen(false)}
        >
          <EncounterBody player={player} notice={notice} onChoose={async (i) => {
            if ((await run({ type: 'choice', choiceIndex: i })).ok) setEncounterOpen(false);
          }} />
        </ScrollModal>
        <SweepLootModal loot={sweepLoot} onClose={() => setSweepLoot(null)} />
        <BattleReportModal
          key={reportKey}
          report={battles[0]?.report ?? null}
          title={battles[0]?.title ?? '历练战报'}
          scene={{ id: `map.${battles[0]?.realmId ?? selected}`, kind: battles[0]?.kind === 'elite' ? 'boss' : battles[0]?.kind ?? 'battle' }}
          reward={battles.length === 1 ? battleReward : null}
          settlementNote="历练结果已结算，回放不会重复发放奖励。"
          onClose={() => {
            setBattles((q) => q.slice(1));
            setReportKey((k) => k + 1);
          }}
        />
      </main>
    </>
  );
}

function ItineraryRealm({
  cfg,
  player,
  locked,
  previous,
  pending,
  next,
  hasNext,
  onAction,
  onTravel,
  onExpedition,
}: {
  cfg: SecretRealmConfig;
  player: PlayerState;
  locked: boolean;
  previous: SecretRealmConfig | undefined;
  pending: boolean;
  next?: SecretRealmConfig;
  hasNext: boolean;
  onAction: (command: MapCommand) => Promise<MapFeedback>;
  onTravel: (id: string) => void;
  onExpedition: () => void;
}) {
  const { id } = cfg;
  const progress = player.mapProgress.realms[id];
  const atDestination = player.mapProgress.currentMapNodeId === id;
  const cleared = isRealmNodeCleared(player, id);
  const step = getExpeditionStep(player, id);
  const maximum = MAP_CONFIG.explorationMax;
  const cost = MAP_CONFIG.exploreCost;
  const remaining = getRemainingRealmRuns(player, id);
  const sweepRemaining=getRemainingRealmSweeps(player,id);
  const [autoSellEquipment, setAutoSellEquipment] = useState(false);
  const availableRuns = Math.min(sweepRemaining,countUnlockedItem(player,'map_token'));
  const drops = [...new Set(cfg.drops.items.map(({ itemId }) => itemId))].slice(0, 3);
  const chapters = [
    ...(previous
      ? [
          {
            label: `前置副本：${previous.name} ${player.mapProgress.realms[previous.id].exploration}/${maximum}`,
            met: isRealmNodeCleared(player, previous.id),
            kind: 'previous',
          },
        ]
      : []),
    {
      label: `推荐境界：${requirementLabel(cfg)}`,
      met: meetsRealmNodeRequirement(player, cfg),
      kind: 'realm',
    },
  ];
  return (
    <>
      <div className="atlas-tags">
        <SealBadge variant="ink"><RealmLabel realmId={cfg.requiredRealm}>{requirementLabel(cfg)}</RealmLabel></SealBadge>
        <SealBadge variant={locked ? 'ink' : 'jade'}>
          {locked ? '尚未解锁' : atDestination ? '当前所在' : '已解锁'}
        </SealBadge>
      </div>
      <p className="mud-flavor">{cfg.text}</p>
      <div className="atlas-progress">
        {cleared ? (
          <JadeProgressBar
            label="探索开路进度"
            ratio={1}
            valueText={`${maximum} / ${maximum}`}
          />
        ) : (
          <ExpeditionTrack player={player} realmId={id} />
        )}
        <p className="sect-intro">
          {cleared
            ? '已通关，可扫荡或开启自动历练。'
            : '三段开荒：每段末有精英或守关拦路，段内气血不回满；败退或回城都回到段首。'}
        </p>
        <p className="atlas-daily">
          <strong>{cleared?'今日扫荡':'今日开荒'}</strong>
          <span>
            今日 {cleared?PROGRESSION.mapSweepDailyLimit-sweepRemaining:MAP_CONFIG.dailyRunLimit-remaining} / {cleared?PROGRESSION.mapSweepDailyLimit:MAP_CONFIG.dailyRunLimit} 次
          </span>
        </p>
        <p className="sect-intro atlas-loot">
          主要产出 · <GameNumber value={cfg.drops.spiritStoneMin} />–
          <GameNumber value={cfg.drops.spiritStoneMax} suffix=" 灵石" />
          {drops.map((itemId, index) => <span key={itemId}>{index === 0 ? ' · ' : '、'}<ItemName itemId={itemId} /></span>)}
        </p>
      </div>
      <div className="map-chests">
        {MAP_CONFIG.milestones.map((m) => {
          const claimed = progress.claimedMilestones.includes(m);
          const available =
            !locked && progress.exploration >= m && (m !== maximum || cleared);
          const percent = Math.round((m / maximum) * 100);
          return (
            <SealButton
              key={m}
              variant={claimed ? 'ink' : 'gold'}
              disabled={claimed || !available}
              aria-label={`领取${percent}%宝箱`}
              onClick={() => onAction({ type: 'chest', realmId: id, milestone: m })}
            >
              {percent}%{' '}
              <small>{claimed ? '已领取' : available ? '开启宝箱' : '尚未解锁'}</small>
            </SealButton>
          );
        })}
      </div>
      {hasNext && !locked && (
        <aside className="atlas-next">
          <strong>下一程</strong>
          {next ? (
            <>
              <p>{next.name}</p>
              <small>
                达<RealmLabel realmId={next.requiredRealm}>{requirementLabel(next)}</RealmLabel> · 通关{cfg.name}
              </small>
            </>
          ) : (
            <p>前路隐于云雾，且先探明此地。</p>
          )}
        </aside>
      )}
      {locked && (
        <ul className="atlas-requirements" aria-label="解锁条件">
          {chapters.map(({ label, met, kind }) => (
            <li key={label}>
              <span>{kind === 'realm'
                ? <>推荐境界：<RealmLabel realmId={cfg.requiredRealm}>{requirementLabel(cfg)}</RealmLabel></>
                : label}</span>
              <SealBadge variant={met ? 'jade' : 'ink'}>
                {met ? '已达成' : '未达成'}
              </SealBadge>
            </li>
          ))}
        </ul>
      )}
      <div className="atlas-panel-actions">
        {locked ? (
          <SealButton
            variant="jade"
            onClick={() => onTravel(previous?.id ?? MAP_START_NODE_ID)}
          >
            前往{previous?.name ?? '天川主城'}
          </SealButton>
        ) : !atDestination ? (
          <SealButton variant="jade" onClick={() => onTravel(id)}>
            前往此处
          </SealButton>
        ) : (
          <>
            {remaining === 0 && <p className="sect-intro">今日在此的历练次数已用尽。</p>}
            {step && (
              <SealButton variant="jade" onClick={onExpedition}>
                {progress.exploration > 0 ? '继续山中历练' : '进入山中历练'}
              </SealButton>
            )}
            {cleared && (
              <><p className="atlas-cost">地图扫荡令 {countUnlockedItem(player,'map_token')} 枚 · 每次消耗1枚 · 每日每图30次</p>
              <label className="atlas-cost"><input type="checkbox" checked={autoSellEquipment} disabled={pending} onChange={event => setAutoSellEquipment(event.target.checked)} /> 自动出售本次扫荡装备</label>
              {autoSellEquipment && <p className="atlas-cost">按商店售价出售，灵石计入扫荡奖励。</p>}
              <div className="map-action-row">
                {MAP_CONFIG.sweepPresets.map((n) => (
                  <SealButton
                    key={n}
                    variant="ink"
                    disabled={pending || availableRuns < n}
                    onClick={() => onAction({ type: 'sweep', realmId: id, times: n, autoSellEquipment })}
                  >
                    扫荡 ×{n}
                  </SealButton>
                ))}
                <SealButton
                  variant="jade"
                  disabled={pending || availableRuns < 1}
                  onClick={() =>
                    onAction({ type: 'sweep', realmId: id, times: availableRuns, autoSellEquipment })
                  }
                >
                  扫荡 · 全部
                </SealButton>
              </div><AutoExpedition key={id} realmId={id}/></>
            )}
          </>
        )}
        {!locked && (
          <p className="atlas-cost">
            {cleared?'自动历练':'开荒'}每次消耗 {cost} 精力 · 当前 {player.stamina.current}/{player.stamina.dailyMax}
          </p>
        )}
      </div>
    </>
  );
}
