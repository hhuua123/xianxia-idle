import {writeFileSync} from 'node:fs';
import * as module from '../packages/shared/index';
import type {CombatUnit,SecretRealmConfig} from '../packages/shared/index';
const g=('default' in module?module.default:module) as typeof module;
const grades={qi:1,foundation:2,jindan:3,yuanying:4};
function reference(cfg:SecretRealmConfig){
  const p=g.createInitialPlayerState();p.realm.realmId=cfg.requiredRealm;p.realm.periodIndex=cfg.requiredPeriod;p.realm.layer=10;
  p.lifespan.base=g.getRealmConfig(cfg.requiredRealm).baseLifespan;p.mapProgress.currentMapNodeId=cfg.id;
  for(const r of g.SECRET_REALMS)if(r.order<cfg.order)p.mapProgress.realms[r.id]={exploration:50,bossDefeated:true,claimedMilestones:[]};
  let s=g.applyDailyStaminaReset(p,100);
  for(const slot of ['weapon','armor','helm','ring','boots','necklace']){s=g.addItem(s,`starter_${grades[cfg.requiredRealm as keyof typeof grades]}_${slot}`).nextState;s=g.equipGear(s,s.inventory.at(-1)!.instanceId).nextState;}
  return s;
}
let count=0;
function measure(player:CombatUnit,enemies:CombatUnit[],runs:number){
  let wins=0,rounds=0,draws=0;
  for(let k=0;k<runs;k++){
    const result=g.runTeamBattle({allies:[player],enemies},{keyLow:k*7919+17,keyHigh:2026});
    count++;if(result.winner===player.id)wins++;if(result.winner===null)draws++;rounds+=result.totalRounds;
  }
  return {runs,wins,draws,winRate:wins/runs,meanRounds:rounds/runs};
}
const rows=[];
for(const cfg of g.SECRET_REALMS){
  const p=reference(cfg),player=g.createPlayerCombatUnit(p),entries=[];
  for(const enemy of cfg.enemies)entries.push({kind:'ordinary',monsterId:enemy.monsterId,...measure(player,[g.createEnemyUnit(enemy,0)],12)});
  for(const enemy of cfg.bossPool!){
    const escorts=g.pickMapEscorts(cfg,enemy,2,i=>(i+1)/4);
    const foes=[g.createEnemyUnit(enemy,0,{scaleBp:g.BATTLE_FORMATIONS.map.boss.leaderScaleBp,monsterTier:'boss'}),...escorts.map((e,i)=>g.createEnemyUnit(e,i+1,{scaleBp:g.BATTLE_FORMATIONS.map.boss.escortScaleBp}))];
    entries.push({kind:'boss',monsterId:enemy.monsterId,...measure(player,foes,24)});
  }
  for(const role of ['healer','guardian','mind','caster']){
    const pool=cfg.enemies.filter(e=>g.getMonster(e.monsterId!)!.role===role);if(!pool.length)continue;
    const party=[pool[0],pool[1]??pool[0],cfg.enemies.find(e=>g.getMonster(e.monsterId!)!.role==='guardian')??cfg.enemies[0]];
    entries.push({kind:`group-${role}`,monsterId:party.map(e=>e.monsterId).join(','),...measure(player,party.map((e,i)=>g.createEnemyUnit(e,i,{scaleBp:g.groupScaleBp(3)})),24)});
  }
  const min=Math.min(...entries.map(e=>e.winRate));
  rows.push({realmId:cfg.id,name:cfg.name,reference:{realm:cfg.requiredRealm,period:cfg.requiredPeriod,layer:10,equipmentGrade:grades[cfg.requiredRealm as keyof typeof grades]},minWinRate:min,entries});
}
const report={scope:'本期第10层、同品六件入门装备、其余初始状态；满状态战斗数值夹具，不代表刚解锁或任意配装。重复物种压力组合仅用于上界测试，实际编组不重复。',battles:count,rows};
writeFileSync(new URL('../docs/monster-signatures/balance.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({battles:count,rows:rows.map(r=>({name:r.name,minWinRate:r.minWinRate,worst:r.entries.filter(e=>e.winRate<.9)}))},null,2));

if(rows.some(r=>r.entries.some(e=>e.winRate<.9||e.draws>0)))throw new Error('Monster signature balance gate failed; see balance.json');
