import { useState } from 'react';
import { autoSand, getItemConfig, sandPlan, soulBonuses, SAND_ITEMS, SAND_REQUIRED, SAND_TYPES, SAND_VALUES, type PlayerState } from '@xianxia/shared';
import { GameButton, ScrollModal, SealButton } from '../game';
import { GameInput } from '../game/GameFields';
import { AttributeBonuses, SoulRatio } from '../game/EquipmentAttributes';
import './soul-sand.css';

type Plan = ReturnType<typeof sandPlan>;
export function SoulSummary({plan}:{plan:Plan}) {
  return <div className="soul-summary">
    <SoulRatio mix={plan.mix}/>
    <div><AttributeBonuses bonuses={soulBonuses(plan.mix)}/></div>
  </div>;
}

export function SoulSandPicker({player,plan,change,disabled}:{
  player:PlayerState; plan:Plan; change:(counts:number[])=>void; disabled:boolean;
}) {
  const [draft,setDraft]=useState<number[]|null>(null);
  const preview=draft && sandPlan(player,draft);
  return <div className="soul-recipe">
    <GameButton skin="custom" className="soul-open" disabled={disabled} onClick={()=>setDraft(plan.counts)}>
      <span>铸魂砂 · 器灵值 {plan.total}/{SAND_REQUIRED}</span><strong>调配 ›</strong>
    </GameButton>
    {plan.valid?<SoulSummary plan={plan}/>:<small>各地副本掉落，可跨阶混用。锁定的魂砂不计入。</small>}
    {preview&&<ScrollModal open scrollBody closePosition="top-right" title="调配铸魂砂" className="soul-modal"
      onClose={()=>setDraft(null)} footer={<div className="soul-footer">
        <strong role="status">器灵值 {preview.total} / {SAND_REQUIRED}</strong>
        <SealButton disabled={!preview.valid||disabled} onClick={()=>{change(preview.counts);setDraft(null);}}>采用配比</SealButton>
      </div>}>
      <div className="soul-editor">
        <p>每格填写投入份数，下方为可用库存。按器灵值占比加成，洗练保留配比。</p>
        <div className="soul-tools">
          <GameButton skin="custom" onClick={()=>setDraft(autoSand(plan.held))}>高阶优先配满</GameButton>
          <GameButton skin="custom" onClick={()=>setDraft(SAND_ITEMS.map(()=>0))}>清空</GameButton>
        </div>
        <div className="soul-grid"><small>单系速配</small>{SAND_VALUES.map((value,i)=><b key={value}>{'一二三四'[i]}阶<small>{value} 点</small></b>)}</div>
        {SAND_TYPES.map(({id,name,focus},type)=><div key={id} className="soul-grid">
          <GameButton skin="custom" aria-label={name+'系速配'} title={focus} onClick={()=>setDraft(autoSand(plan.held,type))}>
            <img alt="" src={getItemConfig(SAND_ITEMS[(type+1)*SAND_VALUES.length-1].itemId)?.icon}/>{name}
          </GameButton>
          {SAND_VALUES.map((value,grade)=>{
            const i=type*SAND_VALUES.length+grade;
            const max=Math.min(plan.held[i],Math.floor(SAND_REQUIRED/value));
            return <label key={grade}><GameInput className="game-input-framed" aria-label={getItemConfig(SAND_ITEMS[i].itemId)?.name}
              inputMode="numeric" disabled={!max} placeholder="0" value={preview.counts[i]||''}
              onFocus={e=>e.target.select()} onChange={e=>{
                if(!/^\d*$/.test(e.target.value))return;
                const next=preview.counts.slice();
                next[i]=Math.min(max,Number(e.target.value));
                setDraft(next);
              }}/><small>{plan.held[i]}</small></label>;
          })}
        </div>)}
        <div className="soul-hints">{SAND_TYPES.map(t=><span key={t.id}>{t.name} · {t.focus}</span>)}</div>
        {preview.valid?<SoulSummary plan={preview}/>:<p role="status">{preview.total===SAND_REQUIRED?'可用库存不足，请重新调配。':preview.total>SAND_REQUIRED?
          `超出 ${preview.total-SAND_REQUIRED} 点，请减少投入。`:`还需 ${SAND_REQUIRED-preview.total} 点器灵值。`}</p>}
      </div>
    </ScrollModal>}
  </div>;
}
