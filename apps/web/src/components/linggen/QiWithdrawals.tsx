import { GameQuantity } from '../game/GameFields';
import { GameButton } from '../game/GameButton';
import { ActionStatus } from '../game/ActionStatus';
import { ActionNotice, useActionNotice } from '../game/ActionNotice';
import { useState, useSyncExternalStore } from 'react';
import { getQiWithdrawalPlan, getQiArrayLevel, resourceUnits, QI_ESCROW_RESOURCES, type PlayerState, type QiEscrowResource } from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient } from '../../services/syncClient';
import { number } from './linggenModel';

const labels = { qi: '基础灵气', reserve: '灵池储备', wood: '灵木', iron: '玄铁', herb: '灵草', food: '灵粮', rawOre: '原石' };
const formatAmount = (resource: QiEscrowResource, amount: number) =>
  number.format(resource === 'qi' || resource === 'reserve' ? amount : resourceUnits(amount));

function Withdrawal({player, from, resource, onReceipt}: {
  player: PlayerState; from:'pool'|'escrow'; resource: QiEscrowResource; onReceipt:(text:string)=>void;
}) {
  const plan = getQiWithdrawalPlan(player, from, resource);
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [preview, setPreview] = useState<{amount:number; arrayLevel:number; facilityLevel:number|null} | null>(null);
  const selected = preview?.amount ?? null;
  const select = (amount: number) => setPreview({ amount, arrayLevel:plan.arrayLevel, facilityLevel:plan.facilityLevel });
  const stale = preview && (plan.arrayLevel !== preview.arrayLevel || plan.facilityLevel !== preview.facilityLevel);
  const [quantity, setQuantity] = useState('');
  const [localBusy, setLocalBusy] = useState(false);
  const pending = status.qiActionPending || status.qiQuoteRefreshNeeded || localBusy;
  const blocked = pending || (status.online && (status.busy || !status.authenticated));
  if (plan.sourceBalance === 0 && !pending) return null;
  const submit = async () => {
    if (!preview || selected === null || selected <= 0 || selected > plan.maximum || stale) return;
    const shown = getQiWithdrawalPlan(useGameStore.getState().player, from, resource);
    if (shown.arrayLevel !== preview.arrayLevel || shown.facilityLevel !== preview.facilityLevel || selected > shown.maximum) {
      onReceipt('可提取数量已变化，请重新预览。');
      return;
    }
    setLocalBusy(true);
    try {
      const result = await settledLocalAction(useGameStore.getState().withdrawQi(from, resource, selected));
      onReceipt(result.message);
      if (result.ok) { setPreview(null); setQuantity(''); }
    } finally {
      setLocalBusy(false);
    }
  };
  return <div className="lg-withdraw-row">
    <p><b>{from === 'pool' ? '灵池提取' : labels[resource]}</b> · 持有 {formatAmount(from === 'pool' ? 'reserve' : resource, plan.sourceBalance)}
      {' '}· 可提 {formatAmount(resource, plan.maximum)}</p>
    {resource === 'qi' && from === 'pool' && <div className="lg-quantity">指定整数灵气
      <GameQuantity label="指定整数灵气" value={quantity} max={plan.maximum} disabled={blocked} edit={raw=>{setQuantity(raw);setPreview(null);}}/>
    </div>}
    <div className="lg-withdraw-controls">
      {resource === 'qi' && from === 'pool' &&
        <GameButton skin="link" fit type="button" className="lg-link" disabled={blocked || !Number.isSafeInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > plan.maximum}
          onClick={() => select(Number(quantity))}>预览指定数量</GameButton>}
      <GameButton skin="secondary" fit type="button" className="lg-secondary" disabled={blocked || plan.maximum === 0}
        onClick={() => {select(plan.maximum); onReceipt('');}}>预览提满</GameButton>
    </div>
    {selected !== null && <div className="lg-withdraw-controls">
      <span>将转入{labels[plan.target]} {formatAmount(resource, selected)}
        {resource !== 'qi' && resource !== 'reserve' && <small>（{number.format(selected)} 微单位）</small>}</span>
      <GameButton skin="primary" fit type="button" className="lg-primary" disabled={blocked || !!stale || selected > plan.maximum} onClick={() => void submit()}>确认提取</GameButton>
      <GameButton skin="link" fit type="button" className="lg-link" onClick={() => setPreview(null)}>{pending ? '收起预览' : '取消预览'}</GameButton>
    </div>}
    {stale && <p role="status">目标容量已变化，请重新预览。</p>}
  </div>;
}

export function QiWithdrawals({player}: {player: PlayerState}) {
  const status = useSyncExternalStore(syncClient.subscribe, syncClient.getSnapshot);
  const [localReceipt, setLocalReceipt] = useActionNotice('');
  if (!player.qiEconomy) return null;
  const resources = QI_ESCROW_RESOURCES.filter(resource => player.qiEconomy!.escrow[resource] > 0);
  const reserveUnlocked = getQiArrayLevel(player.spiritArrayLevel).reserveCapacity > 0;
  return <section className="lg-withdrawals" aria-label="灵气及历史资产提取">
    {reserveUnlocked && (player.qiEconomy.reserve > 0
      ? <Withdrawal player={player} from="pool" resource="qi" onReceipt={setLocalReceipt}/>
      : <p>灵池暂无储备。</p>)}
    {resources.length > 0 && <>
      <h3>历史封存</h3>
      <p>切版时超出普通容量的旧资产。提入对应池仓后即可使用。</p>
      {resources.map(resource => <Withdrawal key={resource} player={player} from="escrow" resource={resource} onReceipt={setLocalReceipt}/>)}
    </>}
    <ActionNotice message={status.qiActionPending ? '' : status.qiActionNotice} announceInitial={false}/>
    {status.qiActionPending && <ActionStatus waiting={status.busy}>操作待回执 · {status.message}
      {!status.busy && <GameButton skin="link" fit type="button" className="lg-link" onClick={() => void syncClient.syncNow()}>查询同步结果</GameButton>}
    </ActionStatus>}
    {!status.qiActionPending && status.qiQuoteRefreshNeeded &&
      <ActionStatus>请刷新权威报价后再操作。
      {status.qiQuoteRefreshNeeded && !status.busy &&
        <GameButton skin="link" fit type="button" className="lg-link" onClick={() => void syncClient.syncNow()}>刷新报价</GameButton>}
    </ActionStatus>}
  </section>;
}
