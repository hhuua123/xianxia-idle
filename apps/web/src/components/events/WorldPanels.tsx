import { PurchaseControl } from '../game/PurchaseControl';
import { useActionNotice } from '../game/ActionNotice';
import { ItemName, ItemGrade, RealmLabel } from '../game/RealmGrade';
import { GameNumber } from '../game/GameNumber';
import { useState } from 'react';
import {
  getWorldCycleStatus,
  getNextFairYears,
  CYCLE_CONFIG,
  TRIAL_CONFIG,
  getItemConfig,
  getAlternateGongfa, getGongfaOfferQuote, getGongfaSource,
  isInsightPillPaused,
  getRealmConfig,
  getDajinPortalRequirements,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore, type WorldCommand } from '../../stores/gameStore';
import {
  ScrollCard,
  SealButton,
  SealBadge,
  ScrollModal,
  floatText,
} from '../game';
function useWorldAction() {
  const act = useGameStore((s) => s.worldAction),
    [notice, setNotice] = useActionNotice('');
  return {
    notice,
    run: async (c: WorldCommand) => {
      const r = await settledLocalAction(act(c));
      setNotice(r.message, !r.ok || (r.detail?.report && !r.detail.won) ? 'cinnabar' : 'gold');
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
              <PurchaseControl source={{type:'fair', inheritance:offer}} itemId={itemId}
                price={g.price} remaining={g.limit-count} bundle={g.quantity}
                disabled={!active || (!!alternate && !offer) || isInsightPillPaused(p,itemId)}
                label={`易宝购入${getItemConfig(itemId)?.name ?? '宗门传承'}`}
                text={active && count >= g.limit ? '本期售罄' : '购入'} />
            </li>
          );
        })}
      </ul>

    </ScrollCard>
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
      <p className="mud-flavor">界石沉默，五道灵纹等待点亮。</p>
      <ul className="portal-requirements">
        {req.map((r) => (
          <li key={r.id}>
            <span>
              {r.id === 'realm'
                ? <RealmLabel realmId={c.requiredRealm}>{getRealmConfig(c.requiredRealm).name}{getRealmConfig(c.requiredRealm).periodNames[c.requiredPeriod]}{c.requiredLayer}层</RealmLabel>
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

      </ScrollModal>
    </ScrollCard>
  );
}
