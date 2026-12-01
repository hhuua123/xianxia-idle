export const SECRET_REALM_IDS = [
  'qingshilin',
  'baiyushan',
  'cuiweihantan',
  'zixiaodi',
  'youhuangjianzhong',
  'chiyandangu',
  'moyingu',
  'chenxingguze',
  'xuanmingshuangya',
  'tianqueyixu',
  'jieyuan',
] as const;
export const MAP_START_NODE_ID = 'tianchuan_city';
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
  currentMapNodeId: string;
  dailyRunsByRealm: Record<string, number>;
  visitedRealmIds: SecretRealmId[];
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
