import { SoulEntry } from '../soul/Soul';
import { GameButton } from '../game/GameButton';
import { PhonePanel } from '../phone/PhonePanel';
import { AttributeNumber } from '../game/AttributeNumber';
import { useEffect, useId, useState } from 'react';
import { syncClient } from '../../services/syncClient';
import {
  activeArtifact, artifactName, artifactAbilityName, ART, realmMeets, SKILL_CONFIG, SPIRIT_ELEMENTS, computeCombatStats, getGongfa, getSkillCapacity,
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

function SwitchTime({until}: {until:number}) {
  const [now, setNow] = useState(() => syncClient.now());
  const left = Math.ceil((until - now) / 1000);
  const cooling = left > 0;
  useEffect(() => {
    if (!cooling) return;
    const id = window.setInterval(() => setNow(syncClient.now()), 1000);
    return () => window.clearInterval(id);
  }, [cooling]);
  return cooling ? <> · {Math.floor(left / 60)}分{String(left % 60).padStart(2, '0')}秒后可切换</> : null;
}

export function CharacterOverview({player, onEnhance, onSlot, onStat, onSkills, onArtifact, activeStat, activeSlot}: {
  player: PlayerState;
  onEnhance: (slot: EquipmentSlot) => void;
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
  const relic=activeArtifact(player);
  const lifeLabel = useId();
  const profile = usePlayerProfile();
  const playerName = profile?.displayName ?? '无名散修';
  const illustration = profile?.gender === 'female'
    ? realmActor(player.realm.realmId, profile.gender).src
    : '/assets/neishi/neishi_character.webp';
  const statButton = (id: CombatStatId) => {
    const meta = SKILL_CONFIG.statMeta.find((entry) => entry.id === id)!;
    return <GameButton skin="custom" key={id} type="button" data-ns-stat={id} data-selected={activeStat===id} title={`查看${meta.name}来源`}
      aria-label={`查看${meta.name}来源`} onClick={(e) => onStat(id, e.currentTarget)}>
      <span>{meta.name}</span><AttributeNumber className="ns-number" value={stats[id]} suffix={meta.percent ? '%' : ''} />
    </GameButton>;
  };
  return <div className="ns-overview">
    <section className="ns-stats" aria-label="人物属性" data-ns-anchor="stat-column">
      <header><h2>人物属性</h2><span>综合战力 <NeishiNumber value={stats.power} compact /></span></header>
      <p className="ns-stamina" aria-label="当前精力">精力 <strong>{player.stamina.current}/{player.stamina.dailyMax}</strong> · 储蓄 {player.stamina.reserve}/{player.stamina.reserveMax}</p>
      <div className="ns-core">{core.map(statButton)}</div>
      <div className="ns-secondary">{secondary.map(statButton)}</div>
      <GameButton skin="custom" type="button" className="ns-details" onClick={e=>onStat('health',e.currentTarget)}>属性详情</GameButton>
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
        <SoulEntry p={player}/>
        <div className="ns-character-array" aria-hidden="true" />
        <div className="ns-ground" aria-hidden="true" />
        <img data-ns-anchor="character" src={illustration} alt={`${playerName}立绘`} />
        <GameButton skin="custom" className="ns-temper" onClick={()=>onEnhance(player.equipmentSlots.weapon?'weapon':displaySlots.find(id=>player.equipmentSlots[id])??'weapon')}>装备强化</GameButton>
      </div>
      <div className="ns-slots">
        {displaySlots.map((id) => {
          const slot = SKILL_CONFIG.equipmentSlots.find((s) => s.id === id)!;
          const item = player.equipmentSlots[id];
          return <GameButton skin="custom" type="button" className="ns-slot" key={id} data-slot={id} data-selected={activeSlot===id} aria-label={`管理${slot.name}`} onClick={() => onSlot(id)}>
            <span className="ns-slot-icon" data-ns-anchor={id}><GearArt entry={item} emptyIcon={slot.icon} /></span>
            <span className="ns-slot-copy"><small>{slot.name}</small>
              {item ? <GearName entry={item} /> : <strong>尚未穿戴</strong>}
              {item && <small>{qualityName(getItemConfig(item.itemId)!.quality)}{item.locked && ' · 锁定'}</small>}
            </span>
          </GameButton>;
        })}
      </div>
    </section>
    <PhonePanel title="功法摘要" trigger="功法配招" className="phone-neishi"><section className="ns-loadout" data-ns-anchor="loadout" aria-label="功法摘要">
      <div>
        <h3>主修心法</h3>
        <GameButton skin="custom" type="button" className="ns-origin-skill" onClick={() => onSkills(origin ? origin.id : undefined)}>
          <img src="/assets/ui/manual_book.png" alt="" />
          <span><strong>{origin?.name || '尚未主修'}</strong><small>{origin && `${player.skills.learned[origin.id].level} 层 · 战斗属性加成 · `}查看功法 ›</small></span>
        </GameButton>
      </div>
      <div>
        <h3>出战招式 <span>{player.skills.activeSkillIds.length} / {getSkillCapacity(player).active}</span><GameButton skin="custom" type="button" onClick={() => onSkills()}>调整配招 ›</GameButton></h3>
        <div className="ns-active-skills" style={{ '--ns-skill-count':getSkillCapacity(player).active } as React.CSSProperties}>
          {Array.from({length:getSkillCapacity(player).active}, (_,index) => {
            const id = player.skills.activeSkillIds[index];
            return <GameButton skin="custom" key={index} type="button" onClick={() => onSkills(id)}><small>{index+1}</small><strong>{getGongfa(id)?.name ?? '＋ 待配招'}</strong></GameButton>;
          })}
        </div>
      </div>
    </section></PhonePanel>
    {realmMeets(player,'jindan') && <section className="ns-artifact-summary" aria-label="本命法宝摘要">
      <img src={relic?`/assets/artifacts/form-${relic.form}.png`:'/assets/artifacts/guardian.png'} alt=""/>
      <div><small>本命法宝<SwitchTime until={player.artifacts.nextSwitchAt}/></small><h3>{relic?artifactName(relic):'尚未佩戴'}</h3><p>{relic?`${ART.grades[relic.grade]}阶 +${relic.plus} · ${artifactAbilityName(relic)}`:'四境聚材，凝炼本命'}</p></div>
      <GameButton skin="link" onClick={onArtifact}>{player.artifacts.list.length?'查看法宝 ›':'前往炼制 ›'}</GameButton>
    </section>}
  </div>;
}
