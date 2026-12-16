import {it,expect,vi,afterEach} from 'vitest';
import {confirmProgressionAction} from '../services/confirmedProgression';
import {syncClient} from '../services/syncClient';
import type {SyncResponse} from '@xianxia/shared';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
function fixture(){
 const target=new EventTarget();vi.stubGlobal('window',target);
 vi.spyOn(syncClient,'getPendingRequestId').mockReturnValue('our-request');
 return (id:string,receipt:unknown)=>{
  const event=new Event('xianxia-sync-results');Object.assign(event,{detail:{qiActionCommit:{requestId:id,version:2},actionResults:[receipt]} as SyncResponse});target.dispatchEvent(event);
 };
}
it.each([true,false])('联网强化只在匹配提交回执后返回最终结果 success=%s',async success=>{
 const emit=fixture();vi.spyOn(syncClient,'syncNow').mockImplementation(async()=>emit('our-request',{slot:'weapon',success,message:success?'装备强化 +1':'强化未成，下次成功率30%'}));
 const r=await confirmProgressionAction(()=>({ok:true,pending:true,message:'已提交'}));expect(r.confirmed).toBe(true);expect(r.response!.actionResults[0]).toMatchObject({success});
});
it('双窗口相同序号但不同请求的回执不能当成本次成功',async()=>{
 const emit=fixture();vi.spyOn(syncClient,'syncNow').mockImplementation(async()=>emit('another-window',{realmId:'ice',floor:1,won:true}));
 const r=await confirmProgressionAction(()=>({ok:true,pending:true,message:'已提交'}));expect(r.confirmed).toBe(false);expect(r.feedback.ok).toBe(false);
});
it('响应丢失时不确认，原请求恢复匹配回执后才确认',async()=>{
 const emit=fixture(),sync=vi.spyOn(syncClient,'syncNow').mockResolvedValue();
 expect((await confirmProgressionAction(()=>({ok:true,pending:true,message:'已提交'}))).confirmed).toBe(false);
 sync.mockImplementation(async()=>emit('our-request',null));expect((await confirmProgressionAction(()=>({ok:true,pending:true,message:'恢复'}))).confirmed).toBe(true);
});
it('本地保存失败不显示成功，完成后保留失败强化业务反馈',async()=>{
 fixture();const r=await confirmProgressionAction(()=>({ok:true,message:'',completion:Promise.resolve({ok:false,message:'存储失败'})}));expect(r.confirmed).toBe(false);
 const loss=await confirmProgressionAction(()=>({ok:true,message:'强化未成',failed:true}));expect(loss.confirmed).toBe(true);expect(loss.feedback).toMatchObject({failed:true});
});

it('延后入队的挑战只认自己的回执，不认上一笔交易', async () => {
 const emit=fixture(), commit=vi.fn();
 vi.spyOn(syncClient,'syncNow').mockImplementation(async()=>emit('challenge',{won:true}));
 const result=await confirmProgressionAction(()=>({
   ok:true,message:'',pending:true,completion:Promise.resolve().then(()=>{
     emit('our-request',{won:false});
     return {ok:true,pending:true,message:'',requestId:'challenge'};
   }),
 }),commit);
 expect(result.confirmed).toBe(true);
 expect(result.response?.actionResults[0]).toEqual({won:true});
 expect(commit).toHaveBeenCalledTimes(1);
});
