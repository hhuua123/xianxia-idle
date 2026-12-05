import { useCallback, useEffect, useMemo, useRef, useState, type Ref } from 'react';
import {
  countUnlockedItem, getPetYard, getSpiritArrayLevel, queryPetOffer, resourceUnits,
  type BattleResult, type PetCommand, type PetSpecies,
  PET_CONFIG,
} from '@xianxia/shared';
import { useGameStore } from '../stores/gameStore';
import { BattleReportModal, GameBackButton, GameNumber, ScrollModal, floatText } from '../components/game';
import { usePetSubmit } from '../components/pet/usePetSubmit';
import type { PetReceipt } from '../services/petActions';
import { GrantList, SourceList, type PetEntry, type PetOffer } from '../components/pet/PetBits';
import { PetCombatCard, PetHero, PetPath, PetRoster } from '../components/pet/PetPartner';
import { PetGrowthPanel, petGuidance, type GrowthHandlers, type GrowthTab, type Sacrifice } from '../components/pet/PetGrowth';
import { PetCodexView, PetSourcesView, type SourceAnchor } from '../components/pet/PetSources';
import { BreakthroughConfirmBody, CodexDetail, EvolutionReveal, PetConfirm, PetDisposeDialog } from '../components/pet/PetDialogs';
import { PetLegacyArchiveView, PetLockedIntro, PetMigrationPanel, PetStarterPicker } from '../components/pet/PetOnboarding';
import { CompanionPanel } from '../components/growth/PreservationPanels';
import { consumePetNav } from '../components/pet/PetEntryLinks';
import { itemName, materialSources, petReason, type MaterialSource } from '../lib/petPresentation';
import './pet-yard.css';

type View = 'partners' | 'sources' | 'codex' | 'legacy';
type ConfirmKind = 'breakthrough' | 'refine' | 'potential';
interface ConfirmState { kind: ConfirmKind; offer: PetOffer; sacrifice?: Sacrifice }
interface RevealState { from: { speciesId: PetSpecies; bloodStage: 1 | 2 | 3 | 4; formName: string }; receipt: PetReceipt }

const COMMAND_LABEL: Partial<Record<PetCommand['type'], string>> = {
  train: '培养', absorb: '吸纳血精', breakthrough: '血脉突破', refine: '淬炼', activatePotential: '激活潜能',
  claimPotential: '领取赠珠', claimSect: '领取宗门日供', claimHunts: '领取巡猎奖励', hunt: '巡猎', claimMilestone: '领取里程碑',
  buyPet: '购买灵兽', exchangePet: '兑换灵兽', buyMaterial: '购买', exchangeFeed: '兑换兽元丹', exchangeOrb: '兑换兽王珠',
  dispose: '处置', starter: '领养', claimPending: '领取待领灵兽', active: '出战调整', lock: '锁定调整', migrate: '迁入',
};

function ReceiptCost({ cost }: { cost: PetReceipt['cost'] }) {
  const parts: { id: string; label: string; n: number }[] = [
    { id: 'qi', label: '灵气', n: cost.qi }, { id: 'stones', label: '灵石', n: cost.stones },
    ...Object.entries(cost.items).map(([id, n]) => ({ id, label: itemName(id), n })),
  ].filter((p) => p.n > 0);
  if (!parts.length) return null;
  return <> · 消耗 {parts.map((p, i) => <span key={p.id}>{i > 0 && '、'}{p.label} <GameNumber value={p.n} /></span>)}</>;
}

export function PetYardPage({ backRef }: { backRef: Ref<HTMLButtonElement> }) {
  const player = useGameStore((s) => s.player);
  const setTab = useGameStore((s) => s.setActiveTab);
  const yard = useMemo(() => getPetYard(player), [player]);
  const { state, submit, dismiss, busy, message, check, checking, syncMessage, needsReauth, authorityMissing } = usePetSubmit();
  const [initialNav] = useState(consumePetNav);
  const [view, setView] = useState<View>(initialNav?.view ?? 'partners');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [growthTab, setGrowthTab] = useState<GrowthTab | null>(null);
  const [sacrifice, setSacrifice] = useState<Sacrifice>({ type: 'fragments' });
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [disposeOpen, setDisposeOpen] = useState(false);
  const [reveal, setReveal] = useState<RevealState | null>(null);
  const [codex, setCodex] = useState<{ speciesId: PetSpecies; stage: 1 | 2 | 3 | 4 } | null>(null);
  const [sourceItem, setSourceItem] = useState<string | null>(null);
  const [report, setReport] = useState<{ key: number; result: BattleResult; realmId?: string } | null>(null);
  const pendingAnchor = useRef<SourceAnchor | null>(initialNav?.anchor ?? null);

  const entry: PetEntry | undefined = yard.owned.find((o) => o.pet.petId === selectedId)
    ?? yard.owned.find((o) => o.pet.petId === yard.activePetId) ?? yard.owned[0];
  const petId = entry?.pet.petId ?? null;

  useEffect(() => { setGrowthTab(null); setSacrifice({ type: 'fragments' }); }, [petId]);
  useEffect(() => {
    if (sacrifice.type === 'pet' && !yard.owned.some((o) => o.pet.petId === sacrifice.petId)) setSacrifice({ type: 'fragments' });
  }, [yard, sacrifice]);
  useEffect(() => {
    if (state.phase !== 'done') return;
    const t = window.setTimeout(dismiss, 4000);
    return () => window.clearTimeout(t);
  }, [state, dismiss]);
  useEffect(() => {
    // 结果未确认：收起确认框，让玩家直接核对最新权威余额。
    if (state.phase === 'unconfirmed') setConfirm(null);
  }, [state.phase]);
  useEffect(() => {
    if (view !== 'sources' || !pendingAnchor.current) return;
    const el = document.getElementById(`pet-src-${pendingAnchor.current}`);
    pendingAnchor.current = null;
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    el?.focus({ preventScroll: true });
  }, [view]);

  const breakOffer = useMemo(() => entry && entry.pet.bloodStage < 4
    ? queryPetOffer(player, { type: 'breakthrough', petId: entry.pet.petId, sacrifice }) : null, [player, entry, sacrifice]);
  const guidance = entry ? petGuidance(player, entry, breakOffer) : null;

  const afterReceipt = useCallback((receipt: PetReceipt) => {
    const name = COMMAND_LABEL[receipt.command as PetCommand['type']] ?? '灵兽事务';
    const count = receipt.count > 1 ? ` ×${receipt.count}` : '';
    floatText(`${name}${count}${receipt.stopReason ? ' · 已停止' : ' · 已结算'}`, 'jade');
    if (receipt.report) {
      const now = useGameStore.getState().player;
      const tier = (now.pets?.day.rewardRealm ?? now.realm.realmId) as keyof typeof PET_CONFIG.patrolEnemyByRealm;
      const realmId = PET_CONFIG.patrolEnemyByRealm[tier]?.split('/')[0];
      setReport({ key: receipt.actionId, result: receipt.report, realmId });
    }
    if (['starter', 'claimPending', 'buyPet', 'exchangePet'].includes(receipt.command)) {
      const latest = useGameStore.getState().player.pets?.owned;
      const newest = latest?.reduce((a, b) => (b.petId > a.petId ? b : a), latest[0]!);
      if (newest) { setSelectedId(newest.petId); setView('partners'); }
    }
  }, []);

  const submitCommand = useCallback((command: PetCommand) => { submit(command, { onSettled: afterReceipt }); }, [submit, afterReceipt]);
  const submitOffer = useCallback((offer: PetOffer) => { submit(offer.action, { onSettled: afterReceipt }); }, [submit, afterReceipt]);

  const runConfirm = () => {
    if (!confirm || !entry) return;
    const snapshot = { speciesId: entry.pet.speciesId, bloodStage: entry.pet.bloodStage, formName: entry.form.formName };
    const kind = confirm.kind;
    const ok = submit(confirm.offer.action, {
      onSettled: (receipt) => {
        setConfirm(null);
        afterReceipt(receipt);
        if (kind === 'breakthrough') setReveal({ from: snapshot, receipt });
      },
    });
    if (!ok) {
      // 失败：不换图、不扣费、保留选择；报价过期时就地刷新。
      const latest = useGameStore.getState().player;
      setConfirm({ ...confirm, offer: queryPetOffer(latest, confirm.offer.action.command) });
    }
  };

  const growth: GrowthHandlers = {
    busy,
    submitOffer: (offer) => submitOffer(offer),
    confirm: (kind, offer, sac) => setConfirm({ kind, offer, sacrifice: sac }),
    submitCommand,
    showSource: setSourceItem,
  };
  const goSource = (source: MaterialSource) => {
    setSourceItem(null);
    if (source.target.kind === 'tab') { setTab(source.target.tab); return; }
    pendingAnchor.current = source.target.anchor;
    if (view === 'sources') {
      document.getElementById(`pet-src-${source.target.anchor}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      pendingAnchor.current = null;
    } else setView('sources');
  };
  const openSources = (anchor: SourceAnchor) => { pendingAnchor.current = anchor; setView('sources'); };

  const claimable = yard.pendingMilestones.length + (yard.pendingHuntWins > 0 ? 1 : 0)
    + (['king', 'emperor'] as const).filter((k) => yard.rewardEligible[k] && !yard.claims.includes(k)).length
    + (queryPetOffer(player, { type: 'claimSect' }).count > 0 ? 1 : 0) + (yard.pendingStarter ? 1 : 0);
  const capacity = getSpiritArrayLevel(player.spiritArrayLevel, player.qiEconomyRulesVersion).poolCapacity;
  const migrateOffer = yard.version !== 2 ? queryPetOffer(player, { type: 'migrate' }) : null;
  const joined = yard.species[0]!.unlocked;
  const archive = yard.legacyAccess?.mode === 'archive' ? yard.legacyAccess.data : null;
  const pendingOffer = yard.pendingStarter ? queryPetOffer(player, { type: 'claimPending' }) : null;

  const resources: [string, string, number, string?][] = [
    ['qi', player.qiV2 ? '主阵灵气' : '灵气主池', player.spiritQi, `/ ${capacity}`],
    ['stone', '灵石', resourceUnits(player.resources.spiritStone)],
    ['pet_coupon', itemName('pet_coupon'), countUnlockedItem(player, 'pet_coupon')],
    ['pet_essence', itemName('pet_essence'), countUnlockedItem(player, 'pet_essence')],
    ['pet_fragment', itemName('pet_fragment'), countUnlockedItem(player, 'pet_fragment')],
    ['pet_marrow', itemName('pet_marrow'), countUnlockedItem(player, 'pet_marrow')],
    ['pet_orb', itemName('pet_orb'), countUnlockedItem(player, 'pet_orb')],
  ];

  return (
    <>
      <header className="pet-header">
        <div className="pet-header-title">
          <GameBackButton ref={backRef} label="返回大厅" onClick={() => setTab('cultivate')} />
          <h1>川国修仙录 · 灵兽苑</h1>
        </div>
        {authorityMissing ? (
          <p className="pet-resources pet-resources--pending" role="note">云端存档尚未恢复：为避免把本机数据当作云端资产，余额与灵兽暂不显示。</p>
        ) : <dl className="pet-resources" aria-label="灵兽资源">
          {resources.map(([id, label, value, suffix]) => (
            <div key={id} className="pet-resource">
              <dt>{label}</dt>
              <dd>
                {id === 'qi' ? <><GameNumber value={value} /><small> / <GameNumber value={capacity} /></small></> : <GameNumber value={value} />}
                {suffix && id !== 'qi' && <small>{suffix}</small>}
              </dd>
            </div>
          ))}
        </dl>}
        <nav className="pet-views" role="tablist" aria-label="灵兽苑分区">
          {([['partners', '伙伴'], ['sources', '材料与日常'], ['codex', '图鉴'], ...(archive ? [['legacy', '旧档']] as const : [])] as const).map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}
              aria-label={id === 'legacy' ? '旧伙伴档案' : undefined}>
              {label}
              {id === 'sources' && claimable > 0 && <span className="pet-badge" aria-label={`${claimable} 项可领取`}>{claimable}</span>}
              {id === 'codex' && <small> {yard.codex.length}/24</small>}
            </button>
          ))}
        </nav>
      </header>

      <div className="pet-status-line" role="status" aria-live="polite">
        {state.phase === 'pending' && (
          <div className="pet-banner" data-tone="pending" data-state="pending">
            <p>
              <b>{COMMAND_LABEL[state.command] ?? '灵兽事务'}提交中</b>
              {state.actionId !== null && <span className="pet-muted"> · 动作 #{state.actionId}</span>}
              ：{state.inFlight ? '正在等待服务器结算回执，确认前不会改变灵兽与资源。' : <>原请求已保留在同步队列，尚未取得结果{syncMessage && `（${syncMessage}）`}。</>}
            </p>
            {!state.inFlight && (
              <button type="button" className="pet-btn pet-btn--small" disabled={checking} onClick={() => void check()}>
                {checking ? '同步中…' : '同步原请求'}
              </button>
            )}
          </div>
        )}
        {state.phase === 'unconfirmed' && (
          <div className="pet-banner pet-banner--unconfirmed" data-tone="unconfirmed" data-state="unconfirmed" role="alert" aria-labelledby="pet-unconfirmed-title">
            <p id="pet-unconfirmed-title">
              <b>{COMMAND_LABEL[state.command] ?? '灵兽事务'}结果待核对</b>
              <span className="pet-muted"> · 动作 #{state.actionId} · 存档 v{state.baseVersion}</span>
            </p>
            <p>请求结果尚未确认，服务器<b>可能已经执行扣费与发放</b>，回执尚未核实。原请求已保留，核对完成前不能发起新的灵兽操作，也不要重新购买。</p>
            {state.before ? (
              <ul className="pet-wallet-diff" aria-label="提交前本机余额">
                {Object.entries(state.before).filter(([key, v]) => key === 'stone' || key === 'qi' || v.value > 0).map(([key, v]) => (
                  <li key={key}>{v.label} <GameNumber value={v.value} /></li>
                ))}
              </ul>
            ) : <p className="pet-muted">页面重新打开后没有提交前的可信余额记录，暂无可比较数据；以核对后的服务器回执为准。</p>}
            {state.before && <p className="pet-muted">以上为提交前余额；服务器最新结果在核对成功后显示。</p>}
            {needsReauth
              ? <p className="pet-error">登录已失效：原请求与待核对记录已保留，请在“设置”中重新登录同一账号后再核对。</p>
              : syncMessage && syncMessage !== '同步中' && syncMessage !== '已同步' && <p className="pet-muted" data-role="sync-message">同步状态：{syncMessage}</p>}
            <button type="button" className="pet-btn pet-btn--primary pet-btn--small" disabled={checking || needsReauth} onClick={() => void check()}
              title={needsReauth ? '请先重新登录' : undefined}>
              {checking ? '核对中…' : '同步核对'}
            </button>
          </div>
        )}
        {state.phase === 'failed' && (
          <p className="pet-banner" data-tone={state.stale ? 'stale' : 'error'} data-state="failed">
            {COMMAND_LABEL[state.command] ?? '操作'}未结算：{message}{state.stale ? '' : '。本次未扣除资源，选择已保留。'}
            <button type="button" className="pet-link" onClick={dismiss}>知道了</button>
          </p>
        )}
        {state.phase === 'done' && (
          <p className="pet-banner" data-tone="ok" data-state="done">
            {COMMAND_LABEL[state.receipt.command as PetCommand['type']] ?? '操作'}{state.adopted ? '已核对确认' : '成功'}
            {state.receipt.count > 1 && ` ×${state.receipt.count}`}
            {state.receipt.stopReason && `（停止：${petReason(state.receipt.stopReason)}）`}
            <ReceiptCost cost={state.receipt.cost} />
            {Object.keys(state.receipt.grant).length > 0 && <> · 获得 <GrantList grant={state.receipt.grant} /></>}
          </p>
        )}
        {yard.pendingStarter && pendingOffer && (
          <p className="pet-banner" data-tone="stale">
            待领灵兽：{yard.species.find((s) => s.speciesId === yard.pendingStarter)?.formName}（灵兽袋已满时暂存，保留原领取记录）
            {pendingOffer.count > 0
              ? <button type="button" className="pet-btn pet-btn--small" disabled={busy} onClick={() => submitCommand({ type: 'claimPending' })}>领取</button>
              : <span> · {petReason(pendingOffer.stopReason ?? pendingOffer.plan.missing[0])}</span>}
          </p>
        )}
      </div>

      <main className="pet-main" data-view={view}>
        {authorityMissing ? (
          <div className="pet-onboard" data-state="authority-missing">
            <h2>{needsReauth ? '登录已失效' : '正在恢复云端存档'}</h2>
            <p className="pet-muted">{needsReauth
              ? '原请求与待核对记录已保留。请在“设置”中重新登录同一账号，再回到灵兽苑核对。'
              : '取得服务器权威存档后才显示灵兽与资源。若上方有待核对的灵兽事务，请先同步核对。'}</p>
          </div>
        ) : yard.version !== 2 && migrateOffer ? (
          <div className="pet-legacy-layout">
            {/* 迁入前：旧伙伴仍按旧规则助战/喂丹（复用原有旧伙伴面板与业务动作）。 */}
            <CompanionPanel />
            <PetMigrationPanel yard={yard} offer={migrateOffer} busy={busy} onMigrate={() => submitOffer(migrateOffer)} />
          </div>
        ) : view === 'legacy' && archive ? (
          <PetLegacyArchiveView legacy={archive} />
        ) : view === 'codex' ? (
          <PetCodexView yard={yard} onOpen={(speciesId, stage) => setCodex({ speciesId, stage })} />
        ) : view === 'sources' ? (
          <PetSourcesView player={player} yard={yard} h={{ busy, submitCommand, submitOffer: (o) => submitOffer(o), goTab: setTab }} />
        ) : !joined ? (
          <PetLockedIntro onSect={() => setTab('sect')} onCodex={() => setView('codex')} />
        ) : yard.owned.length === 0 && !yard.claims.includes('starter') && !yard.pendingStarter ? (
          <PetStarterPicker player={player} busy={busy} onClaim={(speciesId) => submitCommand({ type: 'starter', speciesId })} />
        ) : !entry ? (
          <div className="pet-onboard">
            <h2>灵兽袋空空如也</h2>
            <p className="pet-muted">可用兽印碎片兑换或在商盟购买新的灵兽。</p>
            <button type="button" className="pet-btn pet-btn--primary" onClick={() => openSources('adopt')}>去收服灵兽</button>
          </div>
        ) : (
          <div className="pet-layout">
            <PetRoster yard={yard} selectedId={entry.pet.petId} onSelect={setSelectedId} onAcquire={() => openSources('adopt')} />
            <div className="pet-center">
              <PetHero entry={entry} yard={yard} busy={busy}
                onActive={() => submitCommand({ type: 'active', petId: yard.activePetId === entry.pet.petId ? null : entry.pet.petId })}
                onLock={() => submitCommand({ type: 'lock', petId: entry.pet.petId, locked: !entry.pet.locked })}
                onDispose={() => setDisposeOpen(true)} />
              <PetPath entry={entry} codex={yard.codex} />
              <PetCombatCard entry={entry} active={yard.activePetId === entry.pet.petId} />
            </div>
            {guidance && (
              <PetGrowthPanel player={player} yard={yard} entry={entry} tab={growthTab ?? guidance.tab} setTab={setGrowthTab}
                guidance={guidance} sacrifice={sacrifice} setSacrifice={setSacrifice} breakOffer={breakOffer} h={growth} />
            )}
          </div>
        )}
      </main>

      {entry && confirm && (
        <PetConfirm open title={confirm.kind === 'breakthrough' ? '血脉突破' : confirm.kind === 'refine' ? '定向淬炼' : '激活潜能'}
          offer={confirm.offer} player={player} busy={busy} onClose={() => setConfirm(null)} onConfirm={runConfirm}
          confirmLabel={confirm.kind === 'breakthrough' ? '确认突破' : confirm.kind === 'refine' ? '确认淬炼' : '确认激活'}>
          {state.phase === 'failed' && <p className="pet-error">{message}</p>}
          {confirm.kind === 'breakthrough' && confirm.sacrifice && (
            <BreakthroughConfirmBody entry={entry} offer={confirm.offer} sacrifice={confirm.sacrifice}
              sacrificeEntry={confirm.sacrifice.type === 'pet' ? yard.owned.find((o) => o.pet.petId === (confirm.sacrifice as { petId: number }).petId) : undefined} />
          )}
          {confirm.kind === 'refine' && confirm.offer.action.command.type === 'refine' && (
            <p>{entry.form.formName} #{entry.pet.petId} 的资质将定向提升一级，不影响其他资质。</p>
          )}
          {confirm.kind === 'potential' && <p>激活后立即生效并永久保留；兽王珠一经消耗不返还。</p>}
        </PetConfirm>
      )}
      {disposeOpen && entry && (
        <PetDisposeDialog entry={entry} player={player} active={yard.activePetId === entry.pet.petId} busy={busy}
          onClose={() => setDisposeOpen(false)}
          onSubmit={(offer) => submit(offer.action, { onSettled: (r) => { setDisposeOpen(false); setSelectedId(null); afterReceipt(r); } })} />
      )}
      <ScrollModal open={sourceItem !== null} title={sourceItem ? `${sourceItem === 'spirit_stone' ? '灵石' : sourceItem === 'spirit_qi' ? '灵气' : itemName(sourceItem)} · 获取途径` : ''}
        onClose={() => setSourceItem(null)} className="pet-modal">
        {sourceItem && (
          <div className="pet-confirm">
            {!sourceItem.startsWith('spirit_') && <p>当前持有 {countUnlockedItem(player, sourceItem)}</p>}
            <SourceList sources={materialSources(sourceItem)} onGo={goSource} />
          </div>
        )}
      </ScrollModal>
      {codex && <CodexDetail open speciesId={codex.speciesId} stage={codex.stage}
        got={yard.codex.includes(`${codex.speciesId}:${codex.stage}`)} onClose={() => setCodex(null)} />}
      <EvolutionReveal from={reveal?.from ?? null} receipt={reveal?.receipt ?? null} onClose={() => setReveal(null)} />
      <BattleReportModal key={report?.key ?? 0} report={report?.result ?? null} onClose={() => setReport(null)} title="巡猎战报"
        scene={{ id: `map.${report?.realmId ?? 'qingshilin'}`, kind: 'hunt' }} />
    </>
  );
}
