import file from '../config/monsterAbilities.json';
import { BESTIARY, getMonster } from './bestiary';
import { deepFreeze, isRecord } from './configValidate';
import type { BattleLog, BattleSide, CombatStatId, CombatUnit, SkillDef, UnitSnapshot } from '../types/combat';
import { SKILL_CONFIG } from './skillConfig';
import type { DamageChannel } from './gongfaConfig';

const EFFECTS = ['strike','stat','shield','heal','hot','guard','drain','cleanse','dot','block','share','nextMagicAccuracy',
  'nextAccuracy','nextEvadeDown','vulnerable','nextMagicBonus','nextMagicDrain','shred','delayedDamage','dream'] as const;
type EffectType = typeof EFFECTS[number];
type Target = 'self' | 'enemy' | 'lowestAlly' | 'lowestOtherAlly' | 'selfAndAlly';
type ChangedStat = 'accuracy' | 'evade' | 'speed' | 'attack' | 'physicalResist' | 'magicResist';
export interface MonsterEffect {
  type: EffectType;
  target?: Target;
  stat?: ChangedStat;
  value?: number;
  coefficient?: number;
  channel?: DamageChannel;
  duration?: number;
  charges?: number;
  hits?: number;
  layers?: number;
  condition?: 'targetAimDown';
  bonus?: number;
  shieldBonus?: number;
  fastAccuracy?: number;
  fastCrit?: number;
  critExtra?: number;
  whileShield?: boolean;
  untilAttack?: boolean;
  reflect?: number;
  breakDamage?: number;
  breakHeal?: number;
  restore?: boolean;
  interrupt?: boolean;
  fallback?: number;
  scope?: 'all' | 'aim' | 'dotSelf';
  costFactor?: number;
}
export interface MonsterAbility {
  monsterId: string;
  mode: 'active' | 'charge' | 'passive';
  basicChannel: DamageChannel;
  cooldown?: number;
  costFactor?: number;
  effects: MonsterEffect[];
  prepare?: MonsterEffect[];
}
interface Config {
  version: 1;
  rules: typeof file.rules;
  abilities: MonsterAbility[];
}
export function validateMonsterAbilities(raw: unknown): Readonly<Config> {
  const c = raw as Config;
  const fail = (): never => { throw new Error('[monsterAbilities.json] invalid signature configuration'); };
  const number = (n: unknown, min:number,max:number) => typeof n==='number' && Number.isFinite(n) && n>=min && n<=max;
  if (!isRecord(raw) || c.version!==1 || !isRecord(c.rules) || !Array.isArray(c.abilities) ||
      c.abilities.map(a=>a?.monsterId).join('/')!==BESTIARY.monsters.map(m=>m.id).join('/')) fail();
  const rules=c.rules;
  if (!number(rules.spiritCostPct,.01,.3) || !number(rules.spiritCostMin,1,20) || !number(rules.spiritCostMax,rules.spiritCostMin,100) ||
      !number(rules.shieldMaxHpPct,.01,.25) || !number(rules.healingBattleBudgetHpPct,.01,.6) ||
      !number(rules.dotMaxHpPct,.001,.1) || !number(rules.damageReductionCap,.01,.5) || !isRecord(rules.statCaps) ||
      Object.keys(rules.statCaps).sort().join('/')!==['accuracy','evade','speed','attack','physicalResist','magicResist'].sort().join('/') ||
      !number(rules.dreamHeavyHpPct,.01,.2)||!number(rules.dreamShieldMaxHpPct,.01,.2)||
      !Number.isSafeInteger(rules.dreamDuration)||!number(rules.dreamDuration,1,8)||!number(rules.breakHealAttackCoefficient,0,1)||
      !Object.values(rules.statCaps).every(v=>number(v,.01,20)) || !isRecord(rules.tiers) ||
      !['normal','elite','boss'].every(tier=> {
        const row=rules.tiers[tier as keyof typeof rules.tiers];
        return row && number(row.power,.5,1.5) && Number.isSafeInteger(row.cooldown) && row.cooldown>=3 && row.cooldown<=8 && number(row.basicCoefficient,.3,1.5);
      })) fail();
  for (const row of c.abilities) {
    if (!row || !getMonster(row.monsterId) || !['active','charge','passive'].includes(row.mode) ||
        !['physical','magic'].includes(row.basicChannel) || !Array.isArray(row.effects) || !row.effects.length ||
        (row.cooldown!==undefined && (!Number.isSafeInteger(row.cooldown)||row.cooldown<3||row.cooldown>8)) ||
        (row.costFactor!==undefined&&!number(row.costFactor,1,3))) fail();
    if(row.prepare!==undefined&&!Array.isArray(row.prepare))fail();
    if((row.mode==='passive')!==row.effects.some(e=>e.type==='dream'))fail();
    for (const e of [...row.effects,...(row.prepare??[])]) {
      if (!e || !EFFECTS.includes(e.type) || (e.target!==undefined&&!['self','enemy','lowestAlly','lowestOtherAlly','selfAndAlly'].includes(e.target)) ||
          (e.stat!==undefined&&!Object.hasOwn(rules.statCaps,e.stat)) ||
          (e.channel!==undefined&&!['physical','magic'].includes(e.channel)) ||
          !['coefficient','bonus','shieldBonus','critExtra','reflect','breakDamage','breakHeal','fallback'].every(k=> {
            const value=e[k as keyof MonsterEffect]; return value===undefined||number(value,0,4);
          }) || (e.value!==undefined&&!number(e.value,-20,20)) ||
          !['whileShield','untilAttack','restore','interrupt'].every(k=>e[k as keyof MonsterEffect]===undefined||typeof e[k as keyof MonsterEffect]==='boolean') ||
          (e.scope!==undefined&&!['all','aim','dotSelf'].includes(e.scope)) ||
          (e.condition!==undefined&&e.condition!=='targetAimDown') ||
          !['duration','charges','hits','layers'].every(k=> {
            const value=e[k as keyof MonsterEffect];return value===undefined||(Number.isSafeInteger(value)&&number(value,1,6));
          })) fail();
      if (['strike','shield','heal','hot','dot','nextMagicBonus','shred','delayedDamage','dream'].includes(e.type)&&!number(e.coefficient,.01,3)) fail();
      if (['stat','guard','drain','vulnerable','share','nextMagicAccuracy','nextAccuracy','nextEvadeDown','nextMagicDrain','dream'].includes(e.type)&&e.value===undefined) fail();
      if (e.type==='stat'&&!e.stat) fail();
      if (e.type==='stat'&&Math.abs(e.value!)>rules.statCaps[e.stat!]) fail();
      if (['drain','share','vulnerable','nextMagicDrain','dream'].includes(e.type)&&!number(e.value,0,.4)) fail();
      if (e.type==='guard'&&!number(e.value,0,rules.damageReductionCap)) fail();
      if (['shield','heal','hot'].includes(e.type)&&!number(e.value,.001,.2)) fail();
      if (e.reflect!==undefined&&!number(e.reflect,0,.5)) fail();
      if (e.breakHeal!==undefined&&!number(e.breakHeal,0,.06)) fail();
      if (e.fastAccuracy!==undefined&&!number(e.fastAccuracy,0,12)) fail();
      if (e.fastCrit!==undefined&&!number(e.fastCrit,0,12)) fail();
      if (e.type==='strike'&&!e.channel) fail();
      if (['stat','shield','hot','dot','guard','block','share','vulnerable','nextMagicAccuracy','nextAccuracy','nextEvadeDown','nextMagicBonus','nextMagicDrain','delayedDamage'].includes(e.type)&&!e.duration) fail();
    }
  }
  return deepFreeze(c);
}
export const MONSTER_ABILITIES=validateMonsterAbilities(file);
const profiles=new Map(MONSTER_ABILITIES.abilities.map(row=>[row.monsterId,row]));
export const getMonsterAbility=(id:string)=>profiles.get(id);

interface Status extends MonsterEffect {
  caster: CombatUnit;
  name: string;
  expires: number;
  applied: number;
  layersLeft?: number[];
  broken?: boolean;
  skipHit?: boolean;
  appliedRound:number;
  ticksLeft?:number;
}
interface ActorState {
  opportunity:number;
  nextAt:number;
  acting:boolean;
  statuses:Status[];
  pending?:MonsterAbility;
  healed:number;
  dreamUsed:boolean;
  lastRound:number;
}
export interface MonsterCombatHost {
  markEffect?(effect:object):void;
  log(actor:CombatUnit,name:string,text:string,kind:BattleLog['kind'],target:CombatUnit,origin?:BattleLog['origin']):void;
  strike(actor:CombatUnit,target:CombatUnit,coefficient:number,channel:DamageChannel,name:string,hits:number,accuracy:number,crit:number,shieldBonus:number):{landed:boolean;critical:boolean};
  damage(actor:CombatUnit,target:CombatUnit,coefficient:number,channel:DamageChannel,name:string,origin:'primary'|'reflection'|'environment',maxDamage?:number):void;
  rawDamage(actor:CombatUnit,target:CombatUnit,amount:number,name:string):void;
  externalShield?(unit:CombatUnit):number;
  shredExternalShield?(unit:CombatUnit,amount:number):number;
  cleanse(unit:CombatUnit,scope:'all'|'aim'|'dotSelf',remove:boolean):boolean;
}
const labels:Record<ChangedStat,string>={accuracy:'命中',evade:'闪避',speed:'速度',attack:'攻击',physicalResist:'物抗',magicResist:'仙抗'};
const bad=(s:Status)=>s.type==='dot'||s.type==='delayedDamage'||s.type==='vulnerable'||s.type==='nextMagicAccuracy'||s.type==='nextAccuracy'||s.type==='nextMagicDrain'||(s.type==='stat'&&(s.value??0)<0);

/** 每场战斗独占的神通上下文。只持有引擎已复制的单位，不向存档写运行状态。 */
export class MonsterBattle {
  private states=new Map<string,ActorState>();
  private round=0;
  constructor(private units:CombatUnit[],private sides:ReadonlyMap<string,BattleSide>,private host:MonsterCombatHost) {
    for(const u of units)this.states.set(u.id,{opportunity:0,nextAt:1,acting:false,statuses:[],healed:0,dreamUsed:false,lastRound:0});
  }
  roundStart(round:number){this.round=round;}
  private state(u:CombatUnit){return this.states.get(u.id)!;}
  private profile(u:CombatUnit){return u.monsterSkillVersion===1?getMonsterAbility(u.monsterId!):undefined;}
  private tier(u:CombatUnit){return MONSTER_ABILITIES.rules.tiers[u.monsterTier??'normal'];}
  private alive(list:CombatUnit[]){return list.filter(u=>u.health>0);}
  private allies(u:CombatUnit){return this.alive(this.units.filter(v=>this.sides.get(v.id)===this.sides.get(u.id)));}
  private lowest(u:CombatUnit){return this.allies(u).sort((a,b)=>a.health/a.stats.health-b.health/b.stats.health)[0];}
  private removable(u:CombatUnit,scope:MonsterEffect['scope']){
    return this.active(u).find(s=>bad(s)&&(scope!=='aim'||(s.type==='stat'&&['accuracy','evade'].includes(s.stat!))||['nextAccuracy','nextMagicAccuracy'].includes(s.type))&&(scope!=='dotSelf'||s.type==='dot'));
  }
  private shielded(u:CombatUnit){return u.shield+this.shieldValue(u)+(this.host.externalShield?.(u)??0)>0;}
  private active(u:CombatUnit){return this.state(u).statuses.filter(s=>(s.charges??1)>0&&(s.ticksLeft??1)>0&&s.expires>=this.state(u).opportunity&&(!s.whileShield||this.shielded(u)));}
  private statusLabel(s:Status){
    if(s.type==='stat')return `${labels[s.stat!]}${s.value!>0?'提升':'降低'}`;
    return ({shield:'神通护盾',hot:'持续恢复',dot:'持续损伤',delayedDamage:'蜃印',guard:'单次减伤',block:'挡伤替身',share:'分担伤害',vulnerable:'仙术易伤',nextMagicAccuracy:'下次仙术命中降低',nextAccuracy:'下次命中降低',nextEvadeDown:'下次物理命中削闪',nextMagicBonus:'星辉蓄势',nextMagicDrain:'汲神印'} as Partial<Record<EffectType,string>>)[s.type]??s.name;
  }
  snapshot(u:CombatUnit):UnitSnapshot['monster'] {
    const s=this.state(u);
    return {opportunity:s.opportunity,nextSignatureAt:s.nextAt,statuses:[...this.active(u).map(v=>({label:this.statusLabel(v),remaining:v.ticksLeft??Math.max(1,v.expires-s.opportunity+Number(s.acting&&v.applied<s.opportunity)),...(v.charges?{charges:v.charges}:{})})),...(s.pending?[{label:`${getMonster(s.pending.monsterId)!.signature.name} · 蓄力`,remaining:1}]:[])]};
  }
  stat(u:CombatUnit,key:CombatStatId,base=u.stats[key]):number {
    if(!Object.hasOwn(MONSTER_ABILITIES.rules.statCaps,key))return base;
    const relevant=this.active(u).filter(s=>s.type==='stat'&&s.stat===key);
    const cap=MONSTER_ABILITIES.rules.statCaps[key as ChangedStat];
    const up=Math.min(cap,Math.max(0,...relevant.map(s=>s.value??0)));
    const down=Math.max(-cap,Math.min(0,...relevant.map(s=>s.value??0)));
    return Math.max(0,key==='accuracy'||key==='evade'?base+up+down:base*(1+up+down));
  }
  accuracyPenalty(u:CombatUnit,channel:DamageChannel){
    return Math.min(0,...this.active(u).filter(s=>s.type==='nextAccuracy'||(s.type==='nextMagicAccuracy'&&channel==='magic')).map(s=>s.value??0));
  }
  basic(u:CombatUnit):SkillDef|undefined {
    const p=this.profile(u);if(!p)return;
    return {...SKILL_CONFIG.basicAttack,id:'monster_basic',name:p.basicChannel==='magic'?'灵息术击':'本相扑击',damageCoefficient:this.tier(u).basicCoefficient,damageType:p.basicChannel};
  }
  private add(caster:CombatUnit,target:CombatUnit,e:MonsterEffect,name:string,strength?:number):Status|undefined {
    const st=this.state(target),duration=e.duration??2;
    const periodic=['hot','dot','delayedDamage'].includes(e.type);
    const next:Status={...e,caster,name,expires:st.opportunity+duration+Number(periodic&&st.lastRound!==this.round),applied:st.opportunity,appliedRound:this.round,
      ...(periodic?{ticksLeft:duration}:{})};
    // 同源刷新；不同来源同种效果不叠加，保留较强的一份。
    const matches=(s:Status)=>s.type===e.type&&s.stat===e.stat&&s.channel===e.channel&&(e.type!=='stat'||Math.sign(s.value??0)===Math.sign(e.value??0));
    const same=st.statuses.find(matches);
    const oldStrength=same?.type==='shield'?(same.layersLeft??[]).reduce((a,b)=>a+b,0):Math.abs(same?.value??same?.coefficient??0);
    if(same&&same.caster.id!==caster.id&&oldStrength>(strength??Math.abs(e.value??e.coefficient??0)))return;
    st.statuses=st.statuses.filter(s=>!matches(s));
    st.statuses.push(next);
    if (bad(next)) this.host.markEffect?.(next);
    this.host.log(caster,name,`${target.name}获得「${this.statusLabel(next)}」${duration}次行动。`,'buff',target);
    return next;
  }
  shieldValue(u:CombatUnit){return this.state(u).statuses.filter(s=>s.type==='shield').reduce((n,s)=>n+(s.layersLeft??[]).reduce((a,b)=>a+b,0),0);}
  private heal(caster:CombatUnit,target:CombatUnit,e:MonsterEffect,name:string){
    if(target.health<=0)return;
    const state=this.state(caster),rules=MONSTER_ABILITIES.rules;
    const amount=Math.max(0,Math.floor(Math.min(target.stats.health*(e.value??.08),caster.stats.attack*(e.coefficient??2)*this.tier(caster).power,
      caster.stats.health*rules.healingBattleBudgetHpPct-state.healed,target.stats.health-target.health)));
    if(!amount)return;
    target.health+=amount;state.healed+=amount;
    this.host.log(caster,name,`${target.name}气血恢复 +${amount}。`,'recover',target);
  }
  begin(u:CombatUnit){
    const state=this.state(u);state.opportunity++;state.acting=true;state.lastRound=this.round;
    for(const s of [...this.active(u)]){
      if(u.health<=0)break;
      if(s.applied>=state.opportunity)continue;
      if(s.appliedRound>=this.round&&s.ticksLeft!==undefined)continue;
      if(s.type==='hot'){this.heal(s.caster,u,s,s.name);s.ticksLeft!--;}
      if(s.type==='dot'||s.type==='delayedDamage'){
        this.host.damage(s.caster,u,s.coefficient!,s.channel??'magic',s.name,'environment',s.type==='dot'?Math.floor(u.stats.health*MONSTER_ABILITIES.rules.dotMaxHpPct):undefined);
        s.ticksLeft!--;
        if(s.type==='delayedDamage')s.charges=0;
      }
    }
  }
  finish(u:CombatUnit){const s=this.state(u);s.acting=false;s.statuses=s.statuses.filter(v=>v.expires>s.opportunity&&(v.charges??1)>0&&(v.ticksLeft??1)>0);}
  interrupt(u:CombatUnit){
    const s=this.state(u);if(s.pending){const name=getMonster(s.pending.monsterId)!.signature.name;s.pending=undefined;this.host.log(u,name,`${u.name}蓄势被打断。`,'control',u);}
    s.statuses=s.statuses.filter(v=>v.type!=='nextMagicBonus');
  }
  private cleanse(caster:CombatUnit,target:CombatUnit,scope:MonsterEffect['scope'],name:string){
    const state=this.state(target);
    const status=this.removable(target,scope);
    if(status){state.statuses=state.statuses.filter(s=>s!==status);this.host.log(caster,name,`${target.name}驱散「${this.statusLabel(status)}」。`,'buff',target);return;}
    if(this.host.cleanse(target,scope??'all',true))this.host.log(caster,name,`${target.name}驱散一项减益。`,'buff',target);
  }
  oldestDebuff(target:CombatUnit): object | undefined { return this.active(target).find(bad); }
  cleanseByPlayer(target:CombatUnit,remove:boolean):boolean {
    const status=this.active(target).find(bad);if(!status)return false;
    if(remove)this.state(target).statuses=this.state(target).statuses.filter(s=>s!==status);
    return true;
  }
  tryCast(actor:CombatUnit,target:CombatUnit):boolean {
    const p=this.profile(actor),state=this.state(actor);if(!p||p.mode==='passive')return false;
    const name=getMonster(p.monsterId)!.signature.name;
    if(state.pending){const pending=state.pending;state.pending=undefined;this.host.log(actor,name,`${actor.name}蓄势已成，施展「${name}」。`,'cast',target);this.effects(actor,target,pending.effects,name);return true;}
    if(state.opportunity<state.nextAt)return false;
    const lowest=this.lowest(actor);
    const canCleanse=p.effects.some(e=>e.type==='cleanse'&&this.allies(actor).some(u=>
      (e.scope!=='dotSelf'||u===actor)&&(this.removable(u,e.scope)||this.host.cleanse(u,e.scope??'all',false))));
    if(p.effects.every(e=>['heal','hot','cleanse','shield'].includes(e.type))&&p.effects.some(e=>['heal','hot'].includes(e.type))&&
      (lowest.health>=lowest.stats.health||state.healed>=actor.stats.health*MONSTER_ABILITIES.rules.healingBattleBudgetHpPct)&&!canCleanse)return false;
    if(p.effects.every(e=>e.type==='cleanse')&&!this.allies(actor).some(u=>this.removable(u,p.effects[0].scope)||this.host.cleanse(u,p.effects[0].scope??'all',false)))return false;
    if(p.effects.every(e=>e.target==='lowestOtherAlly')&&this.allies(actor).length<2)return false;
    const rules=MONSTER_ABILITIES.rules,cost=Math.ceil(Math.max(rules.spiritCostMin,Math.min(rules.spiritCostMax,actor.stats.spirit*rules.spiritCostPct))*(p.costFactor??1));
    if(actor.spirit<cost)return false;
    actor.spirit-=cost;state.nextAt=state.opportunity+(p.cooldown??this.tier(actor).cooldown);
    this.host.log(actor,name,`${actor.name}施展「${name}」${p.mode==='charge'?'，蓄势的灵光清晰可见，下一次行动释放':''}。`,'cast',target);
    if(p.mode==='charge'){state.pending=p;this.effects(actor,target,p.prepare??[],name);}
    else this.effects(actor,target,p.effects,name);
    return true;
  }
  private effects(actor:CombatUnit,enemy:CombatUnit,effects:readonly MonsterEffect[],name:string){
    let landed=true;
    // 复合神通锁定同一个受益者，避免治疗后“最低气血”改变而错投后续薄盾。
    let lowest=this.lowest(actor);
    const healingUnavailable=lowest.health>=lowest.stats.health||this.state(actor).healed>=actor.stats.health*MONSTER_ABILITIES.rules.healingBattleBudgetHpPct;
    if(healingUnavailable&&effects.some(e=>e.type==='cleanse'&&e.scope==='dotSelf')&&this.removable(actor,'dotSelf'))lowest=actor;
    for(const e of effects){
      if(actor.health<=0)break;
      const other=this.allies(actor).filter(u=>u!==actor).sort((a,b)=>a.health/a.stats.health-b.health/b.stats.health)[0];
      const targets=e.target==='selfAndAlly'?[actor,...(other?[other]:[])]
        :e.target==='lowestOtherAlly'?(other?[other]:[])
        :[e.target==='lowestAlly'?lowest:e.target==='self'?actor:enemy];
      for(const target of targets){
        if(target.health<=0||(!landed&&target===enemy&&e.type!=='strike'))continue;
        if(e.type==='strike'){
          let coefficient=e.coefficient!*this.tier(actor).power;
          if(e.condition==='targetAimDown'&&(this.stat(target,'accuracy')<target.stats.accuracy||this.accuracyPenalty(target,'magic')<0||this.accuracyPenalty(target,'physical')<0||this.host.cleanse(target,'aim',false)))coefficient+=e.bonus??0;
          const fast=this.stat(actor,'speed')>this.stat(target,'speed');
          const result=this.host.strike(actor,target,coefficient,e.channel??'physical',name,e.hits??1,fast?(e.fastAccuracy??0):0,fast?(e.fastCrit??0):0,this.shielded(target)?e.shieldBonus??0:0);
          landed=result.landed;this.afterAttack(actor,target,landed,e.channel??'physical');
          if(result.critical&&e.critExtra&&actor.health>0&&target.health>0)this.host.damage(actor,target,e.critExtra,'magic',name,'primary');
        }else if(e.type==='stat'||['nextAccuracy','nextMagicAccuracy','nextEvadeDown','vulnerable','nextMagicBonus','nextMagicDrain','dot','hot','delayedDamage','guard','block','share'].includes(e.type)){
          if(e.type!=='nextMagicDrain'||target.stats.spirit>0)this.add(actor,target,e,name);
        }
        else if(e.type==='heal')this.heal(actor,target,e,name);
        else if(e.type==='shield'){
          const amount=Math.floor(Math.min(actor.stats.attack*e.coefficient!*this.tier(actor).power,actor.stats.health*MONSTER_ABILITIES.rules.shieldMaxHpPct,target.stats.health*(e.value??.16)));
          const shield=this.add(actor,target,e,name,amount);if(!shield)continue;
          shield.layersLeft=Array.from({length:e.layers??1},(_,i)=>Math.floor(amount/(e.layers??1))+(i<amount%(e.layers??1)?1:0));
          this.host.log(actor,name,`${target.name}凝成${e.layers??1}层护盾，共 ${amount}。`,'shield',target);
        }else if(e.type==='drain'){
          if(target.stats.spirit<=0){if(e.fallback){const result=this.host.strike(actor,target,e.fallback,'magic',name,1,0,0,0);this.afterAttack(actor,target,result.landed,'magic');}}
          else this.drain(actor,target,e,name);
        }else if(e.type==='cleanse'){
          if(e.scope==='dotSelf'&&target!==actor)continue;
          const chosen=e.scope==='dotSelf'?actor:e.scope==='aim'||healingUnavailable?this.allies(actor).find(u=>this.removable(u,e.scope)||this.host.cleanse(u,e.scope??'all',false))??target:target;
          this.cleanse(actor,chosen,e.scope,name);
        }else if(e.type==='shred')this.shred(actor,target,actor.stats.attack*e.coefficient!,name);
      }
    }
  }
  private drain(actor:CombatUnit,target:CombatUnit,e:MonsterEffect,name:string){
    const amount=Math.min(target.spirit,Math.ceil(target.spirit*(e.value??.15)));target.spirit-=amount;
    if(e.restore)actor.spirit=Math.min(actor.stats.spirit,actor.spirit+amount);
    if(e.interrupt)this.interrupt(target);
    this.host.log(actor,name,`${target.name}神识 -${amount}${e.restore?'，施术者汲回散逸神识':''}。`,'control',target);
  }
  private shred(actor:CombatUnit,target:CombatUnit,amount:number,name:string){
    let remaining=Math.max(0,Math.floor(amount)),total=0;
    for(const s of this.state(target).statuses.filter(s=>s.type==='shield'))for(let i=0;i<(s.layersLeft?.length??0)&&remaining>0;i++){
      const before=s.layersLeft![i],n=Math.min(before,remaining);s.layersLeft![i]-=n;remaining-=n;total+=n;
      if(before>0&&s.layersLeft![i]===0)this.brokenLayer(actor,target,s,'primary');
    }
    const n=Math.min(target.shield,remaining);target.shield-=n;total+=n;remaining-=n;
    if(remaining>0)total+=this.host.shredExternalShield?.(target,remaining)??0;
    this.host.log(actor,name,`${target.name}护盾被侵蚀 ${total}。`,'shield',target);
  }
  private brokenLayer(actor:CombatUnit,target:CombatUnit,status:Status,origin:BattleLog['origin']){
    if(!status.broken){status.broken=true;if(status.breakHeal)this.heal(target,target,{type:'heal',value:status.breakHeal,coefficient:MONSTER_ABILITIES.rules.breakHealAttackCoefficient},status.name);}
    if(status.breakDamage&&origin==='primary'&&actor.health>0)this.host.damage(target,actor,status.breakDamage,'magic',status.name,'reflection');
  }
  shredShield(actor:CombatUnit,target:CombatUnit,amount:number,name:string){this.shred(actor,target,amount,name);}
  private split(total:number,channel:DamageChannel|undefined,components?:Record<DamageChannel,number>){
    if(components){const sum=components.physical+components.magic;if(sum>0){const physical=Math.round(total*components.physical/sum);return {physical,magic:total-physical};}}
    return {physical:channel==='physical'?total:0,magic:channel==='magic'?total:0};
  }
  beforeDamage(actor:CombatUnit,target:CombatUnit,damage:number,channel:DamageChannel|undefined,origin:BattleLog['origin'],components?:Record<DamageChannel,number>) {
    let value=damage,parts=this.split(damage,channel,components);
    const scale=(total:number)=>{parts=this.split(total,channel,parts);value=total;};
    const profile=this.profile(target),state=this.state(target),rules=MONSTER_ABILITIES.rules;
    const dream=profile?.effects.find(e=>e.type==='dream');
    if(dream&&!state.dreamUsed&&origin==='primary'&&damage>=target.stats.health*rules.dreamHeavyHpPct){
      state.dreamUsed=true;const name=getMonster(profile!.monsterId)!.signature.name;
      const converted=Math.floor(Math.min(damage*dream.value!,target.stats.attack*dream.coefficient!,target.stats.health*rules.dreamShieldMaxHpPct));
      scale(value-converted);
      const shield=this.add(target,target,{type:'shield',duration:rules.dreamDuration,coefficient:1,value:rules.dreamShieldMaxHpPct},name,converted);
      if(shield){shield.layersLeft=[converted];shield.skipHit=true;}
      this.host.log(target,name,`首次重击折入梦丝 ${converted}，转化为后续护盾。`,'shield',target);
    }
    for(const status of [...this.active(target)]){
      if(status.type==='vulnerable'&&parts.magic>0){
        const extra=Math.round(parts.magic*status.value!);parts.magic+=extra;value+=extra;status.charges=0;
      }
      if(status.type==='block'&&origin==='primary'&&value>0){status.charges=0;this.host.log(target,status.name,'替身抵消此次伤害。','shield',target);return {damage:0,components:{physical:0,magic:0}};}
      if(status.type==='guard'&&value>0){
        const eligible=status.channel?parts[status.channel]:value;if(eligible<=0)continue;
        const blocked=Math.round(eligible*Math.min(rules.damageReductionCap,status.value!));
        if(status.channel){parts[status.channel]-=blocked;value-=blocked;}else scale(value-blocked);
        status.charges=0;
        this.host.log(status.caster,status.name,`${target.name}卸去 ${blocked} 点${status.channel==='magic'?'仙术':'物理'}伤害。`,'buff',target);
        if(status.reflect&&origin==='primary'&&actor.health>0)this.host.damage(status.caster,actor,Math.min(status.reflect,blocked/Math.max(1,status.caster.stats.attack)),'physical',status.name,'reflection');
      }
      if(status.type==='share'&&status.caster!==target&&status.caster.health>0&&origin==='primary'){
        const shared=Math.floor(value*status.value!);scale(value-shared);status.charges=0;
        this.host.rawDamage(actor,status.caster,shared,status.name);
      }
    }
    return {damage:Math.max(0,Math.round(value)),components:parts};
  }
  absorb(actor:CombatUnit,target:CombatUnit,damage:number,channel:DamageChannel|undefined,origin:BattleLog['origin'],components?:Record<DamageChannel,number>):number {
    let remaining=damage,absorbed=0,parts=this.split(damage,channel,components);
    for(const status of this.active(target).filter(s=>s.type==='shield')){
      if(status.skipHit){status.skipHit=false;continue;}
      const eligible=status.channel?parts[status.channel]:remaining;if(eligible<=0)continue;
      const layers=status.layersLeft??[],index=layers.findIndex(v=>v>0);if(index<0)continue;
      const amount=Math.min(eligible,layers[index]);layers[index]-=amount;remaining-=amount;absorbed+=amount;
      const physicalAbsorbed=status.channel==='magic'?0:status.channel==='physical'?amount:Math.min(parts.physical,amount);
      if(status.channel)parts[status.channel]-=amount;else parts=this.split(remaining,channel,parts);
      if((status.layers??1)>1)layers[index]=0;
      const broke=layers[index]===0;
      if(broke)this.brokenLayer(actor,target,status,origin);
      if(physicalAbsorbed>0&&status.reflect&&origin==='primary'&&actor.health>0)this.host.damage(target,actor,Math.min(status.reflect,physicalAbsorbed/Math.max(1,target.stats.attack)),'physical',status.name,'reflection');
      if(remaining<=0)break;
    }
    return absorbed;
  }
  afterAttack(actor:CombatUnit,target:CombatUnit,landed:boolean,channel:DamageChannel){
    const attacker=this.state(actor),defender=this.state(target);
    for(const s of this.active(actor)){
      if(s.untilAttack)s.charges=0;
      if(actor.health<=0)continue;
      if(landed&&channel==='physical'&&s.type==='nextEvadeDown'){
        s.charges=0;this.add(actor,target,{type:'stat',stat:'evade',value:s.value,target:'enemy',duration:2},s.name);
      }
      if(landed&&channel==='magic'&&s.type==='nextMagicBonus'){
        s.charges=0;if(target.health>0)this.host.damage(actor,target,s.coefficient??.5,'magic',s.name,'primary');
      }
    }
    for(const s of this.active(target)){
      if(s.type==='nextAccuracy'||(s.type==='nextMagicAccuracy'&&channel==='magic'))continue;
      if(landed&&actor.health>0&&channel==='magic'&&s.type==='nextMagicDrain'&&s.caster===actor){s.charges=0;this.drain(actor,target,s,s.name);}
    }
    // 命中降低标记附在攻击者身上，按一次完整攻击而非分段伤害消耗。
    for(const s of this.active(actor))if(s.type==='nextAccuracy'||(s.type==='nextMagicAccuracy'&&channel==='magic'))s.charges=0;
    attacker.statuses=attacker.statuses.filter(s=>(s.charges??1)>0);
    defender.statuses=defender.statuses.filter(s=>(s.charges??1)>0);
  }
}
