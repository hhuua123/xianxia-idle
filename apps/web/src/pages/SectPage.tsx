import { ItemName, ItemGrade, RealmLabel } from '../components/game/RealmGrade';
import { PetSectDaily } from '../components/pet/PetEntryLinks';
import { useRef, useState, type Ref } from 'react';
import {
  SECTS,
  SECT_RANKS,
  SECT_CONFIG,
  TRIAL_CONFIG,
  getSectConfig,
  getSectPromotionPlan,
  getRealmConfig,
  hasSectWorkshop,
  realmMeets,
  resourceUnits,
  type PlayerState,
  type SectBuildingId,
  type SectConfig,
  type SectId,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type SectCommand, type ActionFeedback } from '../stores/gameStore';
import { SECT_DESK_STORAGE_PREFIX } from '../stores/localSave';
import { SECT_RULE_LABELS as labels } from '../lib/sectPresentation';
import {
  GameBackButton,
  GameNumber,
  ScrollCard,
  SealButton,
  SealBadge,
  ScrollModal,
  floatText,
} from '../components/game';
import { Icon } from '../components/ui';
import { GoodsList } from '../components/sect/GoodsList';
import { SectRosterBook } from '../components/sect/SectRosterBook';
import { SectLibrary, SectMarket } from '../components/sect/SectServices';
import {
  SectDutyStrip,
  SectDutyOptions,
  SectDutyDialogs,
} from '../components/sect/SectDutyPanel';
import { TrialPanel } from '../components/events/WorldPanels';
import { SectWorkshop, MaterialPanel } from '../components/growth/PreservationPanels';
import './sect-manor.css';

type Run = (command: SectCommand) => void;
type OpenShop = (id: SectId) => void;
const resourceNames: Record<string, string> = {
  food: '灵粮',
  wood: '灵木',
  iron: '玄铁',
  herb: '灵草',
  rawOre: '原石',
  spiritStone: '灵石',
};

export function SectPage({ backRef }: { backRef: Ref<HTMLButtonElement> }) {
  const openLobby = useGameStore((state) => state.setActiveTab);
  const player = useGameStore((state) => state.player);
  const act = useGameStore((state) => state.sectAction);
  const [notice, setNotice] = useState('');
  const [betrayOpen, setBetrayOpen] = useState(false);
  const [shopId, setShopId] = useState<SectId | null>(null);
  const sect = player.sect;
  const current = sect.currentSectId ? getSectConfig(sect.currentSectId) : undefined;
  const target = shopId ? getSectConfig(shopId) : undefined;
  const notify = async (feedback: ActionFeedback) => {
    const result = await settledLocalAction(feedback);
    setNotice(result.message);
    if (result.ok && !result.pending) floatText(result.message, 'jade');
  };
  const run: Run = (command) => notify(act(command));
  return (
    <>
      <header className="sect-manor-top">
        <GameBackButton ref={backRef} onClick={() => openLobby('cultivate')} />
        <h1>川国修仙录 · 师门</h1>
        <span>
          <img src="/assets/icons/item_spirit_stone.png" alt="" />
          <GameNumber value={resourceUnits(player.resources.spiritStone)} suffix=" 灵石" />
        </span>
      </header>
      {current ? (
        <SectResidence
          key={current.id}
          player={player}
          current={current}
          notice={notice}
          run={run}
          notify={notify}
          openShop={setShopId}
          onBetray={() => setBetrayOpen(true)}
          clearNotice={() => setNotice('')}
        />
      ) : (
        <main className="sect-manor-roster">
          <h2>川国六派</h2>
          {notice && (
            <p className="sect-notice" role="status">
              {notice}
            </p>
          )}
          <SectRoster player={player} run={run} />
          <ScrollCard className="sect-building">
            <h2>川国六派关系录</h2>
            <SectRelations player={player} run={run} openShop={setShopId} />
          </ScrollCard>
        </main>
      )}
      <ScrollModal
        open={betrayOpen}
        title="叛门 · 一念断承"
        onClose={() => setBetrayOpen(false)}
      >
        <div className="space-y-4">
          <p className="text-sm leading-7">
            确认叛离{current?.name}
            ？本门专属功法及其全部修炼进度将立即清除，所有专属秘籍副本（含锁定）将被收回，职务与未用贡献归零。
          </p>
          <p className="text-sm leading-7 text-[var(--accent-cinnabar)]">
            原宗门将视你为仇敌，坊市价格
            {labels.hostileMultiplier}，核心丹药与秘籍禁售；需赔罪或
            <RealmLabel realmId={SECT_CONFIG.intimidationRealm}>{labels.intimidationRealmName}</RealmLabel>
            威慑才能重返山门。每日领取记录不会重置。正在执行的差事和排队指令也会清除。
          </p>
          <SealButton
            variant="cinnabar"
            className="w-full"
            onClick={() => {
              run({ type: 'betray' });
              setBetrayOpen(false);
            }}
          >
            确认叛门
          </SealButton>
        </div>
      </ScrollModal>
      <ScrollModal
        open={!!target}
        title={`${target?.name ?? ''} · 坊市`}
        onClose={() => setShopId(null)}
      >
        {target && (
          <>
            <p className="sect-intro">
              {sect.sectRelations[target.id] === 'hostile'
                ? `仇恨：价格 ${labels.hostileMultiplier}，核心商品禁售。`
                : '来客以灵石购买，本门弟子以贡献兑换。'}
            </p>
            <GoodsList sectId={target.id} goods={target.shop} onResult={notify} />
          </>
        )}
      </ScrollModal>
    </>
  );
}

function SectRoster({ player, run }: { player: PlayerState; run: Run }) {
  const sect = player.sect;
  return (
    <>
      <p className="sect-intro">六派各有传承，入门功法战力等值。选一处山门，续一段仙缘。</p>
      {!realmMeets(player, 'qi') && (
        <SealBadge variant="cinnabar">需达<RealmLabel realmId={SECT_RANKS[0].realmId}>练气期</RealmLabel>方可拜师</SealBadge>
      )}
      <div className="sect-roster">
        {SECTS.map((s) => (
          <ScrollCard
            key={s.id}
            variant={sect.sectRelations[s.id] === 'hostile' ? 'cinnabar' : 'default'}
          >
            <div className="sect-roster-heading">
              <img
                className="sect-roster-master"
                src={s.buildingNpcs.hall[0].avatar}
                alt={s.buildingNpcs.hall[0].name}
              />
              <Icon src={s.badge} alt={`${s.name}徽章`} className="sect-crest" />
              <div>
                <h2>{s.name}</h2>
                <SealBadge>{s.style}</SealBadge>
              </div>
            </div>
            <p className="sect-intro">{s.description}</p>
            <p className="sect-meta">
              {Object.entries(s.starterStats)
                .map(([key]) => SECT_CONFIG.statNames[key])
                .join(' · ')}
              <br />
              入门礼：<ItemName itemId={s.giftItemId} /> <ItemGrade itemId={s.giftItemId} />
              {sect.welcomeGiftClaimed.includes(s.id) && '（已领取，重入不再发放）'}
            </p>
            <SealButton
              variant="jade"
              className="w-full"
              disabled={!realmMeets(player, 'qi') || sect.sectRelations[s.id] === 'hostile'}
              onClick={() => run({ type: 'join', sectId: s.id })}
            >
              拜入{s.name}
            </SealButton>
          </ScrollCard>
        ))}
      </div>
    </>
  );
}

function SectBounties({
  current,
  player,
  run,
}: {
  current: SectConfig;
  player: PlayerState;
  run: Run;
}) {
  const sect = player.sect;
  return (
    <>
      <p className="sect-intro">
        悬赏每日 {labels.utcOffset} 零时重置。完成记录跨转派保留。
      </p>
      <ul className="sect-bounties">
        {current.bountyIds.map((id) => {
          const bounty = SECT_CONFIG.bounties.find((b) => b.id === id)!;
          const done =
            sect.bountyDay === sect.dayIndex && sect.completedBountyIds.includes(id);
          return (
            <li key={id}>
              <div>
                <h4>{bounty.name}</h4>
                <p>{bounty.description}</p>
                <p>
                  交付：
                  {Object.entries(bounty.cost).map(([k, v], index) => (
                    <span key={k}>
                      {index > 0 && ' · '}
                      {resourceNames[k]} <GameNumber value={v} />
                    </span>
                  ))}
                </p>
                <p>
                  灵石 <GameNumber value={bounty.spiritStoneReward} />–
                  <GameNumber value={bounty.spiritStoneReward + bounty.bonusStoneMax} /> ·
                  贡献 <GameNumber value={bounty.contributionReward} /> · 声望{' '}
                  <GameNumber value={bounty.reputationReward} />
                </p>
              </div>
              <SealButton
                variant="jade"
                disabled={done}
                onClick={() => run({ type: 'bounty', bountyId: id })}
              >
                {done ? '今日已完成' : `完成${bounty.name}`}
              </SealButton>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function SectRelations({
  player,
  run,
  openShop,
}: {
  player: PlayerState;
  run: Run;
  openShop: OpenShop;
}) {
  const sect = player.sect;
  return (
    <>
      <p className="sect-intro">
        仇恨宗门坊市价格为原价 {labels.hostileMultiplier}，核心商品直接禁售。赔罪或
        <RealmLabel realmId={SECT_CONFIG.intimidationRealm}>{labels.intimidationRealmName}</RealmLabel>威慑可恢复中立。
      </p>
      <ul className="sect-relations">
        {SECTS.map((s) => {
          const relation = sect.sectRelations[s.id];
          return (
            <li key={s.id}>
              <div className="sect-relation-heading">
                <Icon src={s.badge} alt="" className="h-9 w-9" />
                <strong>{s.name}</strong>
                <SealBadge
                  variant={
                    relation === 'hostile'
                      ? 'cinnabar'
                      : relation === 'friendly'
                        ? 'jade'
                        : 'ink'
                  }
                >
                  {relation === 'hostile'
                    ? '仇恨'
                    : relation === 'friendly'
                      ? '友好'
                      : '中立'}
                </SealBadge>
              </div>
              <div className="sect-actions">
                <SealButton
                  variant="ink"
                  onClick={() => openShop(s.id)}
                  aria-label={`查看${s.name}坊市`}
                >
                  查看坊市
                </SealButton>
                {relation === 'hostile' && (
                  <>
                    <SealButton
                      variant="cinnabar"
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
                      onClick={() =>
                        run({ type: 'appease', sectId: s.id, method: 'intimidation' })
                      }
                    >
                      <RealmLabel realmId={SECT_CONFIG.intimidationRealm}>{labels.intimidationRealmName}</RealmLabel>威慑
                    </SealButton>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const services: Record<string, readonly string[]> = {
  master: ['请安领俸', '考核晋升', '六派往来', '门规与去留'],
  steward: ['宗门差事', '今日悬赏', '灵材捐献', '同门名录'],
  mentor: ['聆听讲道', '宗门闭关'],
};
type DeskSelection = {
  building: SectBuildingId;
  npcs: Partial<Record<SectBuildingId, string>>;
  tasks: Record<string, string>;
};
function readDesk(key: string): DeskSelection {
  const fallback: DeskSelection = { building: 'hall', npcs: {}, tasks: {} };
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) ?? 'null') as DeskSelection | null;
    if (saved && SECT_CONFIG.buildings.some((building) => building.id === saved.building))
      return { building: saved.building, npcs: saved.npcs ?? {}, tasks: saved.tasks ?? {} };
  } catch {
    // The desk still works if browser storage is disabled.
  }
  return fallback;
}

function SectResidence({
  current,
  player,
  run,
  notify,
  notice,
  clearNotice,
  openShop,
  onBetray,
}: {
  current: SectConfig;
  player: PlayerState;
  run: Run;
  notify: (result: ActionFeedback) => void;
  notice: string;
  clearNotice: () => void;
  openShop: OpenShop;
  onBetray: () => void;
}) {
  const key = `${SECT_DESK_STORAGE_PREFIX}${current.id}`;
  const destination = useGameStore((state) => state.gongfaDestination);
  const [desk, setDesk] = useState(() => {
    const saved = readDesk(key);
    if (destination === 'library') return { ...saved, building: 'library' as const };
    if (destination === 'duties') return {
      ...saved, building: 'hall' as const, npcs: { ...saved.npcs, hall: 'steward' },
      tasks: { ...saved.tasks, steward: '宗门差事' },
    };
    return saved;
  });
  const service = useRef<HTMLElement>(null);
  const [dutyDialog, setDutyDialog] = useState<'record' | 'manage' | null>(null);
  const { sect } = player;
  const rank = sect.rank === null ? undefined : SECT_RANKS[sect.rank];
  const building = SECT_CONFIG.buildings.find((entry) => entry.id === desk.building)!;
  const npcs = current.buildingNpcs[building.id];
  const npc = npcs.find((person) => person.id === desk.npcs[building.id]) ?? npcs[0];
  const tasks = services[npc.id];
  const task = tasks?.find((entry) => entry === desk.tasks[npc.id]) ?? tasks?.[0];
  const workshopLocked = !hasSectWorkshop(player);
  const trial = TRIAL_CONFIG.forbidden;
  const forbiddenLocked =
    !realmMeets(player, trial.requiredRealm) || (sect.rank ?? -1) < trial.minRank;
  const hasDaily =
    sect.salaryDay < sect.dayIndex ||
    current.bountyIds.some(
      (id) => sect.bountyDay !== sect.dayIndex || !sect.completedBountyIds.includes(id),
    );
  const select = (selection: DeskSelection) => {
    clearNotice();
    if (service.current) service.current.scrollTop = 0;
    setDesk(selection);
    try {
      sessionStorage.setItem(key, JSON.stringify(selection));
    } catch {
      /* optional */
    }
  };
  const goToDuties = () =>
    select({
      ...desk,
      building: 'hall',
      npcs: { ...desk.npcs, hall: 'steward' },
      tasks: { ...desk.tasks, steward: '宗门差事' },
    });
  return (
    <main className="sect-manor">
      <section className="sect-manor-banner" aria-label="山门全景">
        <div className="sect-manor-identity">
          <img src={current.badge} alt="" />
          <div>
            <h2>{current.name}</h2>
            <p>{current.motto.split('。')[0]}。</p>
          </div>
        </div>
        <dl className="sect-manor-rank">
          <div>
            <dt>门内职衔</dt>
            <dd>{rank?.name}</dd>
          </div>
          <div>
            <dt>宗门贡献</dt>
            <dd>
              <GameNumber value={sect.contribution} />
            </dd>
          </div>
          <div>
            <dt>川国声望</dt>
            <dd>
              <GameNumber value={sect.reputation} />
            </dd>
          </div>
        </dl>
      </section>
      <SectDutyStrip
        sect={sect}
        run={run}
        onDesk={goToDuties}
        onOpen={(dialog) => {
          clearNotice();
          setDutyDialog(dialog);
        }}
      />
      <nav className="sect-manor-buildings" aria-label="宗门建筑">
        {SECT_CONFIG.buildings.map((entry) => {
          const locked =
            entry.id === 'forbidden'
              ? forbiddenLocked
              : (entry.id === 'alchemy' || entry.id === 'forge') && workshopLocked;
          return (
            <button
              key={entry.id}
              type="button"
              aria-label={entry.name}
              aria-description={
                locked
                  ? '未解锁'
                  : entry.id === 'hall' && hasDaily
                    ? '有每日事务'
                    : undefined
              }
              aria-pressed={entry.id === building.id}
              title={entry.summary}
              onClick={() => select({ ...desk, building: entry.id })}
            >
              <img src={entry.icon} alt="" />
              <span>{entry.name}</span>
              {locked ? (
                <span className="sect-building-lock" aria-hidden="true">
                  <svg
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    aria-hidden="true"
                  >
                    <rect x="3" y="7" width="10" height="7" rx="1" />
                    <path d="M5 7V5a3 3 0 0 1 6 0v2" />
                  </svg>
                </span>
              ) : entry.id === 'hall' && hasDaily ? (
                <span className="sect-building-dot" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </nav>
      <div className="sect-manor-core">
        <aside className="sect-manor-people" aria-label="在场人物">
          <h3>{building.name}</h3>
          <p>{building.intro}</p>
          <h4>此处同门</h4>
          <ul>
            {npcs.map((person) => (
              <li key={person.id}>
                <button
                  type="button"
                  aria-pressed={person.id === npc.id}
                  onClick={() =>
                    select({ ...desk, npcs: { ...desk.npcs, [building.id]: person.id } })
                  }
                >
                  <img src={person.avatar} alt="" />
                  <span>
                    <small>{person.role}</small>
                    <strong>{person.name}</strong>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <section ref={service} className="sect-manor-service" aria-label="办理事务">
          <header className="sect-manor-npc">
            <img src={npc.avatar} alt="" />
            <div>
              <h3>
                {npc.name} <SealBadge variant="jade">{npc.role}</SealBadge>
              </h3>
              <p>「{npc.dialogue}」</p>
            </div>
          </header>
          {tasks && (
            <nav className="sect-manor-tasks" aria-label={`${npc.role}事务`}>
              {tasks.map((entry) => (
                <button
                  key={entry}
                  type="button"
                  aria-pressed={entry === task}
                  onClick={() =>
                    select({ ...desk, tasks: { ...desk.tasks, [npc.id]: entry } })
                  }
                >
                  {entry}
                </button>
              ))}
            </nav>
          )}
          {notice && !dutyDialog && (
            <p role="status" className="sect-notice">
              {notice}
            </p>
          )}
          <div
            className="sect-manor-task-content"
            key={`${building.id}:${npc.id}:${task ?? ''}`}
          >
            <SectTask
              building={building.id}
              task={task}
              current={current}
              player={player}
              run={run}
              notify={notify}
              openShop={openShop}
              onBetray={onBetray}
            />
          </div>
        </section>
      </div>
      <SectDutyDialogs
        dialog={dutyDialog}
        sect={sect}
        notice={notice}
        run={run}
        onClose={() => {
          setDutyDialog(null);
          clearNotice();
        }}
      />
    </main>
  );
}

function SectTask({
  building,
  task,
  current,
  player,
  run,
  notify,
  openShop,
  onBetray,
}: {
  building: SectBuildingId;
  task?: string;
  current: SectConfig;
  player: PlayerState;
  run: Run;
  notify: (result: ActionFeedback) => void;
  openShop: OpenShop;
  onBetray: () => void;
}) {
  const { sect } = player;
  if (building === 'library')
    return <SectLibrary player={player} sect={current} run={run} />;
  if (building === 'market') return <SectMarket sect={current} onResult={notify} />;
  if (building === 'alchemy') return <SectWorkshop kind="pill" />;
  if (building === 'forge') return <SectWorkshop kind="gear" />;
  if (building === 'forbidden') return <TrialPanel kind="forbidden" />;
  if (building === 'enforce')
    return (
      <>
        <h3>
          门内比武与六派比斗 <SealBadge variant="ink">静候开启</SealBadge>
        </h3>
        <dl className="sect-service-rules">
          <div>
            <dt>宗门比武</dt>
            <dd>由执法堂登记同门对阵。胜负按擂台战报裁定，赛制与报名时段待开放。</dd>
          </div>
          <div>
            <dt>宗门间比斗</dt>
            <dd>各派选送弟子，按赛程赴会。对阵轮次与结算将在开放后归档。</dd>
          </div>
        </dl>
      </>
    );
  if (building === 'practice' && task === '聆听讲道' && player.numericVersion === 3)
    return <p className="sect-intro">讲道的修为收益调整中，暂不可聆听，也不会消耗次数。</p>;
  if (building === 'practice')
    return task === '宗门闭关' ? (
      <>
        <h3>
          宗门闭关 <SealBadge variant="ink">静候开启</SealBadge>
        </h3>
        <p>闭关需专心修悟，开放后需先结束挂机差事。</p>
        {sect.activeDuty && (
          <p className="sect-intro">当前仍有差事，请先前往大殿安排停下。</p>
        )}
      </>
    ) : (
      <>
        <p className="sect-intro">
          {labels.preachRankName}及以上每日聆听一次讲道，获得{' '}
          <GameNumber value={SECT_CONFIG.preachCultivationPoints} suffix=" 点修为" />
          。满修为时不消耗次数。
        </p>
        <SealButton
          disabled={
            (sect.rank ?? -1) < SECT_CONFIG.preachMinRank || sect.preachDay >= sect.dayIndex
          }
          onClick={() => run({ type: 'preach' })}
        >
          {sect.preachDay >= sect.dayIndex ? '今日已听讲道' : '聆听长老讲道'}
        </SealButton>
      </>
    );
  switch (task) {
    case '考核晋升': {
      const promotion = getSectPromotionPlan(player);
      const rank = promotion.nextRank;
      if (!rank) return <SealBadge variant="gold">已至本期最高职务</SealBadge>;
      const realm = getRealmConfig(rank.realmId);
      return (
        <>
          <h3>晋升{rank.name}</h3>
          <ul className="sect-service-rules">
            <li>
              境界 · <RealmLabel realmId={rank.realmId}>{realm.name}{realm.periodNames[rank.periodIndex]}</RealmLabel>{' '}
              <SealBadge
                variant={
                  realmMeets(player, rank.realmId, rank.periodIndex) ? 'jade' : 'ink'
                }
              >
                {realmMeets(player, rank.realmId, rank.periodIndex) ? '已达成' : '待达成'}
              </SealBadge>
            </li>
            <li>
              贡献 · <GameNumber value={sect.contribution} /> /{' '}
              <GameNumber value={rank.contributionRequired} />
            </li>
          </ul>
          <p className="sect-intro">考核不扣贡献。</p>
          <SealButton
            disabled={!promotion.eligible}
            onClick={() => run({ type: 'promote' })}
          >
            申请考核
          </SealButton>
        </>
      );
    }
    case '六派往来':
      return <SectRelations player={player} run={run} openShop={openShop} />;
    case '门规与去留':
      return (
        <>
          <h3>师承与去留</h3>
          <p className="sect-intro">
            离宗将断绝专属师承并清空未用贡献，原门派转为仇恨。请先查看完整门规。
          </p>
          <SealButton variant="ink" onClick={onBetray}>
            叛离{current.name}
          </SealButton>
        </>
      );
    case '宗门差事':
      return <SectDutyOptions sect={sect} run={run} />;
    case '今日悬赏':
      return <SectBounties current={current} player={player} run={run} />;
    case '同门名录':
      return <SectRosterBook sectId={current.id} sectName={current.name} />;
    case '灵材捐献':
      return <MaterialPanel mode="donate" />;
    default: {
      const rank = sect.rank === null ? undefined : SECT_RANKS[sect.rank];
      const claimed = sect.salaryDay >= sect.dayIndex;
      return (
        <>
          <h3>
            今日供奉{' '}
            <SealBadge variant={claimed ? 'ink' : 'gold'}>
              {claimed ? '已领取' : '待请安'}
            </SealBadge>
          </h3>
          <p className="sect-intro">
            俸禄于 {labels.utcOffset} 零时重置。每日领取记录跨转派保留。
          </p>
          <SealButton disabled={claimed} onClick={() => run({ type: 'salary' })}>
            {claimed ? (
              '今日俸禄已领'
            ) : (
              <>
                领取每日俸禄 · <GameNumber value={rank?.dailySalary ?? 0} suffix=" 灵石" />
              </>
            )}
          </SealButton>
          <PetSectDaily />
        </>
      );
    }
  }
}
