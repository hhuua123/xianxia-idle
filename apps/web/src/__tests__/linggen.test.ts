import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { describe, expect, it } from 'vitest';
import {
  createInitialPlayerState, getSpiritRootUpgradePlan, replayAction, requiresImmediateSync,
  SPIRIT_ARRAY_LEVELS, testSpiritRoots, unitsToMicros, type ClientAction, type SyncResponse,
} from '@xianxia/shared';
import { arrayPlan, directEffects, getResonancePlan, materialCount, materialShortage } from '../components/linggen/linggenModel';
import { formatEffectDelta } from '../components/linggen/LinggenPanels';
import { SESSION_KEY, SyncClient } from '../services/syncClient';

describe('灵根只读展示',()=>{
  it('保留正负号、百分点、小于最小显示精度的变化和完整值',()=>{
    expect(formatEffectDelta(3.03142,false)).toEqual({compact:'+3.03',exact:'+3.03142'});
    expect(formatEffectDelta(-0.032,true)).toEqual({compact:'−0.03 个百分点',exact:'−0.032 个百分点'});
    expect(formatEffectDelta(0.001,true).compact).toBe('+<0.01 个百分点');
    expect(formatEffectDelta(-0,false)).toEqual({compact:'0',exact:'0'});
  });
  it('使用真实贡献和百分点，并按最高共鸣给出下一目标',()=>{
    const player=createInitialPlayerState();
    expect(directEffects('earth',0,1).map(({delta,percent})=>[delta,!!percent])).toEqual([[1,false],[1,false]]);
    expect(directEffects('water',0,1)).toEqual(expect.arrayContaining([expect.objectContaining({delta:0.3,percent:true})]));
    expect(directEffects('wood',0,1)).toEqual(expect.arrayContaining([expect.objectContaining({delta:0.25})]));
    for(const id of Object.keys(player.spiritRoots.stages) as (keyof typeof player.spiritRoots.stages)[])
      player.spiritRoots.stages[id]=1;
    expect(getResonancePlan(player)).toMatchObject({count:0,active:null});
    expect(getResonancePlan(player).missing.map(({id})=>id)).toEqual(['metal','wood','water','fire','earth']);
    for(const level of [10,20]){
      for(const el of getResonancePlan(player).missing) player.spiritRoots.stages[el.id]=level;
      const plan=getResonancePlan(player);
      expect(plan.active?.bonusRate).toBe(level===10?0.05:0.08);
      expect(plan.count).toBe(level===10?0:5);
      expect(plan.complete).toBe(level===20);
    }
  });
  it('接近整数的材料缺口以及衰朽产能、满阵均对应真实配置',()=>{
    const player=createInitialPlayerState();
    Object.assign(player.resources,{wood:unitsToMicros(30)-1,iron:unitsToMicros(20),herb:unitsToMicros(10)});
    player.age=player.lifespan.base;
    player.spiritQi=200000;
    const plan=arrayPlan(player);
    expect(plan).toMatchObject({rate:1,baseFull:true,current:{qiPerSecond:4,poolCapacity:200000},next:{qiPerSecond:8,poolCapacity:400000}});
    expect(plan.missing).toMatchObject([{id:'wood',facility:'forest',missing:1}]);
    expect(materialCount(plan.materials[0].holding)).toBe('29');
    expect(materialCount(unitsToMicros(30))).toBe('30');
    expect(materialShortage(plan.missing[0].missing)).toBe('1');
    expect(materialShortage(unitsToMicros(603)+1)).toBe('604');
    expect(materialShortage(0)).toBe('0');
    player.spiritArrayLevel=SPIRIT_ARRAY_LEVELS.at(-1)!.level;
    expect(arrayPlan(player).next).toBeNull();
  });
  it('亲和下品首次与末阶报价，以及跨品费用和刚好足/差1',()=>{
    const player=createInitialPlayerState();
    player.spiritRoots.affinity=['earth'];
    for(const [stage,cost] of [[0,26],[9,264],[10,581]]){
      player.spiritRoots.stages.earth=stage;
      player.spiritQi=cost;
      expect(getSpiritRootUpgradePlan(player,'earth')).toMatchObject({qiCost:cost,upgradeable:true,discountApplied:true});
      player.spiritQi--;
      expect(getSpiritRootUpgradePlan(player,'earth').upgradeable).toBe(false);
    }
  });
});

const grow={kind:'upgradeRoot',element:'earth'} as const;
type Request = {baseVersion:number;actions:ClientAction[]};
function connection(){
  const storageMap=new Map<string,string>();
  const storage={getItem:(k:string)=>storageMap.get(k)??null,setItem:(k:string,v:string)=>{storageMap.set(k,v);},removeItem:(k:string)=>{storageMap.delete(k);}};
  let authority=testSpiritRoots(createInitialPlayerState(),1,1).nextState;
  authority.spiritQi=200000;
  Object.assign(authority.resources,{wood:unitsToMicros(30),iron:unitsToMicros(20),herb:unitsToMicros(10)});
  let player=authority;
  let version=1;
  let mode: number | 'lost' | 'mismatch' | 'timeout' = 200;
  const requests:Request[]=[];
  const fetcher:typeof fetch=async(url,options)=>{
    if (String(url).endsWith('/health')) return Response.json({gameRulesVersion: currentRules, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2});
    const body=JSON.parse(options!.body as string);
    if(String(url).includes('/auth/')) return Response.json({skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2,version,token:'fixture',user:{id:body.username,username:body.username},profile:{playerNo:10001,displayName:'测试道友',gender:'male' as const,avatarId:'npc_youth_m1'}});
    requests.push(body);
    if(mode==='timeout') throw new DOMException('aborted','TimeoutError');
    if(typeof mode==='number' && [401,403,423,429,503].includes(mode)) return Response.json({}, {status:mode});
    const status=mode===422?422:body.baseVersion!==version?409:200;
    const actionResults:unknown[]=[];
    if(status===200){
      for(const action of body.actions as ClientAction[]){
        const result=replayAction(authority,action,{keyLow:1,keyHigh:1});
        expect(result.ok).toBe(true);
        authority=result.nextState;
        actionResults.push(result.detail??null);
      }
      version++;
      if(mode==='lost'){mode=200;throw new Error('response lost');}
      if(mode==='mismatch') actionResults.reverse();
    }
    return Response.json({state:authority,version,skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2, serverNow:1000000,actionResults} satisfies SyncResponse,{status});
  };
  const client=new SyncClient(storage,fetcher);
  client.attach({getPlayer:()=>player,apply:(next)=>{player=next;},reset:()=>{player=createInitialPlayerState();}});
  return {client,requests,storage,setMode:(v:typeof mode)=>{mode=v;},authority:()=>authority};
}
describe('按发送位置确认灵根操作',()=>{
  it.each([200,'mismatch'] as const)('普通动作位于 index 1，快速回包及重复提交（%s）',async(mode)=>{
    const f=connection();
    await f.client.login('hero','test-pass');
    expect(requiresImmediateSync(grow)).toBe(false);
    expect(requiresImmediateSync({kind:'upgradeArray'})).toBe(false);
    expect(requiresImmediateSync({kind:'testRoots'})).toBe(true);
    expect(f.client.queue({kind:'assign',facility:'forest',amount:1})?.ok).toBe(true);
    f.setMode(mode);
    expect(f.client.submitSpiritAction(grow)).toMatchObject({ok:true,pending:true});
    expect(f.client.getSnapshot().spiritPending).toEqual(grow);
    expect(f.client.getSnapshot().spiritOutcome).toBeNull();
    expect(f.client.submitSpiritAction(grow)?.ok).toBe(false);
    await f.client.syncNow();
    expect(f.requests.map(({actions})=>actions.length)).toEqual([0,2]);
    expect(f.client.getSnapshot().spiritPending).toBeNull();
    const receipt=f.client.takeSpiritOutcome();
    expect(receipt?.kind).toBe(mode===200?'upgradeRoot':'unconfirmed');
    expect(f.client.takeSpiritOutcome()).toBeNull();
    await f.client.login('other','test-pass');
    expect(f.client.getSnapshot().spiritOutcome).toBeNull();
  });

  it('阵法回执匹配等级、成本、产能和容量，保持原余额',async()=>{
    const f=connection();
    await f.client.login('hero','test-pass');
    expect(f.client.submitSpiritAction({kind:'upgradeArray'})?.ok).toBe(true);
    expect(f.client.getSnapshot().spiritOutcome).toBeNull();
    await f.client.syncNow();
    expect(f.client.takeSpiritOutcome()).toMatchObject({kind:'upgradeArray',receipt:{
      fromLevel:1,toLevel:2,qiPerSecondAfter:8,poolCapacityAfter:400000,cost:{wood:30,iron:20,herb:10},
    }});
    expect(f.authority()).toMatchObject({spiritQi:200000,spiritArrayLevel:2,resources:{wood:0,iron:0,herb:0}});
  });
  it.each([503,423,429,401,403,'timeout','lost',422] as const)('失败 %s 保留或恢复原队列，不重复扣减',async(mode)=>{
    const f=connection();
    await f.client.login('hero','test-pass');
    f.setMode(mode);
    expect(f.client.submitSpiritAction(grow)?.ok).toBe(true);
    await f.client.syncNow();
    const original=f.requests.at(-1)!;
    if(mode!==422){
      expect(f.client.getSnapshot().spiritPending).toEqual(grow);
      const stored=JSON.parse(f.storage.getItem(SESSION_KEY)!);
      expect(stored.pendingActions).toEqual(original.actions);
      expect(stored.version).toBe(original.baseVersion);
      expect(f.client.getSnapshot().spiritOutcome).toBeNull();
      f.setMode(200);
      if(mode===401||mode===403) await f.client.login('hero','test-pass');
      else await f.client.syncNow();
      expect(f.requests.at(-1)).toEqual(original);
    }
    expect(f.client.getSnapshot()).toMatchObject({spiritPending:null,
      spiritOutcome:{kind:mode==='lost'||mode===422?'reselect':'upgradeRoot'}});
    expect(f.authority().spiritRoots.stages.earth).toBe(mode===422?0:1);
  });
});
