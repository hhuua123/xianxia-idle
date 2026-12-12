import { createHash, randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { audienceText, giftText, validGifts, type OpsRole, type ReviewPlan, type Audience } from '@xianxia/shared';
import { pilot, type Catalog } from './catalog';

const no = z.int().min(10001).max(2147483647);
const audience = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('all') }),
  z.strictObject({ type: z.literal('range'), from: no, to: no }).refine((a) => a.to >= a.from),
  z
    .strictObject({ type: z.literal('list'), numbers: z.array(no).min(1).max(500) })
    .refine((a) => new Set(a.numbers).size === a.numbers.length),
]);
const reason = z.string().trim().min(2).max(160);
const create = {
  title: z.string().trim().min(2).max(48),
  body: z.string().trim().min(2).max(1000),
  audience,
  reason,
};
const percent = z.int().min(1).max(100);
const gift = z.strictObject({ id: z.string().max(90), quantity: z.int().positive() });
export const commandSchema = z.discriminatedUnion('action', [
  z.strictObject({
    ...create,
    action: z.literal('mail'),
    days: z.int().min(1).max(90),
    gifts: z.array(gift).max(8).refine(validGifts),
  }),
  z.strictObject({ ...create, action: z.literal('notice'), days: z.int().min(1).max(90) }),
  z.strictObject({ ...create, action: z.literal('release'), version: z.string().max(24), percent }),
  z.strictObject({ action: z.literal('deleteAccount'), playerNo: no, username: z.string().min(3).max(32), reason }),
  z.strictObject({ action: z.enum(['freeze', 'unfreeze']), playerNo: no, reason }),
  z.strictObject({
    action: z.enum(['pause', 'resume', 'expand', 'revoke']),
    id: z.uuid(),
    revision: z.int().positive(),
    percent: percent.optional(),
    reason,
  }),
]);
type Command = z.infer<typeof commandSchema>;
export type Operator = { actor: string; role: OpsRole };
type Recipient = { id: string; playerNo: number; displayName: string | null };
export type Plan = { command: Command; users: Recipient[]; review: ReviewPlan; digest?: string };
export const names = {
  mail: '发送邮件',
  notice: '发布公告',
  release: '创建推送',
  deleteAccount: '永久删除账号',
  freeze: '冻结账号',
  unfreeze: '解冻账号',
  pause: '暂停推送',
  resume: '恢复推送',
  expand: '扩大推送',
  revoke: '撤回',
};
export class OpsError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}
export const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value));
const recipientSelect = { id: true, playerNo: true, displayName: true };
const eligiblePlayers = { status: 'active', displayName: { not: null } };
function requireAccess({ role }: Operator, c: Command) {
  if (role === 'admin' || (role === 'operator' && ['mail', 'notice', 'revoke'].includes(c.action))) return;
  throw new OpsError('当前角色没有此权限', 403);
}
export const limit = 10000;
export async function plan(db: PrismaClient, catalog: Catalog, who: Operator, c: Command): Promise<Plan> {
  requireAccess(who, c);
  const review: ReviewPlan = {
    token: randomUUID(),
    summary: names[c.action],
    count: 1,
    total: '',
    sample: [],
    scope: '',
    reason: c.reason,
    confirmCount: false,
  };
  if ('playerNo' in c) {
    const u = await db.user.findUnique({
      where: { playerNo: c.playerNo },
      select: { ...recipientSelect, username: true, status: true },
    });
    if (c.action === 'deleteAccount') {
      if (!u || u.username !== c.username) throw new OpsError('账号与编号不匹配，请重新查询');
      review.scope = u.username + ' · ' + (u.displayName ?? '未创角') + ' #' + u.playerNo;
      review.total = '永久删除账号、角色存档、快照与邮件，旧登录凭证失效。重新注册将获得新编号，无法继承原进度。';
      return { command: c, users: [u], review };
    }
    if (!u || u.status !== (c.action === 'freeze' ? 'active' : 'frozen'))
      throw new OpsError('账号状态已经改变，请刷新');
    review.scope = (u.displayName || u.username) + ' #' + u.playerNo;
    review.total = c.action === 'freeze' ? '将禁止登录、同步和领取邮件' : '恢复登录和存档同步';
    return { command: c, users: [u], review };
  }
  if ('id' in c) {
    const row = await db.opsCampaign.findUnique({ where: { id: c.id } });
    if (
      !row ||
      row.revision !== c.revision ||
      (row.expiresAt && row.expiresAt <= new Date()) ||
      (row.kind === 'release') === (c.action === 'revoke') ||
      row.status !== (c.action === 'resume' ? 'paused' : 'active')
    )
      throw new OpsError('任务状态已经改变，请刷新');
    if (row.kind === 'release' && c.action !== 'pause') {
      const pkg = pilot(catalog, row.version!);
      if (!pkg || row.digest !== pkg.digest || pkg.expires * 1000 <= Date.now())
        throw new OpsError('签名包不可用');
    }
    review.summary += ' · ' + row.title;
    review.scope = audienceText(row.audience as Audience);
    const current = Math.ceil((row.total * row.percent) / 100);
    review.count = current;
    if (c.action === 'expand') {
      if (!c.percent || c.percent <= row.percent) throw new OpsError('目标比例必须高于当前比例');
      review.count = Math.ceil((row.total * c.percent) / 100);
      review.total = row.percent + '% → ' + c.percent + '%，新增 ' + (review.count - current) + ' 人';
      review.confirmCount = c.percent === 100;
    } else if (c.action === 'revoke') {
      review.count = await db.opsDelivery.count({ where: { campaignId: row.id, claimedAt: null } });
      review.total = '仅撤回未领取部分，已入账资源保留';
    } else review.total = c.action === 'pause' ? '停止下发新清单，已安装版本保留' : '恢复向原批次下发清单';
    return { command: c, users: [], review, digest: row.digest ?? undefined };
  }
  const a = c.audience;
  const users = await db.user.findMany({
    where: {
      ...eligiblePlayers,
      ...(a.type === 'all'
        ? {}
        : { playerNo: a.type === 'list' ? { in: a.numbers } : { gte: a.from, lte: a.to } }),
    },
    select: recipientSelect,
    orderBy: { playerNo: 'asc' },
    take: limit + 1,
  });
  if (!users.length || (a.type === 'list' && users.length !== a.numbers.length))
    throw new OpsError('找不到可投递角色，或名单中有未创角、被冻结的账号');
  if (users.length > limit) throw new OpsError('单次最多 10,000 个角色，请拆分编号范围');
  let digest: string | undefined;
  review.summary += ' · ' + c.title;
  review.scope = audienceText(a) + '（' + users.length + ' 人）';
  review.count = users.length;
  review.confirmCount = a.type === 'all' || users.length >= 100;
  if (c.action === 'release') {
    const pkg = pilot(catalog, c.version);
    if (!pkg || pkg.expires * 1000 <= Date.now()) throw new OpsError('签名包不可用');
    const existing = await db.opsCampaign.findFirst({
      where: {
        kind: 'release',
        version: c.version,
        OR: [
          { digest: { not: pkg.digest } },
          { deliveries: { some: { userId: { in: users.map((u) => u.id) } } } },
        ],
      },
    });
    if (existing) throw new OpsError('名单与同版本任务重叠，请在已有任务中扩批，或选择其他签名版本');
    digest = pkg.digest;
    const ordered = users
      .map((u) => ({
        u,
        hash: createHash('sha256')
          .update(c.version + ':' + u.id)
          .digest('hex'),
      }))
      .sort((a, b) => a.hash.localeCompare(b.hash));
    users.splice(0, users.length, ...ordered.map((row) => row.u));
    review.count = Math.ceil((users.length * c.percent) / 100);
    review.total = 'v' + c.version + ' · 首批 ' + c.percent + '% · ' + review.count + ' 人';
  } else {
    if (c.action === 'mail' && c.gifts.length) review.total = giftText(c.gifts, users.length);
    else review.total = '纯文本，无附件';
  }
  review.sample = users.slice(0, Math.min(5, review.count)).map((u) => u.displayName + ' #' + u.playerNo);
  return { command: c, users, review, digest };
}
export async function execute(db: PrismaClient, catalog: Catalog, who: Operator, p: Plan) {
  const { command: c, users, review, digest } = p;
  requireAccess(who, c);
  return db.$transaction(
    async (tx) => {
      let id: string;
      if (c.action === 'deleteAccount') {
        // 固定预览时的内部 ID 与编号，即使同名重注册也不能误删新账号。
        const target = users[0];
        const deleted = await tx.user.deleteMany({
          where: { id: target.id, playerNo: c.playerNo, username: c.username, displayName: target.displayName },
        });
        if (deleted.count !== 1) throw new OpsError('账号已删除或角色已变化，请重新查询');
        id = String(c.playerNo);
      } else if ('playerNo' in c) {
        id = String(c.playerNo);
        const updated = await tx.user.updateMany({
          where: { id: users[0].id, status: c.action === 'freeze' ? 'active' : 'frozen' },
          data: { status: c.action === 'freeze' ? 'frozen' : 'active' },
        });
        if (!updated.count) throw new OpsError('账号状态已改变');
      } else if ('id' in c) {
        id = c.id;
        const updated = await tx.opsCampaign.updateMany({
          where: { id, revision: c.revision, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          data: {
            revision: { increment: 1 },
            status: c.action === 'revoke' ? 'revoked' : c.action === 'pause' ? 'paused' : 'active',
            ...(c.action === 'expand' ? { percent: c.percent } : {}),
          },
        });
        if (!updated.count) throw new OpsError('任务已变化，请重新预览');
        if (
          c.action === 'revoke' &&
          (await tx.opsDelivery.count({ where: { campaignId: id, claimedAt: null } })) !== review.count
        )
          throw new OpsError('领取人数已变化，请重新预览');
      } else {
        const eligible = await tx.user.count({
          where: { ...eligiblePlayers, id: { in: users.map((u) => u.id) } },
        });
        if (eligible !== users.length) throw new OpsError('收件账号状态已变化，请重新预览');
        if (c.action === 'release') {
          const pkg = pilot(catalog, c.version);
          if (!pkg || pkg.digest !== digest || pkg.expires * 1000 <= Date.now())
            throw new OpsError('请重新选择版本');
          await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(852147)`;
          const existing = await tx.opsCampaign.findFirst({
            where: {
              kind: 'release',
              version: c.version,
              OR: [
                { digest: { not: digest } },
                { deliveries: { some: { userId: { in: users.map((u) => u.id) } } } },
              ],
            },
          });
          if (existing) throw new OpsError('同一版本已覆盖名单中的玩家，或包的签名内容已变化');
        }
        const row = await tx.opsCampaign.create({
          data: {
            kind: c.action,
            title: c.title,
            body: c.body,
            audience: c.audience,
            gifts: c.action === 'mail' ? c.gifts : [],
            total: users.length,
            version: c.action === 'release' ? c.version : null,
            digest,
            percent: c.action === 'release' ? c.percent : 100,
            expiresAt: c.action === 'release' ? null : new Date(Date.now() + 86400000 * c.days),
          },
        });
        id = row.id;
        await tx.opsDelivery.createMany({
          data: users.map((u, index) => ({ userId: u.id, campaignId: id, rank: index + 1 })),
        });
      }
      await tx.opsAudit.create({
        data: {
          actor: who.actor,
          action: names[c.action],
          title: review.summary,
          reason: c.reason,
          detail: json({ id, count: review.count, scope: review.scope, total: review.total, digest }),
        },
      });
      return { id };
    },
    { timeout: 15000 },
  );
}
