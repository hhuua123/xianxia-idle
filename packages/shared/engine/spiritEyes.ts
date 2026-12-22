import { z } from 'zod';
import type { PlayerState } from '../types/player';
import type { ClientAction } from '../types/sync';
import type { BattleSeed, CombatUnit } from '../types/combat';
import { clonePlayerState } from './state';
import { createPlayerTeam } from './stats';
import { runTeamBattle } from './combatEngine';
import { rejectAction, succeedAction } from './action';
import { keyedUniform, isValidRngKeyPart } from './prng';
import { SPIRIT_POOL as pool, MARKET_INJURY_MESSAGE, eyeIds, type EyeId } from './spiritEyeRules';
import { COMMERCE_CONFIG, canEnterCommerceLocation } from './commerceConfig';

const uint = z.int().nonnegative();
const level = (id:EyeId) => uint.max(pool.eyes[id].values.length);
const sign = z.strictObject({ toes:uint.min(3).max(5), horns:uint.min(1).max(3) });
type Sign = z.infer<typeof sign>;
const matches = (a:Sign,b:Sign) => a.toes===b.toes && a.horns===b.horns;
const puzzle = z.strictObject({ clue:sign, shapes:z.array(sign).max(9) });
const schema = z.strictObject({
  day:uint, serial:uint, drops:uint, provocations:uint, remainingMs:uint,
  levels:z.strictObject({tower:level('tower'),heart:level('heart'),beast:level('beast'),auction:level('auction')}),
  answers:z.array(z.boolean()).max(pool.rounds.length), round:puzzle.nullable(),
}).refine(s=>{
  const r=s.round;
  if (!r) return !s.answers.length || s.answers.length===pool.rounds.length;
  return r.shapes.length===pool.rounds[s.answers.length] &&
    new Set(r.shapes.map(v=>10*v.toes+v.horns)).size===r.shapes.length &&
    r.shapes.some(v=>matches(v,r.clue)) &&
    r.shapes.filter(v=>v.toes===r.clue.toes).length>1 &&
    r.shapes.filter(v=>v.horns===r.clue.horns).length>1;
});
export type SpiritEyes = z.infer<typeof schema>;
export type PoolAction = Extract<ClientAction,{kind:'spiritPool'}>;
export const validSpiritEyes = (v:unknown) => v===undefined || schema.safeParse(v).success;
export function spiritPoolState(p:PlayerState):SpiritEyes {
  const old=p.spiritEyes, day=Math.max(0,p.stamina.lastResetDayKey);
  if (old?.day===day) return old;
  return { day, serial:old?.serial??0, drops:old?.drops??0, provocations:0,
    remainingMs:old?.remainingMs??0, levels:old?.levels??{tower:0,heart:0,beast:0,auction:0},
    answers:[], round:null };
}
export function offeringPlan(s:SpiritEyes) {
  const total=eyeIds.reduce((n,id)=>n+s.levels[id],0);
  const choices=eyeIds.filter(id=>s.levels[id]<pool.eyes[id].values.length);
  return {total,choices,cost:pool.offering[Math.min(total,pool.offering.length-1)]};
}

// 先放入真身和各有一条线索吻合的两个幻身，再无放回补齐、洗牌。存档只需保留可见题面。
function newRound(index:number,seed:BattleSeed) {
  let cursor=0;
  const roll=(n:number)=>Math.floor(keyedUniform(seed.keyLow,seed.keyHigh,cursor++)*n);
  const toes=roll(3)+3, horns=roll(3)+1;
  const clue={toes,horns};
  const shapes=[{...clue},{toes,horns:(horns+roll(2))%3+1},{horns,toes:(toes-2+roll(2))%3+3}];
  const rest=Array.from({length:9},(_,i)=>({toes:3+i%3,horns:1+Math.floor(i/3)}))
    .filter(v=>!shapes.some(other=>matches(v,other)));
  while(shapes.length<pool.rounds[index]) shapes.push(rest.splice(roll(rest.length),1)[0]);
  for(let i=shapes.length-1;i>0;i--){
    const j=roll(i+1);
    [shapes[i],shapes[j]]=[shapes[j],shapes[i]];
  }
  return {clue,shapes};
}
const location=COMMERCE_CONFIG.locations.find(l=>l.id==='spirit_pool')!;
export function executeSpiritPool(p:PlayerState,a:PoolAction,seed:BattleSeed) {
  if(!canEnterCommerceLocation(p.realm.realmId,location))return rejectAction(p,'金丹期方可进入天地灵池');
  if(!validSpiritEyes(p.spiritEyes))return rejectAction(p,'灵目记录异常');
  const old=spiritPoolState(p);
  if(old.remainingMs)return rejectAction(p,MARKET_INJURY_MESSAGE);
  if(a.day!==old.day||a.serial!==old.serial+1)return rejectAction(p,'灵池进度已变化，请重新确认');
  if(!seed||!isValidRngKeyPart(seed.keyLow)||!isValidRngKeyPart(seed.keyHigh))return rejectAction(p,'invalid_seed');
  const next=clonePlayerState(p);
  const s=next.spiritEyes=structuredClone(old);
  s.serial=a.serial;
  const c=a.command;
  switch(c.type){
    case 'begin':
      if(s.round||s.answers.length)return rejectAction(p,'今日已开启幻身辨真');
      s.round=newRound(0,seed);
      break;
    case 'choose': {
      const r=s.round;
      if(!r||!Number.isInteger(c.pick)||!r.shapes[c.pick])return rejectAction(p,'请选择当前轮次的身影');
      const correct=matches(r.clue,r.shapes[c.pick]);
      if(correct)s.drops++;
      s.answers.push(correct);
      s.round=s.answers.length<pool.rounds.length?newRound(s.answers.length,seed):null;
      break;
    }
    case 'offer': {
      const {choices,cost}=offeringPlan(s);
      if(!choices.length)return rejectAction(p,'灵目皆已圆满');
      if(s.drops<cost)return rejectAction(p,'惜灵铭液不足');
      const id=choices[Math.floor(keyedUniform(seed.keyLow,seed.keyHigh,0)*choices.length)];
      s.drops-=cost;
      s.levels[id]++;
      return succeedAction(next,{source:'spiritPool',eye:id,level:s.levels[id]});
    }
    case 'provoke': {
      const beast:CombatUnit={...pool.beast,kind:'monster',health:pool.beast.stats.health,
        spirit:pool.beast.stats.spirit,shield:0,skills:[],skillCursor:0,buffs:[]};
      const report=runTeamBattle({allies:createPlayerTeam(p),enemies:[beast]},seed,[],{cloudDevour:true});
      s.remainingMs=++s.provocations*pool.injuryStepMs;
      return succeedAction(next,{source:'spiritPool',report,remainingMs:s.remainingMs});
    }
  }
  return succeedAction(next,{source:'spiritPool',answers:s.answers});
}
