import { GameButton } from '../game/GameButton';
import { usePhone } from '../phone/PhonePages';
import { useState } from 'react';
import {
  SYSTEM_CONFIG, fragmentKey, getSubsystemClaimStatus, nextSubsystemTier, subsystemLockReason, subsystemTiers,
  systemLevelCost, resourceUnits, type SubsystemConfig, type SystemCategoryId, type SystemCommand,
} from '@xianxia/shared';
import { ScrollModal } from '../game';
import { Emblem, useSystem } from './systemBits';
import { effectText, fragmentSource, itemLabel, obtainableTiers, tierName } from '../../lib/systemPresentation';

type Submit = (command: SystemCommand) => Promise<unknown>;

function LevelPips({ level, tier }: { level: number; tier?: string }) {
  return (
    <span className="sys-pips" data-tier={tier ?? 'none'} aria-label={`等级 ${level}/${SYSTEM_CONFIG.maxLevel}`}>
      {Array.from({ length: SYSTEM_CONFIG.maxLevel }, (_, i) => <i key={i} className={i < level ? 'is-on' : ''} />)}
    </span>
  );
}

function warehouseLine(sub: SubsystemConfig, player: ReturnType<typeof useSystem>['player'], ceiling: number | null) {
  if (ceiling === null) return null;
  const held = sub.kind === 'qi' ? player.spiritQi : sub.warehouse ? Math.floor(resourceUnits(player.resources[sub.warehouse])) : 0;
  const cap = ceiling / SYSTEM_CONFIG.overflowCapacityMultiplier;
  return (
    <p className="sys-card-store">
      现存 <b className={held > cap ? 'is-over' : ''}>{held.toLocaleString('zh-CN')}</b> / 容量 {cap.toLocaleString('zh-CN')}
      <span>可溢出至 {ceiling.toLocaleString('zh-CN')}</span>
    </p>
  );
}

function SubsystemCard({ sub, submit, busy, onPick }: { sub: SubsystemConfig; submit: Submit; busy: boolean; onPick: (sub: SubsystemConfig, card: boolean) => void }) {
  const { player, sys } = useSystem();
  const progress = sys.subsystems[sub.id];
  const tiers = subsystemTiers(sub);
  const reachable = obtainableTiers(player, sub.id);
  const next = nextSubsystemTier(player, sub);
  const nextReachable = !!next && reachable.includes(next);
  const held = next ? sys.fragments[fragmentKey(sub.id, next)] ?? 0 : 0;
  const lock = subsystemLockReason(player, sub);
  const canSynth = !!next && held >= SYSTEM_CONFIG.fragmentsPerTier && (!progress || progress.level >= SYSTEM_CONFIG.maxLevel);
  const cost = progress && progress.level < SYSTEM_CONFIG.maxLevel ? systemLevelCost(progress.tier, progress.level) : null;
  const claim = sub.category === 'resource' ? getSubsystemClaimStatus(player, sub.id) : null;
  const source = next ? fragmentSource(sub.id, next) : undefined;
  return (
    <article className={`sys-card${progress ? ' is-open' : ''}`} data-tier={progress?.tier ?? 'none'}>
      <span className="sys-card-corner is-tl" aria-hidden="true" />
      <span className="sys-card-corner is-br" aria-hidden="true" />
      <header>
        <Emblem id={sub.id} tier={progress?.tier} locked={!progress} />
        <div className="sys-card-title">
          <h4>{sub.name}</h4>
          <div className="sys-card-tier">
            {progress ? <><b data-tier={progress.tier}>{tierName(progress.tier)}</b><LevelPips level={progress.level} tier={progress.tier} /></>
              : <span className="sys-muted">未开启</span>}
          </div>
        </div>
      </header>
      <p className="sys-card-brief">{sub.brief}</p>
      <div className="sys-card-effect">
        {progress ? (
          <>
            <p><span>当前</span>{effectText(player.realm.realmId, sub, progress.tier, progress.level)}</p>
            {progress.level < SYSTEM_CONFIG.maxLevel && <p className="is-next"><span>下级</span>{effectText(player.realm.realmId, sub, progress.tier, progress.level + 1)}</p>}
          </>
        ) : (
          <p><span>{tierName(tiers.find((t) => reachable.includes(t)) ?? tiers[0])}一级</span>{effectText(player.realm.realmId, sub, tiers.find((t) => reachable.includes(t)) ?? tiers[0], 1)}</p>
        )}
      </div>
      {claim && progress && (
        <>
          {warehouseLine(sub, player, claim.ceiling)}
          <div className="sys-card-claim">
            <span>今日可领 <b>{claim.amount.toLocaleString('zh-CN')}</b>{sub.resourceName ? ` ${sub.resourceName}` : ' 份'}</span>
            {lock ? <span className="sys-lock">{lock}</span> : (
              <span className="sys-claim-actions">
                <GameButton skin="custom" type="button" className="sys-btn is-gold" disabled={busy || !claim.canClaim}
                  onClick={() => sub.kind === 'pick' ? onPick(sub, false) : void submit({ type: 'claim', system: sub.id })}>
                  {claim.baseUsed ? '今日已领' : '领取'}
                </GameButton>
                {claim.baseUsed > 0 && (
                  <GameButton skin="custom" type="button" className="sys-btn is-ghost" disabled={busy || !claim.canUseCard}
                    title="消耗一张领取次数卡再领一次"
                    onClick={() => sub.kind === 'pick' ? onPick(sub, true) : void submit({ type: 'claim', system: sub.id, card: true })}>
                    用卡再领 {claim.cardsUsed}/{claim.cardLimit}
                  </GameButton>
                )}
              </span>
            )}
          </div>
        </>
      )}
      <footer>
        {next && nextReachable && (
          <div className="sys-frag" data-tier={next}>
            <span className="sys-frag-icon" aria-hidden="true" />
            <span>{tierName(next)}碎片</span>
            <span className="sys-frag-bar"><i style={{ width: `${Math.min(100, held / SYSTEM_CONFIG.fragmentsPerTier * 100)}%` }} /></span>
            <b>{held}/{SYSTEM_CONFIG.fragmentsPerTier}</b>
            {source && <small>出自{source.name}抽奖</small>}
          </div>
        )}
        <div className="sys-card-actions">
          {canSynth && (
            <GameButton skin="custom" type="button" className="sys-btn is-jade is-pulse" disabled={busy} onClick={() => void submit({ type: 'synthesize', system: sub.id })}>
              {progress ? `晋升${tierName(next!)}` : '合成开启'}
            </GameButton>
          )}
          {cost !== null && (
            <>
              <GameButton skin="custom" type="button" className="sys-btn" disabled={busy || sys.exp < cost} onClick={() => void submit({ type: 'levelUp', system: sub.id })}>
                升级 <small>{cost} 经验</small>
              </GameButton>
              <GameButton skin="custom" type="button" className="sys-btn is-ghost" disabled={busy || sys.exp < cost} onClick={() => void submit({ type: 'levelUp', system: sub.id, times: 10 })}>
                连升
              </GameButton>
            </>
          )}
          {progress && progress.level >= SYSTEM_CONFIG.maxLevel && !canSynth && (!next || nextReachable) && (
            <span className="sys-muted">{next && nextReachable ? `集齐${tierName(next)}碎片可晋阶` : '已臻圆满'}</span>
          )}
        </div>
      </footer>
    </article>
  );
}

export function PickDialog({ sub, card, onClose, submit }: { sub: SubsystemConfig | null; card: boolean; onClose: () => void; submit: Submit }) {
  const { player } = useSystem();
  const status = sub ? getSubsystemClaimStatus(player, sub.id) : null;
  return (
    <ScrollModal open={!!sub} title={sub ? `${sub.name} · 择一领取` : ''} onClose={onClose} className="sys-modal">
      {sub && status && (
        <>
          <p className="sys-modal-tip">本次领取 {status.amount} 份{card ? '（消耗一张领取次数卡）' : ''}</p>
          <ul className="sys-pick-grid">
            {sub.picks?.map((id) => (
              <li key={id}>
                <GameButton skin="custom" type="button" className="sys-pick" onClick={async () => { await submit({ type: 'claim', system: sub.id, pick: id, card }); onClose(); }}>
                  <span className="sys-pick-orb" aria-hidden="true" />
                  {itemLabel(id)}
                </GameButton>
              </li>
            ))}
          </ul>
        </>
      )}
    </ScrollModal>
  );
}

export function SubsystemGrid({ category, submit, busy }: { category: Exclude<SystemCategoryId, 'special'>; submit: Submit; busy: boolean }) {
  const [pick, setPick] = useState<{ sub: SubsystemConfig; card: boolean } | null>(null);
  const phone = usePhone();
  const { player, sys } = useSystem();
  const [selected, setSelected] = useState<string>();
  // Existing progress and fragments stay accessible even if the pool changes.
  const list = SYSTEM_CONFIG.subsystems.filter((s) => {
    if (s.category !== category) return false;
    const next = nextSubsystemTier(player, s);
    return sys.subsystems[s.id] || (next && (obtainableTiers(player, s.id).includes(next) ||
      sys.fragments[fragmentKey(s.id, next)] >= SYSTEM_CONFIG.fragmentsPerTier));
  });
  const current = list.find(sub => sub.id === selected) ?? list[0];
  if (!current) return null;
  return (
    <>
      {phone && <nav className="sys-choices" aria-label="选择子系统">
        {list.map(sub => (
          <GameButton skin="custom" type="button" key={sub.id} aria-pressed={current === sub} onClick={() => setSelected(sub.id)}>
            <Emblem id={sub.id} size="sm" tier={sys.subsystems[sub.id]?.tier} locked={!sys.subsystems[sub.id]} />
            {sub.name}
          </GameButton>
        ))}
      </nav>}
      <div className="sys-grid">
        {(phone ? [current] : list).map((sub) => (
          <SubsystemCard key={sub.id} sub={sub} submit={submit} busy={busy} onPick={(s, card) => setPick({ sub: s, card })} />
        ))}
      </div>
      <PickDialog sub={pick?.sub ?? null} card={pick?.card ?? false} onClose={() => setPick(null)} submit={submit} />
    </>
  );
}
