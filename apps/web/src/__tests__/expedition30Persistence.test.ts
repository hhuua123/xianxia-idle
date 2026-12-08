import {beforeEach,it,expect} from 'vitest';
import {createInitialPlayerState,validMapState} from '@xianxia/shared';
import {readLocalSave,writeLocalSave,LOCAL_SAVE_KEY,allowSaveReset} from '../stores/localSave';
beforeEach(()=>{localStorage.clear();allowSaveReset();});
it('已发布主档50轮一次迁移为30轮，原文备份，已领宝箱不重领',()=>{
 const p=createInitialPlayerState();delete p.mapProgress.expeditionRulesVersion;
 p.mapProgress.realms.qingshilin={exploration:50,bossDefeated:true,claimedMilestones:[15,30,50]};
 const raw=JSON.stringify({schemaVersion:7,revision:1,player:p,pills:{},savedAtMs:Date.now(),pendingMs:0,devNonce:1});localStorage.setItem(LOCAL_SAVE_KEY,raw);
 const loaded=readLocalSave(false,localStorage,true);expect(loaded.error).toBeUndefined();expect(loaded.save?.player.mapProgress.realms.qingshilin).toEqual({exploration:30,bossDefeated:true,claimedMilestones:[10,20,30]});expect(validMapState(loaded.save!.player)).toBe(true);
 expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-expedition-30-v2`)).toBe(raw);
});
it('只读加载旧主档后首次写盘先备份；备份失败不覆盖原文',()=>{
 const p=createInitialPlayerState();delete p.mapProgress.expeditionRulesVersion;p.bestiary={version:1,seenIds:[],historyVersion:1};
 p.mapProgress.realms.qingshilin={exploration:50,bossDefeated:true,claimedMilestones:[15,30,50]};
 const raw=JSON.stringify({schemaVersion:7,revision:1,player:p,pills:{},savedAtMs:Date.now(),pendingMs:0,devNonce:1});localStorage.setItem(LOCAL_SAVE_KEY,raw);
 const loaded=readLocalSave(false,localStorage,false);expect(loaded.error).toBeUndefined();
 const key=`${LOCAL_SAVE_KEY}-pre-expedition-30-v2`;
 const blocked={getItem:(k:string)=>localStorage.getItem(k),setItem:(k:string,v:string)=>{if(k===key)throw new Error('backup failed');localStorage.setItem(k,v);},removeItem:(k:string)=>localStorage.removeItem(k),key:(i:number)=>localStorage.key(i),get length(){return localStorage.length;}};
 expect(writeLocalSave(loaded.save!,blocked)).not.toBeNull();expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(raw);
 expect(writeLocalSave(loaded.save!)).toBeNull();expect(localStorage.getItem(key)).toBe(raw);expect(JSON.parse(localStorage.getItem(LOCAL_SAVE_KEY)!).player.mapProgress.expeditionRulesVersion).toBe(2);
});
