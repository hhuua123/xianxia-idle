import { PhonePages, usePhone } from '../phone/PhonePages';
import { PhonePanel } from '../phone/PhonePanel';
import { ActionNotice, useActionNotice } from '../game/ActionNotice';
import { RealmLabel } from '../game/RealmGrade';
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  CRAFTING_CONFIG, getGearConfig, getItemConfig, getMaterialAmount, realmMeets, SKILL_CONFIG,
} from '@xianxia/shared';
import { settledLocalAction, useGameStore } from '../../stores/gameStore';
import { syncClient, type SyncView } from '../../services/syncClient';
import { GearArt, GearName, ItemBase, NeishiDialog, NeishiNumber } from './NeishiPrimitives';
import { getArtifactProgress, previewArtifact, type ArtifactPreview } from './artifactPreview';
import './neishi.css';

const config = CRAFTING_CONFIG.artifact;

export function ArtifactNurturePanel({embedded = false}: {embedded?:boolean}) {
  const sync = useSyncExternalStore(syncClient.subscribe,syncClient.getSnapshot);
  const epoch = useGameStore((s) => s.inventorySaveEpoch);
  if (sync.online && !sync.authenticated)
    return <div className="ns-waiting" role="status">{sync.message}</div>;
  return <Nurture key={`${sync.generation}:${epoch}`} sync={sync} embedded={embedded} />;
}

function Nurture({sync,embedded}: {sync:SyncView; embedded:boolean}) {
  const phone = usePhone();
  const [reviewing, setReviewing] = useState(false);
  const p = useGameStore((s)=>s.player);
  const run = useGameStore((s)=>s.growthAction);
  const [ids,setIds] = useState<number[]>([]);
  const [iron,setIron] = useState('0');
  const [includeEnhanced,setIncludeEnhanced] = useState(false);
  const [confirmation,setConfirmation] = useState<ArtifactPreview|null>(null);
  const [notice,setNotice] = useActionNotice('');
  const [outcomeAtStart, setOutcomeAtStart] = useState<SyncView['artifactFeedOutcome']>(null);
  const artifact = p.natalArtifact;
  const eligible = realmMeets(p,config.unlockRealm);
  const progress = getArtifactProgress(artifact);
  const holding = getMaterialAmount(p,'iron');
  const result = previewArtifact(p,ids,iron,includeEnhanced);
  const preview = result.ok ? result : null;
  const draftStarted = ids.length>0 || !['','0'].includes(iron.trim());
  const outcome = sync.artifactFeedOutcome !== outcomeAtStart ? sync.artifactFeedOutcome : null;
  const pending = sync.artifactFeedPending;
  const disabled = !eligible || progress.max || !!pending;
  useEffect(() => {
    if (outcome) {
      setIds([]);
      setIron('0');
      setConfirmation(null);
    }
  }, [outcome]);
  const canSubmit = !!preview && !disabled && !sync.busy;
  const available = p.inventory.filter((entry)=>!!getGearConfig(entry.itemId));
  const ratio = progress.goal > 0 ? Math.min(1,progress.current/progress.goal) : 1;
  const projectedRatio = preview && progress.goal > 0
    ? Math.min(1,(progress.current+preview.detail.experience)/progress.goal) : ratio;
  const after = preview && getArtifactProgress(preview.next);
  const clear = () => { setIds([]); setIron('0'); };
  const beginEdit = () => {setNotice(''); setOutcomeAtStart(sync.artifactFeedOutcome);};
  const changeIron = (value:string) => {beginEdit();setIron(value);};
  const confirm = async () => {
    if (!confirmation || syncClient.getSnapshot().artifactFeedPending) return;
    const current = previewArtifact(useGameStore.getState().player,ids,iron,includeEnhanced);
    if (!current.ok || current.signature !== confirmation.signature) return;
    const action = await settledLocalAction(run({type:'artifact',instanceIds:[...ids],iron:current.iron}));
    if (!action.ok) {setNotice(action.message);setConfirmation(null);return;}
    if (!action.pending) clear();
    setConfirmation(null);
    setNotice(action.pending ? '' : `温养完成 · ${action.message}`);
  };
  return <div className={`ns-nurture${embedded ? ' ns-embedded' : ''}`}>
    <section className="ns-vessel">
      <header><h2>{artifact.name}</h2><span className="ns-tier">{artifact.unlocked ? `${artifact.level} 阶` : eligible ? '待激活' : <><RealmLabel realmId={config.unlockRealm} />解锁</>}</span>
        <p>纳旧器之灵，温养本命。</p>
      </header>
      <div className="ns-vessel-art"><div aria-hidden="true" /><img src="/assets/neishi/jade_life_cauldron.webp" alt={artifact.name} data-ns-anchor="cauldron" /></div>
      <div className="ns-experience">
        <p>当前器灵经验</p>
        <strong>{progress.max ? '已满阶' : <><NeishiNumber value={progress.current} /> / <NeishiNumber value={progress.goal} /></>}</strong>
        <div className="ns-exp-track" aria-hidden="true"><i style={{width:`${ratio*100}%`}} /><b style={{left:`${ratio*100}%`,width:`${(projectedRatio-ratio)*100}%`}} /></div>
        <div><span>累计 <NeishiNumber value={artifact.experience} />{preview && <> · 预览 <NeishiNumber value={preview.next.experience} /></>}</span>
          {after && <span>{after.max ? '温养后满阶' : `温养后本阶 ${after.current} / ${after.goal}`}</span>}</div>
      </div>
      <div className="ns-vessel-bonuses">
        {SKILL_CONFIG.statMeta.filter(({id})=>!!config.statsPerLevel[id]).map(({id,name,percent})=>{
          const value = config.statsPerLevel[id]! * (artifact.unlocked ? artifact.level : 0);
          const next = preview ? config.statsPerLevel[id]! * preview.next.level : value;
          return <div key={id}><p>{name}</p><strong><NeishiNumber value={value} signed suffix={percent ? ' 个百分点' : ''} />
            {next!==value && <> → <NeishiNumber value={next} signed suffix={percent ? ' 个百分点' : ''} /></>}</strong></div>;
        })}
      </div>
    </section>
    <PhonePanel title="温养材料" trigger="选择材料 · 温养" className="phone-neishi"><section className="ns-materials" aria-label="温养材料" data-ns-anchor="materials">
      <header><h2>温养材料</h2><p>从纳戒选择要投入的装备，也可单独使用玄铁。</p></header>
      {phone && <nav className="ns-feed-tabs" aria-label="温养步骤">
        <button type="button" aria-pressed={!reviewing} onClick={()=>setReviewing(false)}>装备 · 已选 {ids.length}</button>
        <button type="button" aria-pressed={reviewing} onClick={()=>setReviewing(true)}>玄铁与复核</button>
      </nav>}
      {(!phone || !reviewing) && <div className="ns-material-stock">
        <div><h3>候选装备</h3><span>已选 {ids.length} 件</span></div>
        <PhonePages label="候选装备"><div className="ns-material-list">
          {available.map((entry)=>{
            const protectedItem = entry.locked || (!includeEnhanced && entry.enhanceLevel>0);
            const checked = ids.includes(entry.instanceId);
            return <label key={entry.instanceId} data-selected={checked}>
              <input type="checkbox" checked={checked} disabled={disabled || protectedItem}
                aria-label={`吞噬选择${getItemConfig(entry.itemId)!.name}实例${entry.instanceId}`}
                onChange={()=>{beginEdit();setIds(checked?ids.filter((id)=>id!==entry.instanceId):[...ids,entry.instanceId]);}} />
              <span className="ns-material-icon"><GearArt entry={entry} thumbnail /></span>
              <span><GearName entry={entry} /><small>#{entry.instanceId} · <ItemBase entry={entry} /></small></span>
              <small>{entry.locked ? '锁定保护' : protectedItem ? '强化保留' : checked ? '投入温养' : '未选'}</small>
            </label>;
          })}
          {!available.length && <p>纳戒中暂无装备，可投入玄铁。</p>}
        </div></PhonePages>
        <label className="ns-include-enhanced">
          <input type="checkbox" checked={includeEnhanced} disabled={disabled} onChange={(e)=>{
            const value=e.target.checked;beginEdit();setIncludeEnhanced(value);
            if (!value) {
              const removed = new Set(available.filter((entry)=>entry.enhanceLevel>0).map((entry)=>entry.instanceId));
              setIds(ids.filter((id)=>!removed.has(id)));
              if (ids.some((id)=>removed.has(id))) setNotice('已移出强化装备，请重新复核。');
            }
          }} /> 包含强化装备
        </label>
      </div>}
      {(!phone || reviewing) && <>
      <div className="ns-iron">
        <div><h3>玄铁投料</h3><span>持有 <NeishiNumber value={holding} /> 份</span></div>
        <div className="ns-iron-buttons">
          <div data-ns-anchor="iron-quantity"><button type="button" disabled={disabled || !Number(iron)} aria-label="减少玄铁" onClick={()=>changeIron(String(Math.max(0,Number(iron)-1)))}>−</button>
            <input data-ns-anchor="iron-input" aria-label="投入玄铁" inputMode="numeric" value={iron} disabled={disabled} onChange={(e)=>changeIron(e.target.value)} />
            <button type="button" disabled={disabled || Number(iron)>=holding} aria-label="增加玄铁" onClick={()=>changeIron(String((Number(iron)||0)+1))}>＋</button></div>
          {config.ironPresets.map((amount)=><button key={amount} type="button" data-ns-anchor={`iron-preset-${amount}`} disabled={disabled || (Number(iron)||0)+amount>holding}
            onClick={()=>changeIron(String((Number(iron)||0)+amount))}>+{amount}</button>)}
        </div>
      </div>
      <div className="ns-nurture-preview" data-ns-anchor="nurture-preview">
        {preview ? <>
          <div><span>本次将消耗</span><strong>装备 {preview.entries.length} 件 · 玄铁 {preview.iron} 份</strong></div>
          <div><span>预计器灵经验</span><strong><NeishiNumber value={preview.detail.experience} signed /></strong></div>
          <p>玄铁剩余 <NeishiNumber value={preview.ironRemaining} /> · {artifact.level} 阶 → {preview.next.level} 阶 · {artifact.experience} → {preview.next.experience} 累计经验</p>
          {!artifact.unlocked && <p>本次温养会激活法宝属性。</p>}
          {artifact.unlocked && preview.next.level===artifact.level && <p>本次未升阶，法宝属性不变。</p>}
        </> : <p>{!eligible ? <>本命法宝需<RealmLabel realmId={config.unlockRealm} />解锁</> : progress.max ? '本命法宝已满阶' : result.ok ? '' : result.reason}</p>}
      </div>
      <ActionNotice message={pending ? '' : outcome?.kind==='fed' ? `温养完成 · 器灵经验 +${outcome.receipt.experience} · ${outcome.receipt.level} 阶` : outcome ? `权威状态已刷新，请核对材料后重新选择。${outcome.message ?? ''}` : ''} eventKey={outcome ?? undefined}/>
      {pending && <div className="ns-feed-status" role="status">正在等待温养回执 · {pending.instanceIds.length} 件装备 / {pending.iron} 份玄铁 · {sync.message}
        {!sync.busy && !sync.needsReauth && <button type="button" className="ns-link" onClick={()=>void syncClient.syncNow()}>重试同步</button>}
      </div>}
      <footer className="ns-nurture-actions">
        <div><small>投入的装备与玄铁将被消耗。</small>
          <button className="ns-link" type="button" disabled={!draftStarted || disabled} onClick={()=>{clear();beginEdit();}}>清空选择</button></div>
        <button className="ns-primary ns-gold" type="button" data-ns-anchor="nurture-button" disabled={!canSubmit}
          onClick={()=>setConfirmation(preview)}>{sync.artifactFeedPending ? '等待温养回执' : '复核温养'}</button>
      </footer>
      </>}
    </section></PhonePanel>
    {confirmation && <NeishiDialog title="确认温养材料" className="ns-feed-confirm" close={()=>setConfirmation(null)}>
      <div className="ns-feed-confirm-body">
        <p className="ns-warning">温养会永久消耗以下材料，操作不可撤销。</p>
        {confirmation.entries.some((entry)=>entry.enhanceLevel>0) && <p className="ns-warning">清单包含强化装备。</p>}
        <ul>{confirmation.entries.map((entry)=><li key={entry.instanceId}>#{entry.instanceId} · <GearName entry={entry} /></li>)}</ul>
        <p>玄铁 {confirmation.iron} 份 · 预计剩余 {confirmation.ironRemaining} 份</p>
        <p>累计经验 {confirmation.current.experience} → {confirmation.next.experience} · {confirmation.current.level} 阶 → {confirmation.next.level} 阶</p>
        <h3>温养后角色面板</h3>
        {SKILL_CONFIG.statMeta.filter(({id})=>confirmation.before[id]!==confirmation.after[id]).map(({id,name,percent})=>
          <p key={id}>{name} <NeishiNumber value={confirmation.before[id]} suffix={percent?'%':''} /> → <NeishiNumber value={confirmation.after[id]} suffix={percent?'%':''} /></p>)}
        {SKILL_CONFIG.statMeta.every(({id})=>confirmation.before[id]===confirmation.after[id]) && <p>面板属性不变。</p>}
        {preview?.signature!==confirmation.signature && <p role="alert">材料或法宝状态已变化，请关闭后重新复核。</p>}
      </div>
      <button className="ns-primary ns-gold" type="button" onClick={confirm}
        disabled={!canSubmit || preview?.signature!==confirmation.signature}>确认温养</button>
    </NeishiDialog>}
  </div>;
}
