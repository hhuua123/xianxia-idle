import { describe, expect, it } from 'vitest';
import * as g from '../index';
import { deepFreeze } from './deepFreeze';
const seed = { keyLow: 17, keyHigh: 29 };
function creature(no: number, id = 'enemy') {
  const monsterId = `CGM_${String(no).padStart(3,'0')}`;
  const base = g.MAP_CONFIG.realms[0].enemies[0];
  const unit = g.createEnemyUnit({ ...base, monsterId, name: g.getMonster(monsterId)!.name }, 0);
  unit.id = id;
  unit.stats = { ...unit.stats, health: 10000, attack: 80, spirit: 160, qiRecovery: 8, speed: 20 };
  unit.health = 10000; unit.spirit = 160;
  return unit;
}
function foe() {
  const u = creature(8, 'player');
  delete u.monsterSkillVersion; delete u.monsterTier;
  u.skills = [{ skillId:'cloud_strike',level:1 }];
  u.stats.speed = 15;
  return u;
}
const battle = (n:number) => g.runBattle(foe(),creature(n),seed);

describe('图鉴神通实战',()=>{
  it('120条均有严格配置且名称沿用图鉴',()=>{
    expect(g.MONSTER_ABILITIES.abilities).toHaveLength(120);
    for(const m of g.BESTIARY.monsters) expect(g.getMonsterAbility(m.id)?.monsterId).toBe(m.id);
  });
  it('头像元数据仍不改变旧输入，正式造怪才显式启用神通',()=>{
    const u = creature(1); expect(u.monsterSkillVersion).toBe(1);
    const legacy = foe(), tagged = {...legacy,monsterId:'CGM_001'};
    const other=foe();other.id='enemy';
    const a=g.runBattle(legacy,other,seed),b=g.runBattle(tagged,other,seed);
    expect(b.logs).toEqual(a.logs);expect(b.winner).toBe(a.winner);
  });
  it('仙术、三段碎岩、蓄力的战报与真实受创有区别',()=>{
    const cast=battle(45), multi=battle(51), charged=battle(44);
    expect(cast.logs.some(l=>l.skillName==='砾隙流星' && l.kind==='damage')).toBe(true);
    expect(multi.logs.filter(l=>l.skillName==='叠岫三响' && ['damage','critical'].includes(l.kind)).length).toBeGreaterThanOrEqual(3);
    const wind=charged.logs.findIndex(l=>l.skillName==='空木寄霆' && l.text.includes('蓄'));
    const blast=charged.logs.findIndex(l=>l.skillName==='空木寄霆' && ['damage','critical'].includes(l.kind));
    expect(wind).toBeGreaterThanOrEqual(0); expect(blast).toBeGreaterThan(wind);
    expect(charged.logs[blast].round).toBeGreaterThan(charged.logs[wind].round);
  });
  it('治疗与持续恢复实际增加友方气血，护盾实际吸收伤害',()=>{
    const ally=creature(3,'enemy-2');ally.health=1000;
    for(const n of [16,65]) {
      const r=g.runTeamBattle({allies:[foe()],enemies:[creature(n),ally]},seed);
      expect(r.logs.some(l=>l.skillName===g.getMonster(`CGM_${String(n).padStart(3,'0')}`)!.signature.name && l.kind==='recover')).toBe(true);
    }
    expect(battle(2).logs.some(l=>l.text.includes('护盾吸收'))).toBe(true);
  });
  it('削神识、破盾、反震与延迟印记均实际结算',()=>{
    const drain=battle(66);expect(drain.logs.some(l=>l.skillName==='分潮摄念'&&l.text.includes('神识'))).toBe(true);
    const p=foe();p.shield=500;
    const shred=g.runBattle(p,creature(117),seed);
    expect(shred.logs.some(l=>l.skillName==='噬印脱壳'&&l.text.includes('侵蚀'))).toBe(true);
    expect(battle(80).logs.some(l=>l.skillName==='沉棺压浪'&&l.origin==='reflection')).toBe(true);
    const mark=battle(118),cast=mark.logs.findIndex(l=>l.skillName==='漏景凝潮'&&l.kind==='cast');
    const tick=mark.logs.findIndex(l=>l.skillName==='漏景凝潮'&&['damage','critical'].includes(l.kind));
    expect(tick).toBeGreaterThan(cast);expect(mark.logs[tick].round).toBeGreaterThan(mark.logs[cast].round);
  });
  it('状态进入快照，输入冻结、重载和同种子重放一致',()=>{
    const p=foe(),e=creature(1);deepFreeze(p);deepFreeze(e);
    const a=g.runBattle(p,e,seed),b=g.runBattle(JSON.parse(JSON.stringify(p)),JSON.parse(JSON.stringify(e)),seed);
    expect(a).toEqual(b);
    expect(a.logs.some(l=>l.enemy.monster?.statuses.some(s=>s.label.includes('闪避')))).toBe(true);
  });
});

it.each(g.BESTIARY.monsters)('$id $name 的招牌神通在真实多人战中产生效果',m=>{
  const monster=creature(m.no),helper=foe();helper.id='enemy-2';helper.health=2000;helper.stats.attack=0;
  const attacker=creature(7,'player');attacker.stats.health=60000;attacker.health=60000;attacker.stats.attack=m.no===120?1000:25;attacker.stats.speed=25;attacker.shield=500;
  const report=g.runTeamBattle({allies:[attacker],enemies:[monster,helper]},seed);
  expect(report.logs.some(l=>l.skillName===m.signature.name&&l.kind!=='cast'),m.signature.name).toBe(true);
  for(const log of report.logs) for(const snap of log.units??[log.player,log.enemy]) {
    expect(snap.health).toBeGreaterThanOrEqual(0);expect(snap.health).toBeLessThanOrEqual(snap.maxHealth);
    expect(snap.spirit).toBeGreaterThanOrEqual(0);expect(snap.spirit).toBeLessThanOrEqual(snap.maxSpirit);
    expect(Number.isFinite(snap.shield)).toBe(true);expect(snap.shield).toBeGreaterThanOrEqual(0);
  }
});

function arena(units:g.CombatUnit[]) {
  const logs:{name:string;kind:string;target:string;amount?:number}[]=[];
  const sides=new Map(units.map(u=>[u.id,u.id==='player'?'ally' as const:'enemy' as const]));
  const runtime=new g.MonsterBattle(units,sides,{
    log:(_a,name,_t,kind,target)=>{logs.push({name,kind,target:target.id});},
    strike:()=>({landed:true,critical:false}),
    damage:(a,target,c,_ch,name)=>{const amount=Math.round(a.stats.attack*c);target.health=Math.max(0,target.health-amount);logs.push({name,kind:'damage',target:target.id,amount});},
    rawDamage:(_a,target,n,name)=>{target.health=Math.max(0,target.health-n);logs.push({name,kind:'damage',target:target.id,amount:n});},
    cleanse:()=>false,
  });
  runtime.roundStart(1);
  return {runtime,logs,cast:(actor:g.CombatUnit,target:g.CombatUnit)=>{runtime.begin(actor);const ok=runtime.tryCast(actor,target);runtime.finish(actor);return ok;}};
}

describe('神通机制边界',()=>{
  it('弱异源盾不覆盖强盾；侵蚀破盾也触发水盾反击与首层回血',()=>{
    const strong=creature(2),weak=creature(21,'enemy-2'),p=foe();strong.health=2000;weak.stats.attack=10;
    const a=arena([p,strong,weak]);a.cast(strong,p);const shield=a.runtime.shieldValue(strong);a.cast(weak,p);expect(a.runtime.shieldValue(strong)).toBe(shield);
    for(const n of [99,110]) {
      const ward=creature(n),other=foe();ward.health=5000;
      const h=arena([other,ward]);h.cast(ward,other);const health=ward.health;
      h.runtime.shredShield(other,ward,10000,'试验破盾');
      expect(h.runtime.shieldValue(ward)).toBe(0);
      if(n===99)expect(h.logs.some(l=>l.name==='瓮收逆流'&&l.kind==='damage')).toBe(true);
      else expect(ward.health).toBeGreaterThan(health);
    }
  });
  it('物/仙混伤按各自分量减伤和吸盾，一次攻击不重复消耗层数',()=>{
    const p=foe(),physical=creature(12),h=arena([p,physical]);h.cast(physical,p);
    const shield=h.runtime.shieldValue(physical);
    const absorbed=h.runtime.absorb(p,physical,200,undefined,'primary',{physical:100,magic:100});
    expect(absorbed).toBe(100);expect(h.runtime.shieldValue(physical)).toBe(shield-100);
    const guarded=creature(4),a=arena([p,guarded]);a.cast(guarded,p);
    const result=a.runtime.beforeDamage(p,guarded,200,undefined,'primary',{physical:100,magic:100});
    expect(result.damage).toBe(170);expect(result.components).toEqual({physical:70,magic:100});
    const layered=creature(59),b=arena([p,layered]);b.cast(layered,p);const total=b.runtime.shieldValue(layered);
    b.runtime.absorb(p,layered,200,undefined,'primary',{physical:100,magic:100});
    expect(b.runtime.shieldValue(layered)).toBe(total-total/3);
  });
  it('满血治疗者仍能净化，双重命中减益不叠至失效',()=>{
    const target=creature(57),bad=creature(7,'player'),h=arena([bad,target]);h.cast(bad,target);
    expect(h.runtime.stat(target,'accuracy')).toBe(target.stats.accuracy-8);
    expect(h.cast(target,bad)).toBe(true);expect(h.runtime.stat(target,'accuracy')).toBe(target.stats.accuracy);
    const a=creature(7),b=creature(35,'enemy-2'),p=foe(),q=arena([p,a,b]);q.cast(a,p);q.cast(b,p);
    expect(q.runtime.stat(p,'accuracy')).toBe(p.stats.accuracy-8);
  });
  it('梦茧只转换第一次重击，生成的盾不在同一击再次吸收',()=>{
    const ward=creature(120),p=foe(),h=arena([p,ward]);
    const first=h.runtime.beforeDamage(p,ward,1000,'physical','primary');
    expect(first.damage).toBe(904);expect(h.runtime.shieldValue(ward)).toBe(96);
    expect(h.runtime.absorb(p,ward,first.damage,'physical','primary')).toBe(0);
    const next=h.runtime.beforeDamage(p,ward,1000,'physical','primary');expect(next.damage).toBe(1000);
    expect(h.runtime.absorb(p,ward,next.damage,'physical','primary')).toBe(96);
  });
  it('持续伤害的最终伤害遵守4%上限，攻击增益不能绕过',()=>{
    const p=foe(),e=creature(108);p.stats.health=100;p.health=100;p.stats.speed=30;p.stats.magicResist=0;p.stats.attack=0;
    e.stats.attack=100;e.buffs=[{id:'attackUp',remainingTurns:20,appliedTurn:0}];
    const r=g.runBattle(p,e,seed),ticks=r.logs.filter(l=>l.skillName==='朱实迷径'&&l.kind==='damage');
    expect(ticks.length).toBeGreaterThan(0);expect(ticks.every(l=>l.text.includes('受创 4'))).toBe(true);
  });
  it('正式物种不可被纯头像选项替换神通身份；错误参数拒绝',()=>{
    expect(()=>g.createEnemyUnit(g.MAP_CONFIG.realms[0].enemies[0],0,{monsterId:'CGM_008'})).toThrow();
    const u=creature(1);expect(()=>g.runBattle(foe(),{...u,monsterSkillVersion:2 as 1},seed)).toThrow();
  });
});

it('配置拒绝遗漏物种、超限减益、非法防护与布尔值',()=>{
  const copy=()=>structuredClone(g.MONSTER_ABILITIES);
  const missing=copy();missing.abilities.pop();expect(()=>g.validateMonsterAbilities(missing)).toThrow();
  const debuff=copy();debuff.abilities[6].effects[0].value=-100;expect(()=>g.validateMonsterAbilities(debuff)).toThrow();
  const guard=copy();guard.abilities[3].effects[0].value=.9;expect(()=>g.validateMonsterAbilities(guard)).toThrow();
  const base=copy(),flag={...base,abilities:base.abilities.map((r,i)=>i!==5?r:{...r,effects:r.effects.map(e=>({...e,untilAttack:'false'}))})};
  expect(()=>g.validateMonsterAbilities(flag)).toThrow();
  const dream=copy();dream.rules.dreamDuration=100;expect(()=>g.validateMonsterAbilities(dream)).toThrow();
});

it.each([18,107])('CGM_%s 被主段致死反震后不能继续附加攻击',n=>{
  let checked=false;
  for(let k=1;k<40&&!checked;k++){
    const p=foe(),e=creature(n);p.skillSystemVersion='chuanguo-gongfa-v1';p.skills=[];
    p.defenses=[{skillId:'gf_zhenyue_defense_blue',manualTier:'blue',level:9}];p.stats.attack=1000;
    if(n===107)p.buffs=[{id:'stun',remainingTurns:1,appliedTurn:0}];
    e.health=1;e.stats.attack=100;e.stats.crit=n===18?100:0;
    const r=g.runBattle(p,e,{keyLow:k,keyHigh:29}),name=g.getMonster(`CGM_${String(n).padStart(3,'0')}`)!.signature.name;
    if(n===18&&!r.logs.some(l=>l.skillName===name&&l.kind==='critical'))continue;
    const dead=r.logs.findIndex(l=>l.origin==='reflection'&&l.enemy.health===0);
    if(dead<0)continue;
    expect(r.logs.slice(dead+1).some(l=>l.actor==='enemy'&&l.origin==='primary'&&['damage','critical'].includes(l.kind))).toBe(false);
    checked=true;
  }
  expect(checked).toBe(true);
});

it('采露女冠在满血并列时可选择自身清除持续损伤',()=>{
  const first=creature(2),healer=creature(94,'enemy-2'),enemy=creature(108,'player');
  const h=arena([enemy,first,healer]);h.cast(enemy,healer);
  expect(h.runtime.snapshot(healer)!.statuses.some(s=>s.label==='持续损伤')).toBe(true);
  expect(h.cast(healer,enemy)).toBe(true);
  expect(h.runtime.snapshot(healer)!.statuses.some(s=>s.label==='持续损伤')).toBe(false);
  expect(h.runtime.stat(healer,'accuracy')).toBe(healer.stats.accuracy-8);
});
