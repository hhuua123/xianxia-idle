import type {SyncResponse} from '@xianxia/shared';
import type {ActionFeedback,GrowthFeedback} from '../stores/gameStore';
import {syncClient} from './syncClient';
/** A matching sequence in a newer snapshot is not proof that this window committed. */
export async function confirmProgressionAction(submit:()=>ActionFeedback|GrowthFeedback, onCommit?:(response:SyncResponse)=>void){
  const responses:SyncResponse[]=[];
  let requestId: string | undefined;
  const receive=(e:Event)=>{
    const response=(e as CustomEvent<SyncResponse>).detail;
    responses.push(response);
    if(requestId && response.qiActionCommit?.requestId===requestId) onCommit?.(response);
  };
  window.addEventListener('xianxia-sync-results',receive);
  try{
    const immediate=submit();
    requestId=syncClient.getPendingRequestId();
    const feedback=await (immediate.completion??immediate);
    if(!feedback.pending)return {feedback,confirmed:feedback.ok,response:undefined};
    await syncClient.syncNow();
    const response=responses.find(r=>!!requestId&&r.qiActionCommit?.requestId===requestId&&r.actionResults.length>0);
    const status = syncClient.getSnapshot();
    const message = status.pending || !status.authenticated ? status.message : '';
    return {feedback:response?{ok:true,message:''}:{ok:false,message:message||'结果尚未确认，请核对最新进度'},confirmed:!!response,response};
  }finally{window.removeEventListener('xianxia-sync-results',receive);}
}
