import { expect, it } from 'vitest';
import file from '../config/items.json';
import {
  ITEMS, REALMS, isBlueprint, REALM_GRADES, getItemRealmGrade, getRealmGradeById, validateItemsFile,
  createInitialPlayerState, useLongevityPill, getRealmConfig, attemptRealmBreakthrough, addItem, batchSellByQuality,
  expPerLayerMicro, getLegacyRealmConfig,
} from '..';

it('keeps the ten canonical colors in order and future ids outside the playable realm table', () => {
  expect(REALM_GRADES.map((token) => token.solid)).toEqual([
    '#8B9198','#F4F5F6','#4FA36B','#528FC9','#9C75C9','#D7B45C','#B7E3E0','#246F78','#C95F56','#E09547',
  ]);
  expect(REALMS.map((realm) => getRealmGradeById(realm.id)?.grade)).toEqual([0,0,1,2,3,4]);
  expect(getRealmGradeById('dacheng')?.grade).toBe(8);
  expect(getRealmGradeById('dujie')?.grade).toBe(9);
  expect(getRealmGradeById('unknown')).toBeUndefined();
});

it('distinguishes zero, general and unknown; rejects missing/invalid/contradictory assignments', () => {
  expect(getItemRealmGrade('plain_armor')).toBe(0);
  expect(getItemRealmGrade('old_charm')).toBeNull();
  expect(getItemRealmGrade('unknown')).toBeUndefined();
  for (const invalid of [undefined,-1,10,0.5,'1']) {
    const copy=structuredClone(file);
    Object.assign(copy.items[0], {realmGrade:invalid});
    expect(() => validateItemsFile(copy)).toThrow(/gift_sword.*realmGrade/);
  }
  const copy=structuredClone(file);
  copy.items.find((item)=>item.id==='longevity_qi:patterned')!.realmGrade=3;
  expect(() => validateItemsFile(copy)).toThrow(/同品/);
  const pojing=structuredClone(file);
  pojing.items.find((item)=>item.id==='pojing_pill_2')!.realmGrade=3;
  expect(() => validateItemsFile(pojing)).toThrow(/破境丹品级/);
  expect(ITEMS.filter((item) => item.id.endsWith(':patterned'))).toHaveLength(8);
  const general = ITEMS.filter(item => item.realmGrade === null && !item.id.startsWith('pet_'));
  expect(general.filter(item => isBlueprint(item.id))).toHaveLength(4);
  expect(general.filter(item => !isBlueprint(item.id))).toHaveLength(118);
  expect(getItemRealmGrade('retreat_30m')).toBeNull();
  expect(ITEMS.filter((item) => item.realmGrade === null && item.id.startsWith('pet_'))).toHaveLength(21);
});

it('keeps realm and quality rules independent of the new presentation rank', () => {
  let player=createInitialPlayerState();
  expect(useLongevityPill(player,'longevity_body').ok).toBe(false);
  expect(useLongevityPill(player,'longevity_mortal').ok).toBe(true);
  const qi=getRealmConfig('qi');
  player.realm = {realmId:'qi',periodIndex:2,layer:10,cultivationMicro:expPerLayerMicro(getLegacyRealmConfig('qi'))};
  player.lifespan.base=qi.baseLifespan;
  expect(getItemRealmGrade('pojing_pill_1')).toBe(1);
  expect(attemptRealmBreakthrough(player,{authoritativeRoll:0})).toMatchObject({ok:true,detail:{success:true}});
  player=addItem(player,'gift_sword',1).nextState;
  player=addItem(player,'zixiaodi_blade',1).nextState;
  expect(batchSellByQuality(player,'common').nextState.inventory.map((i)=>i.itemId)).toEqual(['zixiaodi_blade']);
});
