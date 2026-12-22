import { inventoryCategories, inventoryPlacement, inventoryPurposes, type InventoryCategory } from '../lib/inventoryCategories';
import { Vault } from '../components/puppet/Materials';
import { GameSearch, GameSelect } from '../components/game/GameFields';
import { GameButton } from '../components/game/GameButton';
import { ActionStatus } from '../components/game/ActionStatus';
import { ScrollArea } from '../components/phone/PhonePages';
import { ActionNotice, useActionNotice } from '../components/game/ActionNotice';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import {
  occupiedSlots, inventoryCapacity, SKILL_CONFIG, getEquipmentSaleBlock, getItemConfig, resourceUnits,
  unboundPetSpecies, petForm, type EquipmentSlot, type PetAction,
} from '@xianxia/shared';
import { ItemName, GameNumber, ScrollModal, SealButton, floatText } from '../components/game';
import { InventoryCategories, InventoryFilterDialog, InventorySaleDialog } from '../components/inventory/InventoryControls';
import { InventoryDetail, saleBlockLabel } from '../components/inventory/InventoryDetail';
import { InventoryList } from '../components/inventory/InventoryList';
import { InventoryLock } from '../components/inventory/InventoryLock';
import { DissolveUnboundDialog } from '../components/inventory/UnboundPets';
import { usePetSubmit } from '../components/pet/usePetSubmit';
import {
  emptyFilters, filterInventory, previewEquipmentSale, sortInventory, summarizeInventoryFilters,
  type InventoryFilters, type InventorySort, type SalePreview,
} from '../lib/inventoryPresentation';
import { syncClient, type SyncView } from '../services/syncClient';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import './inventory.css';

const compactQuery = '(max-width: 820px)';
const compact = () => window.matchMedia(compactQuery).matches;
function subscribeLayout(listener: () => void) {
  const query = window.matchMedia(compactQuery);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
const sorts: Record<InventorySort, string> = {
  instance: '入藏顺序', quality: '品质由高到低', grade: '品级由高到低', name: '名称', price: '售价由高到低',
};

function SyncSaleStatus({ sync }: { sync: SyncView; notice: string }) {
  const outcome=sync.equipmentSaleOutcome;
  const result=outcome?.kind==='sold'
    ? `已售出 ${outcome.receipt.soldCount} 件 · 获得 ${resourceUnits(outcome.receipt.spiritStoneMicro).toLocaleString('zh-CN')} 灵石`
    : outcome ? `权威库存已刷新，请核对。${outcome.kind==='reselect'?'如需继续出售，请重新选择并复核。':'本次未收到与清单匹配的成交回执。'}` : '';
  return <>
    <ActionNotice message={sync.equipmentSalePending ? '' : result} eventKey={outcome ?? undefined}/>
    {sync.equipmentSalePending&&<ActionStatus waiting={sync.busy}>
      <span>正在确认出售 · {sync.equipmentSalePending.length} 件。{sync.message}</span>
    </ActionStatus>}
  </>;
}

export function InventoryPage() {
  const sync = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const saveEpoch = useGameStore((state) => state.inventorySaveEpoch);
  if (sync.online && !sync.authenticated) {
    return <div className="inventory-waiting">
      <SyncSaleStatus sync={sync} notice="" />
      {!sync.equipmentSalePending && <p role="status">{sync.needsReauth ? '请重新登录以打开纳戒。' : '正在读取云端藏物。'}</p>}
    </div>;
  }
  return <InventoryWorkspace key={`${sync.generation}:${saveEpoch}`} sync={sync} />;
}

function InventoryWorkspace({ sync }: { sync: SyncView }) {
  const player = useGameStore((s) => s.player);
  const sell = useGameStore((s) => s.sellEquipment);
  const mobile = useSyncExternalStore(subscribeLayout, compact);
  const destination = useGameStore((s) => s.gongfaDestination);
  const focused = player.inventory.find(item => item.instanceId === destination);
  const [category, setCategory] = useState<InventoryCategory>(
    (focused && inventoryPlacement(focused.itemId)?.category) ?? 'equipment',
  );
  const purposes = inventoryPurposes.get(category);
  const journey = useGameStore((s) => s.gearJourney);
  const saveEpoch = useGameStore((s) => s.inventorySaveEpoch);
  const [filters, setFilters] = useState(() => journey && journey.generation === sync.generation &&
    journey.saveEpoch === saveEpoch ? { ...emptyFilters, slot: journey.slot } : emptyFilters);
  const [query, setQuery] = useState('');
  const [draftQuery, setDraftQuery] = useState('');
  const [sort, setSort] = useState<InventorySort>('instance');
  const [knownIds, setKnownIds] = useState(() => new Set(player.inventory.map((entry) => entry.instanceId)));
  const [activeId, setActiveId] = useState<number | null>(focused?.instanceId ?? null);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<number>>(() => new Set());
  const [salePreview, setSalePreview] = useState<SalePreview | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [saleWarning, setSaleWarning] = useState('');
  const waitingFor = useRef<SalePreview | null>(null);
  useLayoutEffect(() => () => { waitingFor.current = null; }, []);
  const [batch, setBatch] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [learnedId, setLearnedId] = useState<string|null>(null);
  const [notice, setNotice] = useActionNotice('');
  const pets = usePetSubmit();
  const [dissolve, setDissolve] = useState<{initialId: number | null} | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const listFocus = useRef<HTMLElement | null>(null);
  const selectionScope = useRef<'batch' | 'single'>('batch');

  const availableEntries = player.inventory;
  const visibleEntries = availableEntries.filter((entry) => knownIds.has(entry.instanceId));
  const additions = availableEntries.length - visibleEntries.length;
  const current = filterInventory(visibleEntries, category, query, filters);
  const rows = sortInventory(current, sort);
  const eligible = category === 'equipment' ? current.filter((entry) => !getEquipmentSaleBlock(entry)) : [];
  const eligibleIds = new Set(eligible.map((entry) => entry.instanceId));
  const active = current.find((entry) => entry.instanceId === activeId);
  const activeItem = active ? getItemConfig(active.itemId) : undefined;
  const previewNow = salePreview ? previewEquipmentSale(player, salePreview.detail.instanceIds) : null;
  const outdated = !!salePreview && (previewNow?.ok !== true || previewNow.signature !== salePreview.signature);
  const pending = waiting || !!sync.equipmentSalePending;
  const lockedActions = pending || (sync.online && syncClient.hasBlockingWrite());
  const unbound = availableEntries.filter(e => unboundPetSpecies(e.itemId) && !e.locked)
    .reduce((sum, entry) => sum + entry.quantity, 0);
  const needsRetry = !pending && !sync.busy && syncClient.hasUnsettledAction();
  const condition = summarizeInventoryFilters(category, query, filters);

  useEffect(() => {
    if (!sync.equipmentSaleOutcome) return;
    setNotice('');
    setSelectedIds(new Set());
    setSalePreview(null);
    setFilterOpen(false);
    if (sync.equipmentSaleOutcome.kind === 'sold') setBatch(false);
    else setActiveId(null);
  }, [sync.equipmentSaleOutcome]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.isComposing) return;
      if (document.querySelector('dialog[open]') || !batch) return;
      event.preventDefault();
      setBatch(false);
      setSelectedIds(new Set());
    };
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [batch]);

  const resetMatching = () => {
    if (selectedIds.size) setNotice('条件已更新，请重新选择要出售的装备。');
    else setNotice('');
    setSelectedIds(new Set());
    setSalePreview(null);
    setActiveId(null);
    scroll.current?.scrollTo(0, 0);
  };
  const changeCategory = (id: InventoryCategory) => {
    if (category === id) return;
    resetMatching();
    setFilters(emptyFilters);
    setQuery('');
    setDraftQuery('');
    setBatch(false);
    setCategory(id);
  };
  const changeFilters = (next: InventoryFilters) => {
    setFilterOpen(false);
    if (
      next.slot === filters.slot &&
      next.purpose === filters.purpose &&
      (next.manualTiers ?? []).length === (filters.manualTiers ?? []).length &&
      (next.manualTiers ?? []).every((tier) => filters.manualTiers?.includes(tier)) &&
      next.grades.length === filters.grades.length &&
      next.grades.every((grade) => filters.grades.includes(grade)) &&
      next.qualities.length === filters.qualities.length &&
      next.qualities.every((quality) => filters.qualities.includes(quality)) &&
      next.locks.length === filters.locks.length &&
      next.locks.every((lock) => filters.locks.includes(lock)) &&
      next.enhancements.length === filters.enhancements.length &&
      next.enhancements.every((enhance) => filters.enhancements.includes(enhance))
    ) return;
    resetMatching();
    setFilters(next);
  };
  const submitSearch = (event?: FormEvent) => {
    event?.preventDefault();
    if (query.trim().toLocaleLowerCase() === draftQuery.trim().toLocaleLowerCase()) return;
    resetMatching();
    setQuery(draftQuery.trim());
  };
  const openPreview = (ids: readonly number[], scope: 'batch' | 'single') => {
    if (pending) return;
    setSaleWarning('');
    const next = previewEquipmentSale(player, ids);
    if (!next.ok) {
      setNotice(`清单无法确认 · ${saleBlockLabel(next.reason)}。请重新选择装备。`);
      if (scope === 'batch') setSelectedIds(new Set());
      return;
    }
    selectionScope.current = scope;
    setNotice('');
    setSalePreview(next);
  };
  const removePreviewItem = (id: number) => {
    if (!salePreview || outdated) return;
    if (selectionScope.current === 'batch')
      setSelectedIds((previous) => new Set([...previous].filter((selected) => selected !== id)));
    const ids = salePreview.detail.instanceIds.filter((instanceId) => instanceId !== id);
    const next = previewEquipmentSale(useGameStore.getState().player, ids);
    setSalePreview(next.ok ? next : null);
  };
  const confirmSale = async () => {
    if (!salePreview || waitingFor.current || syncClient.getSnapshot().equipmentSalePending) return;
    // Keep a cancellable, in-memory sale only while this inventory is open. Never append to an
    // in-flight request or persist a sale before its exact rows are revalidated.
    if (syncClient.getSnapshot().busy) {
      waitingFor.current = salePreview;
      setWaiting(true);
      setActiveId(null);
      setBatch(false);
      setSelectedIds(new Set());
      setSalePreview(null);
      const accepted = await syncClient.waitForSettlement();
      if (waitingFor.current !== salePreview) return;
      waitingFor.current = null;
      setWaiting(false);
      const state = useGameStore.getState();
      if (state.inventorySaveEpoch !== saveEpoch || state.activeTab !== 'bag' ||
          syncClient.getSnapshot().generation !== sync.generation) return;
      if (!accepted) {
        setSaleWarning(syncClient.hasUnsettledAction()
          ? '上次结算尚未完成。本次未出售，请同步后重新选择。'
          : '进度有变化，尚未出售。请重新核对清单。');
        return;
      }
    }
    if (syncClient.hasUnsettledAction()) return;
    const ids = salePreview.detail.instanceIds;
    const authoritativePreview = previewEquipmentSale(useGameStore.getState().player, ids);
    if (!authoritativePreview.ok || authoritativePreview.signature !== salePreview.signature) {
      // A background wait must never re-open the sale dialog over the current task.
      setSaleWarning('待售装备已变化，本次确认已失效。请重新选择。');
      setSelectedIds(new Set());
      return;
    }
    const result = await settledLocalAction(sell(ids));
    setNotice(result.pending ? '' : result.message);
    if (!result.ok) {
      setSalePreview(null);
      return;
    }
    setSalePreview(null);
    setSelectedIds(new Set());
    setActiveId(id => id !== null && ids.includes(id) ? null : id);
    if (!result.pending) {
      setBatch(false);
      floatText(result.message, 'gold');
    }
  };

  const closeDetail = () => {
    setActiveId(null);
    const row = listFocus.current;
    requestAnimationFrame(() => {
      if (row?.isConnected && !document.querySelector('dialog[open]'))
        row.focus({ preventScroll: true });
    });
  };
  // 回执由纳戒页面接收。末只灵兽被消费后，对应的详情会随物品一起卸载。
  const submitPet = (action: PetAction) => {
    const bound = action.command.type === 'v3Bind' ? unboundPetSpecies(active?.itemId ?? '') : undefined;
    pets.submit(action, {onSettled: receipt => {
      setKnownIds(new Set(useGameStore.getState().player.inventory.map(e => e.instanceId)));
      setDissolve(null);
      closeDetail();
      if (bound) setNotice(petForm(bound, 1).formName + '已认主，进入灵兽苑');
      else setNotice('获得 ' + Object.entries(receipt.grant).map(([id, n]) =>
        getItemConfig(id)!.name + ' × ' + n).join('、'));
    }});
  };
  const detail = active && (
    <InventoryDetail key={active.instanceId} entry={active} player={player} blocked={lockedActions} saleBlocked={pending}
      submitPet={submitPet} onDissolve={() => {closeDetail(); setDissolve({initialId: active.instanceId});}}
      onClose={closeDetail} onNotice={setNotice} onLearn={setLearnedId} onSell={() => openPreview([active.instanceId], 'single')} docked={!mobile} />
  );
  return (
    <section className="inventory-workspace" aria-label="纳戒藏物">
      <header className="inventory-overview">
        <div><img src="/assets/icons/slot_ring.png" alt="" width="30" height="30" /><div>
          <span>纳戒容量</span> <strong><GameNumber value={occupiedSlots(player)} /> / {inventoryCapacity(player)} 格</strong>{occupiedSlots(player)>inventoryCapacity(player)&&<small>超出容量的物品已保留，请整理或扩容。</small>}
        </div></div>
        <Vault p={player}/>
        <div><img src="/assets/icons/item_spirit_stone.png" alt="" width="26" height="26" /><span>灵石</span>
          <strong><GameNumber value={resourceUnits(player.resources.spiritStone)} /></strong>
        </div>
      </header>
      <SyncSaleStatus sync={sync} notice={notice} />
      <ActionNotice message={pets.message} eventKey={pets.state} />
      {pets.busy && <ActionStatus waiting>正在结算灵兽…</ActionStatus>}
      {waiting && <ActionStatus>
        <span>结算后出售 {waitingFor.current?.rows.length} 件，离开纳戒取消等待</span>
        <SealButton variant="ink" onClick={() => { waitingFor.current = null; setWaiting(false); }}>取消等待</SealButton>
      </ActionStatus>}
      {saleWarning && <ActionStatus role="alert">
        <span>{saleWarning}</span>
        {needsRetry ? <SealButton variant="ink" onClick={() => {setSaleWarning(''); void syncClient.syncNow();}}>重新同步</SealButton>
          : <SealButton variant="ink" onClick={() => setSaleWarning('')}>知道了</SealButton>}
      </ActionStatus>}
      {learnedId && player.skills.learned[learnedId] && <ActionStatus><SealButton variant="ink"
        onClick={() => useGameStore.getState().openSkillLoadout(learnedId)}>前往功法查看所学</SealButton><GameButton skin="custom" type="button" onClick={()=>setLearnedId(null)}>关闭提示</GameButton></ActionStatus>}
      <div className="inventory-columns">
        <InventoryCategories category={category} entries={availableEntries} onCategory={changeCategory} />
        <section className="inventory-ledger" aria-label="纳戒列表">
          <div className="inventory-toolbar">
            <h2>{inventoryCategories.find(({ id }) => id === category)?.name}</h2>
            <form className="inventory-search" onSubmit={submitSearch}>
              <GameSearch aria-label="名称搜索" placeholder="名称或编号" value={draftQuery}
                onChange={(event) => {
                  setDraftQuery(event.target.value);
                  if (!event.target.value && query) {
                    resetMatching();
                    setQuery('');
                  }
                }} />
              <SealButton variant="ink" type="submit">搜索</SealButton>
            </form>
            <SealButton variant="ink" onClick={() => setFilterOpen(true)}>筛选</SealButton>
          </div>
          <div className="inventory-refinements">
            {category === 'equipment' && (
              <nav aria-label="装备部位">
                {[{id: '' as const, name: '全部部位'}, ...SKILL_CONFIG.equipmentSlots].map(({ id, name }) => (
                  <GameButton skin="tab" fit type="button" key={id} aria-pressed={filters.slot === id} onClick={() => changeFilters({ ...filters, slot: id as EquipmentSlot | '' })}>{name}</GameButton>
                ))}
              </nav>
            )}
            {purposes && (
              <nav aria-label="藏物用途">
                {['', ...purposes].map((purpose) => (
                  <GameButton skin="tab" fit type="button" key={purpose}
                    aria-pressed={(filters.purpose ?? '') === purpose}
                    onClick={() => changeFilters({ ...filters, purpose: purpose || undefined })}>
                    {purpose || '全部'}
                  </GameButton>
                ))}
              </nav>
            )}
            <label>排序 <GameSelect aria-label="排序" value={sort} onChange={v => setSort(v as InventorySort)}
              options={Object.entries(sorts).map(([value,label])=>({value,label}))} /></label>
          </div>
          <div className="inventory-scope">
            <span>当前条件 · {condition} · {rows.length} 条</span>
            {additions > 0 && <GameButton skin="link" fit type="button" className="inventory-text-button" onClick={() => setKnownIds(new Set(player.inventory.map((entry) => entry.instanceId)))}>
              有 {additions} 条新入藏 · 刷新清单
            </GameButton>}
          </div>
          {rows.length > 0 ? (
            <div className="inventory-rows" onClick={(event) => {
              if (event.target instanceof HTMLElement) {
                const row = event.target.closest<HTMLElement>('.inventory-row');
                if (row) listFocus.current = row;
              }
            }}>
              <InventoryList key={category+condition+sort} rows={rows} listRef={scroll} activeId={activeId} selectedIds={selectedIds} batch={batch} blocked={pending}
                onView={setActiveId} toggle={(id) => setSelectedIds((previous) => {
                  const next = new Set(previous);
                  if (next.has(id)) next.delete(id);
                  else if (eligibleIds.has(id)) next.add(id);
                  return next;
                })} />
            </div>
          ) : (
            <p className="inventory-empty-state">
              {player.inventory.some((entry) => inventoryPlacement(entry.itemId)?.category === category)
                ? '当前条件下没有藏物。可调整筛选或刷新清单。'
                : '此类尚无藏物。'}
            </p>
          )}
          {category !== 'equipment' && !(category === 'pet' && unbound > 0) && <footer className="inventory-batch">
            <p>合计 <GameNumber value={current.reduce((sum, entry) => sum + entry.quantity, 0)} /> 件 · 已锁定 <GameNumber value={current.reduce((sum, entry) => sum + (entry.locked ? entry.quantity : 0), 0)} /> 件</p>
          </footer>}
          {category === 'pet' && unbound > 0 && <footer className="inventory-batch">
            <p>未认主 · 可解灵 {unbound} 只</p>
            <SealButton variant="ink" disabled={lockedActions || pets.busy}
              onClick={() => setDissolve({initialId: null})}>批量解灵</SealButton>
          </footer>}
          {category === 'equipment' && <footer className="inventory-batch">
            <p>可售 {eligible.length} 件 · 受保护 {current.length - eligible.length} 件{batch && <> · 已选 {selectedIds.size} 件</>}</p>
            <div>
              {batch ? <>
                <SealButton variant="ink" onClick={() => { setBatch(false); setSelectedIds(new Set()); }}>退出批售</SealButton>
                <SealButton variant="ink" disabled={!eligible.length || pending} onClick={() => setSelectedIds(new Set(eligibleIds))}>选中全部可售 {eligible.length} 件</SealButton>
                <SealButton disabled={!selectedIds.size || pending} onClick={() => openPreview([...selectedIds], 'batch')}>复核出售</SealButton>
              </> : <SealButton variant="jade" disabled={!eligible.length || pending} onClick={() => { setNotice(''); setBatch(true); }}>批量出售装备</SealButton>}
            </div>
          </footer>}
        </section>
        {!mobile && <aside className="inventory-dock"><ScrollArea label="藏物详情" key={activeId}>{detail ?? <p className="inventory-empty-state">选择一件藏物，查看详情。</p>}</ScrollArea></aside>}
      </div>
      {dissolve && <DissolveUnboundDialog player={player} initialId={dissolve.initialId}
        blocked={lockedActions || pets.busy} close={() => setDissolve(null)} submit={submitPet} />}
      {mobile && active && activeItem && <ScrollModal open title={activeItem.name} onClose={closeDetail}
        titleContent={<ItemName itemId={activeItem.id} />}
        titleAdornment={active.locked && <InventoryLock />}
        className="inventory-dialog inventory-mobile-detail" closeLabel="关闭详情" focusTitle>

        {detail}
      </ScrollModal>}
      {filterOpen && <InventoryFilterDialog filters={filters} apply={changeFilters} close={() => setFilterOpen(false)}
        entries={visibleEntries} category={category} query={query} />}
      {salePreview && <InventorySaleDialog preview={salePreview} condition={condition} outdated={outdated} busy={pending}
        retry={needsRetry ? () => void syncClient.syncNow() : undefined}
        remove={removePreviewItem} close={() => {
          waitingFor.current = null;
          setWaiting(false);
          setSalePreview(null);
          if (outdated) setSelectedIds(new Set());
        }} confirm={confirmSale} />}
    </section>
  );
}
