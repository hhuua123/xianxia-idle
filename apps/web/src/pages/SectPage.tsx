import { GameNumber } from '../components/game/GameNumber';
import { TrialPanel } from '../components/events/WorldPanels';
import { SectWorkshop, MaterialPanel } from '../components/growth/PreservationPanels';
import { useState } from 'react';
import {
  SECTS,
  SECT_RANKS,
  SECT_CONFIG,
  getSectConfig,
  getItemConfig,
  getSectShopOffer,
  getSectPromotionPlan,
  getRealmConfig,
  realmMeets,
  cultivationPoints,
  type SectId,
  type SectShopEntry,
} from '@xianxia/shared';
import { useGameStore, type SectCommand, type ActionFeedback } from '../stores/gameStore';
import { Icon } from '../components/ui';
import { SECT_RULE_LABELS as labels } from '../lib/sectPresentation';
import {
  ScrollCard,
  SealButton,
  JadeProgressBar,
  SealBadge,
  ScrollModal,
  floatText,
} from '../components/game';
const resourceNames: Record<string, string> = {
  food: '灵粮',
  wood: '灵木',
  iron: '玄铁',
  herb: '灵草',
  rawOre: '原石',
  spiritStone: '灵石',
};
export function GoodsList({
  sectId,
  goods,
  onResult,
}: {
  sectId: SectId;
  goods: readonly SectShopEntry[];
  onResult: (r: ActionFeedback) => void;
}) {
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.sectAction);
  return (
    <ul className="sect-goods-list">
      {goods.map((g) => {
        const item = getItemConfig(g.itemId)!,
          offer = getSectShopOffer(player, sectId, g.itemId)!;
        return (
          <li key={g.itemId}>
            <div className="sect-goods-copy">
              <strong>{item.name}</strong>
              <span>
                <GameNumber value={offer.price} />{' '}
                {offer.currency === 'contribution' ? '贡献' : '灵石'}
                {offer.hostile ? ` · 原价 ${labels.hostileMultiplier}` : ''}
              </span>
              {offer.forbidden ? (
                <SealBadge variant="cinnabar">仇恨核心禁售</SealBadge>
              ) : offer.rankRequired ? (
                <SealBadge variant="ink">{SECT_RANKS[g.minRank].name}解锁</SealBadge>
              ) : offer.memberOnly ? (
                <SealBadge variant="ink">本门弟子专享</SealBadge>
              ) : null}
            </div>
            <SealButton
              variant="jade"
              disabled={!offer.affordable}
              onClick={() => onResult(act({ type: 'buy', sectId, itemId: g.itemId }))}
              aria-label={`购买${item.name}`}
            >
              购入
            </SealButton>
          </li>
        );
      })}
    </ul>
  );
}
export function SectPage() {
  const openSkillLoadout = useGameStore((s) => s.openSkillLoadout);
  const player = useGameStore((s) => s.player),
    act = useGameStore((s) => s.sectAction);
  const [notice, setNotice] = useState(''),
    [betrayOpen, setBetrayOpen] = useState(false),
    [shopId, setShopId] = useState<SectId | null>(null);
  const sect = player.sect,
    current = sect.currentSectId ? getSectConfig(sect.currentSectId) : undefined;
  const rank = sect.rank === null ? undefined : SECT_RANKS[sect.rank],
    promotion = getSectPromotionPlan(player);
  const notify = (result: ActionFeedback) => {
    setNotice(result.message);
    if (result.ok) floatText(result.message, 'gold');
  };
  const run = (command: SectCommand) => notify(act(command));
  const target = shopId ? getSectConfig(shopId) : undefined;
  return (
    <div className="space-y-5">
      <div className="game-page-title">
        <h1>{current ? '宗门山门' : '川国六派'}</h1>
        <SealBadge variant="ink">大川修真国</SealBadge>
      </div>
      {notice && (
        <p className="sect-notice" role="status">
          {notice}
        </p>
      )}
      {!current ? (
        <>
          <p className="sect-intro">六派各有传承，入门功法战力等值。选一处山门，续一段仙缘。</p>
          {!realmMeets(player, 'qi') && (
            <SealBadge variant="cinnabar">需达练气期方可拜师</SealBadge>
          )}
          <div className="sect-roster">
            {SECTS.map((s) => (
              <ScrollCard
                key={s.id}
                variant={sect.sectRelations[s.id] === 'hostile' ? 'cinnabar' : 'default'}
              >
                <div className="sect-roster-heading">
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
                  入门礼：{getItemConfig(s.giftItemId)?.name}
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
      ) : (
        <>
          <ScrollCard variant="jade">
            <div className="sect-member-heading">
              <Icon src={current.badge} alt={`${current.name}徽章`} className="sect-crest" />
              <div>
                <h2>{current.name}</h2>
                <SealBadge>{rank?.name}</SealBadge>
              </div>
            </div>
            <dl className="sect-stats">
              <div>
                <dt>宗门贡献</dt>
                <dd>{sect.contribution}</dd>
              </div>
              <div>
                <dt>川国声望</dt>
                <dd>{sect.reputation}</dd>
              </div>
              <div>
                <dt>师承心法</dt>
                <dd>{getItemConfig(current.exclusiveManualId)?.name}</dd>
              </div>
            </dl>
            <p className="sect-meta">
              心法 {sect.manuals[current.exclusiveManualId]?.level ?? 0} 重 · 修炼进度{' '}
              <GameNumber
                value={cultivationPoints(
                  sect.manuals[current.exclusiveManualId]?.cultivationMicro ?? 0,
                )}
              />
              。前往内视 → 功法配招，可主修心法、升重并编排出战招式。
            </p>
            <SealButton variant="jade" onClick={openSkillLoadout}>
              前往功法配招
            </SealButton>
          </ScrollCard>
          <ScrollCard className="sect-building" variant="gold">
            <h2>宗门大殿</h2>
            <p className="sect-intro">
              俸禄与悬赏每日重置。每日记录跨叛门转派保留，重置时间为 {labels.utcOffset}{' '}
              零时。
            </p>
            <div className="sect-actions">
              <SealButton
                variant="gold"
                disabled={sect.salaryDay >= sect.dayIndex}
                onClick={() => run({ type: 'salary' })}
              >
                {sect.salaryDay >= sect.dayIndex ? (
                  '今日俸禄已领'
                ) : (
                  <>
                    领取每日俸禄 ·{' '}
                    <GameNumber value={rank?.dailySalary ?? 0} suffix=" 灵石" />
                  </>
                )}
              </SealButton>
              <SealButton
                variant="ink"
                disabled={!promotion.eligible}
                onClick={() => run({ type: 'promote' })}
              >
                考核晋升
              </SealButton>
            </div>
            {promotion.nextRank ? (
              <div className="mt-4">
                <JadeProgressBar
                  variant="gold"
                  ratio={sect.contribution / promotion.nextRank.contributionRequired}
                  label={`晋升${promotion.nextRank.name} · 贡献门槛`}
                  valueText={`${sect.contribution} / ${promotion.nextRank.contributionRequired}`}
                />
                <p className="sect-meta">
                  境界要求：{getRealmConfig(promotion.nextRank.realmId).name}·
                  {
                    getRealmConfig(promotion.nextRank.realmId).periodNames[
                      promotion.nextRank.periodIndex
                    ]
                  }
                  。考核只校验门槛，不扣除贡献。
                </p>
              </div>
            ) : (
              <SealBadge variant="gold">已至本期最高职务</SealBadge>
            )}
            <h3 className="sect-subtitle">今日悬赏</h3>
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
                        <GameNumber
                          value={bounty.spiritStoneReward + bounty.bonusStoneMax}
                        />{' '}
                        · 贡献 {bounty.contributionReward} · 声望 {bounty.reputationReward}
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
          </ScrollCard>
          <ScrollCard className="sect-building">
            <h2>藏书阁</h2>
            <p className="sect-intro">
              以贡献换取秘籍。专属传承在叛门时收回，锁定副本亦不能保留。
            </p>
            <GoodsList sectId={current.id} goods={current.library} onResult={notify} />
          </ScrollCard>
          <ScrollCard className="sect-building">
            <h2>宗门坊市</h2>
            <p className="sect-intro">本门弟子可用贡献兑换；外派来客以灵石交易。</p>
            <GoodsList sectId={current.id} goods={current.shop} onResult={notify} />
          </ScrollCard>
          <ScrollCard className="sect-building" variant="jade">
            <h2>传功堂</h2>
            <p className="sect-intro">
              {labels.preachRankName}及以上每日聆听一次讲道，获得{' '}
              {SECT_CONFIG.preachCultivationPoints} 点修为。满修为时不会消耗次数。
            </p>
            <SealButton
              variant="jade"
              disabled={
                (sect.rank ?? -1) < SECT_CONFIG.preachMinRank || sect.preachDay >= sect.dayIndex
              }
              onClick={() => run({ type: 'preach' })}
            >
              {sect.preachDay >= sect.dayIndex ? '今日已听讲道' : '聆听长老讲道'}
            </SealButton>
          </ScrollCard>
          <MaterialPanel mode="donate" />
          <SectWorkshop kind="pill" />
          <SectWorkshop kind="gear" />
          <TrialPanel kind="forbidden" />
          <SealButton variant="cinnabar" className="w-full" onClick={() => setBetrayOpen(true)}>
            叛离{current.name}
          </SealButton>
        </>
      )}
      <ScrollCard className="sect-building">
        <h2>川国六派关系录</h2>
        <p className="sect-intro">
          仇恨宗门坊市价格为原价 {labels.hostileMultiplier}，核心商品直接禁售。赔罪或
          {labels.intimidationRealmName}威慑可恢复中立。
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
                    onClick={() => setShopId(s.id)}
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
                        {labels.intimidationRealmName}威慑
                      </SealButton>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </ScrollCard>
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
            {labels.intimidationRealmName}
            威慑才能重返山门。每日领取记录不会重置。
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
    </div>
  );
}
