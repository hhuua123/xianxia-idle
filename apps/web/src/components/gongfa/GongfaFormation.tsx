import { GameButton } from '../game/GameButton';
import { useState } from 'react';
import { GONGFA_RULES, REALMS, getSkillCapacity, getGongfa, type PlayerState } from '@xianxia/shared';
import { GongfaArtwork, GongfaName } from './GongfaArtwork';

/** Presentation of actual slots and their configured unlock realms, shared by attack/defense. */
export function GongfaFormation({player, category, onSelect, onConfigure, reorder}: {
  player: PlayerState; category: 'attack' | 'defense';
  onSelect: (id: string) => void; onConfigure: (index: number) => void;
  reorder: (from: number, to: number) => Promise<boolean>;
}) {
  const [dragged, setDragged] = useState<number | null>(null);
  const ids = category === 'attack' ? player.skills.activeSkillIds : player.skills.passiveSkillIds;
  const available = getSkillCapacity(player)[category];
  const total = Math.max(...Object.values(GONGFA_RULES.capacities).map(c => c[category]));
  const realm = REALMS.find(r => r.id === player.realm.realmId)?.name ?? '';
  return <section className="gongfa-formation" aria-label={category === 'attack' ? '出战招谱' : '护身法阵'}>
    <header><h3>{category === 'attack' ? '出战招谱' : '护身法阵'}</h3>
      <span>{category === 'attack' ? '依次出招' : '随身护持'}</span>
      <small>{realm} · 已{category === 'attack' ? '上阵' : '护持'} {ids.length} / {available}</small></header>
    <ol className="gongfa-formation-slots" style={{gridTemplateColumns:`repeat(${total},minmax(0,1fr))`}}>
      {Array.from({length:total},(_,index) => {
        const id = ids[index]; const locked = index >= available;
        const unlock = REALMS.find(r => GONGFA_RULES.capacities[r.id][category] > index)?.name;
        return <li key={index} data-locked={locked} data-equipped={!!id} data-order-slot={id ? index : undefined}
          data-order-id={id} data-dragging={dragged === index}
          onDragOver={e => {if(category==='attack' && id && dragged!==null) e.preventDefault();}}
          onDrop={e => {e.preventDefault(); if(dragged!==null && id) void reorder(dragged,index); setDragged(null);}}>
          <span className="gongfa-form-number">— 第{['一','二','三'][index]}{category === 'attack' ? '式' : '阵'} —</span>
          <GameButton skin="custom" type="button" className="gongfa-form-orb" disabled={locked}
            draggable={!!id && category==='attack' && ids.length>1}
            onDragStart={()=>setDragged(index)} onDragEnd={()=>setDragged(null)}
            aria-label={locked ? `${unlock}解锁` : `第 ${index+1} 槽 · ${id ? getGongfa(id)?.name : '配置功法'}`}
            onClick={()=>id ? onSelect(id) : onConfigure(index)}>
            {id ? <GongfaArtwork skillId={id} size="main" width="512" height="512" /> : <svg viewBox="0 0 120 100" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
              <path d="M10 72 35 50 48 59 70 28 108 72M28 75 66 42 85 59M68 24a7 7 0 1 0 0-14 7 7 0 0 0 0 14" />
              {locked ? <><rect x="47" y="62" width="28" height="23" rx="3" strokeWidth="2.3"/><path d="M52 62v-7a9 9 0 0 1 18 0v7" strokeWidth="2.3"/><circle cx="61" cy="73" r="2" fill="currentColor"/></> : <path d="M54 68h18m-9-9v18" strokeWidth="2.3"/>}
            </svg>}
            {id && <i className="gongfa-form-seal" aria-hidden="true" />}
          </GameButton>
          <h4>{id ? <GongfaName player={player} skillId={id} /> : locked ? `${unlock}解锁` : '虚位待招'}</h4>
          {locked ? <p>尚未开启</p> : <div className="gongfa-form-actions">
            <GameButton skin="custom" type="button" onClick={()=>onConfigure(index)}>{id ? '更换功法' : '配置功法'}</GameButton>
            {id && category==='attack' && ids.length>1 && <span className="gongfa-form-reorder">
              <GameButton skin="custom" type="button" disabled={index===0} aria-label={`前移 ${getGongfa(id)?.name}`} onClick={()=>void reorder(index,index-1)}>←</GameButton>
              <GameButton skin="custom" type="button" disabled={index+1>=ids.length} aria-label={`后移 ${getGongfa(id)?.name}`} onClick={()=>void reorder(index,index+1)}>→</GameButton>
            </span>}
          </div>}
        </li>;
      })}
    </ol>
  </section>;
}
