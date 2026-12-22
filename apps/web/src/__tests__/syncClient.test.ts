import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import * as alchemy from '@xianxia/shared';
import { matchPetReceipt } from '../services/petActions';
import { it, expect, vi } from 'vitest';
import { SyncClient, SESSION_KEY, SYNC_QUARANTINE_PREFIX } from '../services/syncClient';
import {
  createInitialPlayerState,
  createPetAction,
  executePetAction,
  joinSect,
  migrateCultivationV3,
  unitsToMicros,
  SYNC_INTERVAL_MS,
  type PlayerState,
  type SyncResponse,
} from '@xianxia/shared';
function fixture() {
  let mono = 0,
    epoch = 1800000000000;
  const memory = new Map<string, string>();
  let player = createInitialPlayerState();
  const requests: { url: string; body: unknown }[] = [];
  const storage = {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      memory.set(k, v);
    },
    removeItem: (k: string) => {
      memory.delete(k);
    },
  };
  let version = 1;
  let responsePendingMs: number | undefined;
  let actionResults: unknown[] = [];
  let responseState: PlayerState | undefined;
  let nextSyncGate: Promise<void> | undefined;
  let mode: 'ok' | 'offline' | 'proxy-failure' | 'conflict' | 'reject' | 'lost' | 'expired' | 'deleted' | 'update' = 'ok';
  const fetcher: typeof fetch = async (url, opts) => {
    if (String(url).endsWith('/health')) return Response.json({gameRulesVersion: currentRules, tribulationRulesVersion:1 as const, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2});
    const body = JSON.parse(opts!.body as string);
    requests.push({ url: String(url), body });
    if (String(url).includes('/auth/'))
      return Response.json({
        tribulationRulesVersion:1 as const, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2,
        token: 'test',
        user: { id: body.username === 'other' || String(url).endsWith('/register') ? 'u2' : 'u1', username: body.username }, profile: { playerNo: 10001, displayName: '测试道友', gender: 'male' as const, avatarId: 'npc_youth_m1' },
        version,
      });
    if (mode === 'offline') throw new Error('offline');
    if (mode === 'proxy-failure') return Response.json({}, {status:502});
    if (mode === 'update') return Response.json({message:'update'}, {status:426});
    if (mode === 'deleted') return Response.json({code:'ACCOUNT_DELETED'}, {status:401});
    if (mode === 'expired') return Response.json({}, {status:401});
    const gate = nextSyncGate;
    nextSyncGate = undefined;
    if (gate) await gate;
    const state = { ...(responseState ?? createInitialPlayerState()), version: ++version };
    if (mode === 'lost') {
      mode = 'conflict';
      throw new Error('lost response');
    }
    return Response.json(
      {
        version,
        tribulationRulesVersion:1 as const, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2, serverNow: 1800000000000 + mono,
        pendingMs: responsePendingMs,
        state,
        actionResults,
        ...(body.qiRequestId && body.actions.some((a: {kind:string;command?:{type:string}})=>a.kind==='artifact'||a.kind==='pet'||(a.kind==='growth'&&['alchemy','forging'].includes(a.command?.type??'')))
          ? {qiActionCommit:{requestId:body.qiRequestId,version:body.baseVersion+1}} : {}),
        message: '已恢复权威存档',
      } satisfies SyncResponse,
      { status: mode === 'conflict' ? 409 : mode === 'reject' ? 422 : 200 },
    );
  };
  const client = new SyncClient(
    storage,
    fetcher,
    () => epoch,
    () => mono,
  );
  const applied: SyncResponse[] = [];
  client.attach({
    getPlayer: () => player,
    apply: (p, r) => {
      player = p;
      if (r) applied.push(r);
    },
    reset: () => {
      player = createInitialPlayerState();
    },
  });
  return {
    client,
    requests,
    memory,
    storage,
    get player() {
      return player;
    },
    applied,
    setMono: (v: number) => {
      mono = v;
    },
    setEpoch: (v: number) => {
      epoch = v;
    },
    setMode: (v: typeof mode) => {
      mode = v;
    },
    fetcher,
    holdSync: () => {
      let release!: () => void;
      nextSyncGate = new Promise<void>((resolve) => { release = resolve; });
      return release;
    },
    setState: (state: PlayerState) => { responseState = state; },
    setResults: (results: unknown[]) => { actionResults = results; },
    setPendingMs: (v: number) => {
      responsePendingMs = v;
    },
  };
}
it('30分钟挂机含登录、6/15/24分钟心跳与末次手动同步共5次，每秒推演不产生网络', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  for (let second = 1; second <= 1800; second++) {
    f.setMono(second * 1000);
    f.client.now();
    f.client.heartbeat();
    await Promise.resolve();
    await Promise.resolve();
  }
  await f.client.syncNow();
  expect(f.requests.filter((r) => r.url === '/api/sync/gongfa-v1')).toHaveLength(5);
});
it('低价值操作本地预演+持久队列，手动同步请求只含版本与动作', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  const count = f.requests.length;
  expect(f.client.queue({ kind: 'preset', id: 'balanced' })?.ok).toBe(true);
  expect(f.requests).toHaveLength(count);
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).pendingActions).toHaveLength(1);
  await f.client.syncNow();
  const body = f.requests.at(-1)!.body;
  expect(Object.keys(body as object).sort()).toEqual(['actions', 'baseVersion', 'clientAttributeRulesVersion', 'clientCultivationRulesVersion', 'clientNumericVersion', 'clientPetRulesVersion', 'clientSkillSystemVersion', 'clientTribulationRulesVersion']);
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).pendingActions).toEqual([]);
});
it.each(['identical replacement', 'legacy appended work', 'other account'])(
  '迟到的普通同步回执保留共享队列 %s', async (change) => {
    const f = fixture();
    await f.client.login('hero', 'password');
    expect(f.client.queue({ kind: 'assign', facility: 'mine', amount: 1 })?.ok).toBe(true);
    const sent = JSON.parse(f.memory.get(SESSION_KEY)!);
    expect(sent.qiRequestId).toBeUndefined();
    const release = f.holdSync();
    const flight = f.client.syncNow();
    expect(f.requests.at(-1)!.body).toMatchObject({baseVersion:sent.version,actions:sent.pendingActions});
    const shared = JSON.stringify(change === 'identical replacement'
      ? {...sent,pendingQueueId:'ab'.repeat(16)}
      : change === 'legacy appended work'
        ? {...sent,pendingQueueId:undefined,pendingActions:[...sent.pendingActions,{kind:'assign',facility:'mine',amount:2}]}
        : {...sent,user:{id:'u2',username:'other'}});
    f.memory.set(SESSION_KEY,shared);
    release();
    await flight;
    expect(f.memory.get(SESSION_KEY)).toBe(shared);
    expect(f.client.getSnapshot()).toMatchObject({authenticated:true,pending:0});
    expect(f.player.version).toBe(sent.version+1);
  },
);
it.each([true,false])('另一窗口代存后核对原队列回执再接受新派工（已核实 %s）', async (verified) => {
  const f = fixture();
  await f.client.login('hero','password');
  const earlier = {kind:'assign',facility:'mine',amount:2};
  const later = {kind:'assign',facility:'mine',amount:3};
  expect(f.client.queue(earlier)?.ok).toBe(true);
  const old = JSON.parse(f.memory.get(SESSION_KEY)!);
  const other = new SyncClient(f.storage,f.fetcher,()=>0,()=>0);
  f.setResults([{servantsAfter:2}]);
  other.restore();
  await other.syncNow();
  const committed = JSON.parse(f.memory.get(SESSION_KEY)!);
  expect(committed.lastOrdinaryCommit).toMatchObject({baseVersion:old.version,version:old.version+1});
  if (!verified) {
    delete committed.lastOrdinaryCommit;
    f.memory.set(SESSION_KEY,JSON.stringify(committed));
    expect(f.client.queue(later)).toMatchObject({ok:false,message:expect.stringContaining('重新确认')});
    await f.client.syncNow();
    expect(f.requests.at(-1)?.body).toMatchObject({baseVersion:committed.version,actions:[]});
    const archive = [...f.memory].find(([key])=>key.startsWith(SYNC_QUARANTINE_PREFIX));
    expect(JSON.parse(archive![1])).toMatchObject({actions:[earlier],baseVersion:old.version});
  }
  expect(f.client.queue(later)?.ok).toBe(true);
  const next = JSON.parse(f.memory.get(SESSION_KEY)!);
  expect(next.version).toBeGreaterThan(old.version);
  expect(next.pendingActions).toEqual([later]);
  await f.client.syncNow();
  expect(f.requests.at(-1)?.body).toMatchObject({baseVersion:next.version,actions:[later]});
});
it('随机操作立即同步，不在本地预测随机结果；同步在途拒绝重复提交', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  const roots = f.player.spiritRoots;
  expect(f.client.queue({ kind: 'testRoots' })?.ok).toBe(true);
  expect(f.player.spiritRoots).toEqual(roots);
  expect(f.client.queue({ kind: 'testRoots' })?.ok).toBe(false);
  await f.client.syncNow();
  expect((f.requests.at(-1)!.body as { actions: unknown[] }).actions).toEqual([
    { kind: 'testRoots' },
  ]);
});
it('网络失败队列不丢，响应丢失后409纠偏不重复消费', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  f.setMode('offline');
  await f.client.syncNow();
  expect(f.client.getSnapshot().pending).toBe(1);
  const before = f.requests.at(-1)!.body;
  f.setMode('lost');
  await f.client.syncNow();
  expect(f.client.getSnapshot().pending).toBe(1);
  await f.client.syncNow();
  expect(f.requests.at(-1)!.body).toEqual(before);
  expect(f.client.getSnapshot().pending).toBe(0);
  expect(f.client.getSnapshot().message).toContain('权威');
});
it('422恢复服务器状态并撤销被拒批次；客户端快进30天不会改变预测时间轴', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  const anchor = f.client.now();
  f.setEpoch(anchor + 30 * 86400000);
  f.setMono(1000);
  expect(f.client.now()).toBe(anchor + 1000);
  f.client.queue({ kind: 'preset', id: 'balanced' });
  f.setMode('reject');
  await f.client.syncNow();
  expect(f.client.getSnapshot().pending).toBe(0);
  expect(f.player.caveServants).toEqual(createInitialPlayerState().caveServants);
});
it('StrictMode重复恢复只有一次同步，重载保留待提交动作和baseVersion', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  const saved = JSON.parse(f.memory.get(SESSION_KEY)!);
  const client = new SyncClient(
    f.storage,
    f.fetcher,
    () => 0,
    () => 0,
  );
  client.attach({
    getPlayer: () => f.player,
    apply: () => {},
    reset: () => {},
  });
  const n = f.requests.length;
  client.restore();
  client.restore();
  await client.syncNow();
  expect(f.requests.length - n).toBe(1);
  expect(f.requests.at(-1)!.body).toEqual({
    baseVersion: saved.version,
    actions: saved.pendingActions,
    clientPetRulesVersion:3,clientTribulationRulesVersion: 1, clientNumericVersion: 3,
    clientSkillSystemVersion: 'chuanguo-gongfa-v1' as const, clientAttributeRulesVersion: 2,
    clientCultivationRulesVersion: 2,
  });
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).version).toBeGreaterThan(saved.version);
});
it('退出不丢待同步操作；已保存退出回到本地，在线队列与本地存档分离', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.memory.set('xianxia-local-save-v1', 'local-backup');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  expect(() => f.client.logout()).toThrow();
  await f.client.syncNow();
  f.client.logout();
  expect(f.memory.get('xianxia-local-save-v1')).toBe('local-backup');
  expect(f.memory.has(SESSION_KEY)).toBe(false);
  expect(f.client.isOnline()).toBe(false);
});
it('登录后首次拉取失败时冻结操作，手动重试成功才启用云端进度', async () => {
  const f = fixture();
  f.setMode('offline');
  await f.client.login('hero', 'password');
  expect(f.client.getSnapshot().authenticated).toBe(false);
  expect(f.client.queue({ kind: 'testRoots' })?.ok).toBe(false);
  f.setMode('ok');
  await f.client.syncNow();
  expect(f.client.getSnapshot().authenticated).toBe(true);
});
it('服务端确认删号后，旧队列不会阻止登录其他账号', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  f.setMode('deleted');
  await f.client.syncNow();
  expect(f.client.getSnapshot()).toMatchObject({ online: false, pending: 0, busy: false });
  expect(f.memory.has(SESSION_KEY)).toBe(false);
  expect([...f.memory.keys()].some(k => k.startsWith(SYNC_QUARANTINE_PREFIX))).toBe(true);
  f.setMode('ok');
  await f.client.login('other', 'password');
  expect(f.client.getSnapshot().username).toBe('other');
});

it('删号后同名重注册隔离失效账号的待办，不传给新角色', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  f.setMode('expired');
  await f.client.syncNow();
  expect(f.client.getSnapshot().needsReauth).toBe(true);
  f.setMode('ok');
  await expect(f.client.login('other', 'password')).rejects.toThrow('待同步');
  await f.client.register('hero', 'password', 'device');
  expect(f.client.getSnapshot().pending).toBe(0);
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).user.id).toBe('u2');
  expect([...f.memory.keys()].some(k => k.startsWith(SYNC_QUARANTINE_PREFIX) && k.includes(':u1:'))).toBe(true);
});

it('切换账号不能覆盖当前账号尚未提交的持久队列', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  const before = f.memory.get(SESSION_KEY);
  await expect(f.client.login('other', 'password')).rejects.toThrow('待同步');
  expect(f.memory.get(SESSION_KEY)).toBe(before);
  expect(f.client.getSnapshot().username).toBe('hero');
});
it('云端提交后缓存写入失败，仍应用权威结果且不重复本地消费', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({ kind: 'preset', id: 'balanced' });
  f.storage.setItem = () => {
    throw new Error('quota exceeded');
  };
  await f.client.syncNow();
  expect(f.client.getSnapshot().pending).toBe(0);
  expect(f.client.getSnapshot().message).toContain('云端已保存');
  expect(f.player).toEqual(f.applied.at(-1)!.state);
});

it.each([-1, 1000, 0.5])(
  '服务端回执余量%s非法时不应用状态或清空待提交队列',
  async (pendingMs) => {
    const f = fixture();
    await f.client.login('hero', 'password');
    f.client.queue({ kind: 'preset', id: 'balanced' });
    const applied = f.applied.length;
    f.setPendingMs(pendingMs);
    await f.client.syncNow();
    expect(f.client.getSnapshot().pending).toBe(1);
    expect(f.applied).toHaveLength(applied);
    expect(f.client.getSnapshot().message).toContain('回执异常');
  },
);

it('调配动作成组验证，失败时不写队列、不提交局部人员变更', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  const initial = f.player;
  const before = f.memory.get(SESSION_KEY);
  const actions = [
    { kind: 'assign', facility: 'farm', amount: 6 },
    { kind: 'assign', facility: 'forest', amount: 4 },
  ];
  expect(
    f.client.queueBatch([...actions, { kind: 'assign', facility: 'mine', amount: 1 }])?.ok,
  ).toBe(false);
  expect(f.player).toBe(initial);
  expect(f.memory.get(SESSION_KEY)).toBe(before);
  const persist = f.storage.setItem;
  f.storage.setItem = () => {
    throw new Error('quota');
  };
  expect(f.client.queueBatch(actions)?.ok).toBe(false);
  expect(f.player).toBe(initial);
  expect(f.client.getSnapshot().pending).toBe(0);
  f.storage.setItem = persist;
  expect(f.client.queueBatch(actions)?.ok).toBe(true);
  expect(f.player.caveServants).toMatchObject({ farm: 6, forest: 4 });
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).pendingActions).toEqual(actions);
  expect(f.requests).toHaveLength(2);
});


const equipmentReceipt = (ids: number[]) => ({
  kind: 'equipment-sale', instanceIds: ids, soldCount: ids.length, spiritStoneMicro: unitsToMicros(5 * ids.length),
});
it('另一窗口更新存档后不按新宗门报价提交旧订单', async () => {
  const f = fixture();
  await f.client.login('hero', 'test-pass');
  const other = new SyncClient(f.storage, f.fetcher, () => 0, () => 0);
  other.restore();
  await other.syncNow();
  const order = { kind: 'sect', command: {type:'buy', sectId:'qingyun', itemId:'commerce_qi_helm', quantity:3} };
  expect(f.client.queue(order)).toMatchObject({ok:false, message:expect.stringContaining('尚未购买')});
  await f.client.syncNow();
  expect(f.requests.map(r => r.body)).not.toContainEqual(expect.objectContaining({actions:[order]}));
  expect(f.client.getSnapshot().pending).toBe(0);
});
it('另一窗口更新云端版本后，旧的出售预览不能直接提交到新版本', async () => {
  const f = fixture();
  await f.client.login('hero', 'test-pass');
  const other = new SyncClient(f.storage, f.fetcher, () => 0, () => 0);
  other.restore();
  await other.syncNow();
  const sale = { kind: 'sellEquipmentInstances', instanceIds: [1] };
  f.setMode('proxy-failure');
  expect(f.client.queue(sale)).toMatchObject({ ok: false, message: expect.stringContaining('重新选择') });
  await f.client.syncNow();
  f.setMode('ok');
  expect(f.client.queue(sale)).toMatchObject({ ok: false, message: expect.stringContaining('重新选择') });
  await f.client.syncNow();
  expect(f.client.getSnapshot().equipmentSalePending).toBeNull();
  expect(f.requests.map(r => r.body)).not.toContainEqual(expect.objectContaining({ actions: [sale] }));
  expect(f.client.queue(sale)).toMatchObject({ok:true,pending:true});
  await f.client.syncNow();
});
it('出售只在匹配保留下来的已提交集合时才认作成交；回执之后再切换账号不泄露结果', async () => {
  const f = fixture();
  const action = { kind: 'sellEquipmentInstances', instanceIds: [3, 1] };
  await f.client.login('hero', 'test-pass');
  const before = f.player;
  f.setResults([equipmentReceipt([1, 3])]);
  expect(f.client.queue(action)).toMatchObject({ok:true,pending:true});
  expect(f.client.getSnapshot().equipmentSalePending).toEqual([3,1]);
  expect(f.client.getSnapshot().equipmentSaleOutcome).toBeNull();
  expect(f.player).toBe(before);
  expect(f.client.queue(action)?.ok).toBe(false);
  await f.client.syncNow();
  expect(f.client.getSnapshot()).toMatchObject({ equipmentSalePending: null,
    equipmentSaleOutcome: { kind:'sold', receipt: equipmentReceipt([1,3]) },
  });
  await f.client.login('other', 'test-pass');
  expect(f.client.getSnapshot().equipmentSaleOutcome).toBeNull();
});

it('丢失回执保持原版本和队列，冲突或422回到权威状态；HTTP200错ID也不宣称成交', async () => {
  const f = fixture();
  const action = { kind: 'sellEquipmentInstances', instanceIds: [1] };
  await f.client.login('hero', 'test-pass');
  f.setResults([equipmentReceipt([1])]);
  f.setMode('lost');
  expect(f.client.queue(action)?.ok).toBe(true);
  await f.client.syncNow();
  const attempted = f.requests.at(-1)!.body;
  expect(f.client.getSnapshot()).toMatchObject({equipmentSalePending:[1],equipmentSaleOutcome:null});
  await f.client.syncNow();
  expect(f.requests.at(-1)!.body).toEqual(attempted);
  expect(f.client.getSnapshot()).toMatchObject({equipmentSalePending:null,equipmentSaleOutcome:{kind:'reselect'}});
  f.setMode('reject');
  expect(f.client.queue(action)?.ok).toBe(true);
  await f.client.syncNow();
  expect(f.client.getSnapshot()).toMatchObject({equipmentSalePending:null,equipmentSaleOutcome:{kind:'reselect'}});
  f.setMode('ok');
  f.setResults([equipmentReceipt([2])]);
  expect(f.client.queue(action)?.ok).toBe(true);
  await f.client.syncNow();
  expect(f.client.getSnapshot()).toMatchObject({equipmentSalePending:null,equipmentSaleOutcome:{kind:'unconfirmed'}});
});

const artifactCraft = {kind:'artifact',serial:1,
  intent:{type:'craft',form:0,prefix:0,middle:0}} as const;
it('法宝炼制只提交意图，拒绝重复点击、旧喂养及客户端填写的奖励',async()=>{
  const f=fixture();
  let ready=createInitialPlayerState();
  ready.realm.realmId='jindan';
  ready.lifespan.base=alchemy.getRealmConfig('jindan').baseLifespan;
  ready.resources.spiritStone=unitsToMicros(alchemy.ART.craftPrice);
  for(const id of alchemy.ART.raw)ready=alchemy.addItem(ready,id,alchemy.ART.craftSets).nextState;
  f.setState(ready);
  await f.client.login('hero','password');
  const before=f.player;
  expect(f.client.queue({kind:'growth',command:{type:'artifact',instanceIds:[1],iron:10}})?.ok).toBe(false);
  expect(f.client.queue({...artifactCraft,intent:{...artifactCraft.intent,runes:[{id:0,grade:5}]}})?.ok).toBe(false);
  const result=alchemy.executeArtifact(ready,1,artifactCraft.intent,{keyLow:2,keyHigh:7},1800000000000);
  if(!result.ok)throw Error(result.reason);
  f.setState(result.nextState);
  f.setResults([result.detail]);
  expect(f.client.queue(artifactCraft)).toMatchObject({ok:true,pending:true});
  expect(f.client.queue(artifactCraft)?.ok).toBe(false);
  expect(f.player).toBe(before);
  await f.client.syncNow();
  expect(f.requests.at(-1)!.body).toMatchObject({actions:[artifactCraft],qiRequestId:expect.stringMatching(/^[a-f0-9]{32}$/)});
  expect(f.player.artifacts).toEqual(result.nextState.artifacts);
  expect(f.client.getSnapshot().equipmentSaleOutcome).toBeNull();
  f.setState(createInitialPlayerState());
  await f.client.login('other','password');
  expect(f.player.artifacts.list).toEqual([]);
});
it('法宝请求丢失或认证失效时复用原请求，冲突与拒绝不留下本地法宝',async()=>{
  const f=fixture();
  await f.client.login('hero','password');
  f.setMode('lost');
  expect(f.client.queue(artifactCraft)?.ok).toBe(true);
  await f.client.syncNow();
  const first=f.requests.at(-1)!.body;
  expect(f.client.hasUnsettledAction()).toBe(true);
  await f.client.syncNow();
  expect(f.requests.at(-1)!.body).toEqual(first);
  expect(f.client.hasUnsettledAction()).toBe(false);
  f.setMode('reject');
  expect(f.client.queue(artifactCraft)?.ok).toBe(true);
  await f.client.syncNow();
  expect(f.player.artifacts.list).toEqual([]);
  f.setMode('expired');
  expect(f.client.queue(artifactCraft)?.ok).toBe(true);
  await f.client.syncNow();
  const original=f.requests.at(-1)!.body;
  expect(f.client.getSnapshot().needsReauth).toBe(true);
  f.setMode('ok');
  await f.client.login('hero','password');
  expect(f.requests.at(-1)!.body).toEqual(original);
  expect(f.client.getSnapshot().needsReauth).toBe(false);
  // 此时只有匹配的提交号，没有对应的操作结果。仍应保留原请求。
  expect(f.client.hasUnsettledAction()).toBe(true);
  f.setResults([{command:'craft'}]);
  await f.client.syncNow();
  expect(f.requests.at(-1)!.body).toEqual(original);
  expect(f.client.hasUnsettledAction()).toBe(false);
});

it.each(['clientNumericVersion','clientCultivationRulesVersion','clientAttributeRulesVersion'])('旧浏览器缺 %s 时备份队列并发送空同步', async (missing) => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({kind:'preset',id:'balanced'});
  const saved = JSON.parse(f.memory.get(SESSION_KEY)!);
  delete saved[missing];
  f.memory.set(SESSION_KEY,JSON.stringify(saved));
  const client = new SyncClient(f.storage,f.fetcher,()=>0,()=>0);
  client.attach({getPlayer:()=>f.player,apply:()=>{},reset:()=>{}});
  client.restore();
  await client.syncNow();
  expect(f.requests.at(-1)?.body).toEqual({baseVersion:saved.version,actions:[],clientPetRulesVersion:3,clientTribulationRulesVersion:1,clientNumericVersion:3,clientCultivationRulesVersion:2,clientSkillSystemVersion: 'chuanguo-gongfa-v1' as const, clientAttributeRulesVersion:2});
  const backup = [...f.memory].find(([key])=>key.startsWith(SYNC_QUARANTINE_PREFIX));
  expect(backup && JSON.parse(backup[1])).toEqual({
    baseVersion:saved.version,actions:saved.pendingActions,state:saved.state,pendingQueueId:saved.pendingQueueId,
  });
  expect(backup?.[1]).not.toContain('token');
  expect(client.getSnapshot()).toMatchObject({pending:0,authenticated:true});
});

it('426 停止自动与人工重试，保留同一版需要核对的待提交操作', async () => {
  const f = fixture();
  await f.client.login('hero','password');
  f.client.queue({kind:'preset',id:'balanced'});
  const saved = JSON.parse(f.memory.get(SESSION_KEY)!);
  f.setMode('update');
  await f.client.syncNow();
  const requests = f.requests.length;
  expect(f.client.getSnapshot()).toMatchObject({online:true,authenticated:false,needsUpdate:true,pending:1});
  expect(f.client.queue({kind:'preset',id:'balanced'})).toMatchObject({ok:false});
  f.setMono(3600000);
  await f.client.autoSync('heartbeat');
  await f.client.autoSync('foreground');
  await f.client.syncNow();
  expect(f.requests).toHaveLength(requests);
  expect(JSON.parse(f.memory.get(SESSION_KEY)!)).toMatchObject({
    needsUpdate:true,version:saved.version,pendingActions:saved.pendingActions,
  });
});

it('新客户端切版前排入的旧意图收到切版响应后隔离并只空同步一次', async () => {
  const f = fixture();
  const original = createInitialPlayerState();
  let player = original;
  let activated = false;
  const sent: {clientNumericVersion:number;baseVersion:number;actions:unknown[]}[] = [];
  const upgraded = migrateCultivationV3(original, 1000);
  const client = new SyncClient(f.storage,async (url, options)=>{
    if (String(url).endsWith('/health')) return Response.json({gameRulesVersion: currentRules, tribulationRulesVersion:1 as const, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2});
    if (String(url).includes('/auth/'))
      return Response.json({tribulationRulesVersion:1 as const, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2,token:'fixture',user:{id:'fixture',username:'fixture'},profile:{playerNo:10001,displayName:'测试道友',gender:'male' as const,avatarId:'npc_youth_m1'},version:1});
    const req = JSON.parse(options!.body as string) as typeof sent[number];
    sent.push(req);
    const status = activated && req.actions.length ? 409 : 200;
    const v3 = activated && status===200;
    return Response.json({version: v3 ? 3 : 2,tribulationRulesVersion:1 as const, skillSystemVersion: 'chuanguo-gongfa-v1' as const, attributeRulesVersion: 2, serverNow:1000,economicVersion:activated?3:2,
      state:v3?upgraded:original,actionResults:[]} satisfies SyncResponse,{status});
  });
  client.attach({getPlayer:()=>player,apply:(next)=>{player=next;},reset:()=>{}});
  await client.login('fixture','password');
  client.queue({kind:'preset',id:'balanced'});
  activated = true;
  await client.syncNow();
  expect(sent.map((r)=>r.actions.length)).toEqual([0,1,0]);
  expect(sent.map((r)=>r.baseVersion)).toEqual([1,2,2]);
  expect(client.getSnapshot()).toMatchObject({authenticated:true,pending:0,needsUpdate:false});
  expect(player.numericVersion).toBe(3);
  const backup = [...f.memory].find(([key])=>key.startsWith(SYNC_QUARANTINE_PREFIX));
  expect(backup && JSON.parse(backup[1]).actions).toEqual([{kind:'preset',id:'balanced'}]);
});

it.each(['offline','proxy-failure'] as const)('在线灵兽 %s 保留请求及版本，权威匹配回执前不显示已领养', async failure => {
  const f = fixture();
  const initial = createInitialPlayerState();
  initial.realm.realmId = 'qi';
  initial.lifespan.base = 130;
  const state = joinSect(initial,'qingyun').nextState;
  f.setState(state);
  await f.client.login('hero','password');
  const action = createPetAction(f.player,{type:'starter',speciesId:'wolf'});
  const committed = executePetAction(f.player, action, {}, {keyLow:4,keyHigh:9});
  expect(committed.ok).toBe(true);
  expect(matchPetReceipt(action,{...committed.detail,petQuote:'different'})).toBeUndefined();
  expect(matchPetReceipt(action,{...committed.detail,cost:undefined})).toBeUndefined();
  f.setMode(failure);
  expect(f.client.queue(action)).toMatchObject({pending:true});
  await f.client.syncNow();
  expect(f.client.getSnapshot()).toMatchObject({petPending:action,petOutcome:null,
    petUnconfirmed:{action,baseVersion:2,observedVersion:null}});
  expect(f.player.pets?.owned).toEqual([]);
  const first = f.requests.at(-1)?.body;
  const reopened = new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);
  let recoveredPlayer = f.player;
  reopened.attach({getPlayer:()=>recoveredPlayer,apply:player=>{recoveredPlayer=player;}});
  f.setMode('conflict');
  reopened.restore();
  await reopened.syncNow();
  expect(reopened.getSnapshot()).toMatchObject({petPending:action,petOutcome:null,
    petUnconfirmed:{action,baseVersion:2,observedVersion:null}});
  f.setMode('reject');
  await reopened.syncNow();
  expect(reopened.getSnapshot().petUnconfirmed?.action).toEqual(action);
  f.setMode('ok');
  f.setState(committed.nextState);
  f.setResults([committed.detail]);
  await reopened.syncNow();
  expect(f.requests.at(-1)?.body).toEqual(first);
  expect(reopened.getSnapshot()).toMatchObject({petPending:null,petUnconfirmed:null,petOutcome:{actionId:1,
    receipt:{actionId:1,kind:'pet-action'}}});
  expect(recoveredPlayer.pets?.owned[0].speciesId).toBe('wolf');
});

it('首次灵兽请求收到权威拒绝时，清除待核对标记且保留资产', async () => {
  const f=fixture();
  const fresh=createInitialPlayerState();
  fresh.realm.realmId='qi';
  fresh.lifespan.base=130;
  f.setState(joinSect(fresh,'qingyun').nextState);
  await f.client.login('hero','password');
  const action=createPetAction(f.player,{type:'starter',speciesId:'wolf'});
  f.setMode('reject');
  expect(f.client.queue(action)).toMatchObject({pending:true});
  await f.client.syncNow();
  expect(f.client.getSnapshot()).toMatchObject({petPending:null,petUnconfirmed:null,
    petOutcome:{kind:'rejected',actionId:1}});
  expect(f.player.pets?.owned).toEqual([]);
});

it.each(['missing','id','quote','price'] as const)('灵兽回执 %s：保留原报价和版本，刷新恢复同一笔购买', async damage => {
  const f = fixture();
  const player = createInitialPlayerState();
  player.realm.realmId = 'qi';
  player.resources.spiritStone = unitsToMicros(1000);
  const initial = joinSect(player,'qingyun').nextState;
  initial.lifespan.base = 130;
  initial.stamina.lastResetDayKey = 20833;
  initial.pets!.day.key = 20833;
  f.setState(initial);
  await f.client.login('hero','password');
  const action = createPetAction(f.player,{type:'v3Buy',itemId:'pet_marrow',quantity:1});
  const settled = executePetAction(f.player,action, {}, {keyLow:4,keyHigh:9});
  expect(settled.ok).toBe(true);
  const good = settled.detail!;
  const changed = damage === 'missing' ? [] : [{...good,
    ...(damage === 'id' ? {actionId:good.actionId+1} :
      damage === 'quote' ? {petQuote:'wrong'} : {priceVersion:'wrong'})}];
  f.setState(settled.nextState);
  f.setResults(changed);
  expect(f.client.queue(action)).toMatchObject({pending:true});
  await f.client.syncNow();
  const original = f.requests.at(-1)?.body;
  expect(f.client.getSnapshot()).toMatchObject({petPending:action,petOutcome:null,petUnconfirmed:{action,baseVersion:2}});
  expect(f.player.resources.spiritStone).toBe(initial.resources.spiritStone);
  expect(f.client.queue(action)?.ok).toBe(false);
  const persisted = JSON.parse(f.memory.get(SESSION_KEY)!);
  expect(persisted).toMatchObject({version:2,petReceiptVersion:3,pendingActions:[action]});
  expect(persisted.qiRequestId).toBeTruthy();

  const reopened = new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);
  reopened.attach({getPlayer:()=>f.player,apply:()=>{}});
  f.setMode('conflict');
  reopened.restore();
  await reopened.syncNow();
  expect(reopened.getSnapshot()).toMatchObject({petPending:action,petOutcome:null,petUnconfirmed:{baseVersion:2}});
  f.setMode('reject');
  await reopened.syncNow();
  expect(reopened.getSnapshot()).toMatchObject({petPending:action,petOutcome:null,petUnconfirmed:{baseVersion:2}});
  f.setMode('ok');
  f.setResults([good]);
  await reopened.syncNow();
  expect(f.requests.at(-1)?.body).toEqual(original);
  expect(reopened.getSnapshot()).toMatchObject({petPending:null,petUnconfirmed:null,petOutcome:{kind:'confirmed',receipt:JSON.parse(JSON.stringify(good))}});
  const stored = JSON.parse(f.memory.get(SESSION_KEY)!);
  expect(stored.state.resources.spiritStone).toBe(settled.nextState.resources.spiritStone);
  expect(stored.state.inventory).toEqual(settled.nextState.inventory);
});


it('灵兽请求在持久化失败时不发送，送达后缓存失败也可凭原请求恢复', async () => {
  const f=fixture();
  const fresh=createInitialPlayerState();
  fresh.realm.realmId='qi';
  fresh.lifespan.base=130;
  f.setState(joinSect(fresh,'qingyun').nextState);
  await f.client.login('hero','password');
  const action=createPetAction(f.player,{type:'starter',speciesId:'wolf'});
  const receipt=executePetAction(f.player,action, {}, {keyLow:4,keyHigh:9});
  expect(receipt.ok).toBe(true);
  const before = f.requests.length;
  const storage = vi.spyOn(f.storage,'setItem').mockImplementationOnce(()=>{throw new Error('disk full');});
  expect(f.client.queue(action)).toMatchObject({ok:false});
  expect(f.requests).toHaveLength(before);
  expect(f.client.getSnapshot().petPending).toBeNull();

  storage.mockImplementationOnce((key,value)=>{f.memory.set(key,value);})
    .mockImplementationOnce(()=>{throw new Error('disk full');});
  expect(f.client.queue(action)).toMatchObject({pending:true});
  await f.client.syncNow();
  expect(f.requests).toHaveLength(before);
  expect(f.client.getSnapshot()).toMatchObject({petPending:action,petUnconfirmed:null});

  const release=f.holdSync();
  f.setState(receipt.nextState);
  f.setResults([receipt.detail]);
  void f.client.syncNow();
  const original=f.requests.at(-1)?.body;
  storage.mockImplementationOnce(()=>{throw new Error('disk full');});
  release();
  await f.client.syncNow();
  expect(f.client.getSnapshot().petOutcome?.kind).toBe('confirmed');
  expect(JSON.parse(f.memory.get(SESSION_KEY)!)).toMatchObject({version:2,pendingActions:[action]});
  storage.mockRestore();
  const reopened=new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);
  reopened.attach({getPlayer:()=>f.player,apply:()=>{}});
  reopened.restore();
  await reopened.syncNow();
  expect(f.requests.at(-1)?.body).toEqual(original);
  expect(reopened.getSnapshot()).toMatchObject({petPending:null,petOutcome:{kind:'confirmed',actionId:1}});
  expect(JSON.parse(f.memory.get(SESSION_KEY)!)).toMatchObject({pendingActions:[],state:{pets:{actionSerial:1}}});
});

it('首个灵兽请求仍在传输时刷新，409 不会撤销已发送的原始请求', async () => {
  const f=fixture();
  const fresh=createInitialPlayerState();
  fresh.realm.realmId='qi';
  fresh.lifespan.base=130;
  f.setState(joinSect(fresh,'qingyun').nextState);
  await f.client.login('hero','password');
  const action=createPetAction(f.player,{type:'starter',speciesId:'wolf'});
  const result=executePetAction(f.player,action, {}, {keyLow:4,keyHigh:9});
  expect(result.ok).toBe(true);
  const release=f.holdSync();
  expect(f.client.queue(action)).toMatchObject({pending:true});
  const original=f.requests.at(-1)?.body;
  expect(JSON.parse(f.memory.get(SESSION_KEY)!)).toMatchObject({
    version:2,pendingActions:[action],petReceiptVersion:null,
  });

  const reopened=new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);
  reopened.attach({getPlayer:()=>f.player,apply:()=>{}});
  try {
    f.setMode('conflict');
    f.setState(result.nextState);
    reopened.restore();
    await reopened.syncNow();
    expect(f.requests.at(-1)?.body).toEqual(original);
    expect(reopened.getSnapshot()).toMatchObject({petOutcome:null,
      petUnconfirmed:{action,baseVersion:2,observedVersion:null}});
  } finally {
    release();
    await f.client.syncNow();
  }
  f.setMode('ok');
  f.setResults([result.detail]);
  await reopened.syncNow();
  expect(f.requests.at(-1)?.body).toEqual(original);
  expect(reopened.getSnapshot()).toMatchObject({petPending:null,petUnconfirmed:null,
    petOutcome:{kind:'confirmed',actionId:1}});
});

it('另一标签页的旧快照不能覆盖同账号待核对交易或另下新单', async () => {
  const f=fixture();
  const fresh=createInitialPlayerState();
  fresh.realm.realmId='qi';
  fresh.lifespan.base=130;
  f.setState(joinSect(fresh,'qingyun').nextState);
  await f.client.login('hero','password');
  const stale=new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);
  stale.attach({getPlayer:()=>f.player,apply:()=>{}});
  stale.restore();
  await stale.syncNow();
  const action=createPetAction(f.player,{type:'starter',speciesId:'wolf'});
  const result=executePetAction(f.player,action, {}, {keyLow:4,keyHigh:9});
  expect(result.ok).toBe(true);
  f.setState(result.nextState);
  f.setResults([]);
  expect(f.client.queue(action)).toMatchObject({pending:true});
  await f.client.syncNow();
  expect(f.client.getSnapshot().petUnconfirmed?.action).toEqual(action);
  const persisted=f.memory.get(SESSION_KEY);
  const before=f.requests.length;
  expect(stale.queue(createPetAction(f.player,{type:'starter',speciesId:'snake'}))).toMatchObject({ok:false});
  expect(f.requests).toHaveLength(before);
  expect(f.memory.get(SESSION_KEY)).toBe(persisted);
});

it.each(['midBreakthrough','realmBreakthrough'] as const)('archives old %s intent, never silently replays it under manual tribulation rules',async kind=>{
 const f=fixture();await f.client.login('hero','password');
 const saved=JSON.parse(f.memory.get(SESSION_KEY)!);
 saved.pendingActions=[{kind}];delete saved.clientTribulationRulesVersion;
 f.memory.set(SESSION_KEY,JSON.stringify(saved));
 const client=new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);
 client.attach({getPlayer:()=>createInitialPlayerState(),apply:()=>{}});
 client.restore();await client.syncNow();
 expect(f.requests.at(-1)!.body).toMatchObject({baseVersion:saved.version,actions:[],clientPetRulesVersion:3,clientTribulationRulesVersion:1});
 const backup=[...f.memory].find(([k])=>k.startsWith(SYNC_QUARANTINE_PREFIX));
 expect(JSON.parse(backup![1]).actions).toEqual([{kind}]);
 expect(backup![1]).not.toContain(saved.token);
});

it.each(['missing','mismatch','lost','completed','missingJob'] as const)('炼丹原请求 %s 后刷新、409/422不丢事务；正确回执仅结算一次',async damage=>{
 const f=fixture();let p=createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=200;p=joinSect(p,'qingyun').nextState;p.alchemy={...alchemy.freshAlchemy(),learnedRecipes:['foundation_breakthrough'],rank:1,apprenticed:true};p.resources.herb=unitsToMicros(3000);p.resources.spiritStone=unitsToMicros(1000);
 for(const id of ['lingcao_2','jingpo_2'])p=alchemy.addItem(p,id,100).nextState;
 f.setState(p);await f.client.login('hero','password');
 const intent={type:'craft' as const,recipeId:'foundation_breakthrough',batches:1};const a:alchemy.ClientAction={kind:'growth',command:{type:'alchemy',intent,actionId:1,quote:alchemy.alchemyQuote(f.player,intent)}};
 const settled=alchemy.replayAction(f.player,a,{keyLow:5,keyHigh:7});expect(settled.ok).toBe(true);f.setState(settled.nextState);const good=settled.detail!;
 if(damage==='missingJob')f.setState({...settled.nextState,alchemy:{...settled.nextState.alchemy!,job:null}});f.setResults(damage==='missingJob'?[good]:damage==='mismatch'?[{...good,actionId:9}]:[]);if(damage==='lost'||damage==='completed')f.setMode('lost');
 expect(f.client.queue(a)).toMatchObject({pending:true});await f.client.syncNow();const original=f.requests.at(-1)!.body;
 expect(JSON.parse(f.memory.get(SESSION_KEY)!)).toMatchObject({alchemySent:true,pendingActions:[a],version:2});expect(f.player.resources.herb).toBe(p.resources.herb);
 const reopened=new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);reopened.attach({getPlayer:()=>f.player,apply:()=>{}});f.setMode('conflict');reopened.restore();await reopened.syncNow();expect(reopened.getSnapshot().pending).toBe(1);f.setMode('reject');await reopened.syncNow();expect(reopened.getSnapshot().pending).toBe(1);
 const recovered=damage==='completed'?alchemy.advanceAlchemyTime(settled.nextState,900000):settled.nextState;f.setState(recovered);f.setMode('ok');f.setResults([good]);await reopened.syncNow();expect(f.requests.at(-1)!.body).toEqual(original);expect(reopened.getSnapshot().pending).toBe(0);const saved=JSON.parse(f.memory.get(SESSION_KEY)!);expect(saved.alchemySent).toBeUndefined();expect(saved.state.inventory).toEqual(recovered.inventory);expect(saved.state.alchemy.job).toEqual(recovered.alchemy!.job);expect(saved.state.resources.herb).toBe(p.resources.herb-unitsToMicros(800));
});
it.each(['missing','mismatch','lost','completed','missingJob','sold'] as const)('炼器原请求 %s 后刷新仍保留，正确回执只扣一次材料',async damage=>{
 const f=fixture();let p=createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=220;p=joinSect(p,'qingyun').nextState;p.forging={...alchemy.freshForging(),rank:1,apprenticed:true,manualRanks:[1]};p.resources.iron=unitsToMicros(800);p.resources.spiritStone=unitsToMicros(1000);p=alchemy.addItem(p,'yaogu_2',4).nextState;p=alchemy.addItem(p,'yaodan_2',1).nextState;p=alchemy.addItem(p,'forge_weapon_core',1).nextState;
 f.setState(p);await f.client.login('hero','password');
 const intent:alchemy.ForgingIntent={type:'craft',recipeId:'foundation_weapon'},a:alchemy.ClientAction={kind:'growth',command:{type:'forging',intent,actionId:1,quote:alchemy.forgingQuote(f.player,intent)}};
 const settled=alchemy.replayAction(f.player,a,{keyLow:1,keyHigh:2});expect(settled.ok).toBe(true);f.setState(settled.nextState);const good=settled.detail!;
 if(damage==='missingJob')f.setState({...settled.nextState,forging:{...settled.nextState.forging!,job:null}});f.setResults(damage==='missingJob'?[good]:damage==='mismatch'?[{...good,actionId:9}]:[]);if(damage==='lost'||damage==='completed'||damage==='sold')f.setMode('lost');
 expect(f.client.queue(a)).toMatchObject({pending:true});await f.client.syncNow();const original=f.requests.at(-1)!.body;expect(f.client.getSnapshot().pending).toBe(1);expect(f.player.resources.iron).toBe(p.resources.iron);
 const reopened=new SyncClient(f.storage,f.fetcher,()=>1800000000000,()=>0);reopened.attach({getPlayer:()=>f.player,apply:()=>{}});reopened.restore();let recovered=damage==='completed'||damage==='sold'?alchemy.advanceForgingTime(settled.nextState,5000):settled.nextState;if(damage==='sold'){const gear=recovered.inventory.find(i=>i.forgedRolls)!;recovered=alchemy.removeItem(recovered,gear.instanceId,1).nextState;}f.setState(recovered);f.setMode('ok');f.setResults([good]);await reopened.syncNow();
 expect(reopened.getSnapshot().pending).toBe(0);expect(f.requests.at(-1)!.body).toEqual(original);expect(JSON.parse(f.memory.get(SESSION_KEY)!).state.resources.iron).toBe(0);
});
it.each(['forging','alchemy'] as const)('%s 未提交的409响应丢失后，权威同版本409可安全解除原请求',async type=>{
 const f=fixture();let p=createInitialPlayerState();p.realm.realmId='foundation';p.lifespan.base=220;p=joinSect(p,'qingyun').nextState;p.forging={...alchemy.freshForging(),rank:1,apprenticed:true,manualRanks:[1]};f.setState(p);await f.client.login('hero','password');
 let lost=true;const transport:typeof fetch=async(url,options)=>{
  if(!String(url).includes('/sync/'))return f.fetcher(url,options);
  const body=JSON.parse(options!.body as string);if(!body.actions.length)return f.fetcher(url,options);if(lost){lost=false;throw new Error('lost rejected response');}
  return Response.json({version:body.baseVersion,serverNow:1800000000000,state:{...p,version:body.baseVersion},actionResults:[],skillSystemVersion:alchemy.SKILL_SYSTEM_VERSION,attributeRulesVersion:2,tribulationRulesVersion:1,message:type==='forging'?'forging_material_missing':'alchemy_material_missing'},{status:409});
 };
 const client=new SyncClient(f.storage,transport,()=>1800000000000,()=>0);client.attach({getPlayer:()=>f.player,apply:()=>{}});client.restore();await client.syncNow();
 const forge = {type:'craft',recipeId:'foundation_weapon'} as const;
 const brew = {type:'craft',recipeId:'foundation_breakthrough',batches:1} as const;
 const a:alchemy.ClientAction = type==='forging'
   ? {kind:'growth',command:{type,intent:forge,actionId:1,quote:alchemy.forgingQuote(f.player,forge)}}
   : {kind:'growth',command:{type,intent:brew,actionId:1,quote:alchemy.alchemyQuote(f.player,brew)}};
 expect(client.queue(a)).toMatchObject({pending:true});await client.syncNow();expect(client.getSnapshot().pending).toBe(1);
 await client.syncNow();expect(client.getSnapshot().pending).toBe(0);expect(JSON.parse(f.memory.get(SESSION_KEY)!).state.resources).toEqual(p.resources);
});

it('热更新等待普通待办入账，切换中阻止新动作；断网不重载', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({kind:'preset',id:'balanced'});
  const reload = vi.fn(async () => {});
  f.setMode('offline');
  await expect(f.client.applyGameUpdate(reload)).rejects.toThrow('未同步');
  expect(reload).not.toHaveBeenCalled();
  expect(f.client.getSnapshot().pending).toBe(1);
  f.setMode('ok');
  const release = f.holdSync();
  const applying = f.client.applyGameUpdate(reload);
  expect(f.client.queue({kind:'preset',id:'balanced'})).toMatchObject({ok:false});
  expect(reload).not.toHaveBeenCalled();
  release();
  await applying;
  expect(reload).toHaveBeenCalledOnce();
  expect(f.client.getSnapshot().pending).toBe(0);
});

it('426 后只允许携带同一持久队列换版，不能用旧窗口覆盖新待办', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({kind:'preset',id:'balanced'});
  f.setMode('update');
  await f.client.syncNow();
  const saved = f.memory.get(SESSION_KEY)!;
  const reload = vi.fn(async () => {});
  f.memory.set(SESSION_KEY, JSON.stringify({ ...JSON.parse(saved), pendingActions: [] }));
  await expect(f.client.applyGameUpdate(reload)).rejects.toThrow('未同步');
  expect(reload).not.toHaveBeenCalled();
  f.memory.set(SESSION_KEY, saved);
  await f.client.applyGameUpdate(reload);
  expect(reload).toHaveBeenCalledOnce();
  expect(f.memory.get(SESSION_KEY)).toBe(saved);
});

it('新规则只空同步与备份旧待办，异版服务器在登录前被拦截', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({kind:'preset',id:'balanced'});
  const saved = JSON.parse(f.memory.get(SESSION_KEY)!);
  f.memory.set(SESSION_KEY, JSON.stringify({ ...saved, needsUpdate: true, clientGameRulesVersion: '0.1.0' }));
  const next = new SyncClient(f.storage, f.fetcher);
  next.attach({ getPlayer: () => f.player, apply: () => {} });
  next.restore();
  await next.syncNow();
  expect(f.requests.at(-1)?.body).toMatchObject({ actions: [] });
  const backup = [...f.memory].find(([key]) => key.startsWith(SYNC_QUARANTINE_PREFIX));
  expect(JSON.parse(backup![1]).actions).toEqual(saved.pendingActions);
  expect(next.getSnapshot()).toMatchObject({ needsUpdate:false, authenticated:true, pending:0 });
  const fetcher = vi.fn(async () => Response.json({ gameRulesVersion: '0.1.0', skillSystemVersion: alchemy.SKILL_SYSTEM_VERSION, attributeRulesVersion: 2 }));
  await expect(new SyncClient(f.storage, fetcher).login('hero', 'password')).rejects.toThrow('更新客户端');
  expect(fetcher).toHaveBeenCalledOnce();
});

it('跨规则版本有未核对的灵兽回执时只存档备查，不把旧请求按新规则再发一次', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  const saved = JSON.parse(f.memory.get(SESSION_KEY)!);
  const request = '1'.repeat(32);
  f.memory.set(SESSION_KEY, JSON.stringify({
    ...saved, pendingActions: [{ kind: 'pet', command: { type: 'retired' } }], qiRequestId: request,
    petReceiptVersion: null, clientGameRulesVersion: '0.1.0',
  }));
  const next = new SyncClient(f.storage, f.fetcher);
  next.attach({ getPlayer: () => f.player, apply: () => {} });
  next.restore();
  await next.syncNow();
  expect(f.requests.at(-1)?.body).toMatchObject({ actions: [] });
  expect(f.requests.at(-1)?.body).not.toHaveProperty('qiRequestId');
  const backup = [...f.memory].find(([key]) => key.startsWith(SYNC_QUARANTINE_PREFIX));
  expect(JSON.parse(backup![1])).toMatchObject({ qiRequestId: request, petReceiptVersion: null, clientGameRulesVersion: '0.1.0' });
  expect(backup![1]).not.toContain('token');
  expect(next.getSnapshot().pending).toBe(0);
});

it('服务器恢复匹配后可重新核对规则，继续原队列', async () => {
  const f = fixture();
  await f.client.login('hero', 'password');
  f.client.queue({kind:'preset',id:'balanced'});
  f.setMode('update');
  await f.client.syncNow();
  const previous = f.requests.at(-1)?.body;
  expect(f.client.getSnapshot().needsUpdate).toBe(true);
  f.setMode('ok');
  await f.client.retryRules();
  expect(f.requests.at(-1)?.body).toEqual(previous);
  expect(f.client.getSnapshot()).toMatchObject({pending:0,needsUpdate:false,authenticated:true});
});

it('后台同步期间不同操作按序加入，同一手势只收一次', async () => {
  const f = fixture();
  await f.client.login('hero','password');
  const release = f.holdSync();
  const flight = f.client.syncNow();
  const assign = {kind:'assign',facility:'mine',amount:1};
  const next = f.client.queue(assign);
  expect(next?.completion).toBeDefined();
  expect(f.client.queue(assign)?.ok).toBe(false);
  const later = f.client.queue({kind:'assign',facility:'mine',amount:2});
  expect(f.client.getSnapshot().pending).toBe(0);
  release();
  await flight;
  expect((await next?.completion)?.ok).toBe(true);
  expect((await later?.completion)?.ok).toBe(true);
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).pendingActions).toEqual([assign,{...assign,amount:2}]);
});

it('即时请求断网后两秒即可恢复，沿用原队列，随后可继续派工', async () => {
  const f = fixture();
  await f.client.login('hero','password');
  f.setMode('offline');
  const action = {kind:'commerce',command:{type:'bribe'}};
  expect(f.client.queue(action)?.ok).toBe(true);
  await f.client.syncNow();
  const failed = f.requests.at(-1)!.body;
  f.setMode('ok');
  f.setResults([{unlockedFloor:1}]);
  f.setMono(2001);
  await f.client.autoSync('heartbeat');
  expect(f.requests.at(-1)!.body).toEqual(failed);
  expect(f.client.getSnapshot()).toMatchObject({pending:0,busy:false});
  expect(f.client.queue({kind:'assign',facility:'mine',amount:1})?.ok).toBe(true);
});

it('开炉前普通操作保存失败，保留普通队列，不发送炼器或在恢复网络时擅自开炉', async () => {
  const f = fixture();
  await f.client.login('hero','password');
  const ordinary = {kind:'assign',facility:'mine',amount:1} as const;
  expect(f.client.queue(ordinary)?.ok).toBe(true);
  expect(f.client.hasBlockingWrite()).toBe(false);
  const intent = {type:'craft',recipeId:'foundation_weapon'} as const;
  const command = {type:'forging',intent,actionId:1,quote:alchemy.forgingQuote(f.player,intent)} as const;
  f.setMode('offline');
  const submitted = f.client.queue({kind:'growth',command});
  expect(await submitted?.completion).toMatchObject({ok:false});
  expect(JSON.parse(f.memory.get(SESSION_KEY)!).pendingActions).toEqual([ordinary]);
  expect(f.client.getPendingRequestId()).toBeUndefined();
  f.setMode('ok');
  f.setResults([{}]);
  await f.client.syncNow();
  expect(f.requests.at(-1)!.body).toMatchObject({actions:[ordinary]});
  expect(f.client.getSnapshot().pending).toBe(0);
});
