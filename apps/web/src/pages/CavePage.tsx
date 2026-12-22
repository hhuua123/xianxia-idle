import { SoulEntry } from '../components/soul/Soul';
import {GuestEntry} from '../components/renown/Visitors';
import {EstateEntry} from '../components/cave/Estate';
import { ConfirmDialog } from '../components/game/ConfirmButton';
import { GameButton } from '../components/game/GameButton';
import { ActionStatus } from '../components/game/ActionStatus';
import { usePhone } from '../components/phone/PhonePages';
import { PhonePanel } from '../components/phone/PhonePanel';
import { ActionNotice, useActionNotice } from '../components/game/ActionNotice';
import { soulCount, estates, caveV2Capacity, CAVE_WAREHOUSES, getCaveV2Forecast, getCaveServantTotal, type CaveWarehouse } from '@xianxia/shared';
import { CaveResourceIcon } from '../components/cave/CaveResourceIcon';
import { CaveIncomeFloat, CaveEconomyFacility, CaveEconomyPayroll, CaveRecruit, caveEtaText } from '../components/cave/CaveEconomy';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Ref,
} from 'react';
import {
  CAVE_FACILITIES,
  CAVE_SERVANTS_TOTAL_MAX,
  facilityFoodMicroPerSecond,
  getFacilityConfig,
  getFacilityUpgradePlan,
  warehouseCapacityMicro,
  getFoodNetMicroPerSecond,
  resourceUnits,
  refineRawOre,
  REFINEMENT_CONFIG,
  type CaveFacilityId,
  type PlayerState,
  type SyncResponse,
} from '@xianxia/shared';
import { Purification } from '../components/puppet/Materials';
import { settledLocalAction, useGameStore } from '../stores/gameStore';
import {
  GameBackButton,
  GameNumber,
  SealButton,
  SealBadge,
  ScrollModal,
  floatText,
} from '../components/game';
import { assignedServants, sameAssignments } from '../lib/caveDispatch';
import {
  CaveDispatchModal,
  CAVE_RESOURCE_NAMES,
  hourly,
  ServantStepper,
} from '../components/cave/CaveDispatchModal';
import { syncClient } from '../services/syncClient';
import './cave.css';

const landmarks = {
  farm: [22, 76],
  forest: [20, 46],
  mine: [86, 37],
  garden: [53, 71],
  vein: [67, 51],
} satisfies Record<CaveFacilityId, [number, number]>;
const resourceSources = { wood: 'forest', iron: 'mine', herb: 'garden' } as const;
const resourceIds = ['food', 'wood', 'iron', 'herb', 'rawOre', 'spiritStone'] as const;
type View = 'estate' | 'workshop';
type Refinement = NonNullable<ReturnType<typeof refineRawOre>['detail']>;

function isRefinement(result: unknown): result is Refinement {
  return (
    !!result &&
    typeof result === 'object' &&
    'rawOreConsumed' in result &&
    typeof result.rawOreConsumed === 'number' &&
    'marrowCount' in result &&
    typeof result.marrowCount === 'number' &&
    'spiritStonesGained' in result &&
    typeof result.spiritStonesGained === 'number' &&
    'spiritStonesFromMarrow' in result &&
    typeof result.spiritStonesFromMarrow === 'number'
  );
}

function FacilityPanel({
  player,
  id,
  onJump,
  onNotice,
  pending,
}: {
  player: PlayerState;
  id: CaveFacilityId;
  onJump: (id: CaveFacilityId) => void;
  onNotice: (message: string) => void;
  pending: boolean;
}) {
  const facility = getFacilityConfig(id);
  const plan = getFacilityUpgradePlan(player, id);
  const { maxServants } = facility;
  const [draft, setDraft] = useState<{
    baseline: PlayerState['caveServants'];
    amount: number;
  } | null>(null);
  const current = player.caveServants[id];
  const fresh = draft && sameAssignments(draft.baseline, player.caveServants);
  const amount = fresh ? draft.amount : current;
  const idle = CAVE_SERVANTS_TOTAL_MAX - assignedServants(player.caveServants);
  const halted = player.caveHalted && id !== 'farm';
  const producedResource = facility.output;
  const warehouseFull = !!player.qiEconomyRulesVersion && (producedResource === 'wood' || producedResource === 'iron' || producedResource === 'herb') &&
    player.resources[producedResource] >= warehouseCapacityMicro(player, producedResource);
  const foodPerServant = hourly(facilityFoodMicroPerSecond(facility));
  return (
    <section className="cave-panel" aria-label={`${facility.name}详情`}>
      <header>
        <h2>{facility.name}</h2>
        <SealBadge variant={halted ? 'cinnabar' : 'jade'}>
          {plan.level} 级{halted ? ' · 缺粮停产' : ''}
        </SealBadge>
      </header>
      <p className="cave-muted">{facility.description}</p>
      <div className="cave-panel-section">
        <h3>驻守灵仆</h3>
        <ServantStepper
          name={facility.name}
          value={amount}
          max={maxServants}
          limit={Math.min(maxServants, current + idle)}
          onChange={(value) => setDraft({ baseline: player.caveServants, amount: value })}
        />
        <SealButton
          className="w-full"
          disabled={!fresh || amount === current}
          onClick={async () => {
            if (!draft) return;
            const result = await settledLocalAction(useGameStore.getState().dispatchServants(
              draft.baseline,
              { ...draft.baseline, [id]: draft.amount },
              { syncNow: false },
            ));
            if (result.ok) setDraft(null);
            if (!result.pending) onNotice(result.message);
          }}
        >
          确认派遣
        </SealButton>
      </div>
      <dl className="cave-rates">
        <div>
          <dt>当前{CAVE_RESOURCE_NAMES[facility.output]}产出</dt>
          <dd>
            <GameNumber
              value={halted || warehouseFull ? 0 : hourly(plan.outputMicroPerSecond)}
              suffix=" / 时"
            />
            {warehouseFull && <small> 满仓 · 产能 {hourly(plan.outputMicroPerSecond)} / 时</small>}
          </dd>
        </div>
        <div>
          <dt>当前耗粮</dt>
          <dd>
            <GameNumber value={halted ? 0 : foodPerServant * current} suffix=" / 时" />
          </dd>
        </div>
        <div>
          <dt>满负荷耗粮</dt>
          <dd>
            <GameNumber value={foodPerServant * maxServants} suffix=" / 时" />
          </dd>
        </div>
      </dl>
      <div className="cave-panel-section">
        <h3>{plan.upgrade ? `升至 ${plan.upgrade.level} 级` : '设施已满级'}</h3>
        {plan.upgrade && (
          <>
            <ul className="cave-materials">
              {Object.entries(plan.upgrade.cost).map(([key, needed]) => {
                const resource = key as keyof typeof CAVE_RESOURCE_NAMES;
                const available = resourceUnits(player.resources[resource]);
                const shortfall = Math.max(0, Math.ceil(needed - available));
                const warehouse = plan.materials.find(item => item.material === resource);
                const source = resourceSources[resource as keyof typeof resourceSources];
                return (
                  <li key={key}>
                    <span>
                      {CAVE_RESOURCE_NAMES[resource]} <GameNumber value={available} /> /{' '}
                      <GameNumber value={needed} />
                      {warehouse?.capacity !== null && warehouse?.capacity !== undefined && <> · 仓容量 {resourceUnits(warehouse.capacity).toLocaleString('zh-CN')}</>}
                    </span>
                    {shortfall > 0 && (
                      <span className="cave-shortage">
                        {warehouse?.capacityShortage ? <>需 {warehouse.minimumLevel} 级仓</> : <>缺 <GameNumber value={shortfall} /></>}
                      </span>
                    )}
                    {shortfall > 0 && source && source !== id && (
                      <GameButton skin="link" fit
                        className="cave-jump"
                        type="button"
                        onClick={() => onJump(source)}
                      >
                        前往{getFacilityConfig(source).name}
                      </GameButton>
                    )}
                  </li>
                );
              })}
            </ul>
            <SealButton
              className="w-full"
              disabled={!plan.affordable || pending}
              onClick={async () => {
                onNotice(await useGameStore.getState().upgradeFacility(id));
                if (useGameStore.getState().player.caveFacilityLevels[id] > plan.level)
                  floatText(`${facility.name}升阶`, 'gold');
              }}
            >
              升阶设施
            </SealButton>
          </>
        )}
      </div>
    </section>
  );
}

export function CavePage({ backRef, returnAlchemy }: { backRef: Ref<HTMLButtonElement>; returnAlchemy?: () => void }) {
  const player = useGameStore((s) => s.player);
  const night = !!player.estate?.soul && soulCount(player.estate.soul) === 60;
  const setTab = useGameStore((s) => s.setActiveTab);
  const dispatch = useGameStore((s) => s.dispatchServants);
  const syncStatus = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const phone = usePhone();
  const [view, setView] = useState<View>('estate');
  const journey = useGameStore((s)=>s.rootJourney);
  const saveEpoch = useGameStore((s)=>s.inventorySaveEpoch);
  const returnToArray = useGameStore((s)=>s.returnToRootArray);
  const source = journey && !journey.returning && journey.saveEpoch === saveEpoch &&
    journey.generation === syncStatus.generation ? journey.facility : null;
  const [facility, setFacility] = useState<CaveFacilityId>(source ?? 'farm');
  const [inspect, setInspect] = useState(!!source);
  const [refineView, setRefineView] = useState<'ore' | 'materials'>('ore');
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const dispatchButton = useRef<HTMLButtonElement>(null);
  const restoreDispatchFocus = useRef(false);
  useLayoutEffect(() => {
    if (!dispatchOpen && !syncStatus.busy && restoreDispatchFocus.current) {
      dispatchButton.current?.focus();
      restoreDispatchFocus.current = false;
    }
  }, [dispatchOpen, syncStatus.busy]);
  const [refinement, setRefinement] = useState<Refinement | null>(null);
  const [oreBatch, setOreBatch] = useState(0);
  const [refining, setRefining] = useState(false);
  const waitingOre = useRef(false);
  const [notice, setNotice] = useActionNotice('');
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4500);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const main = useRef<HTMLDivElement>(null);
  const landmarkRefs = useRef<Partial<Record<CaveFacilityId, HTMLButtonElement | null>>>(
    {},
  );
  const jumpFocus = useRef<CaveFacilityId | null>(null);
  const rawOre = resourceUnits(player.resources.rawOre);
  const net = hourly(getFoodNetMicroPerSecond(player));
  const assigned = assignedServants(player.caveServants);
  const changeView = (to: View) => {
    setView(to);
    setInspect(false);
    main.current?.scrollTo({ top: 0 });
    setNotice('');
  };
  const jump = (id: CaveFacilityId) => {
    changeView('estate');
    if (phone) setInspect(true);
    else jumpFocus.current = id;
    setFacility(id);
  };
  useLayoutEffect(() => {
    if (view === 'estate' && jumpFocus.current) {
      landmarkRefs.current[jumpFocus.current]?.focus();
      jumpFocus.current = null;
    }
  }, [view, facility]);
  useEffect(() => {
    const receive = (event: Event) => {
      if (!waitingOre.current) return;
      const response = (event as CustomEvent<SyncResponse>).detail;
      const detail = response.actionResults.find(isRefinement);
      waitingOre.current = false;
      if (detail) {
        setRefinement(detail);
        floatText(detail.marrowCount > 0 ? '切出极品灵髓！' : '原石炼成灵石', 'gold');
      } else setNotice(response.message ?? '精炼未确认，请查看同步状态');
    };
    window.addEventListener('xianxia-sync-results', receive);
    return () => window.removeEventListener('xianxia-sync-results', receive);
  }, []);
  const refine = async () => {
    if (refining || !oreBatch || rawOre < oreBatch) return;
    setOreBatch(0);
    const result = await settledLocalAction(useGameStore.getState().refineOre(oreBatch));
    if (result.detail) {
      setRefinement(result.detail);
      floatText(result.detail.marrowCount > 0 ? '切出极品灵髓！' : '原石炼成灵石', 'gold');
    } else if (!result.pending) setNotice(result.message);
    if (result.pending) {
      waitingOre.current = true;
      setRefining(true);
      void syncClient.syncNow().then(() => {
        setRefining(false);
        if (waitingOre.current) setNotice(syncClient.getSnapshot().message);
      });
    }
  };
  return (
    <>
      <header className="cave-header">
        <div className="cave-header-title">
          <GameBackButton ref={backRef} label={returnAlchemy ? '返回丹堂' : source ? '返回聚灵阵' : '返回大厅'}
            onClick={() => returnAlchemy ? returnAlchemy() : source ? returnToArray() : setTab('cultivate')} />
          <h1>{estates[player.estate?.rank??0].name}</h1>
          <div className="rn-cave-actions"><GuestEntry p={player}/><EstateEntry start="指引" label="指引"/></div>
        </div>
        <dl className="cave-resources" aria-label="洞府资源">
          {resourceIds.map((id) => (
            <div key={id} className={`cave-resource cave-resource-${id}`}>
              <dt><CaveResourceIcon id={id}/>{CAVE_RESOURCE_NAMES[id]}</dt>
              <dd>
                <GameNumber value={player.qiV2 ? Math.floor(resourceUnits(player.resources[id])) : resourceUnits(player.resources[id])} />
                {player.qiV2 && CAVE_WAREHOUSES.some(key=>key===id) && <> / <GameNumber value={resourceUnits(caveV2Capacity(player,id as CaveWarehouse))}/></>}
                {!player.qiV2 && player.qiEconomyRulesVersion && (id === 'wood' || id === 'iron' || id === 'herb') && <>
                  {' / '}<GameNumber value={resourceUnits(warehouseCapacityMicro(player, id))} />
                </>}
              </dd>
              {id === 'food' && !player.qiV2 && (
                <dd
                  className={`cave-net${player.caveHalted || net < 0 ? ' cave-shortage' : ''}`}
                >
                  净 <GameNumber value={net} prefix={net > 0 ? '+' : ''} suffix=" / 时" />
                </dd>
              )}
            </div>
          ))}
        </dl>
        {player.qiV2 && <CaveEconomyPayroll player={player}/>}
        <EstateEntry/>
      </header>
      <div className="cave-main" ref={main}>
        {view === 'estate' ? (
          <div className="cave-layout">
            <div className="cave-stage" aria-label="洞府实景">
              <div className="cave-estate-art">
                <img
                  src={night ? '/assets/soul/cave-night.webp' : '/assets/ui/cave_estate.webp'}
                  alt={night ? '洞府渡灯，月下莲灯沿溪而行' : '洞府山景，灵田、药园与崖壁矿洞环绕山居'}
                  width="1600"
                  height="1100"
                />
                <SoulEntry p={player} home/>
                {player.estate?.rank===2&&<EstateEntry start="药圃" label="药圃"/>}
                {CAVE_FACILITIES.map(({ id, name }) => {
                  const [x, y] = landmarks[id];
                  return (
                    <GameButton skin="custom"
                      type="button"
                      key={id}
                      ref={(node) => {
                        landmarkRefs.current[id] = node;
                      }}
                      className="cave-landmark"
                      style={{ left: `${x}%`, top: `${y}%` }}
                      aria-pressed={id === facility}
                      aria-label={name}
                      onClick={() => {
                        setFacility(id);
                        if (phone) setInspect(true);
                        setNotice('');
                      }}
                    >
                      {name}
                      <CaveIncomeFloat id={id}/>
                      <small>{player.caveFacilityLevels[id]} 级</small>
                      {player.qiV2 && <small className="cave-economy-eta">{caveEtaText(getCaveV2Forecast(player,id).eta)}</small>}
                    </GameButton>
                  );
                })}
                <GameButton skin="custom"
                  type="button"
                  className="cave-landmark cave-landmark-workshop"
                  onClick={() => changeView('workshop')}
                >
                  进入精炼工坊
                </GameButton>
              </div>
            </div>
            {phone && <div className="phone-estate">
              <h2>{CAVE_FACILITIES.find(f=>f.id===facility)?.name} · {player.caveFacilityLevels[facility]} 级</h2>
              <p>驻守 {player.caveServants[facility]} 人{player.qiV2 && ' · ' + caveEtaText(getCaveV2Forecast(player,facility).eta)}</p>
            </div>}
            <PhonePanel title={CAVE_FACILITIES.find(f=>f.id===facility)!.name} trigger="管理设施" open={inspect} onOpenChange={setInspect} className="phone-cave">
            {player.qiV2 ? <CaveEconomyFacility key={facility} player={player} id={facility}
              pending={syncStatus.qiActionPending || syncStatus.busy || (syncStatus.online && !syncStatus.authenticated)}
              onJump={jump} onNotice={setNotice}/> : <FacilityPanel
              key={facility}
              player={player}
              id={facility}
              pending={syncStatus.qiActionPending || syncStatus.busy}
              onJump={jump}
              onNotice={setNotice}
            />}
            </PhonePanel>
          </div>
        ) : (
          <div className="cave-layout cave-workshop-layout">
            <div className="cave-stage">
              <img
                className="cave-workshop-art"
                src="/assets/ui/cave_workshop.webp"
                alt="水墨工坊，炉鼎与待炼原石"
                width="1440"
                height="700"
              />
            </div>
            <section className="cave-panel" aria-label="精炼工坊">
              <nav className="cave-workshop-tabs" aria-label="精炼方式">
                <GameButton skin="tab" fit
                  type="button"
                  aria-pressed={refineView === 'ore'}
                  onClick={() => setRefineView('ore')}
                >
                  原石精炼
                </GameButton>
                <GameButton skin="tab" fit
                  type="button"
                  aria-pressed={refineView === 'materials'}
                  onClick={() => setRefineView('materials')}
                >
                  灵材提纯
                </GameButton>
              </nav>
              {refineView === 'materials' ? (
                <Purification/>
              ) : (
                <div className="cave-ore">
                  <dl>
                    <dt>可精炼原石</dt>
                    <dd>
                      <GameNumber value={rawOre} suffix=" 颗" />
                    </dd>
                  </dl>
                  <p className="cave-muted">
                    每颗保底 {REFINEMENT_CONFIG.rawOreToSpiritStone} 灵石，另有 {REFINEMENT_CONFIG.marrowChance*100}% 几率切出极品灵髓，额外获得 {REFINEMENT_CONFIG.marrowValue} 灵石。
                  </p>
                  {rawOre >= 1 ? (
                    <SealButton className="w-full" disabled={refining} onClick={() => setOreBatch(Math.floor(rawOre))}>
                      {refining ? '精炼中…' : '一键全部精炼'}
                    </SealButton>
                  ) : (
                    <SealButton className="w-full" onClick={() => jump('vein')}>
                      前往灵脉派遣
                    </SealButton>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
        <ActionNotice message={syncStatus.qiActionPending ? '' : syncStatus.qiActionNotice} announceInitial={false}/>
          {player.qiEconomyRulesVersion && syncStatus.qiActionPending && !syncStatus.busy && (
            <ActionStatus>
              操作待回执 · {syncStatus.message}
            </ActionStatus>
          )}
      </div>
      <footer className={`cave-command${player.qiV2 ? " cave-economy-command" : ""}`}>
        {syncStatus.caveAssignmentsPending && !syncStatus.busy && (
          <ActionStatus className="cave-dispatch-sync">
            <span>
              灵仆调配待同步 · 队列已保留
              {syncStatus.needsReauth && '，请重新登录'}
            </span>
            {syncStatus.authenticated && (
              <SealButton
                variant="ink"
                onClick={() => void syncClient.syncNow()}
              >
                {syncStatus.message === '待同步' ? '同步调配' : '重试调度同步'}
              </SealButton>
            )}
          </ActionStatus>
        )}

        <nav className="cave-views" aria-label="洞府场景">
          {(
            [
              ['estate', '景', '洞府全景'],
              ['workshop', '炼', '精炼工坊'],
            ] as const
          ).map(([id, stamp, label]) => (
            <GameButton skin="custom"
              type="button"
              key={id}
              aria-pressed={id === view}
              onClick={() => changeView(id)}
            >
              <span aria-hidden="true">{stamp}</span>
              {label}
            </GameButton>
          ))}
        </nav>
        {!player.qiV2 && <div
          className={`cave-supply${player.caveHalted || net < 0 ? ' cave-shortage' : ''}`}
        >
          <span>灵粮供需预估</span>
          <strong>
            <GameNumber value={net} prefix={net > 0 ? '+' : ''} suffix=" / 时" />
          </strong>
          <small>
            {player.caveHalted ? '缺粮停产' : net < 0 ? '供粮不足' : '供粮稳定'}
          </small>
        </div>}
        <div className="cave-workforce">
          <span>
            {player.qiV2 && <>灵仆 <strong>{getCaveServantTotal(player)}</strong> · </>}待命 <strong>{getCaveServantTotal(player) - assigned}</strong> · 已派遣{' '}
            <strong>{assigned}</strong>
          </span>
          {player.qiV2 && <CaveRecruit player={player} pending={syncStatus.qiActionPending || syncStatus.busy || (syncStatus.online && !syncStatus.authenticated)}
            onNotice={setNotice}/>}
          <SealButton
            ref={dispatchButton}
            aria-haspopup="dialog"
            disabled={syncStatus.busy}
            aria-expanded={dispatchOpen}
            onClick={() => {
              restoreDispatchFocus.current = true;
              setDispatchOpen(true);
            }}
          >
            灵仆调度
          </SealButton>
        </div>
      </footer>
      {dispatchOpen && (
        <CaveDispatchModal
          player={player}
          onClose={() => setDispatchOpen(false)}
          onApply={async (before, after, reactivate) => {
            const result = await settledLocalAction(dispatch(before, after, { reactivate }));
            // 网络异常时保留上方的重试入口，避免同一回执再弹出一条提示。
            if (result.ok && result.sync) void result.sync.then(() => {
              const latest = syncClient.getSnapshot();
              if (!latest.caveAssignmentsPending) setNotice(latest.message);
            });
            return result;
          }}
        />
      )}
      {oreBatch > 0 && <ConfirmDialog title="整批精炼原石" label="确认精炼" risk="change" resetKey={oreBatch}
        disabled={refining || rawOre < oreBatch} onCancel={() => setOreBatch(0)} onConfirm={refine}>
        <p>消耗 <strong>{oreBatch.toLocaleString('zh-CN')} 颗原石</strong>，可得 {(Math.floor(oreBatch * REFINEMENT_CONFIG.rawOreToSpiritStone)).toLocaleString('zh-CN')} 灵石，极品灵髓另行折算。</p>
        <p>原石无法还原。不足一颗的余量与核对期间新增的原石保留。</p>
      </ConfirmDialog>}
      <ScrollModal
        open={!!refinement}
        title={refinement?.marrowCount ? '石中藏玉 · 极品灵髓' : '精炼收获'}
        onClose={() => setRefinement(null)}
      >
        {refinement && (
          <div
            className={`cave-receipt${refinement.marrowCount ? ' cave-receipt-gold' : ''}`}
          >
            <p>
              精炼原石 <GameNumber value={refinement.rawOreConsumed} suffix=" 颗" />
            </p>
            <p>
              获得灵石 <GameNumber value={refinement.spiritStonesGained} />
            </p>
            {refinement.marrowCount > 0 && (
              <p>
                极品灵髓 <GameNumber value={refinement.marrowCount} prefix="×" /> ·
                已折算灵石 <GameNumber value={refinement.spiritStonesFromMarrow} />
              </p>
            )}
          </div>
        )}
      </ScrollModal>
    </>
  );
}
