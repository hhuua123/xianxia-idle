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
/** 段内残余状态，按最大值的万分比保存，上限变化时比例不变。缺省即满状态。 */
export interface ExpeditionCondition {
  healthBp: number;
  spiritBp: number;
}
export interface SecretRealmProgress {
  exploration: number;
  claimedMilestones: number[];
  bossDefeated: boolean;
  /** 三段开荒的段内磨损；进入新段、回城、战败后清除。 */
  condition?: ExpeditionCondition;
  /** 剩余歇脚点的绝对步数。首次推进时确定，选路后消耗，重打不刷新。 */
  restSteps?: number[];
  /** 本段已遇过的普通奇遇，同段不重复；换段时清除。 */
  seenEncounters?: string[];
  /** 每十轮段落已触发的机缘数（普通奇遇与奇遇链共用），回城/战败/跨日不清零。旧档缺省时由现存记录补计。 */
  encountersByStage?: [number, number, number];
  /** 奇遇链进度：step 为已接续的节数（0–3），closed 表示已了结、不再出现。 */
  chain?: { step: number; closed?: true };
}
export interface SecretEncounterInstance {
  instanceId: number;
  realmId: SecretRealmId;
  encounterId: string;
}
export interface MapProgress {
  lessons?: import('../engine/guide').GuideModule[];
  tianchuanCleared?: number;
  expeditionRulesVersion?: 2;
  realms: Record<SecretRealmId, SecretRealmProgress>;
  currentMapNodeId: string;
  dailyRunsByRealm: Record<string, number>;
  dailySweepsByRealm?: Record<string, number>;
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
