import {it,expect} from 'vitest';
import * as g from '@xianxia/shared';
import {initialSave,SyncService} from '../src/services/sync';
import {MemoryLock,MemoryStorage} from './memory';
const now=1800000000000;
const request=(version:number,actions:g.ClientAction[]=[],qiRequestId?:string)=>({baseVersion:version,actions,qiRequestId,
 clientQiV2:2,clientSkillSystemVersion:g.SKILL_SYSTEM_VERSION,clientAttributeRulesVersion:g.ATTRIBUTE_RULES_VERSION,
 clientTribulationRulesVersion:1,clientNumericVersion:3,clientCultivationRulesVersion:2});
it('旧仓容云档原子迁移：旧报价409不扣费，空同步保全超仓，扩建同请求只扣一次',async()=>{
 const db=new MemoryStorage();
 const srv=new SyncService(db,new MemoryLock(),()=>now);
 const initial=initialSave(now,now-30000,now-20000,now-10000,now);
 delete initial.state.qiV2!.warehouseRulesVersion;
 delete initial.state.qiV2!.balanceVersion;delete initial.state.qiV2!.poolEscrow;delete initial.state.qiV2!.balanceMigration;
 initial.state.caveFacilityLevels.forest=15;
 initial.state.resources.wood=g.caveV2Capacity(initial.state,'wood');
 const user=(await db.createUser('warehouse200','fixture',initial))!;
 const before=await db.getSave(user.id);
 const stale=g.withQiActionQuote(initial.state,{kind:'upgradeFacility',facility:'forest'});
 const rejected=await srv.sync(user.id,request(1,[stale],'cd'.repeat(16)));
 expect(rejected.status).toBe(409);expect(await db.getSave(user.id)).toEqual(before);
 const commit=db.commit.bind(db);db.commit=async()=>false;
 expect((await srv.sync(user.id,request(1))).status).toBe(409);
 expect(await db.getSave(user.id)).toEqual(before);
 db.commit=commit;
 const migrated=await srv.sync(user.id,request(1));expect(migrated.status).toBe(200);
 expect(migrated.body.state.qiV2?.warehouseRulesVersion).toBe(1);
 expect(migrated.body.state.resources.wood+migrated.body.state.qiV2!.warehouseEscrow.wood).toBe(initial.state.resources.wood);
 // Balance V2 prices forest 15→16 above the old level-15 warehouse, so the paid step upgrades farm 1→2.
 const action=g.withQiActionQuote(migrated.body.state,{kind:'upgradeFacility',facility:'farm'});
 const cost=g.getCaveV2Upgrade(migrated.body.state,'farm').upgrade!.cost.wood;
 expect(migrated.body.state.qiV2?.balanceVersion).toBe(2);expect(cost).toBe(144);
 const payload=request(2,[action],'ab'.repeat(16));
 const paid=await srv.sync(user.id,payload);expect(paid.status).toBe(200);
 const repeat=await srv.sync(user.id,payload);expect(repeat.status).toBe(200);
 expect(repeat.body.actionResults).toEqual(paid.body.actionResults);
 expect(repeat.body.state.caveFacilityLevels.farm).toBe(2);expect(repeat.body.state.caveFacilityLevels.forest).toBe(15);
 expect(repeat.body.state.resources.wood).toBe(migrated.body.state.resources.wood-g.unitsToMicros(cost));
 expect(repeat.body.state.qiV2?.warehouseEscrow).toEqual(migrated.body.state.qiV2?.warehouseEscrow);
});
