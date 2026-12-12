import type { Gift } from '../engine/gameMail';
import type { PlayerState, ResourceId } from './player';
export type OpsRole = 'viewer' | 'operator' | 'admin';
export type Audience =
  | { type: 'all' }
  | { type: 'list'; numbers: number[] }
  | { type: 'range'; from: number; to: number };
export const audienceText = (a: Audience) =>
  a.type === 'all'
    ? '全服角色'
    : a.type === 'range'
      ? '#' + a.from + ' – #' + a.to
      : a.numbers.length === 1
        ? '#' + a.numbers[0]
        : '指定 ' + a.numbers.length + ' 人';
export type InboxLetter = {
  id: string;
  title: string;
  body: string;
  gifts: Gift[];
  kind: 'notice' | 'mail';
  readAt: string | null;
  claimedAt: string | null;
  createdAt: string;
  expiresAt: string;
};
export type OpsCampaignView = {
  id: string;
  kind: 'mail' | 'release' | 'notice';
  title: string;
  body: string;
  gifts: Gift[];
  total: number;
  audience: Audience;
  version: string | null;
  percent: number;
  status: string;
  revision: number;
  createdAt: string;
  expiresAt: string | null;
  read: number;
  claimed: number;
  offered: number;
};
export type OpsPlayer = {
  playerNo: number;
  displayName: string | null;
  avatarId: string | null;
  username: string;
  status: string;
  createdAt: string;
  synced: string | null;
  realm: string;
  sect: string;
  stones: number;
  version: number;
};
export type OpsDetails = OpsPlayer & {
  resources: Record<ResourceId, number>;
  inventory: PlayerState['inventory'];
  equipped: number[];
  attributes: Record<string, string | number>;
  growth: Record<string, string | number>;
  mail: { id: string; title: string; status: string; at: string }[];
  actions: { name: string; at: string }[];
};
export type OpsLog = {
  id: string;
  actor: string;
  action: string;
  title: string;
  reason: string;
  detail: Record<string, unknown>;
  createdAt: string;
};
export type OpsReport = {
  actor: string;
  role: OpsRole;
  local: boolean;
  counts: {
    all: number;
    active: number;
    newToday: number;
    frozen: number;
    uncreated: number;
    pending: number;
    claimed: number;
    sent: number;
  };
  trend: { date: string; registered: number }[];
  packages: {
    version: string;
    files: number;
    bytes: number;
    channel: string;
    minShell: string;
    expires: number;
  }[];
  campaigns: OpsCampaignView[];
  logs: OpsLog[];
};
export type ReviewPlan = {
  token: string;
  summary: string;
  count: number;
  scope: string;
  total: string;
  sample: string[];
  reason: string;
  confirmCount: boolean;
};
