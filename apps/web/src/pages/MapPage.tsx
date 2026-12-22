import { usePageScene } from '../components/game/PageTransition';
import { FISHING, fishingUnlocked, mapSandItems, SAND_YIELD, type RealmId } from '@xianxia/shared';
import { useMusicScene } from '../music/backgroundMusic';
import { syncClient } from '../services/syncClient';
import { confirmProgressionAction } from '../services/confirmedProgression';
import { explorationSettlement } from '../lib/battleSettlement';
import { GameChoice, GameSelect } from '../components/game/GameFields';
import { GameButton } from '../components/game/GameButton';
import { TravelEntry } from '../components/travel/CloudTravel';
import { PhoneScrollArea, DesktopScrollArea, usePhone } from '../components/phone/PhonePages';
import { PhonePanel } from '../components/phone/PhonePanel';
import {Tianchuan} from '../components/map/Tianchuan';
import {SecretRealms} from '../components/secret-realms/SecretRealms';
import {AutoExpedition} from '../components/map/AutoExpedition';
import {XuanluRealm} from '../components/events/XuanluRealm';
import { useActionNotice } from '../components/game/ActionNotice';
import {TrialSanctuary} from '../components/events/TrialSanctuary';
import { ExpeditionModal } from '../components/map/ExpeditionModal';
import { ItemName, RealmLabel } from '../components/game/RealmGrade';
import { ScrollAtlas, atlasDestinations } from '../components/map/ScrollAtlas';
import { AtlasSeal } from '../components/map/AtlasSeal';
import { SectItinerary } from '../components/map/SectItinerary';
import { SweepLootModal, type SweepLoot } from '../components/map/SweepLootModal';
import { EncounterBody, ExpeditionTrack } from '../components/map/ExpeditionPanel';
import './atlas.css';
import { formatGameNumber } from '../utils/formatNumber';
import { GameNumber } from '../components/game/GameNumber';
import { SwordArena } from '../components/events/SwordArena';
import { FishingGame } from '../components/fishing/FishingGame';
import { FishingItinerary } from '../components/fishing/FishingItinerary';
import { GameBackButton } from '../components/game/GameBackButton';
import { useEffect, useRef, useState, type Ref } from 'react';
import {
  MAP_CONFIG, resourceUnits, requiresImmediateSync,
  isMonsterId,
  MAP_START_NODE_ID,
  getMapNodeConfig,
  getRealmNodeStatus,
  getVisibleRealmNodes,
  getRemainingRealmRuns, getSweepBonus, getRemainingRealmSweeps, countUnlockedItem, PROGRESSION,
  meetsRealmNodeRequirement,
  isRealmNodeCleared,
  getSectConfig,
  type SecretRealmConfig,
  SECRET_REALMS,
  getSecretRealmConfig,
  getSecretEncounter,
  getItemConfig,
  getRealmConfig, dailyRealmsUnlocked, TRIAL_CONFIG, realmMeets,
  type MapReward,
  type ExploreDetail,
  type SyncResponse,
  TIANCHUAN,
  getExpeditionStep,
  type PlayerState,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type MapCommand, type MapFeedback } from '../stores/gameStore';
import { isBackgroundReceipt, useBattleScene } from '../services/receiptClaims';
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

// 每日秘境、玄炉等也会返回奖励，只处理普通历练的结构化回执。
function isExploration(value: unknown): value is ExploreDetail {
  return !!value && typeof value === 'object' && 'battles' in value && Array.isArray(value.battles) &&
    'staminaSpent' in value && 'reward' in value && 'kind' in value;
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
  const times = (value as { times?: unknown }).times;
  return { times: typeof times === 'number' && Number.isSafeInteger(times) && times > 0 ? times : Math.round(spent / MAP_CONFIG.exploreCost), staminaSpent: spent, reward: { spiritStones: stones, items }, bestiarySightings };
}

export function MapPage({ backRef, returnAlchemy }: { backRef: Ref<HTMLButtonElement>; returnAlchemy?: () => void }) {
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.mapAction),
    setTab = useGameStore((s) => s.setActiveTab);
  const phone = usePhone();
  const [itinerary, setItinerary] = useState(false);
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
  const [artifactSource] = useState(()=>dailyRealmsUnlocked(player) && !pending ? useGameStore.getState().artifactSource : undefined);
  useEffect(()=>{ if(artifactSource)useGameStore.setState({artifactSource:undefined}); },[artifactSource]);
  const [fishingEntry] = useState(()=>!!useGameStore.getState().fishingEntry && fishingUnlocked(player));
  useEffect(()=>{ if(fishingEntry)useGameStore.setState({fishingEntry:undefined}); },[fishingEntry]);
  const [view, setView] = useState<'atlas' | 'city' | 'tower' | 'arena' | 'xuanlu' | 'dailyRealms' | 'fishing'>(artifactSource?'dailyRealms':fishingEntry?'fishing':'atlas'),
    [selected, setSelected] = useState<string>(() => pending?.realmId ?? current),
    [openedPath, setOpenedPath] = useState<SecretRealmConfig | null>(null),
    [notice, setNotice] = useActionNotice<React.ReactNode>(''),
    [sweepLoot, setSweepLoot] = useState<SweepLoot | null>(null),
    [expeditionId, setExpeditionId] = useState<string | null>(null),
    [encounterOpen, setEncounterOpen] = useState(!!pending),
    [battleDetail, setBattleDetail] = useState<ExploreDetail | null>(null);
  const battles = battleDetail?.battles ?? [];
  const finalBattle = battles.length === 1 ? battleDetail : null;
  useMusicScene(view !== 'atlas' && view !== 'city' && view !== 'fishing' && 'battle');
  useBattleScene(`${view}:${expeditionId}:${selected}`);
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
  const visible = getVisibleRealmNodes(player);
  const cityDone = player.mapProgress.tianchuanCleared ?? 0;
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
  // 历练结果的飘字、战报与奇遇弹窗（云端回执的战报由全局天道回执统一呈现）。
  const presentDetail = useRef<(d: ExploreDetail) => void>(() => undefined);
  presentDetail.current = (d) => {
    if (d.battles.length) {
      setBattleDetail(d);
    } else {
      if (d.reputationGained) floatText('声望 +'+d.reputationGained,'gold');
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
    }
    if (d.pending) {
      setSelected(d.pending.realmId);
      setEncounterOpen(true);
    }
  };
  useEffect(() => {
    const receive = (event: Event) => {
      const response = (event as CustomEvent<SyncResponse>).detail;
      const { version } = response;
      const actionResults = response.actionResults.filter(isExploration);
      if (!actionResults.length) return;
      const background = isBackgroundReceipt(response);
      if (!seenLootVersions.current.has(version)) {
        seenLootVersions.current.add(version);
        for (const result of actionResults) {
          if (!background && !result.battles.length && result.reputationGained > 0)
            floatText('声望 +'+result.reputationGained,'gold');
          const reward = result.reward;
          if (reward && Number.isSafeInteger(reward.spiritStones) && reward.spiritStones >= 0)
            addJourneyLoot({ spiritStones: reward.spiritStones, items: explorationLoot(result) });
        }
      }
      if (background) return;
      const next = response.state.mapProgress.pendingSecretEncounter;
      if (next && actionResults.some(result => result.pending)) {
        setSelected(next.realmId);
        setEncounterOpen(true);
      }
      const sweep = actionResults.map(sweepReceipt).find((x) => x);
      if (sweep) { setSweepLoot(sweep); return; }
      const items = actionResults.flatMap(result => result.battles.length ? [] : explorationLoot(result));
      if (items.length) setNotice(<>藏物入戒 · <RewardItems items={items} /></>);
    };
    window.addEventListener('xianxia-sync-results', receive);
    return () => window.removeEventListener('xianxia-sync-results', receive);
  }, []);
  const run = async (command: MapCommand) => {
    if (requiresImmediateSync({kind:'map',command})) {
      const generation = syncClient.getSnapshot().generation;
      const { feedback, confirmed } = await confirmProgressionAction(() => act(command));
      if (!confirmed && generation === syncClient.getSnapshot().generation) setNotice(feedback.message);
      return { ok:confirmed, message:feedback.message };
    }
    const r = await settledLocalAction(act(command));
    if (r.pending) { setNotice(''); return r; }
    if (r.ok && r.detail) addJourneyLoot(r.detail.reward);
    const loot = r.detail?.reward.items;
    if (command.type === 'sweep' && r.ok && r.detail) {
      const d = r.detail;
      setSweepLoot({ realmName: getSecretRealmConfig(command.realmId)?.name, times: command.times,
        staminaSpent: d.staminaSpent, reward: d.reward, bestiarySightings:d.bestiarySightings });
      setNotice(`${r.message} · 藏物 ${d.reward.items.reduce((n, i) => n + i.quantity, 0)} 件`);
    } else if (!r.detail?.battles.length) setNotice(loot?.length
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
  // 位置和教学在本地确定性重放，下一次行动再携带这些指令一起核对。
  const openDailyRealms = () => {
    if (!dailyRealmsUnlocked(player)) return setNotice('请修炼至筑基后期后再来。');
    setView('dailyRealms');
  };
  const travel = async (id: string) => {
    if (getMapNodeConfig(id)?.kind === 'trial') {
      const required = id === 'xuanlu' ? 'foundation' : TRIAL_CONFIG[id === 'wending' ? 'tower' : 'arena'].requiredRealm;
      if (!realmMeets(player, required)) {
        setNotice(`请修炼至${getRealmConfig(required).name}初期后再来。`);
        return;
      }
    }
    if (getMapNodeConfig(id)?.kind === 'leisure' && !fishingUnlocked(player)) {
      setNotice(`请修炼至${getRealmConfig(FISHING.requiredRealm as RealmId).name}初期后再来。`);
      return;
    }
    if (current !== id && !(await run({ type: 'travel', nodeId: id })).ok) return;
    setSelected(id);
    setOpenedPath((path) => (path?.id === id ? null : path));
    const destination = getMapNodeConfig(id);
    if (destination?.kind !== 'secret') setItinerary(false);
    if (destination?.kind === 'city') {
      setView('city');
    } else if (destination?.kind === 'trial') {
      setView(id === 'xuanlu' ? 'xuanlu' : id === 'wending' ? 'tower' : 'arena');
    } else if (destination?.kind === 'leisure') setView('fishing');
    else if (destination?.kind === 'sect') setTab('sect');
  };
  const sect = node.kind === 'sect' && player.mapProgress.lessons?.includes('sect') ? getSectConfig(node.id) : undefined;
  usePageScene(view === 'atlas' ? '' : view);
  if(view==='dailyRealms')return <SecretRealms initialId={artifactSource} onBack={()=>setView('atlas')}/>;
  if(view==='fishing')return <FishingGame backLabel={fishingEntry?'返回大厅':undefined} onBack={()=>fishingEntry?setTab('cultivate'):setView('atlas')}/>;
  if(view==='arena')return <SwordArena onBack={()=>setView('atlas')}/>;
  if(view==='tower')return <TrialSanctuary kind="tower" onBack={()=>setView('atlas')}/>;
  if(view==='xuanlu')return <XuanluRealm onBack={()=>setView('atlas')}/>;
  return (
    <>
      <header className="atlas-header">
        <GameBackButton
          ref={backRef}
          label={view === 'atlas' ? (returnAlchemy ? '返回丹堂' : '返回大厅') : '返回舆图'}
          onClick={() => (view === 'atlas' ? (returnAlchemy ? returnAlchemy() : setTab('cultivate')) : setView('atlas'))}
        />
        <h1>{phone ? '山河舆图' : '凡人修行路 · 山河舆图'}</h1>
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
                <div className="atlas-location">
                  <dt>当前所在</dt>
                  <dd>{getMapNodeConfig(current)?.name}</dd>
                  <TravelEntry />
                </div>
                <div>
                  <dt>下一程</dt>
                  <dd>{cityDone < TIANCHUAN.stages.length ? '天川主城' : nextStop?.name ?? '行遍天川'}</dd>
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
                  onDailyRealms={openDailyRealms}
                  player={player}
                  selected={activeId}
                  onSelect={(id) => {
                    setSelected(id);
                    if (phone) setItinerary(true);
                    setNotice('');
                  }}
                />
              </div>
              {phone && <div className="phone-dock atlas-dock">
                <GameButton skin="custom" type="button" onClick={()=>setItinerary(true)}>{node.name} · 行程</GameButton>
                <label>选地点<GameSelect overlay aria-label="选择地图地点" value=""
          onChange={v=>{setSelected(v);setNotice('');setItinerary(true);}}
          options={atlasDestinations(player).map(entry=>({value:entry.id, label:entry.name+(entry.id===current?' · 当前所在':'')}))} /></label>
                <GameButton skin="custom" type="button" onClick={openDailyRealms}>四秘境</GameButton>
              </div>}
              <PhonePanel title={node.name+' · 行程笺'} className="phone-atlas" open={itinerary} onOpenChange={setItinerary}>
              <ScrollCard className="atlas-itinerary" variant="jade">
                <DesktopScrollArea label="行程笺" key={node.id}>
                <p className="atlas-kicker">行程笺</p>
                <div className="atlas-itinerary-heading">
                  <div>
                    <p>
                      {node.kind === 'sect'
                        ? '宗门'
                        : node.kind === 'secret'
                          ? '历练之地'
                          : node.kind === 'city'
                            ? '战斗入门 · 十关'
                            : node.kind === 'leisure'
                              ? '闲趣 · 不耗精力'
                              : '试炼'}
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
                    {node.kind === 'city' && <p>已过 {cityDone} / {TIANCHUAN.stages.length} 关 · 不耗精力</p>}
                    {node.kind === 'leisure' && <FishingItinerary player={player} />}
                    <div className="atlas-panel-actions">
                      <SealButton variant="jade" onClick={() => travel(node.id)}>
                        {`进入${node.name}`}
                      </SealButton>
                    </div>
                  </>
                )}
                </DesktopScrollArea>
              </ScrollCard>
              </PhonePanel>
            </div>
          </>
        )}
        {view === 'city' && <PhoneScrollArea label="天川主城">
          <div className="game-page-title"><h2>天川主城</h2></div>
          <Tianchuan />
        </PhoneScrollArea>}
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
          report={battles[0]?.report ?? null}
          title={battles[0]?.title ?? '历练战报'}
          scene={{ id: battles[0]?.cityId ?? `map.${battles[0]?.realmId ?? selected}`, kind: battles[0]?.kind === 'elite' ? 'boss' : battles[0]?.kind ?? 'battle' }}
          reward={finalBattle?.reward}
          settlementNote={finalBattle ? explorationSettlement(finalBattle) ?? '历练结果已结算，回放不会重复发放奖励。' : undefined}
          onClose={() => setBattleDetail(d => d && d.battles.length > 1 ? { ...d, battles: d.battles.slice(1) } : null)}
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
  const sweepRemaining = getRemainingRealmSweeps(player, id);
  const bonus = getSweepBonus(cfg);
  const used = PROGRESSION.mapSweepDailyLimit - sweepRemaining;
  const interval = PROGRESSION.sweepBonusInterval;
  const nextBonus = used + interval - (used % interval);
  const [autoSellEquipment, setAutoSellEquipment] = useState(false);
  const staminaRuns = Math.floor((player.stamina.current + player.stamina.reserve) / cost);
  const availableRuns = Math.min(sweepRemaining, countUnlockedItem(player, 'map_token'), staminaRuns);
  const sand = mapSandItems(cfg.id, cfg.requiredRealm);
  const drops = [...new Set(cfg.drops.items.map(({ itemId }) => itemId))];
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
  const phone = usePhone();
  // 通关后玩家常回到这里扫荡，优先让次数与行动出现在同一页。
  const showActionsFirst = phone && cleared && atDestination;
  const actions = (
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
            <><p className="atlas-cost">地图扫荡令 {countUnlockedItem(player,'map_token')} 枚 · 每轮 1 枚令、{cost} 点精力 · {staminaRuns ? `可扫 ${availableRuns} 次` : '精力不足'}</p>
            <label className="atlas-cost"><GameChoice type="checkbox" checked={autoSellEquipment} disabled={pending} onChange={event => setAutoSellEquipment(event.target.checked)} /> 自动出售本次扫荡装备</label>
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
          {cleared?'自动历练':'开荒'}每次消耗 {cost} 精力 · 当前 {player.stamina.current}/{player.stamina.dailyMax} · 储备 {player.stamina.reserve}
        </p>
      )}
    </div>
  );
  return (
    <>
      {showActionsFirst && actions}
      <div className="atlas-tags">
        <SealBadge variant="ink"><RealmLabel realmId={cfg.requiredRealm}>{requirementLabel(cfg)}</RealmLabel></SealBadge>
        <SealBadge variant={locked ? 'ink' : 'jade'}>
          {locked ? '尚未解锁' : atDestination ? '当前所在' : '已解锁'}
        </SealBadge>
      </div>
      {!phone && actions}
      {!phone && <p className="mud-flavor">{cfg.text}</p>}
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
          <strong>{cleared?'今日历练':'今日开荒'}</strong>
          <span>
            今日 {cleared?used:MAP_CONFIG.dailyRunLimit-remaining} / {cleared?PROGRESSION.mapSweepDailyLimit:MAP_CONFIG.dailyRunLimit} 次
          </span>
        </p>
        {cleared && bonus.length > 0 && (
          <p className="sect-intro atlas-bonus">
            {sweepRemaining > 0 ? `每 ${interval} 次加赠 · 第 ${nextBonus} 次可得` : '今日历练次数已用尽'}
            {sweepRemaining > 0 && bonus.map(({ itemId, quantity }) =>
              <span key={itemId}> · <ItemName itemId={itemId} /> ×{quantity}</span>)}
            {sweepRemaining > 0 && '（自动历练需获胜）'}
          </p>
        )}
        <p className="sect-intro atlas-loot">
          主要产出 · <GameNumber value={cfg.drops.spiritStoneMin} />–
          <GameNumber value={cfg.drops.spiritStoneMax} suffix=" 灵石" />
          {drops.map((itemId, index) => <span key={itemId}>{index === 0 ? ' · ' : '、'}<ItemName itemId={itemId} /></span>)}
          {sand.length>0&&<span style={{display:'block'}}>胜场另得 {sand.map(({itemId},i)=><span key={itemId}>{i?' 或 ':''}<ItemName itemId={itemId}/></span>)} ×{SAND_YIELD.min}–{SAND_YIELD.max}，精英 ×{SAND_YIELD.elite}，首领 ×{SAND_YIELD.boss}。</span>}
        </p>
      </div>
      {phone && !showActionsFirst && actions}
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
      {phone ? <details className="atlas-story">
        <summary>当地风物</summary>
        <p className="mud-flavor">{cfg.text}</p>
      </details> : null}
    </>
  );
}
