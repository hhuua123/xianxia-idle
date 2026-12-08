import file from '../config/xuanlu.json';
import {deepFreeze} from './configValidate';
import {getItemConfig} from './itemConfig';
import {getSkillConfig} from './skillConfig';
import {getRealmBaseAttributes} from './attributeConfig';
import {type CombatStats} from '../types/combat';

type XuanluFloor = Omit<typeof file.floors[number], 'realmId'> & {realmId:'foundation'|'jindan'};
type XuanluConfig = Omit<typeof file,'floors'> & {floors:XuanluFloor[]};
function enemyStats(f:XuanluFloor):CombatStats {
  const base=getRealmBaseAttributes(f);
  // Match ordinary enemy scaling: strength changes health/attack, not hit probabilities.
  return {...base,health:Math.max(1,Math.round(base.health*f.scaleBp/10000)),attack:Math.round(base.attack*f.scaleBp/10000*1e6)/1e6};
}

export function validateXuanluConfig(raw: unknown) {
  const c = raw as XuanluConfig;
  const int = (n: number, min: number, max: number) => Number.isSafeInteger(n) && n >= min && n <= max;
  if (!c || c.version !== 1 || c.name !== '玄炉秘境' || c.requiredRealm !== 'foundation' ||
    c.challengeStamina !== 1 || c.sweepToken !== 'tower_token' || c.dailySweeps !== 1 ||
    !Array.isArray(c.coreItemIds) || c.coreItemIds.length !== 6 || new Set(c.coreItemIds).size !== 6 ||
    !c.coreItemIds.every(id => id.startsWith('forge_') && getItemConfig(id)?.category === 'material') ||
    !Array.isArray(c.basicDrops) || c.basicDrops.length !== 2 ||
    !c.basicDrops.every(d => ['yaogu_2','yaodan_2'].includes(d.itemId) && int(d.chanceBp,1,10000)) ||
    new Set(c.basicDrops.map(d => d.itemId)).size !== 2 ||
    !Array.isArray(c.floors) || c.floors.length !== 12 || !c.floors.every((f,i) => f.floor === i+1 &&
      typeof f.name === 'string' && f.name.trim() && typeof f.intro === 'string' && f.intro.trim() &&
      ['foundation','jindan'].includes(f.realmId) && int(f.periodIndex,0,f.realmId==='foundation'?2:4) && int(f.layer,1,10) && int(f.scaleBp,1,20000) &&
      int(f.coreChanceBp,1,10000) && int(f.basicMax,1,3) && Array.isArray(f.activeSkillIds) &&
      f.activeSkillIds.length > 0 && f.activeSkillIds.length <= 6 && f.activeSkillIds.every(id => getSkillConfig(id)?.track === 'active')))
    throw new Error('[xuanlu.json] invalid configuration');
  const rank=(f:XuanluFloor)=>(f.realmId==='jindan'?30:0)+f.periodIndex*10+f.layer;
  if(c.floors[0].realmId!=='foundation'||c.floors[0].periodIndex!==0||c.floors[11].realmId!=='jindan'||
    c.floors.some((f,i)=>i>0&&(rank(f)<=rank(c.floors[i-1])||enemyStats(f).health<=enemyStats(c.floors[i-1]).health||enemyStats(f).attack<=enemyStats(c.floors[i-1]).attack)))
    throw new Error('[xuanlu.json] non-increasing difficulty');
  return deepFreeze(c);
}
export const XUANLU = validateXuanluConfig(file);
export function getXuanluEnemy(floor: number) {
  const f = XUANLU.floors[floor-1];
  if (!f) throw new RangeError('Invalid Xuanlu floor');
  const stats = enemyStats(f);
  return {name:f.name,stats,activeSkillIds:f.activeSkillIds};
}
