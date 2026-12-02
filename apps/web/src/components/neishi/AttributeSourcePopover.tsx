import { ItemName, RealmLabel } from '../game/RealmGrade';
import { useLayoutEffect, useState, type CSSProperties } from 'react';
import {
  computeCombatStatsWithBreakdown, getSkillConfig, SKILL_CONFIG, SPIRIT_ELEMENTS,
  type CombatStatId, type EquipmentSlot, type PlayerState, type StatSourceStep,
} from '@xianxia/shared';
import { NeishiDialog, NeishiNumber } from './NeishiPrimitives';
import { slotName } from '../../lib/inventoryPresentation';

export function AttributeSourcePopover({player,id,anchor,close,onSlot,onSkills,onRoots,onArtifact,onCodex}: {
  player: PlayerState; id:CombatStatId; anchor:HTMLButtonElement; close:()=>void;
  onSlot:(slot:EquipmentSlot)=>void; onSkills:(id:string)=>void; onRoots:()=>void; onArtifact:()=>void; onCodex:()=>void;
}) {
  const [point, setPoint] = useState({left:12,top:12,pointer:36,flipped:false});
  useLayoutEffect(() => {
    const place = () => {
      const rect = anchor.getBoundingClientRect();
      const width = Math.min(650, innerWidth-24);
      const height = Math.min(691, innerHeight-48);
      const flipped = rect.left-21-width < 12;
      const left = Math.min(innerWidth-width-12, Math.max(12, flipped ? rect.right+21 : rect.left-width-21));
      const top = Math.min(innerHeight-height-24, Math.max(24, rect.top+27));
      setPoint({left,top,pointer:Math.max(20,Math.min(height-20,rect.top+rect.height/2-top)),flipped});
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => { window.removeEventListener('resize',place); window.removeEventListener('scroll',place,true); };
  }, [anchor]);
  const meta = SKILL_CONFIG.statMeta.find(({id:key})=>key===id)!;
  const {stats,steps} = computeCombatStatsWithBreakdown(player,id);
  const label = (source: StatSourceStep): [React.ReactNode, (()=>void)?] => {
    switch (source.kind) {
      case 'realm': return [<>境界与基础 · <RealmLabel realmId={player.realm.realmId} /></>];
      case 'root': return [`${SPIRIT_ELEMENTS.find(({id})=>id===source.sourceId)?.name ?? source.sourceId}`,onRoots];
      case 'gear': {
        const slot = source.sourceId as EquipmentSlot;
        const entry = player.equipmentSlots[slot];
        return [<>{slotName(slot)} · {entry && <ItemName itemId={entry.itemId} />}</>,()=>onSlot(slot)];
      }
      case 'origin': case 'passive': return [`${source.kind === 'origin' ? '主修心法' : '被动功法'} · ${getSkillConfig(source.sourceId)?.name}`,()=>onSkills(source.sourceId)];
      case 'artifact': return [player.natalArtifact.name,onArtifact];
      case 'codex': return ['道藏底蕴',onCodex];
      case 'multiplier': return ['共鸣与衰朽结算'];
    }
  };
  return <NeishiDialog title={`${meta.name}来源`} className={`ns-sources${point.flipped ? ' ns-flipped' : ''}`}
    close={close} style={{left:point.left,top:point.top,'--ns-pointer':`${point.pointer}px`} as CSSProperties}>
    <div className="ns-source-total">当前面板{meta.name} <strong><NeishiNumber value={stats[id]} suffix={meta.percent ? '%' : ''} /></strong></div>
    <div className="ns-source-list">
      {steps.map((source,index) => {
        const [name,target] = label(source);
        return <article key={index}><div><h3>{name}</h3>
          <strong><NeishiNumber value={source.operation === 'add' ? source.raw*source.factor : source.after}
            suffix={meta.percent ? source.operation==='add' ? ' 个百分点' : '%' : ''} signed={source.operation==='add'} /></strong></div>
          {source.operation==='multiply'
            ? <p>前值 <NeishiNumber value={source.before} /> × 共鸣 <NeishiNumber value={source.resonanceFactor!} /> × 衰朽 <NeishiNumber value={source.decayFactor!} /></p>
            : <p>{source.operation==='base' ? '境界成长' : '加算'} · <NeishiNumber value={source.raw} /> × <NeishiNumber value={source.factor} /></p>}
          {target && <button type="button" className="ns-link" onClick={target}>查看来源 ›</button>}
        </article>;
      })}
    </div>
    <p className="ns-source-note">分项按未舍入值结算，末位显示可能有舍入差。</p>
  </NeishiDialog>;
}
