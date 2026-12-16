// Each invocation runs in an isolated process, never writes to the game or saves.
// For the pre-adjustment comparison only, restore the proposal before loading the engine.
if (process.argv[2] === 'qualify-plan') {
  const npc = require('../../packages/shared/config/npcCombat.json');
  for (const realm of Object.keys(npc.attackHealthBp)) npc.attackHealthBp[realm] = 10000;
  npc.gear.foundation.shareBpByPeriod = [3000,6000,9000];
  require('../../packages/shared/config/npcRoster.json').tiers.weak.heritageBp = 9200;
  require('../../packages/shared/config/sectTournament.json').sectSparringBp = {qi:10000,foundation:10000,jindan:10000};
  process.argv[2] = 'qualify';
}
const assert = require('node:assert/strict');
const g = require('../../packages/shared/index.ts');
const ids = ['qi','foundation','jindan','yuanying'], periods = [3,3,5,5];
const row = (realmId,periodIndex,layer) => g.getRealmBaseAttributes({realmId,periodIndex,layer});
const now=1800000000000;
const base=g.applyDailyStaminaReset(g.migrateQiEconomyV2(g.migrateCultivationRulesV2(g.migrateCultivationV3(g.createInitialPlayerState(),now),now),now,true),g.getMapDayKey(now/1000));
const roll={keyLow:4,keyHigh:9};
const ok=x=>{assert(x.ok,x.reason);return x.nextState};
function make(r,s,l,sect='qingyun',tier='normal'){
  const i=ids.indexOf(r),rich=tier==='rich',low=tier==='light';
  let p=g.clonePlayerState(base);
  p.realm={...p.realm,realmId:r,periodIndex:s,layer:l};p.lifespan.base=g.getRealmConfig(r).baseLifespan;
  p=ok(g.joinSect(p,sect));p.qiV2.rootTested=true;
  const level=rich?20:low?0:[2,5,8,10][i];
  for(const slot of g.EQUIPMENT_SLOT_IDS){
    const itemId='commerce_'+r+'_'+slot;
    p=ok(g.addItem(p,itemId));
    p=ok(g.equipGear(p,p.inventory.at(-1).instanceId));
    const gear=p.equipmentSlots[slot];gear.enhanceLevel=level;
    if(rich)gear.forgedRolls=Object.fromEntries(Object.keys(g.getGearConfig(itemId).statBonuses).map(k=>[k,12000]));
  }
  for(const {id} of g.SPIRIT_ELEMENTS)p.spiritRoots.stages[id]=Math.floor(g.getQiRealmCaps(p).root*(rich?1:low?.4:.75));
  const skills=g.GONGFA.filter(x=>x.sectId===sect&&g.meetsGongfaRealm(r,x.forms[0].realmGate));
  for(const x of skills){
    const n=Math.ceil(x.forms[0].maxLevel*(rich?1:low?.25:.6));
    p.skills.learned[x.id]={level:n,manualTier:x.manualTier};
    p.sect.manuals[x.id]={sectId:sect,level:n,cultivationMicro:0};
    if(n===x.forms[0].maxLevel)p.daoCodex.push(x.id+':'+x.manualTier);
  }
  const cap=g.getSkillCapacity(p);
  const pick=(c,n)=>skills.filter(x=>x.category===c).slice(-n).reverse().map(x=>x.id);
  p.skills.originSkillId=pick('origin',1)[0]??'gf_common_origin';
  p.skills.activeSkillIds=pick('attack',cap.attack);p.skills.passiveSkillIds=pick('defense',cap.defense);
  if(!low){
    for(const id of ['hp','atk'])p.system.subsystems[id]=rich?{tier:'blue',level:10}:
      {tier:i<2?'white':'green',level:[1,3,1,3][i]};
    p.alchemy=g.freshAlchemy();
    for(const a of g.ALCHEMY.recipes)if(['health','attack'].includes(a.stat)&&ids.indexOf(a.realmId)<=i)p.alchemy.used[a.itemId]=rich?20:5;
    if(i>=2){
      // Blue +10 sword, same legal fixture as scripts/artifact-combat-balance.ts.
      const a=p.artifacts;
      a.learned=[0];a.equipped=a.nextId++;
      a.list=[{id:a.equipped,grade:0,plus:10,form:0,prefix:0,middle:0,skill:0,trigger:1,level:3,
        passive:0,passiveLevel:3,branch:-1,branches:g.ART.skills.map(()=>-1),runes:[{id:0,grade:0}],
        freeReshape:false,paid:[7,7,7,6],warmMs:0,steady:0,paidSpirit:[0,0,0,0,0,0],pity:0,locked:false,candidate:null}];
      assert(g.validArtifacts(p));
    }
  }
  assert(Object.keys(p.system.subsystems).every(id=>id==='hp'||id==='atk'));
  assert(g.validLoadoutState(p),JSON.stringify([r,s,l,sect,tier,p.skills]));assert(g.validPlayerSaveState(p),[r,s,l,sect,tier].join('/'));
  return p;
}
if(process.argv[2]==='qualify') { qualify(); } else {
const samples=ids.flatMap((r,i)=>Array.from({length:periods[i]},(_,s)=>[1,10].map(l=>{
  const p=make(r,s,l),a=g.computeCombatStats(p);
  return [r,s,l,Math.round(row(r,s,l).health),Math.round(a.health),Math.round(a.attack),Math.round(a.speed),Math.round(a.spirit),Math.round(a.physicalResist)];
})).flat());
const all=ids.flatMap((r,i)=>Array.from({length:periods[i]*10},(_,j)=>{
  const s=Math.floor(j/10),l=j%10+1;
  const a=g.SECT_IDS.map(id=>g.computeCombatStats(make(r,s,l,id)));
  const mean=stat=>Math.round(a.reduce((n,x)=>n+x[stat],0)/a.length);
  return {r,s,l,base:row(r,s,l),mean:Object.fromEntries(g.COMBAT_STAT_IDS.map(id=>[id,mean(id)]))};
}));
const end=g.computeCombatStatsWithBreakdown(make('yuanying',1,10),'health');
const bands=['light','normal','rich'].map(t=>g.SECT_IDS.map(id=>Math.round(g.computeCombatStats(make('yuanying',1,10,id,t)).health)));
if(process.argv[3]==='panel')console.log(samples.map(x=>x.join(' ')).join('\n'),end.steps.map(x=>[x.kind,x.sourceId,Math.round(x.after-x.before)]),bands);

const N=Number(process.argv[3]||64);
const seeds=Array.from({length:N},(_,i)=>({keyLow:123+i*1879,keyHigh:0x7890abc+i*7919}));
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor((a.length-1)/2)];
const fights=[];
const makeUnit=(...args)=>g.createPlayerCombatUnit(make(...args));
const rival=u=>({...u,id:'enemy',name:'对手'});
function fight(id,player,enemies,options={},count=N){
  const allies=Array.isArray(player)?player:[player];
  let wins=0,ties=0;
  const turns=[],hp=[];
  for(const seed of seeds.slice(0,count)){
    const b=g.runTeamBattle({allies,enemies},seed,[],options);
    wins+=Number(b.winner==='player');ties+=Number(!b.winner);
    turns.push(b.totalRounds);
    hp.push(100*b.logs.at(-1).player.health/allies[0].stats.health);
  }
  const record={id,player:Math.round(allies[0].stats.health),enemy:Math.round(enemies.reduce((v,u)=>v+u.stats.health,0)),wins,count,ties,rounds:median(turns),hp:Math.round(median(hp))};
  fights.push(record);return record;
}
function formation(e,kind='trial'){
  const f=g.BATTLE_FORMATIONS[kind],options=kind==='commerce'?{kind:'puppet',...(e.id==='iron'?{legacyEnemyId:'commerce/guard/iron'}:{})}:{kind:'cultivator'};
  return [f.leaderScaleBp,...(f.escortNames??['副傀']).map(()=>f.escortScaleBp)].map((scaleBp,i)=>g.createEnemyUnit(e,i,{...options,scaleBp}));
}
function matchups(){
  for(let i=1;i<=3;i++){
    const hi=ids[i],lo=ids[i-1],last=periods[i-1]-1;
    for(const sect of g.SECT_IDS){
      const a=makeUnit(hi,0,1,sect),b=makeUnit(lo,last,10,sect);
      fight('major/'+hi+'/'+sect,a,[rival(b)]);
      const fresh=make(lo,last,10,sect);
      fresh.realm={...fresh.realm,realmId:hi,periodIndex:0,layer:1};
      fresh.lifespan.base=g.getRealmConfig(hi).baseLifespan;
      assert(g.validLoadoutState(fresh)&&g.validPlayerSaveState(fresh));
      const u=g.createPlayerCombatUnit(fresh);
      fight('carry/'+hi+'/'+sect,u,[rival(b)]);
      for(const pills of [0,4,8]){
        const fraction=(120-5*pills)/100;
        const demon={...b,id:'inner_demon',health:b.health*fraction,stats:{...b.stats,health:b.health*fraction,attack:b.stats.attack*fraction}};
        fight('demon/'+pills+'/'+hi+'/'+sect,b,[demon]);
      }
      for(const other of g.SECT_IDS){
        const target=rival(makeUnit(lo,last,10,other,'rich'));
        const neutral={...u,cultivatorRealm:undefined};
        const key=hi+'/'+sect+'/'+other;
        const normal=rival(makeUnit(lo,last,10,other));
        fight('suppress/'+key,u,[normal]);
        fight('cross/'+key,neutral,[normal]);
        fight('stress/'+key,neutral,[target]);
        fight('aura/'+key,u,[target]);
        fight('reverse/'+key,{...target,id:'player'},[{...u,id:'enemy'}]);
      }
      fight('period/'+hi+'/'+sect,makeUnit(hi,1,1,sect),[rival(makeUnit(hi,0,10,sect))]);
    }
  }
  for(const r of ids) {
    const i=ids.indexOf(r);
    for(let s=1;s<periods[i];s++)fight('step/'+r+'/'+s,makeUnit(r,s,1),[rival(makeUnit(r,s-1,10))]);
  }
}
function encounters(){
  const trials=g.TRIAL_CONFIG;
  const single=e=>[g.createEnemyUnit(e,0,{kind:'puppet'})];
  for(const {floor,enemy:e} of trials.tower.floors){
    const a=makeUnit(e.realmId,e.periodIndex,e.layer);
    fight('tower/'+floor,a,formation(e));
  }
  for(const {floor,enemy:e} of trials.forbidden.floors){
    const s=Math.min(floor-1,4);
    fight('forbidden/'+floor,makeUnit('jindan',s,floor===6?10:1),formation(e));
    if(floor===6)fight('token/yuanying',makeUnit('yuanying',0,1),formation(e));
  }
  for(const [i,floor] of [50,99].entries()){
    const e=trials.tower.floors[floor-1].enemy;
    for(const s of [0,1,2])fight('climb/'+floor+'/'+s,makeUnit(ids[i+1],s,5),formation(e));
  }
  for(const {floor,realmId:r,periodIndex:s,layer:l} of g.XUANLU.floors)
    fight('furnace/'+floor,makeUnit(r,s,l),single(g.getXuanluEnemy(floor)));
  for(const {id} of g.SECRET_REALM_DAILY.realms)
    for(const [j,{realmId:r,periodIndex:s,layer:l}] of g.SECRET_REALM_DAILY.floors.entries())
      fight('daily/'+id+'/'+(j+1),makeUnit(r,s,l),single(g.dailyRealmEnemy(id,j+1)));
  for(const [i,f] of g.COMMERCE_CONFIG.floors.entries()){
    const u=makeUnit(ids[i],periods[i]-1,10);
    fight('commerce/'+f.id,u,formation(f.guard,'commerce'));
  }
  for(const stage of trials.arena.stages)for(const f of trials.arena.projections){
    const group=formation({...f.enemy,stats:stage.stats[f.sectId]});
    for(const s of [0,2])fight('arena/'+stage.realmId+'/'+s+'/'+f.sectId,makeUnit(stage.realmId,s,5),group);
  }
  for(const [i,id] of ['pine','lotus'].entries())for(let j=0;j<2;j++){
    const e={...trials.forbidden.floors[i].enemy,stats:g.mifaGuardStats(id,j+1)};
    const group=[g.createEnemyUnit(e,0,{kind:'cultivator'})];
    fight('mifa/'+id+'/'+(j+1),makeUnit(j?'yuanying':'qi',j?0:2,1),group,{mifaGuard:id});
  }
  for(const m of g.SECRET_REALMS){
    const s=m.requiredPeriod;
    const a=makeUnit(m.requiredRealm,s,10);
    const elite=g.BATTLE_FORMATIONS.map.elite;
    fight('elite/'+m.id,a,[g.createEnemyUnit(m.enemies[0],0,{scaleBp:elite.leaderScaleBp,monsterTier:'elite'}),g.createEnemyUnit(m.enemies[1],1,{scaleBp:elite.escortScaleBp})]);
    fight('ambush/'+m.id,a,[0,1].map(i=>g.createEnemyUnit(m.enforcer,i,{kind:'cultivator',scaleBp:g.groupScaleBp(2)})));
    for(const e of m.enemies)
      fight('wild/'+m.id+'/'+e.monsterId,a,[g.createEnemyUnit(e,0)],{},Math.min(N,8));
    const form=g.BATTLE_FORMATIONS.map.boss;
    for(const b of m.bossPool){
      const pack=[g.createEnemyUnit(b,0,{scaleBp:form.leaderScaleBp,monsterTier:'boss'}),
        ...m.enemies.slice(0,form.escorts).map((e,i)=>g.createEnemyUnit(e,i+1,{scaleBp:form.escortScaleBp}))];
      fight('map/'+m.id+'/'+b.monsterId,a,pack);
      if(m.id==='jieyuan'){
        for(const sect of g.SECT_IDS){
          const p=make('yuanying',1,10,sect),u=g.createPlayerCombatUnit(p);
          fight('exit/'+sect+'/'+b.monsterId,u,pack);
          fight('worn/'+sect+'/'+b.monsterId,{...u,health:u.stats.health*.75},pack);
          const w=wolf(p);
          fight('wolf/'+sect+'/'+b.monsterId,g.createPlayerCombatUnit(w),pack);
          fight('team/'+sect+'/'+b.monsterId,[g.createPlayerCombatUnit(w),g.puppetCombatUnit(3)],pack);
        }
        const under=make('yuanying',1,10,'qingyun','light');
        fight('rescue/'+b.monsterId,[g.createPlayerCombatUnit(wolf(under)),g.puppetCombatUnit(3)],pack);
        fight('gold/'+b.monsterId,[g.createPlayerCombatUnit(under),g.puppetCombatUnit(4,1,'yuanying')],pack);
        fight('light/'+b.monsterId,makeUnit('yuanying',1,10,'qingyun','light'),pack);
        fight('earlier/'+b.monsterId,makeUnit('yuanying',0,10),pack);
        fight('entry/'+b.monsterId,makeUnit('yuanying',1,1),pack);
        fight('late/'+b.monsterId,makeUnit('yuanying',3,1),pack);
      }
    }
  }
}
function wolf(p){
  const next=ok(g.executePetAction(p,g.createPetAction(p,{type:'starter',speciesId:'wolf'}),{},roll));
  const pet=next.pets.owned[0];
  pet.bloodStage=3;
  for(const n of [2,3])if(!next.pets.codex.includes('wolf:'+n))next.pets.codex.push('wolf:'+n);
  pet.v3.node=Math.min(g.petV3OwnerNode(next.realm),g.PET_V3.gradeCaps[2]);
  next.pets.activePetId=pet.petId;
  assert(g.validPlayerSaveState(next));assert(g.createPlayerCombatUnit(next).activePet);
  return next;
}
function sects(){
  const roster=g.SECT_IDS.flatMap(id=>g.getSectRoster(id));
  const groups={};
  for(const n of roster){
    const x=g.getRosterNpcCombatProfile(n.id);
    assert(x.stats.health>0&&x.stats.attack>0&&x.power>0);
    (groups[n.realm.realmId+'/'+n.realm.periodIndex]??=[]).push({id:n.id,h:Math.round(x.stats.health),power:x.power});
  }
  const summary={};
  for(const [key,pool] of Object.entries(groups)){
    const [r,s]=key.split('/');
    pool.sort((a,b)=>a.power-b.power);
    summary[key]=[pool.length,median(pool.map(x=>x.h)),pool.at(-1).h,median(pool.map(x=>x.power))];
    const a=makeUnit(r,+s,5);
    for(const q of [.5,1])fight('npc/'+key+'/'+q,a,[g.createRosterNpcCombatUnit(pool[Math.floor((pool.length-1)*q)].id,'enemy-0')]);
  }
  return summary;
}
function sumeru(){
  const output=[];
  for(const boss of g.SUMERU.bosses)for(const perfect of [true,false])for(const pet of [false,true]){
    const owner=make(boss.realmId,boss.realmId==='jindan'?2:1,10);
    const p=pet?wolf(owner):owner;
    const results=[];
    for(const seed of seeds){
      const session=ok(g.executeSumeru(p,{type:'start',serial:1,petIds:pet?[p.pets.activePetId]:[],bossId:boss.id},seed,now)).sumeru.session;
      const hits=[];
      let zone=68;
      for(let ms=20;ms<=boss.durationMs;ms+=20){
        const cursor=g.sumeruCursor(boss.id,ms);
        const d=Math.abs(cursor-zone);
        if(d>(perfect?1:boss.goodWidth/2)||ms-(hits.at(-1)??-1000)<240)continue;
        zone=(cursor<50?58:18)+session.pattern[hits.length]*.0024;
        hits.push(ms);
      }
      results.push(g.simulateSumeru(session,hits,boss.durationMs));
    }
    output.push([boss.name,boss.hp,perfect,pet,median(results.map(x=>x.tickets)),median(results.map(x=>x.elapsedMs)),results.filter(x=>x.result==='victory').length]);
  }
  return output;
}
function tournaments(){
  const rows=[];
  for(const track of ids.slice(0,3))for(const s of [0,periods[ids.indexOf(track)]-1]){
    const input={track,sectId:'qingyun',dayKey:20000,playerUnit:makeUnit(track,s,5)};
    const home=[],national=[];
    for(const {keyLow,keyHigh} of seeds){
      const seed=[keyLow,keyHigh];
      const sectRecord=track==='jindan'?undefined:g.runSectTournament({...input,scope:'sect',seed});
      if(sectRecord)home.push(sectRecord.playerRank);
      if(!sectRecord||sectRecord.qualifiesChuanguo)national.push(g.runSectTournament({...input,scope:'chuanguo',sectRecord,seed:[keyHigh,keyLow]}).playerRank);
    }
    rows.push([track,s,median(home),national.length,median(national),national.filter(x=>x===1).length]);
  }
  return rows;
}
if(process.argv[3]!=='panel'){
  assert(Number.isInteger(N)&&N>0);
  matchups();encounters();
  const npc=sects();
  for(let i=1;i<all.length;i++)assert(all[i].base.health>all[i-1].base.health&&all[i].base.attack>all[i-1].base.attack);
  assert(Math.abs(all[129].mean.health/500000-1)<.02);
  const allies={wolf:g.getPetPanel(wolf(make('yuanying',1,10)).pets.owned[0]),puppets:[1,2,3,4].map(n=>g.puppetCombatUnit(n).stats.health)};
  console.log(JSON.stringify({mode:"live",N,samples,all,bands,end,npc,allies,tournaments:tournaments(),sumeru:sumeru(),fights}));
}

}
function qualify(){
  const n=Number(process.argv[3]||64);
  for(const track of ['qi','foundation'])for(const tier of ['starter','light','normal'])for(const s of [0,1,2]){
    const groups=[];
    for(const sectId of g.SECT_IDS){
      const p=make(track,s,5,sectId,tier==='starter'?'light':tier);
      if(tier==='starter'){
        for(const [slot,x] of Object.entries(p.equipmentSlots))x.itemId='starter_'+(track==='qi'?1:2)+'_'+slot;
        p.spiritRoots.stages={...base.spiritRoots.stages};
        assert(g.validLoadoutState(p)&&g.validPlayerSaveState(p));
      }
      const input={track,sectId,dayKey:20000,playerUnit:g.createPlayerCombatUnit(p)};
      let home=0,champ=0,national=0;
      for(let i=0;i<n;i++){
        const seed=[123+i*1879,0x7890abc+i*7919];
        const sectRecord=g.runSectTournament({...input,scope:'sect',seed});
        champ+=Number(sectRecord.playerRank===1);
        if(sectRecord.qualifiesChuanguo){
          home++;
          const c=g.runSectTournament({...input,scope:'chuanguo',sectRecord,seed:[seed[1],seed[0]]});
          national+=Number(c.playerRank===1);
        }
      }
      groups.push([home,champ,national]);
    }
    console.log(track,tier,s, [0,1,2].map(k=>groups.reduce((total,x)=>total+x[k],0)).join('/'),groups.map(x=>x[0]).join(','));
  }
}
