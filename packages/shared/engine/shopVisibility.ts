import type {PlayerState,RealmId} from '../types/player';
import type {SectConfig} from './sectConfig';
import {REALMS} from './config';
import {GONGFA,getGongfaByBook} from './gongfaConfig';
import {getItemConfig} from './itemConfig';
import {getRealmGradeById} from './realmGrade';
/** 商品展示和购买共用实际门槛；不改变已持有装备的穿戴/强化规则。 */
export function canViewRealmGoods(p:PlayerState,required:string|null):boolean {
 if(required===null)return true;
 const gate=REALMS.findIndex(x=>x.id===required),current=REALMS.findIndex(x=>x.id===p.realm.realmId);
 return gate>=0&&current>=gate;
}
export function getItemPurchaseRealm(id:string):RealmId|null|undefined {
 const skill=getGongfaByBook(id);if(skill)return skill.forms[0].realmGate;
 const item=getItemConfig(id);if(!item)return undefined;
 if(item.realmGrade===null)return null;
 return REALMS.find(x=>getRealmGradeById(x.id)?.grade===item.realmGrade)?.id;
}
export function canViewItemGoods(p:PlayerState,id:string):boolean {
 const realm=getItemPurchaseRealm(id);return realm!==undefined&&canViewRealmGoods(p,realm);
}
export function getSectLibraryCatalogue(p:PlayerState,sect:SectConfig) {
 const ids=[...GONGFA.filter(x=>x.sectId===sect.id&&x.acquisition.route==='join_sect_direct_teaching').map(x=>x.manualItemId),...sect.library.map(x=>x.itemId)];
 return [...new Set(ids)].filter(id=>canViewItemGoods(p,id)).map(itemId=>({itemId,realmId:getItemPurchaseRealm(itemId)??null,skill:getGongfaByBook(itemId)}));
}
