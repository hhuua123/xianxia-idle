import { GameButton } from '../game/GameButton';
import { useActionNotice } from '../game/ActionNotice';
import { useState } from 'react';
import {
  applyCavePreset,
  autoBalanceFood,
  assignServants,
  CAVE_FACILITIES,
  CAVE_PRESETS,
  facilityStaffCap,
  getCaveServantTotal, getCavePayroll, getCaveV2Forecast,
  getFacilityUpgradePlan,
  getFoodNetMicroPerSecond,
  resourceUnits,
  type CaveFacilityId,
  type PlayerState,
} from '@xianxia/shared';
import {
  assignedServants,
  planCaveAssignments,
  sameAssignments,
  type CaveAssignments,
} from '../../lib/caveDispatch';
import { GameNumber, ScrollModal, SealButton } from '../game';

export const CAVE_RESOURCE_NAMES = {
  food: '灵粮',
  wood: '灵木',
  iron: '玄铁',
  herb: '灵草',
  rawOre: '原石',
  spiritStone: '灵石',
} as const;

export function hourly(microPerSecond: number) {
  return resourceUnits(microPerSecond * 3600);
}

export function ServantStepper({
  name,
  value,
  max,
  limit,
  onChange,
}: {
  name: string;
  value: number;
  max: number;
  limit: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="cave-stepper" role="group" aria-label={`${name}驻守人数`}>
      <GameButton skin="custom"
        type="button"
        aria-label={`${name}灵仆-1`}
        disabled={value <= 0}
        onClick={() => onChange(value - 1)}
      >
        −
      </GameButton>
      <output>
        {value} / {max} 人
      </output>
      <GameButton skin="custom"
        type="button"
        aria-label={`${name}灵仆+1`}
        disabled={value >= limit}
        onClick={() => onChange(value + 1)}
      >
        +
      </GameButton>
    </div>
  );
}

function estimates(player: PlayerState) {
  if (player.qiV2) {
    const payroll = getCavePayroll(player);
    return [
      {key:'idle',label:'待命灵仆',value:getCaveServantTotal(player)-assignedServants(player.caveServants),suffix:' 人'},
      {key:'net',label:'灵粮计划净额',value:payroll.gross-payroll.wages,suffix:' / 轮'},
      ...CAVE_FACILITIES.map(({id,output})=>({key:id,label:CAVE_RESOURCE_NAMES[output],
        value:id==='farm'||payroll.canPay ? getCaveV2Forecast(player,id).output : 0,suffix:' / 轮'})),
    ];
  }
  return [
    {
      key: 'idle',
      label: '待命灵仆',
      value: getCaveServantTotal(player) - assignedServants(player.caveServants),
      suffix: ' 人',
    },
    {
      key: 'net',
      label: '计划灵粮净速',
      value: hourly(getFoodNetMicroPerSecond(player)),
      suffix: ' / 时',
    },
    ...CAVE_FACILITIES.map(({ id, output }) => ({
      key: id,
      label: CAVE_RESOURCE_NAMES[output],
      value:
        player.caveHalted && id !== 'farm'
          ? 0
          : hourly(getFacilityUpgradePlan(player, id).outputMicroPerSecond),
      suffix: ' / 时',
    })),
  ];
}

export function CaveDispatchModal({
  player,
  onApply,
  onClose,
}: {
  player: PlayerState;
  onApply: (
    before: CaveAssignments,
    after: CaveAssignments,
    reactivate: boolean,
  ) => Promise<{ ok: boolean; message: string }>;
  onClose: () => void;
}) {
  const [baseline, setBaseline] = useState(player.caveServants);
  const [draft, setDraft] = useState(baseline);
  const [error, setError] = useActionNotice('');
  const [reactivate, setReactivate] = useState(false);
  const draftPlayer = { ...player, caveServants: draft };
  const plan = planCaveAssignments(player, draft, reactivate);
  const current = estimates(player);
  const prospective = estimates(plan?.nextState ?? player);
  const total = getCaveServantTotal(player);
  const idle = total - assignedServants(draft);
  const stale = !sameAssignments(baseline, player.caveServants);
  const choosePlan = (next: PlayerState, recover = false) => {
    setReactivate(recover);
    setDraft(next.caveServants);
    setError('');
  };
  const change = (id: CaveFacilityId, amount: number) => {
    const result = assignServants(draftPlayer, id, amount);
    if (result.ok) choosePlan(result.nextState);
  };
  return (
    <ScrollModal
      open
      title="灵仆调度"
      className="cave-dispatch"
      closeLabel="取消"
      onClose={onClose}
    >
      <div className="cave-dispatch-presets" aria-label="快捷调配">
        {CAVE_PRESETS.map(({ id, name }) => (
          <SealButton
            key={id}
            variant="ink"
            onClick={() => choosePlan(applyCavePreset(draftPlayer, id).nextState, true)}
          >
            {name}
          </SealButton>
        ))}
        <SealButton
          variant="ink"
          onClick={() => choosePlan(autoBalanceFood(draftPlayer).nextState, true)}
        >
          一键配平灵粮
        </SealButton>
        <SealButton
          variant="ink"
          onClick={() => {
            setBaseline(player.caveServants);
            choosePlan(player);
          }}
        >
          还原本次调整
        </SealButton>
      </div>
      <div className="cave-dispatch-grid">
        <section aria-label="设施调配">
          <h3>各处驻守</h3>
          {CAVE_FACILITIES.map(({ id, name }) => (
            <div className="cave-assign-row" key={id}>
              <span>{name}</span>
              <ServantStepper
                name={name}
                value={draft[id]}
                max={facilityStaffCap(player, id)}
                limit={Math.min(facilityStaffCap(player, id), draft[id] + idle)}
                onChange={(value) => change(id, value)}
              />
            </div>
          ))}
        </section>
        <section aria-label="调配预估">
          <h3>应用后会怎样</h3>
          <table>
            <thead>
              <tr>
                <th scope="col">项目</th>
                <th scope="col">当前</th>
                <th scope="col">调整后</th>
              </tr>
            </thead>
            <tbody>
              {current.map(({ key, label, value, suffix }, i) => (
                <tr
                  key={key}
                  className={
                    key === 'net' && prospective[i].value < 0 ? 'cave-shortage' : ''
                  }
                >
                  <th scope="row">{label}</th>
                  <td>
                    <GameNumber value={value} suffix={suffix} />
                  </td>
                  <td>
                    <GameNumber value={prospective[i].value} suffix={suffix} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
      {prospective[1].value < 0 && (
        <p className="cave-shortage">计划供粮不足。灵粮耗尽后，非灵田设施将停产。</p>
      )}
      {stale && <p role="alert">灵仆分工已更新，请还原后重新调配。</p>}
      <SealButton
        className="w-full"
        disabled={stale || !plan?.actions.length}
        onClick={async () => {
          const result = await onApply(baseline, draft, reactivate);
          if (result.ok) onClose();
          else setError(result.message);
        }}
      >
        应用调配方案
      </SealButton>
    </ScrollModal>
  );
}
