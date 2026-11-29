export const SECRET_REALM_IDS = [
  'qingshilin',
  'baiyushan',
  'zixiaodi',
  'moyingu',
  'jieyuan',
] as const;
export type SecretRealmId = (typeof SECRET_REALM_IDS)[number];
export const MUD_ROOM_IDS = ['gate', 'market', 'appraisal', 'bounty', 'ruins'] as const;
export type MudRoomId = (typeof MUD_ROOM_IDS)[number];
export interface StaminaState {
  current: number;
  dailyMax: number;
  reserve: number;
  reserveMax: number;
  lastResetDayKey: number;
}
export interface SecretRealmProgress {
  exploration: number;
  claimedMilestones: number[];
  bossDefeated: boolean;
}
export interface SecretEncounterInstance {
  instanceId: number;
  realmId: SecretRealmId;
  encounterId: string;
}
export interface MapProgress {
  realms: Record<SecretRealmId, SecretRealmProgress>;
  currentRoomId: MudRoomId;
  pendingSecretEncounter: SecretEncounterInstance | null;
  /** 每次随机事务递增，包含扫荡每一次；拒绝溢出，不因跨日/转派重置。 */
  actionNonce: number;
  wandererGiftDay: number;
  wandererTradeDay: number;
}
export interface MapReward {
  spiritStones: number;
  items: { itemId: string; quantity: number }[];
}
