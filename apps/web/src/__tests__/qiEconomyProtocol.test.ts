import { GAME_RULES_VERSION as currentRules } from '@xianxia/shared';
import { expect, it } from 'vitest';
import {
  ATTRIBUTE_RULES_VERSION, QI_SYNC_PROTOCOL, SKILL_SYSTEM_VERSION, createInitialPlayerState, migrateCultivationRulesV2,
  migrateCultivationV3, migrateQiEconomyV1, type ClientAction,
} from '@xianxia/shared';
import { SESSION_KEY, SYNC_QUARANTINE_PREFIX, SyncClient, type Session } from '../services/syncClient';

it('archives an active account’s old Qi intent before sending an empty sync, including recovery from archive failure', async () => {
  const old = migrateCultivationRulesV2(migrateCultivationV3(createInitialPlayerState(),1000),2000);
  const newer = migrateQiEconomyV1(old,3000);
  const actions: ClientAction[] = [{kind:'upgradeArray'}];
  const session: Session = {
    token:'ephemeral-credential', user:{id:'qi-owner',username:'qi-user'},profile:{playerNo:10001,displayName:'测试道友',gender:'male' as const,avatarId:'npc_youth_m1'}, version:2, state:old,
    pendingActions:actions, needsUpdate:true, clientNumericVersion:3, clientCultivationRulesVersion:2,
    clientAttributeRulesVersion: ATTRIBUTE_RULES_VERSION, clientSkillSystemVersion: SKILL_SYSTEM_VERSION,
  };
  const memory = new Map([[SESSION_KEY,JSON.stringify(session)]]);
  const posted: unknown[] = [];
  let rejectArchive = true;
  const client = new SyncClient({
    getItem:key=>memory.get(key) ?? null,
    setItem:(key,value)=>{
      if (rejectArchive && key.startsWith(SYNC_QUARANTINE_PREFIX)) throw new Error('storage unavailable');
      memory.set(key,value);
    },
    removeItem:key=>{memory.delete(key);},
  }, async (input,init) => {
    const capabilities = {tribulationRulesVersion:1,attributeRulesVersion:ATTRIBUTE_RULES_VERSION,skillSystemVersion:SKILL_SYSTEM_VERSION,
      qiEconomyCapability:1,qiEconomyRulesVersion:1,qiSyncProtocol:QI_SYNC_PROTOCOL};
    if (String(input).endsWith('/health')) return Response.json({gameRulesVersion: currentRules, ...capabilities});
    posted.push(JSON.parse(String(init?.body)));
    return Response.json({...capabilities,version:3,serverNow:3000,
      economicRulesVersion:2,economicVersion:3,state:newer,actionResults:[]});
  },()=>3000,()=>0);
  client.attach({getPlayer:()=>old,apply:()=>{}});
  client.restore();
  await client.syncNow();
  expect(posted).toEqual([]);
  expect(JSON.parse(memory.get(SESSION_KEY)!).pendingActions).toEqual(actions);
  rejectArchive = false;
  await client.syncNow();
  expect(posted).toEqual([expect.objectContaining({actions:[],clientQiEconomyRulesVersion:1})]);
  const saved = [...memory.entries()].find(([key])=>key.startsWith(SYNC_QUARANTINE_PREFIX))?.[1];
  expect(saved).toBeDefined();
  expect(saved).not.toContain(session.token);
  expect(JSON.parse(saved!).actions).toEqual(actions);
  expect(JSON.parse(memory.get(SESSION_KEY)!)).toMatchObject({clientQiEconomyRulesVersion:1,state:newer,pendingActions:[]});
});
