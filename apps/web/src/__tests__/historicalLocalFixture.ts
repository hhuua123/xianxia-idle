import { createLegacySkillsState, type PlayerState } from '@xianxia/shared';
import history from '../../../../packages/shared/tests/fixtures/gongfa/cloud-history.json';

export function earlyLocalPlayer(player: PlayerState, schema: number): Record<string, unknown> {
  const original = history['20958a1'];
  const save: Record<string, unknown> = Object.fromEntries(Object.keys(original).map((key) =>
    [key, structuredClone(player[key as keyof PlayerState])]));
  if (schema >= 2) {
    const sect = { ...player.sect };
    Reflect.deleteProperty(sect, 'activeDuty');
    Reflect.deleteProperty(sect, 'dutyHistory');
    if (schema === 2) Reflect.deleteProperty(sect, 'welcomeGiftClaimed');
    save.sect = sect;
    if (schema < 6) save.inventory = player.inventory.map(({ enhanceLevel, ...item }) => item);
  } else for (const key of ['inventory', 'inventoryNextId', 'sect']) delete save[key];
  if (schema >= 4) {
    save.skills = player.skillSystemVersion ? createLegacySkillsState() : player.skills;
  } else for (const key of ['skills', 'equipmentSlots']) delete save[key];
  if (schema >= 5) save.mapProgress = original.mapProgress;
  else for (const key of ['mapProgress', 'stamina']) delete save[key];
  if (schema < 6) for (const key of ['natalArtifact', 'companions', 'daoCodex', 'craftingNonce']) delete save[key];
  if (schema < 7) for (const key of ['fairPurchases', 'trials']) delete save[key];
  return save;
}

export function preIdentityLocalPlayer(): PlayerState {
  return structuredClone(history['20958a1']) as unknown as PlayerState;
}
