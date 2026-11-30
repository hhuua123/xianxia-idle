import { formatGameNumber } from '../utils/formatNumber';
import { GameNumber } from '../components/game/GameNumber';
import { TrialPanel, FairPanel, PortalPanel } from '../components/events/WorldPanels';
import { GameBackButton } from '../components/game/GameBackButton';
import { useEffect, useState } from 'react';
import {
  MAP_CONFIG,
  SECRET_REALMS,
  SECTS,
  SECT_CONFIG,
  getSecretRealmConfig,
  getMudRoomConfig,
  getDailyWanderer,
  getItemConfig,
  getRealmConfig,
  unitsToMicros as unitsPrice,
  realmMeets,
  resourceUnits,
  type SecretRealmId,
  type SectId,
  type ExploreBattle,
} from '@xianxia/shared';
import { useGameStore, type MapCommand } from '../stores/gameStore';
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
function StaminaHud({ overlay = false }: { overlay?: boolean }) {
  const stamina = useGameStore((s) => s.player.stamina);
  return (
    <ScrollCard
      variant="jade"
      className={`map-stamina-hud ${overlay ? 'map-hud-overlay' : ''}`}
    >
      <div>
        <span>当日精力</span>
        <strong>
          {stamina.current}
          <small>/{stamina.dailyMax}</small>
        </strong>
      </div>
      <div>
        <span>精力储蓄壶</span>
        <strong>
          {stamina.reserve}
          <small>/{stamina.reserveMax}</small>
        </strong>
      </div>
      <p>
        跨日结余{' '}
        {(MAP_CONFIG.stamina.carryNumerator / MAP_CONFIG.stamina.carryDenominator) * 100}% 入壶
      </p>
    </ScrollCard>
  );
}
export function MapPage() {
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.mapAction),
    setTab = useGameStore((s) => s.setActiveTab),
    setNeishi = useGameStore((s) => s.setNeishiView);
  const pending = player.mapProgress.pendingSecretEncounter;
  const [view, setView] = useState<'atlas' | 'city' | 'secret' | 'tower' | 'arena'>(
      pending ? 'secret' : 'atlas',
    ),
    [realmId, setRealmId] = useState<SecretRealmId>(pending?.realmId ?? SECRET_REALMS[0].id),
    [notice, setNotice] = useState(''),
    [preview, setPreview] = useState(''),
    [shopOpen, setShopOpen] = useState(false),
    [appeaseOpen, setAppeaseOpen] = useState(false),
    [encounterOpen, setEncounterOpen] = useState(!!pending),
    [battles, setBattles] = useState<ExploreBattle[]>([]),
    [reportKey, setReportKey] = useState(0);
  const cfg = getSecretRealmConfig(realmId)!,
    progress = player.mapProgress.realms[realmId],
    room = getMudRoomConfig(player.mapProgress.currentRoomId)!,
    wanderer = getDailyWanderer(player),
    total = player.stamina.current + player.stamina.reserve;
  const encounter =
    pending &&
    getSecretRealmConfig(pending.realmId)!.encounters.find((e) => e.id === pending.encounterId);
  // 存档在 App effect 中读入，地图可能先以空初始状态挂载；实例变化时恢复待办弹窗。
  useEffect(() => {
    if (pending) {
      setRealmId(pending.realmId);
      setView('secret');
      setEncounterOpen(true);
    }
  }, [pending?.instanceId, pending?.realmId]);
  const run = (command: MapCommand) => {
    const r = act(command);
    setNotice(r.message);
    if (r.ok) {
      if (r.detail) {
        const d = r.detail;
        if (d.reward.spiritStones)
          floatText(`灵石 +${formatGameNumber(d.reward.spiritStones)}`, 'gold');
        if (d.reward.items.length)
          floatText(
            `藏物入戒 · ${d.reward.items.reduce((s, i) => s + i.quantity, 0)} 件`,
            'jade',
          );
        if (d.lostSpiritStonesMicro)
          floatText(
            `负伤 · 灵石 -${formatGameNumber(resourceUnits(d.lostSpiritStonesMicro))}`,
            'cinnabar',
          );
        if (d.battles.length) {
          setBattles(d.battles);
          setReportKey((k) => k + 1);
        }
        if (d.pending) {
          setRealmId(d.pending.realmId);
          setEncounterOpen(true);
        }
      } else floatText(r.message, 'jade');
    }
    return r;
  };
  const goSecret = (id: SecretRealmId) => {
    setRealmId(id);
    setView('secret');
    setNotice('');
  };
  return (
    <div className="map-page space-y-5">
      <div className="game-page-title">
        <h1>
          {view === 'atlas'
            ? '川国舆图'
            : view === 'city'
              ? '天川主城'
              : view === 'tower'
                ? '问鼎碑'
                : view === 'arena'
                  ? '论剑台'
                  : cfg.name}
        </h1>
        <SealBadge variant="gold">大川修真国</SealBadge>
      </div>
      {view !== 'atlas' && (
        <>
          <div className="map-breadcrumb">
            <GameBackButton label="返回舆图" onClick={() => setView('atlas')} />
            <span>{view === 'city' ? '沿街问路，收剑入城' : cfg.text}</span>
          </div>
          <StaminaHud />
        </>
      )}
      {notice && (
        <p role="status" className="sect-notice">
          {notice}
        </p>
      )}
      {pending && !encounterOpen && (
        <SealButton
          variant="gold"
          className="w-full"
          onClick={() => {
            goSecret(pending.realmId);
            setEncounterOpen(true);
          }}
        >
          秘境传讯 · 继续抉择
        </SealButton>
      )}
      {view === 'atlas' && (
        <>
          <div className="map-canvas">
            <img
              className="map-ink-image dark:brightness-90"
              src={MAP_CONFIG.image}
              alt="川国水墨山河舆图"
            />
            <StaminaHud overlay />
            {MAP_CONFIG.nodes.map((node) => {
              const secret = node.kind === 'secret' ? getSecretRealmConfig(node.id) : undefined,
                locked = !!secret && !realmMeets(player, secret.requiredRealm),
                p = secret && player.mapProgress.realms[secret.id];
              return (
                <SealButton
                  key={node.id}
                  variant={
                    node.kind === 'city' ? 'gold' : node.kind === 'sect' ? 'jade' : 'ink'
                  }
                  disabled={locked}
                  className={`map-node node-${node.kind}`}
                  style={{ left: `${node.x}%`, top: `${node.y}%` }}
                  aria-label={`前往${node.name}${locked ? ' · 未解锁' : ''}`}
                  onClick={() => {
                    if (secret) goSecret(secret.id);
                    else if (node.kind === 'city') setView('city');
                    else if (node.kind === 'sect') setTab('sect');
                    else setView(node.id === 'wending' ? 'tower' : 'arena');
                  }}
                >
                  {node.badge && <img src={node.badge} alt="" />}
                  <strong>{node.name}</strong>
                  {p && (
                    <small>
                      {locked
                        ? `需${getRealmConfig(secret!.requiredRealm).name}`
                        : `${p.exploration}/${MAP_CONFIG.explorationMax}${p.bossDefeated ? ' · 通关' : ''}`}
                    </small>
                  )}
                  {node.kind === 'trial' && <small>巅峰试炼</small>}
                </SealButton>
              );
            })}
          </div>
          <ScrollCard>
            <h2 className="sect-subtitle">山河行记</h2>
            <p className="sect-intro">
              每次探索消耗 {MAP_CONFIG.exploreCost}{' '}
              点精力。三轨机缘循山而生，击败守关者后解锁一键历练。
            </p>
            <p className="sect-intro">
              仇恨未解时，探索与扫荡均有 {MAP_CONFIG.ambushChance * 100}%
              概率遇到原宗门执法弟子。可赴天川商盟化解旧怨。
            </p>
          </ScrollCard>
        </>
      )}
      {(view === 'tower' || view === 'arena') && <TrialPanel kind={view} />}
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
                      else if (n.action === 'inventory') {
                        setNeishi('inventory');
                        setTab('inventory');
                      } else if (n.action === 'sect') setTab('sect');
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
                <SealButton
                  variant="gold"
                  disabled={
                    room.id !== wanderer.roomId ||
                    player.mapProgress.wandererTradeDay ===
                      player.stamina.lastResetDayKey ||
                    player.resources.spiritStone < unitsPrice(wanderer.trade.price)
                  }
                  onClick={() => run({ type: 'wandererTrade' })}
                >
                  散修特价 · {getItemConfig(wanderer.trade.itemId)?.name} ·{' '}
                  <GameNumber value={wanderer.trade.price} suffix=" 灵石" />
                </SealButton>
              </div>
            </ScrollCard>
          )}
        </>
      )}
      {view === 'secret' && (
        <>
          <ScrollCard variant="jade">
            <div className="map-secret-heading">
              <h2>{cfg.name}</h2>
              <SealBadge variant={progress.bossDefeated ? 'gold' : 'jade'}>
                {progress.bossDefeated
                  ? '守关已破'
                  : `${getRealmConfig(cfg.requiredRealm).name}历练`}
              </SealBadge>
            </div>
            <p className="mud-flavor">{cfg.text}</p>
            <JadeProgressBar
              label="探索度"
              ratio={progress.exploration / MAP_CONFIG.explorationMax}
              valueText={`${progress.exploration}/${MAP_CONFIG.explorationMax}`}
            />
            <div className="map-chests">
              {MAP_CONFIG.milestones.map((m) => {
                const claimed = progress.claimedMilestones.includes(m),
                  available =
                    progress.exploration >= m &&
                    (m !== MAP_CONFIG.explorationMax || progress.bossDefeated);
                return (
                  <SealButton
                    key={m}
                    variant={claimed ? 'ink' : 'gold'}
                    disabled={claimed || !available}
                    aria-label={`领取${(m / MAP_CONFIG.explorationMax) * 100}%宝箱`}
                    onClick={() => run({ type: 'chest', realmId, milestone: m })}
                  >
                    {(m / MAP_CONFIG.explorationMax) * 100}%
                    <small>{claimed ? '已领取' : available ? '开启宝箱' : '尚未解锁'}</small>
                  </SealButton>
                );
              })}
            </div>
            {progress.exploration === MAP_CONFIG.explorationMax && !progress.bossDefeated && (
              <p className="sect-intro">
                已抵守关处，可继续探索挑战 Boss。击败守关者后才可领取最终宝箱与扫荡。
              </p>
            )}
            <div className="map-action-row">
              <SealButton
                variant="jade"
                disabled={
                  !realmMeets(player, cfg.requiredRealm) ||
                  total < MAP_CONFIG.exploreCost ||
                  !!pending
                }
                onClick={() => run({ type: 'explore', realmId })}
              >
                探索一次 · {MAP_CONFIG.exploreCost} 精力
              </SealButton>
              {MAP_CONFIG.sweepPresets.map((n) => (
                <SealButton
                  key={n}
                  variant="gold"
                  disabled={
                    !progress.bossDefeated || total < n * MAP_CONFIG.exploreCost || !!pending
                  }
                  onClick={() => run({ type: 'sweep', realmId, times: n })}
                >
                  一键历练 ×{n}
                </SealButton>
              ))}
              <SealButton
                variant="gold"
                disabled={!progress.bossDefeated || total < MAP_CONFIG.exploreCost || !!pending}
                onClick={() =>
                  run({
                    type: 'sweep',
                    realmId,
                    times: Math.floor(total / MAP_CONFIG.exploreCost),
                  })
                }
              >
                一键历练 · 全部
              </SealButton>
            </div>
            <p className="sect-intro">
              当日精力优先，储蓄壶自动补足。Boss
              战败可再次挑战；历练所得已结算入档，战报只作回放。
            </p>
          </ScrollCard>
        </>
      )}
      <ScrollModal open={shopOpen} title="百宝坊市" onClose={() => setShopOpen(false)}>
        <p className="sect-intro">商盟通用货物，以灵石购入。</p>
        {notice && (
          <p role="status" className="sect-notice">
            {notice}
          </p>
        )}
        <ul className="map-city-goods">
          {MAP_CONFIG.cityShop.map((g) => (
            <li key={g.itemId}>
              <div>
                <h3 style={{ color: `var(--quality-${getItemConfig(g.itemId)?.quality})` }}>
                  {getItemConfig(g.itemId)?.name}
                </h3>
                <p>
                  <GameNumber value={g.price} suffix=" 灵石" />
                </p>
              </div>
              <SealButton
                variant="jade"
                disabled={player.resources.spiritStone < unitsPrice(g.price)}
                aria-label={`购买${getItemConfig(g.itemId)?.name}`}
                onClick={() => run({ type: 'cityBuy', itemId: g.itemId })}
              >
                购入
              </SealButton>
            </li>
          ))}
        </ul>
      </ScrollModal>
      <ScrollModal open={appeaseOpen} title="商盟解怨" onClose={() => setAppeaseOpen(false)}>
        <p className="sect-intro">
          仇恨坊市价格 {SECT_RULE_LABELS.hostileMultiplier}，核心禁售。赔罪或
          {SECT_RULE_LABELS.intimidationRealmName}威慑可恢复中立。
        </p>
        {notice && (
          <p role="status" className="sect-notice">
            {notice}
          </p>
        )}
        <ul className="map-relations">
          {SECTS.map((s) => (
            <li key={s.id}>
              <div>
                <strong>{s.name}</strong>
                <SealBadge
                  variant={player.sect.sectRelations[s.id] === 'hostile' ? 'cinnabar' : 'jade'}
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
                    {SECT_RULE_LABELS.intimidationRealmName}威慑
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
      <ScrollModal
        open={encounterOpen && !!encounter}
        title={encounter?.title ?? '秘境奇遇'}
        onClose={() => setEncounterOpen(false)}
      >
        {encounter && (
          <div className="space-y-4">
            <p className="mud-flavor">{encounter.text}</p>
            {notice && (
              <p role="status" className="sect-notice">
                {notice}
              </p>
            )}
            {encounter.choices.map((choice, i) => (
              <SealButton
                key={choice.label}
                variant="jade"
                className="w-full"
                onClick={() => {
                  if (run({ type: 'choice', choiceIndex: i }).ok) setEncounterOpen(false);
                }}
              >
                {choice.label}
              </SealButton>
            ))}
          </div>
        )}
      </ScrollModal>
      <BattleReportModal
        key={reportKey}
        report={battles[0]?.report ?? null}
        title={battles[0]?.title ?? '历练战报'}
        settlementNote="历练结果已结算，回放不会重复发放奖励。"
        onClose={() => {
          setBattles((q) => q.slice(1));
          setReportKey((k) => k + 1);
        }}
      />
    </div>
  );
}
