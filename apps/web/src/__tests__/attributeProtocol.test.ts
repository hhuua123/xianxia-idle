import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { expect, it } from 'vitest';
import { ATTRIBUTE_RULES_VERSION, SKILL_SYSTEM_VERSION, createInitialPlayerState, type ClientAction } from '@xianxia/shared';
import { SESSION_KEY, SYNC_QUARANTINE_PREFIX, SyncClient, type Session } from '../services/syncClient';

const action: ClientAction = {kind:'testRoots'};
function harness(current = false) {
  const session: Session = {
    token:'private-credential', user:{id:'player',username:'hero'},profile:{playerNo:10001,displayName:'测试道友',gender:'male' as const,avatarId:'npc_youth_m1'}, version:3,
    state:createInitialPlayerState(), pendingActions:[action],
    clientGameRulesVersion:currentRules,clientNumericVersion:3,clientCultivationRulesVersion:2,
    clientSkillSystemVersion: 'chuanguo-gongfa-v1' as const, clientAttributeRulesVersion:current ? ATTRIBUTE_RULES_VERSION : undefined,
  };
  const memory = new Map([[SESSION_KEY,JSON.stringify(session)]]);
  const urls: string[] = [];
  const sent: {baseVersion:number;actions:ClientAction[]}[] = [];
  let health: number | undefined = ATTRIBUTE_RULES_VERSION;
  let skillRules: string | undefined = SKILL_SYSTEM_VERSION;
  let version: number | undefined = ATTRIBUTE_RULES_VERSION;
  let failArchive = false;
  let status = 200;
  let applied = 0;
  const client = new SyncClient({
    getItem:k=>memory.get(k) ?? null,
    setItem:(k,v)=>{
      if (failArchive && k.startsWith(SYNC_QUARANTINE_PREFIX)) throw Error('quota');
      memory.set(k,v);
    },
    removeItem:k=>{memory.delete(k);},
  }, async (input, options)=>{
    const url = String(input);
    urls.push(url);
    if (url.endsWith('/health')) return Response.json({gameRulesVersion: currentRules, skillSystemVersion: skillRules, attributeRulesVersion:health});
    sent.push(JSON.parse(String(options?.body)));
    return Response.json({skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion:version,version:4,serverNow:2000,
      state:session.state,actionResults:[]}, {status});
  },()=>1000,()=>0);
  client.attach({getPlayer:createInitialPlayerState,apply:()=>{applied++;},reset:()=>{}});
  return {client,memory,urls,sent,session,
    setHealth:(v:number|undefined)=>{health=v;},setVersion:(v:number|undefined)=>{version=v;},
    setSkillRules:(v:string|undefined)=>{skillRules=v;},
    setStatus:(v:number)=>{status=v;},failArchive:(v:boolean)=>{failArchive=v;}, applied:()=>applied,
    saved:():Session=>JSON.parse(memory.get(SESSION_KEY)!),
  };
}
it('新客户端只读预检拦截已支持属性 V1 的旧服务器，旧功法队列保留', async () => {
  const f = harness(true);
  f.setSkillRules(undefined);
  f.client.restore();
  await f.client.syncNow();
  expect(f.urls).toEqual(['/health']);
  expect(f.saved().pendingActions).toEqual([action]);
  expect(f.client.getSnapshot()).toMatchObject({ needsUpdate: true, authenticated: false });
});
it('旧六槽指令先完整无凭证归档，禁用旧规则重放', async () => {
  const f = harness(true);
  const order = { kind:'skill', command: { type:'order', ids:['focus','shell','blaze','thunder','heavy_cut','spirit_bind'] } };
  f.memory.set(SESSION_KEY, JSON.stringify({ ...f.session, clientSkillSystemVersion: undefined, pendingActions: [order] }));
  f.client.restore();
  await f.client.syncNow();
  const snapshot = [...f.memory].find(([key]) => key.startsWith(SYNC_QUARANTINE_PREFIX))?.[1];
  expect(snapshot).not.toContain(f.session.token);
  expect(JSON.parse(snapshot!).actions).toEqual([order]);
  expect(f.sent.map((entry) => entry.actions)).toEqual([[]]);
});
it.each([undefined,1,3])('规则入口返回 %s 时保留旧会话和原队列，不提交写请求', async(value)=>{
  const f=harness();
  f.setHealth(value);
  f.client.restore();
  await f.client.syncNow();
  expect(f.urls).toEqual(['/health']);
  expect(f.saved()).toMatchObject({pendingActions:[action],version:3,token:f.session.token});
  expect(f.client.getSnapshot()).toMatchObject({needsUpdate:true,authenticated:false});
  expect(f.memory.size).toBe(1);
});
it('隔离副本写入失败保留原队列；重试归档无凭证副本后只发空同步', async()=>{
  const f=harness();
  f.failArchive(true);
  f.client.restore();
  await f.client.syncNow();
  expect(f.sent).toEqual([]);
  expect(f.saved().pendingActions).toEqual([action]);
  f.failArchive(false);
  await f.client.syncNow();
  expect(f.sent.map(({baseVersion,actions})=>({baseVersion,actions}))).toEqual([{baseVersion:3,actions:[]}]);
  const archive=[...f.memory].find(([key])=>key.startsWith(SYNC_QUARANTINE_PREFIX))!;
  expect(archive[1]).not.toContain(f.session.token);
  expect(JSON.parse(archive[1])).toMatchObject({baseVersion:3,actions:[action],state:f.session.state});
  expect(f.saved().pendingActions).toEqual([]);
});
it.each([undefined,1,3])('滚动节点返回规则 %s 时不应用状态、版本、时钟或成功反馈', async(value)=>{
  const f=harness(true);
  f.setVersion(value);
  f.client.restore();
  await f.client.syncNow();
  expect(f.sent).toHaveLength(1);
  expect(f.applied()).toBe(0);
  expect(f.client.now()).toBe(1000);
  expect(f.saved()).toMatchObject({pendingActions:[action],version:3});
  expect(f.client.getSnapshot()).toMatchObject({needsUpdate:true,authenticated:false});
});

it.each([423,503])('服务端带不兼容元数据的 %s 优先进入版本停用，禁止重发', async(status)=>{
  const f=harness(true);
  f.setStatus(status);
  f.setVersion(1);
  f.client.restore();
  await f.client.syncNow();
  expect(f.client.getSnapshot()).toMatchObject({needsUpdate:true,authenticated:false});
  expect(f.saved()).toMatchObject({pendingActions:[action],version:3});
  await f.client.syncNow();
  expect(f.sent).toHaveLength(1);
});
