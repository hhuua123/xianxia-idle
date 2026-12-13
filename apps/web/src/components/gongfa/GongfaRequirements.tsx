import { GameButton } from '../game/GameButton';
import { REALMS, getGongfaPayment, meetsGongfaRealm, type PlayerState, type RealmId } from '@xianxia/shared';
import { useGameStore } from '../../stores/gameStore';
import { RealmLabel } from '../game/RealmGrade';

export { formatGameNumber as gongfaNumber } from '../../utils/formatNumber';
import { formatGameNumber as gongfaNumber } from '../../utils/formatNumber';

function BalanceRow({ label, current, required, onward, action }: {
  label: string; current: number; required: number; onward?: string; action?: () => void;
}) {
  const gap = Math.max(0, required - current);
  return <div data-missing={gap > 0}>
    <dt>{label}</dt>
    <dd>
      <span>当前 {gongfaNumber(current)} / 需 {gongfaNumber(required)}</span>
      {gap > 0 ? <strong> · 差 {gongfaNumber(gap)}</strong> : <span> · 已满足</span>}
      {gap > 0 && onward && <GameButton skin="link" fit type="button" className="gongfa-link" onClick={action}>{onward}</GameButton>}
    </dd>
  </div>;
}

export function GongfaRequirements({ player, payment, realm, contribution, skillId }: {
  player: PlayerState; payment: ReturnType<typeof getGongfaPayment>; realm: RealmId; contribution?: number; skillId?: string;
}) {
  const visit = useGameStore((s) => s.visitGongfaDestination);
  const meditate = () => useGameStore.getState().setActiveTab('cultivate');
  const actualRealm = player.realm.realmId;
  const realmMet = meetsGongfaRealm(actualRealm, realm);
  const realmGap = REALMS.findIndex(({ id }) => id === realm) - REALMS.findIndex(({ id }) => id === actualRealm);
  const poolTooSmall = payment.capacityBlocked;

  return <section className="gongfa-requirements" aria-label="修炼条件与费用">
    <h3>修炼条件与费用</h3>
    <p>本次费用 {gongfaNumber(payment.cost)} 灵气{payment.savedQi > 0 && <> · 法宝节省 {gongfaNumber(payment.savedQi)}</>}</p>
    {(payment.creditSpent > 0 || (player.migrationStudyQiCredit ?? 0) > 0) &&
      <p>迁移额度余额 {gongfaNumber(player.migrationStudyQiCredit ?? 0)} · 先抵扣 {gongfaNumber(payment.creditSpent)}</p>}
    <p><strong>剩余实扣灵气 {gongfaNumber(payment.qiSpent)}</strong></p>
    <dl className="gongfa-requirement-list">
      <BalanceRow label={player.qiV2 ? '可用主阵灵气' : player.qiEconomyRulesVersion ? '可支付基础灵气' : '灵气储备'} current={player.spiritQi} required={payment.qiSpent}
        onward={poolTooSmall ? '前往聚灵阵' : '前往修行'} action={poolTooSmall ? () => visit('array',skillId) : meditate} />
      <BalanceRow label="聚灵阵容量" current={payment.poolCapacity} required={player.qiEconomyRulesVersion ? payment.cost : payment.qiSpent}
        onward="前往聚灵阵" action={() => visit('array',skillId)} />
      {poolTooSmall && payment.requiredArrayLevel !== null && <p>基础池容量至少需聚灵阵第 {payment.requiredArrayLevel} 重。</p>}
      {contribution !== undefined && <BalanceRow label="宗门贡献" current={player.sect.contribution} required={contribution}
        onward={player.sect.currentSectId ? '前往师门领差事' : '查看师门'}
        action={player.sect.currentSectId ? () => visit('duties') : () => useGameStore.getState().setActiveTab('sect')} />}
      <div data-missing={!realmMet}>
        <dt>境界</dt>
        <dd>
          当前 <RealmLabel realmId={actualRealm} /> / 需 <RealmLabel realmId={realm} />
          {realmMet ? ' · 已满足' : <>
            <strong> · 尚差 {realmGap} 个大境界</strong>
            <GameButton skin="link" fit type="button" className="gongfa-link" onClick={meditate}>前往修行突破</GameButton>
          </>}
        </dd>
      </div>
    </dl>
  </section>;
}
