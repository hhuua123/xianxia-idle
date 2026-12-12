import { PhonePanel } from '../phone/PhonePanel';
import { AttributeNumber } from '../game/AttributeNumber';
import { useId } from 'react';
import {
  CRAFTING_CONFIG, realmMeets, SKILL_CONFIG, SPIRIT_ELEMENTS, computeCombatStats, getGongfa, getSkillCapacity,
  getItemConfig,
  type CombatStatId, type EquipmentSlot, type PlayerState,
} from '@xianxia/shared';
import { RealmLabel } from '../game/RealmGrade';
import { realmDisplayName } from '../shell';
import { lifespanRemainingRatio } from '../../lib/format';
import { GearArt, GearName, NeishiNumber } from './NeishiPrimitives';
import { qualityName } from '../../lib/inventoryPresentation';
import { realmActor } from '../../lib/lobbyScene';
import { usePlayerProfile } from '../../hooks/usePlayerName';

const displaySlots: EquipmentSlot[] = ['helm','weapon','ring','necklace','armor','boots'];
const core: CombatStatId[] = ['health','attack','spirit','qiRecovery'];
const secondary: CombatStatId[] = ['physicalResist','magicResist','accuracy','evade','crit','critResist','speed'];

export function CharacterOverview({player, onSlot, onStat, onSkills, onArtifact, activeStat, activeSlot}: {
  player: PlayerState;
  onSlot: (slot: EquipmentSlot) => void;
  onStat: (id: CombatStatId, anchor: HTMLButtonElement) => void;
  onSkills: (id?: string) => void;
  onArtifact: () => void;
  activeStat?: CombatStatId;
  activeSlot?: EquipmentSlot;
}) {
  const stats = computeCombatStats(player);
  const cap = player.lifespan.base + player.lifespan.bonusYears;
  const remaining = Math.max(0, cap - player.age);
  const ratio = lifespanRemainingRatio(player.age, cap);
  const roots = SPIRIT_ELEMENTS.filter((element) => player.spiritRoots.affinity.includes(element.id));
  const origin = player.skills.originSkillId ? getGongfa(player.skills.originSkillId) : undefined;
  const lifeLabel = useId();
  const profile = usePlayerProfile();
  const playerName = profile?.displayName ?? '无名散修';
  const illustration = profile?.gender === 'female'
    ? realmActor(player.realm.realmId, profile.gender).src
    : '/assets/neishi/neishi_character.webp';
  const statButton = (id: CombatStatId) => {
    const meta = SKILL_CONFIG.statMeta.find((entry) => entry.id === id)!;
    return <button key={id} type="button" data-ns-stat={id} data-selected={activeStat===id} title={`查看${meta.name}来源`}
      aria-label={`查看${meta.name}来源`} onClick={(e) => onStat(id, e.currentTarget)}>
      <span>{meta.name}</span><AttributeNumber className="ns-number" value={stats[id]} suffix={meta.percent ? '%' : ''} />
    </button>;
  };
  return <div className="ns-overview">
    <section className="ns-stats" aria-label="人物属性" data-ns-anchor="stat-column">
      <header><h2>人物属性</h2><span>综合战力 <NeishiNumber value={stats.power} compact /></span></header>
      <p className="ns-stamina" aria-label="当前精力">精力 <strong>{player.stamina.current}/{player.stamina.dailyMax}</strong> · 储蓄 {player.stamina.reserve}/{player.stamina.reserveMax}</p>
      <div className="ns-core">{core.map(statButton)}</div>
      <div className="ns-secondary">{secondary.map(statButton)}</div>
      <button type="button" className="ns-details" onClick={e=>onStat('health',e.currentTarget)}>属性详情</button>
    </section>
    <section className="ns-stage" aria-label="人物与装备">
      <header className="ns-identity">
        <h2>{playerName}</h2>
        <p className="ns-realm"><RealmLabel realmId={player.realm.realmId}>{realmDisplayName(player)}</RealmLabel></p>
        <p className="ns-root">{roots.length ? `先天${roots.map(({name})=>name).join('、')}亲和` : '先天灵根未测定'}</p>
      </header>
      <section className="ns-lifespan" data-danger={ratio < .15} aria-labelledby={lifeLabel}>
        <span id={lifeLabel}>剩余寿元{stats.decaying && ' · 衰朽'}</span>
        <strong><NeishiNumber value={Math.round(remaining*10)/10} suffix=" 岁" /></strong>
        <small>年龄 <NeishiNumber value={Math.round(player.age*10)/10} /> / 寿元上限 <NeishiNumber value={cap} suffix=" 岁" /></small>
        <div className="ns-life-track" role="progressbar" aria-labelledby={lifeLabel}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}
          aria-valuetext={`年龄 ${player.age.toFixed(1)}岁 · 寿元上限 ${cap}岁`}>
          <i style={{width:`${ratio*100}%`}} />
        </div>
      </section>
      <div className="ns-character">
        <div className="ns-character-array" aria-hidden="true" />
        <div className="ns-ground" aria-hidden="true" />
        <img data-ns-anchor="character" src={illustration} alt={`${playerName}立绘`} />
      </div>
      <div className="ns-slots">
        {displaySlots.map((id) => {
          const slot = SKILL_CONFIG.equipmentSlots.find((s) => s.id === id)!;
          const item = player.equipmentSlots[id];
          return <button type="button" className="ns-slot" key={id} data-slot={id} data-selected={activeSlot===id} aria-label={`管理${slot.name}`} onClick={() => onSlot(id)}>
            <span className="ns-slot-icon" data-ns-anchor={id}><GearArt entry={item} emptyIcon={slot.icon} /></span>
            <span className="ns-slot-copy"><small>{slot.name}</small>
              {item ? <GearName entry={item} /> : <strong>尚未穿戴</strong>}
              {item && <small>{qualityName(getItemConfig(item.itemId)!.quality)}{item.locked && ' · 锁定'}</small>}
            </span>
          </button>;
        })}
      </div>
    </section>
    <PhonePanel title="功法摘要" trigger="功法配招" className="phone-neishi"><section className="ns-loadout" data-ns-anchor="loadout" aria-label="功法摘要">
      <div>
        <h3>主修心法</h3>
        <button type="button" className="ns-origin-skill" onClick={() => onSkills(origin ? origin.id : undefined)}>
          <img src="/assets/ui/manual_book.png" alt="" />
          <span><strong>{origin?.name || '尚未主修'}</strong><small>{origin && `${player.skills.learned[origin.id].level} 层 · 战斗属性加成 · `}查看功法 ›</small></span>
        </button>
      </div>
      <div>
        <h3>出战招式 <span>{player.skills.activeSkillIds.length} / {getSkillCapacity(player).active}</span><button type="button" onClick={() => onSkills()}>调整配招 ›</button></h3>
        <div className="ns-active-skills" style={{ '--ns-skill-count':getSkillCapacity(player).active } as React.CSSProperties}>
          {Array.from({length:getSkillCapacity(player).active}, (_,index) => {
            const id = player.skills.activeSkillIds[index];
            return <button key={index} type="button" onClick={() => onSkills(id)}><small>{index+1}</small><strong>{getGongfa(id)?.name ?? '＋ 待配招'}</strong></button>;
          })}
        </div>
      </div>
    </section></PhonePanel>
    {realmMeets(player,CRAFTING_CONFIG.artifact.unlockRealm) && <section className="ns-artifact-summary" aria-label="本命法宝摘要">
      <img src="/assets/neishi/jade_life_cauldron.webp" alt={player.natalArtifact.name} />
      <div><small>本命法宝</small><h3>{player.natalArtifact.name}</h3><p>{player.natalArtifact.unlocked ? `${player.natalArtifact.level} 阶 · 器灵经验 ${player.natalArtifact.experience}` : '待激活 · 首次温养激活属性'}</p></div>
      <button type="button" onClick={onArtifact}>前往温养 ›</button>
    </section>}
  </div>;
}
