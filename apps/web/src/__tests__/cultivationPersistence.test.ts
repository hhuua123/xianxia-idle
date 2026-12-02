import { preIdentityLocalPlayer } from './historicalLocalFixture';
import { beforeEach, expect, it } from 'vitest';
import {
  applyCultivationTime, createInitialPlayerState, migrateCultivationV3, settleCultivationCutover, validNumericState,
} from '@xianxia/shared';
import { allowSaveReset, LEGACY_LOCAL_SAVE_KEY, LOCAL_SAVE_KEY, readLocalSave, writeLocalSave } from '../stores/localSave';

beforeEach(()=>{
  allowSaveReset();
  localStorage.clear();
});
const epoch=1_800_000_000_000;

it('V3 本地存档的超安全整数余额、相位和余数无损往返，旧原档备份一次',()=>{
  const old=createInitialPlayerState();
  old.realm={realmId:'yuanying',periodIndex:0,layer:1,cultivationMicro:57_600};
  const legacy={player:old,savedAtMs:epoch,pendingMs:375,devNonce:1,pills:{}};
  expect(writeLocalSave(legacy)).toBeNull();
  const original=localStorage.getItem(LOCAL_SAVE_KEY);
  const next=applyCultivationTime(migrateCultivationV3(old,epoch,375),1).nextState;
  next.realm.cultivationMicro='9007199254740993';
  next.cultivationV3!.ledger.openingMicro=next.realm.cultivationMicro;
  expect(validNumericState(next)).toBe(true);
  expect(writeLocalSave({...legacy,player:next,pendingMs:0,revision:1})).toBeNull();
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-cultivation-v3`)).toBe(original);
  expect(readLocalSave().save?.player).toMatchObject({
    realm:{cultivationMicro:'9007199254740993'},
    cultivationV3:{phaseMs:376,remainder:{numerator:'4',denominator:'31'}},
  });
  expect(writeLocalSave({...legacy,player:next,pendingMs:0,revision:2})).toBeNull();
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-cultivation-v3`)).toBe(original);
});

it.each(['1.0','00','1e6','-1'])('坏金额 %s 保留原档并暂停覆盖', (amount)=>{
  const p=migrateCultivationV3(createInitialPlayerState(),epoch);
  p.realm.cultivationMicro=amount;
  const original=JSON.stringify({schemaVersion:8,player:p,savedAtMs:epoch,pendingMs:0,devNonce:1});
  localStorage.setItem(LOCAL_SAVE_KEY,original);
  expect(readLocalSave().save).toBeUndefined();
  expect(writeLocalSave({player:createInitialPlayerState(),savedAtMs:epoch,pendingMs:0,devNonce:1,pills:{}})).toMatch(/暂停/);
  expect(localStorage.getItem(LOCAL_SAVE_KEY)).toBe(original);
});

it('已启用单机切版直接读取 V1 原档并保存真实来源，旧时段仍经 V2 历史解码',()=>{
  const p=preIdentityLocalPlayer();
  p.realm={realmId:'yuanying',periodIndex:0,layer:1,cultivationMicro:57_600};
  const original=JSON.stringify({schemaVersion:7,player:p,savedAtMs:epoch,pendingMs:0,devNonce:1});
  localStorage.setItem(LEGACY_LOCAL_SAVE_KEY,original);
  expect(readLocalSave().save?.player.numericVersion).toBe(2);
  const loaded=readLocalSave(true).save!;
  const result=settleCultivationCutover(loaded.player,1500,500,0,epoch+500);
  expect(result.nextState.cultivationV3?.migration).toMatchObject({fromVersion:1,sourceV1BalanceMicro:'57600'});
  expect(writeLocalSave({...loaded,player:result.nextState,pendingMs:0})).toBeNull();
  expect(localStorage.getItem(`${LOCAL_SAVE_KEY}-pre-cultivation-v3`)).toBe(original);
});
