import type { BattleSceneRef } from '../../lib/battleScenes';
import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import { GameNumber } from '../game/GameNumber';
import { useState } from 'react';
import {
  getWorldCycleStatus,
  getNextFairYears,
  CYCLE_CONFIG,
  TRIAL_CONFIG,
  SECTS,
  SECT_RANKS,
  getSkillConfig,
  getItemConfig,
  getAlternateGongfa, getGongfaOfferQuote, getGongfaSource,
  isInsightPillPaused,
  getRealmConfig,
  realmMeets,
  resourceUnits,
  getDajinPortalRequirements,
  type BattleResult,
  type MapReward,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type WorldCommand } from '../../stores/gameStore';
import {
  ScrollCard,
  SealButton,
  SealBadge,
  JadeProgressBar,
  ScrollModal,
  BattleReportModal,
  floatText,
} from '../game';
function rewardText(r: MapReward, player?: ReturnType<typeof useGameStore.getState>['player']) {
  if (!r.spiritStones && !r.items.length) return '攀登进度与每日俸禄提升';
  return (
    <>
      {r.spiritStones > 0 && <GameNumber value={r.spiritStones} suffix=" 灵石" />}
      {r.items.map((item, index) => {
        const alternate = player && getAlternateGongfa(player, item.itemId);
        return (
        <span key={item.itemId}>
          {(r.spiritStones > 0 || index > 0) && ' · '}
          {alternate && !alternate.itemId ? '拜入宗门后可见传承' : <ItemName itemId={alternate?.itemId ?? item.itemId} />} ×{item.quantity}
        </span>
        );
      })}
    </>
  );
}
function useWorldAction() {
  const act = useGameStore((s) => s.worldAction),
    [notice, setNotice] = useState(''),
    [report, setReport] = useState<BattleResult | null>(null);
  return {
    notice,
    report,
    setReport,
    run: async (c: WorldCommand) => {
      const r = await settledLocalAction(act(c));
      setNotice(r.message);
      if (r.ok) {
        floatText(r.message, r.detail?.report && !r.detail.won ? 'cinnabar' : 'gold');
        if (r.detail?.report) setReport(r.detail.report);
      }
      return r;
    },
  };
}
export function CycleHud() {
  const player = useGameStore((s) => s.player);
  const [open, setOpen] = useState(false);
  const c = getWorldCycleStatus(player.age);
  const describe = (event: { id: string; description: string }) =>
    event.id === 'spirit_tide' && player.numericVersion === 3
      ? '天地灵息奔涌。当前潮汐不影响打坐修为，悟道丹用途调整中。'
      : event.description;
  return (
    <div className="cycle-hud">
      <SealButton
        variant={c.type === 'calm' ? 'ink' : 'gold'}
        aria-label="查看天地天象"
        onClick={() => setOpen(true)}
      >
        <SealBadge variant={c.type === 'calm' ? 'ink' : 'gold'}>
          {c.type === 'calm' ? '天象 · 蓄势' : c.event.name}
        </SealBadge>
      </SealButton>
      <ScrollModal open={open} title="天地有时" onClose={() => setOpen(false)}>
        <p className="mud-flavor">
          第 {c.cycleId + 1} 轮 · {c.type === 'calm' ? '平缓囤货期' : c.event.name}
        </p>
        <p>{describe(c.event)}</p>
        <p className="sect-meta">
          {c.type === 'calm' ? '距本轮绽放' : '本轮绽放剩余'} {c.remainingYears.toFixed(3)}{' '}
          游戏年
        </p>
        <p className="sect-intro">
          每轮 {CYCLE_CONFIG.periodYears} 年：先 {CYCLE_CONFIG.calmYears} 年蓄势，后{' '}
          {CYCLE_CONFIG.periodYears - CYCLE_CONFIG.calmYears} 年绽放。天象依游戏年龄推进。
        </p>
        <p className="mud-flavor">
          {c.type === 'calm' ? '即将到来' : `下轮预告 · ${c.nextEvent.name}`}：
          {describe(c.type === 'calm' ? c.event : c.nextEvent)}
        </p>
      </ScrollModal>
    </div>
  );
}
export function FairPanel() {
  const p = useGameStore((s) => s.player),
    c = getWorldCycleStatus(p.age),
    { notice, run } = useWorldAction(),
    active = c.type === 'tianchuan_fair';
  return (
    <ScrollCard variant="gold">
      <div className="event-heading">
        <h2>天川易宝会</h2>
        <SealBadge variant={active ? 'gold' : 'ink'}>
          {active ? '商盟开库' : '候会囤货'}
        </SealBadge>
      </div>
      <p className="mud-flavor">
        {active
          ? `第 ${c.cycleId + 1} 轮货架 · 余 ${c.remainingYears.toFixed(2)} 年`
          : `距下一期易宝会 ${getNextFairYears(p.age).toFixed(2)} 游戏年`}
      </p>
      <ul className="event-goods">
        {CYCLE_CONFIG.fairItems.map((g) => {
          const alternate = getAlternateGongfa(p, g.itemId);
          const offer = getGongfaOfferQuote(p, g.itemId);
          const itemId = alternate?.itemId ?? g.itemId;
          const countKey = getGongfaSource(g.itemId)?.legacyItemId ?? g.itemId;
          const count =
            p.fairPurchases.cycleId === c.cycleId ? (p.fairPurchases.counts[countKey] ?? 0) : 0;
          return (
            <li key={g.itemId}>
              <div>
                <h3>
                  {alternate && !alternate.itemId ? '拜入宗门后可见传承' : <><ItemName itemId={itemId} /> ×{g.quantity} <ItemGrade itemId={itemId} /></>}
                </h3>
                <p>
                  <GameNumber value={g.price} suffix=" 灵石" /> · 每期限 {g.limit} 份
                  {active ? ` · 已购 ${count}` : ''}
                  {isInsightPillPaused(p, itemId) ? ' · 用途调整中，暂停售卖' : ''}
                  {alternate?.itemId && !offer && <> · <RealmLabel realmId={alternate.realmGate} />解锁</>}
                </p>
              </div>
              <SealButton
                variant="gold"
                disabled={
                  !active ||
                  (!!alternate && !offer) ||
                  isInsightPillPaused(p, g.itemId) ||
                  count >= g.limit ||
                  resourceUnits(p.resources.spiritStone) < g.price
                }
                aria-label={`易宝购入${getItemConfig(itemId)?.name ?? '宗门传承'}`}
                onClick={() => run({ type: 'fair', itemId, inheritance: offer })}
              >
                {active && count >= g.limit ? '本期售罄' : '购入'}
              </SealButton>
            </li>
          );
        })}
      </ul>
      {notice && (
        <p role="status" className="sect-notice">
          {notice}
        </p>
      )}
    </ScrollCard>
  );
}
export function TrialPanel({ kind }: { kind: 'forbidden' | 'tower' | 'arena' }) {
  const p = useGameStore((s) => s.player),
    { notice, run, report, setReport } = useWorldAction(),
    config = TRIAL_CONFIG[kind],
    name = kind === 'forbidden' ? '宗门禁地' : kind === 'tower' ? '问鼎碑' : '论剑台';
  const [scene, setScene] = useState<BattleSceneRef>();
  const locked =
    !realmMeets(p, config.requiredRealm) ||
    (kind === 'forbidden' &&
      (!p.sect.currentSectId || (p.sect.rank ?? -1) < TRIAL_CONFIG.forbidden.minRank));
  const progress =
    kind === 'forbidden' ? p.trials.sectForbiddenFloor : p.trials.wendingMaxFloor;
  return (
    <>
      <ScrollCard variant="gold">
        <div className="event-heading">
          <h2>{name}</h2>
          <SealBadge variant={locked ? 'ink' : 'jade'}>
            需<RealmLabel realmId={config.requiredRealm} />
            {kind === 'forbidden'
              ? ` · ${SECT_RANKS[TRIAL_CONFIG.forbidden.minRank].name}`
              : ''}
          </SealBadge>
        </div>
        <p className="sect-intro">
          {kind === 'arena'
            ? '六派历史投影，依各派招式与先后编排交锋；首胜领取声望与称号。'
            : '逐层挑战，不可跳关；首次通关奖励随进度永久保存，叛门不会重置。'}
          本场不消耗精力，失利可调整配招再战。
        </p>
        {kind !== 'arena' && (
          <JadeProgressBar
            label="最高通关"
            ratio={progress / TRIAL_CONFIG[kind].floors.length}
            valueText={`${progress}/${TRIAL_CONFIG[kind].floors.length}`}
          />
        )}
        {kind === 'tower' && (
          <SealButton
            className="w-full mt-4"
            variant="gold"
            disabled={
              !progress || p.trials.wendingLastRewardDay >= p.stamina.lastResetDayKey
            }
            onClick={() => run({ type: 'towerSalary' })}
          >
            领取问鼎俸禄 ·{' '}
            <GameNumber
              value={progress * TRIAL_CONFIG.tower.dailySpiritStonesPerFloor}
              suffix=" 灵石"
            />
          </SealButton>
        )}
        <ul className="event-trial-list">
          {kind === 'arena'
            ? TRIAL_CONFIG.arena.projections.map((e) => {
                const sect = SECTS.find((s) => s.id === e.sectId)!,
                  cleared = p.trials.swordArenaClearedSects.includes(e.sectId);
                return (
                  <li key={e.sectId}>
                    <div className="event-heading">
                      <img src={`/assets/sects/sect_${e.sectId}.png`} alt="" />
                      <h3>{e.enemy.name}</h3>
                    </div>
                    <p className="sect-meta">
                      {e.enemy.activeSkillIds.map((id) => getSkillConfig(id)?.name).join(' → ')}
                    </p>
                    <p className="sect-intro">
                      首胜：{rewardText(e.reward)} · 声望 +{e.reputation} · 称号「{e.title}」
                    </p>
                    {cleared && <SealBadge variant="gold">{e.title}</SealBadge>}
                    <SealButton
                      variant="jade"
                      disabled={locked || cleared}
                      aria-label={`论剑${sect.name}`}
                      onClick={() => { setScene({ id: `swordArena.${e.sectId}`, kind: 'trial' }); run({ type: 'arena', sectId: e.sectId }); }}
                    >
                      {cleared ? '首胜已铭' : '挑战投影'}
                    </SealButton>
                  </li>
                );
              })
            : TRIAL_CONFIG[kind].floors.map((f) => (
                <li key={f.floor} className={f.floor === progress + 1 ? 'trial-next' : ''}>
                  <div className="event-heading">
                    <h3>
                      第 {f.floor} 层 · {f.enemy.name}
                    </h3>
                    <SealBadge variant={f.floor <= progress ? 'jade' : 'ink'}>
                      {f.floor <= progress
                        ? '已通关'
                        : f.floor === progress + 1
                          ? '待挑战'
                          : '未抵达'}
                    </SealBadge>
                  </div>
                  <p className="sect-intro">首通：{rewardText(f.reward, p)}</p>
                  <SealButton
                    variant="jade"
                    disabled={locked || f.floor !== progress + 1}
                    aria-label={`挑战${name}第${f.floor}层`}
                    onClick={() => {
                      const alternate = f.reward.items.find((item) => getGongfaSource(item.itemId));
                      setScene(kind === 'forbidden' ? { id: `forbidden.${f.floor}`, kind: 'trial' }
                        : { id: 'tower', kind: 'trial', subtitle: `第 ${f.floor} 层` });
                      run(kind === 'forbidden' ? { type: kind, floor: f.floor,
                        inheritance: alternate && getGongfaOfferQuote(p, alternate.itemId) } : { type: kind, floor: f.floor });
                    }}
                  >
                    挑战守关
                  </SealButton>
                </li>
              ))}
        </ul>
        {notice && (
          <p role="status" className="sect-notice">
            {notice}
          </p>
        )}
      </ScrollCard>
      <BattleReportModal
        report={report}
        title={`${name}战报`}
        scene={scene}
        settlementNote="结果已入档，回放不会重复发奖。平局视为未通关。"
        onClose={() => setReport(null)}
      />
    </>
  );
}
export function PortalPanel() {
  const p = useGameStore((s) => s.player),
    [open, setOpen] = useState(false),
    { notice, run } = useWorldAction(),
    req = getDajinPortalRequirements(p),
    c = TRIAL_CONFIG.portal;
  return (
    <ScrollCard variant="gold">
      <h2 className="sect-subtitle">古传送阵 · 大晋筹备</h2>
      <p className="mud-flavor">界石沉默，四道灵纹等待点亮。</p>
      <ul className="portal-requirements">
        {req.map((r) => (
          <li key={r.id}>
            <span>
              {r.id === 'realm'
                ? <RealmLabel realmId={c.requiredRealm}>{getRealmConfig(c.requiredRealm).name}{getRealmConfig(c.requiredRealm).periodNames[c.requiredPeriod]}</RealmLabel>
                : r.id === 'token'
                  ? <ItemName itemId={c.tokenItemId} />
                  : r.label}
            </span>
            <SealBadge variant={p.trials.dajinPortalReady || r.met ? 'jade' : 'ink'}>
              {p.trials.dajinPortalReady || r.met ? '已备' : '待筹'}
            </SealBadge>
          </li>
        ))}
      </ul>
      <SealButton
        variant="gold"
        className="w-full mt-4"
        disabled={!p.trials.dajinPortalReady && !req.every((r) => r.met)}
        onClick={() => setOpen(true)}
      >
        {p.trials.dajinPortalReady ? '查看大晋篇预告' : '举行启阵仪式'}
      </SealButton>
      {notice && (
        <p role="status" className="sect-notice">
          {notice}
        </p>
      )}
      <ScrollModal
        open={open}
        title={p.trials.dajinPortalReady ? '界路已备' : '古阵启灵'}
        onClose={() => setOpen(false)}
      >
        <p className="mud-flavor">
          {p.trials.dajinPortalReady ? (
            c.preview
          ) : (
            <>
              荐书映入阵心，问鼎之光相应。投入{' '}
              <GameNumber value={c.spiritStoneCost} suffix=" 灵石" />
              ，完成古阵筹备。荐书保留，当前仍在川国。
            </>
          )}
        </p>
        {!p.trials.dajinPortalReady && (
          <SealButton
            variant="gold"
            className="w-full"
            onClick={() => run({ type: 'portal' })}
          >
            确认启阵
          </SealButton>
        )}
        {notice && (
          <p role="status" className="sect-notice">
            {notice}
          </p>
        )}
      </ScrollModal>
    </ScrollCard>
  );
}
