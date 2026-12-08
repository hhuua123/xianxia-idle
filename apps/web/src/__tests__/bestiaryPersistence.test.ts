import {beforeEach,it,expect} from 'vitest';
import {createInitialPlayerState,recordBestiarySightings,BESTIARY_HISTORY,MAP_CONFIG} from '@xianxia/shared';
import {readLocalSave,writeLocalSave,validLocalPlayer,LEGACY_LOCAL_SAVE_KEY,LOCAL_SAVE_KEY,allowSaveReset} from '../stores/localSave';
beforeEach(()=>{localStorage.clear();allowSaveReset();});
it('旧本地档缺图鉴可加载，新见闻写盘与刷新保留，坏图鉴拒绝',()=>{
  const p=createInitialPlayerState();delete p.bestiary;
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY,JSON.stringify({schemaVersion:7,player:p,savedAtMs:Date.now(),pendingMs:0,devNonce:1}));
  const loaded=readLocalSave(false,localStorage,true);expect(loaded.error).toBeUndefined();expect(loaded.save?.player.bestiary).toEqual({version:1,seenIds:[],historyVersion:1});
  const next=recordBestiarySightings(loaded.save!.player,['CGM_001','CGM_006']);expect(validLocalPlayer(next)).toBe(true);
  expect(writeLocalSave({...loaded.save!,player:next})).toBeNull();expect(readLocalSave().save?.player.bestiary).toEqual({version:1,seenIds:['CGM_001','CGM_006'],historyVersion:1});
  expect(validLocalPlayer({...next,bestiary:{version:1,seenIds:['CGM_999']}})).toBe(false);
  expect(validLocalPlayer({...next,bestiary:{version:1,seenIds:['CGM_001','CGM_001']}})).toBe(false);
});
it('只读载入后首次写盘仍先备份，备份失败时不覆盖旧主档',()=>{
  const p=createInitialPlayerState();delete p.bestiary;
  p.mapProgress.realms.qingshilin={exploration:MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};
  expect(writeLocalSave({player:p,savedAtMs:Date.now(),pendingMs:0,devNonce:1,pills:{}})).toBeNull();
  const prior=localStorage.getItem(LOCAL_SAVE_KEY),loaded=readLocalSave(false,localStorage,false);
  const slots={getItem:(key:string)=>localStorage.getItem(key),setItem:(key:string,value:string)=>{
    if(key.endsWith('-pre-bestiary-history-v1'))throw new Error('test backup failure');localStorage.setItem(key,value);
  },removeItem:(key:string)=>localStorage.removeItem(key),key:(index:number)=>localStorage.key(index),get length(){return localStorage.length;}};
  expect(writeLocalSave(loaded.save!,slots)).not.toBeNull();expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(prior);
  expect(writeLocalSave(loaded.save!)).toBeNull();expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-bestiary-history-v1`)).toBe(prior);
});
it('已经发布的旧档在读取时补录、先备份原文，写盘和重读不丢失已有见闻',()=>{
  const p=createInitialPlayerState();p.bestiary={version:1,seenIds:['CGM_001']};
  p.mapProgress.realms.qingshilin={exploration:MAP_CONFIG.explorationMax,bossDefeated:true,claimedMilestones:[]};
  const save={player:p,savedAtMs:Date.now(),pendingMs:0,devNonce:1,pills:{}};
  expect(writeLocalSave(save)).toBeNull();const entries=()=>Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)!).map(key=>[key,localStorage.getItem(key)!] as const);
  const before=Object.fromEntries(entries());
  const loaded=readLocalSave(false,localStorage,true);expect(loaded.error).toBeUndefined();
  const ids=[...new Set(['CGM_001',...BESTIARY_HISTORY.realms[0].enemies,BESTIARY_HISTORY.realms[0].boss])].sort();
  expect(loaded.save?.player.bestiary).toEqual({version:1,seenIds:ids,historyVersion:1});
  expect(loaded.save?.player.resources).toEqual(p.resources);expect(loaded.save?.player.inventory).toEqual(p.inventory);
  const backup=entries().find(([key])=>key.endsWith('-pre-bestiary-history-v1'))!;
  expect(backup).toBeDefined();expect(Object.values(before)).toContain(backup[1]);
  expect(writeLocalSave(loaded.save!)).toBeNull();expect(readLocalSave().save?.player.bestiary).toEqual(loaded.save?.player.bestiary);
});
