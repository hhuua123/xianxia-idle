import file from '../config/xuanlu.json';
import {deepFreeze} from './configValidate';
import {getItemConfig} from './itemConfig';
import {getSkillConfig} from './skillConfig';
import {getRealmBaseAttributes} from './attributeConfig';
import {COMBAT_STAT_IDS, type CombatStats} from '../types/combat';

export function validateXuanluConfig(raw: unknown) {
  const c = raw as typeof file;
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
      f.realmId === 'foundation' && f.periodIndex === 0 && int(f.layer,1,10) && int(f.scaleBp,1,20000) &&
      int(f.coreChanceBp,1,10000) && int(f.basicMax,1,3) && Array.isArray(f.activeSkillIds) &&
      f.activeSkillIds.length > 0 && f.activeSkillIds.length <= 6 && f.activeSkillIds.every(id => getSkillConfig(id)?.track === 'active')))
    throw new Error('[xuanlu.json] invalid configuration');
  return deepFreeze(c);
}
export const XUANLU = validateXuanluConfig(file);
export function getXuanluEnemy(floor: number) {
  const f = XUANLU.floors[floor-1];
  if (!f) throw new RangeError('Invalid Xuanlu floor');
  const base = getRealmBaseAttributes({realmId:'foundation',periodIndex:f.periodIndex,layer:f.layer});
  const stats = Object.fromEntries(COMBAT_STAT_IDS.map(id => [id,Math.round(base[id]*f.scaleBp/10000*1e6)/1e6])) as CombatStats;
  stats.health = Math.max(1,Math.round(stats.health));
  return {name:f.name,stats,activeSkillIds:f.activeSkillIds};
}
