import { DesktopScrollArea } from '../phone/PhonePages';
import { GameButton } from '../game/GameButton';
import { AttributeNumber } from '../game/AttributeNumber';
import { ItemName, RealmLabel } from '../game/RealmGrade';
import { useLayoutEffect, useState, type CSSProperties } from 'react';
import {
  getArtifactBuild, computeCombatStatsWithBreakdown, getGongfa, SKILL_CONFIG, SPIRIT_ELEMENTS,
  type CombatStatId, type EquipmentSlot, type PlayerState, type StatSourceStep,
} from '@xianxia/shared';
import { NeishiDialog, NeishiNumber } from './NeishiPrimitives';
import { slotName } from '../../lib/inventoryPresentation';

export function AttributeSourcePopover({player,id:initialId,anchor,close,onSlot,onSkills,onRoots}: {
  player: PlayerState; id:CombatStatId; anchor:HTMLButtonElement; close:()=>void;
  onSlot:(slot:EquipmentSlot)=>void; onSkills:(id:string)=>void; onRoots:()=>void;
}) {
  const [id, setId] = useState(initialId);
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
      case 'gearResonance': return ['六器共鸣 · 未强化装备合计 +' + Math.round(source.factor*100) + '%'];
      case 'gear': {
        const slot = source.sourceId as EquipmentSlot;
        const gear = source.gear;
        return [<>{slotName(slot)} · {gear && <ItemName itemId={gear.itemId} />} · {gear?.component === 'enhancement' ? `强化 +${gear.enhanceLevel}` : '装备本体（+0）'}</>,()=>onSlot(slot)];
      }
      case 'origin': case 'passive': case 'attack': return [`${source.kind === 'origin' ? '主修心法' : source.kind === 'attack' ? '攻击功法' : '防御功法'} · ${getGongfa(source.sourceId)?.name}`,()=>onSkills(source.sourceId)];
      case 'collection': return ['万宝仙鉴 · 入藏与陈列'];
      case 'garden': return ['药圃滋养'];
      case 'alchemy': return ['丹药滋养'];
      case 'pet': return [source.sourceId === 'royal-contracts' ? '皇级共契 · 同属性取最高' : '出战灵兽 · 皇级光环'];
      case 'system': return [`系统 · ${source.sourceId === 'attack' ? '攻击强化' : source.sourceId === 'health' ? '生命强化' : source.sourceId === 'physicalResist' ? '物抗强化' : '法抗强化'}`];
      case 'artifact': return [(getArtifactBuild(player)?.name??'法宝')+' · '+(source.sourceId==='body'?'本体':source.sourceId==='passive'?'被动':'器纹')];
      case 'multiplier': return [source.injuryFactor?'吞云兽重伤 · 最终属性结算':'共鸣与衰朽结算'];
    }
  };
  return <NeishiDialog title={`${meta.name}来源`} className={`ns-sources${point.flipped ? ' ns-flipped' : ''}`}
    close={close} style={{left:point.left,top:point.top,'--ns-pointer':`${point.pointer}px`} as CSSProperties}>
    <nav className="ns-stat-picker" aria-label="属性分类">
      {[...new Set(SKILL_CONFIG.statMeta.map(m=>m.group))].map(group => <div key={group}>
        <span>{group}</span>
        {SKILL_CONFIG.statMeta.filter(m=>m.group===group).map(m=>
          <GameButton skin="custom" type="button" key={m.id} aria-pressed={m.id===id} onClick={()=>setId(m.id)}>{m.name}</GameButton>)}
      </div>)}
    </nav>
    <div className="ns-source-total">当前面板{meta.name} <strong><AttributeNumber value={stats[id]} suffix={meta.percent ? '%' : ''} /></strong></div>
    <DesktopScrollArea label={meta.name + "来源"} key={id}><div className="ns-source-list">
      {steps.map((source,index) => {
        const [name,target] = label(source);
        const originPercent = source.kind === 'origin' && source.operation === 'multiply';
        return <article key={index}><div><h3>{name}</h3>
          <strong><AttributeNumber value={originPercent ? source.after - source.before :
            source.operation === 'add' ? source.raw * source.factor : source.after}
            suffix={meta.percent ? '%' : ''}
            signed={originPercent || source.operation==='add'} showExact={originPercent} /></strong></div>
          {source.relativeBonusBp !== undefined
            ? <p>固定合计 × 相对增益 {source.relativeBonusBp / 100}%</p>
            : source.operation==='multiply'
            ? source.kind === 'origin' ? <p>固定来源合计 <NeishiNumber value={source.before} /> ×（1 + {source.raw}%）</p>
              : <p>前值 <NeishiNumber value={source.before} /> × 共鸣 <NeishiNumber value={source.resonanceFactor!} /> × 衰朽 <NeishiNumber value={source.decayFactor!} />{source.injuryFactor && <> × 重伤 <NeishiNumber value={source.injuryFactor} /></>}</p>
            : <p>{source.operation==='base' ? '境界裸值' : '加算'} · <AttributeNumber value={source.raw} compact={false} suffix={meta.percent && source.operation === 'add' ? '%' : ''} /> × <NeishiNumber value={source.factor} /></p>}
          {target && <GameButton skin="link" fit type="button" className="ns-link" onClick={target}>查看来源 ›</GameButton>}
        </article>;
      })}
    </div></DesktopScrollArea>
    <p className="ns-source-note">分项按未舍入值结算，末位显示可能有舍入差。</p>
  </NeishiDialog>;
}
