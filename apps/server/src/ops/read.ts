import type { Prisma, PrismaClient } from '@prisma/client';
import {
  CULTIVATION_MICROS_PER_POINT,
  getRealmConfig,
  getSectConfig,
  getGongfa,
  getItemConfig,
  resourceUnits,
  RESOURCE_IDS,
  STORY_SCRIPTS,
  type PlayerState,
  type OpsPlayer,
  type OpsDetails,
} from '@xianxia/shared';
import { pilot, type Catalog } from './catalog';
import type { Operator } from './commands';

export const playerSelect = {
  playerNo: true,
  displayName: true,
  avatarId: true,
  username: true,
  status: true,
  createdAt: true,
  save: { select: { version: true, lastSyncAt: true, stateJson: true } },
} satisfies Prisma.UserSelect;
type Row = Prisma.UserGetPayload<{ select: typeof playerSelect }>;
function profile(u: Row): OpsPlayer {
  const s = u.save?.stateJson as unknown as PlayerState | undefined;
  const cfg = s && u.displayName ? getRealmConfig(s.realm.realmId) : null;
  return {
    playerNo: u.playerNo,
    displayName: u.displayName,
    avatarId: u.avatarId,
    username: u.username,
    status: u.status,
    createdAt: u.createdAt.toISOString(),
    synced: u.save?.lastSyncAt.toISOString() ?? null,
    realm:
      cfg && s
        ? cfg.name +
          (s.realm.realmId === 'mortal'
            ? ''
            : ' · ' + (cfg.periodNames[s.realm.periodIndex] ?? '') + s.realm.layer + '层')
        : '未创角',
    sect: s?.sect.currentSectId ? (getSectConfig(s.sect.currentSectId)?.name ?? '未知') : '散修',
    stones: Math.floor(resourceUnits(s?.resources.spiritStone ?? 0)),
    version: u.save?.version ?? 0,
  };
}
export async function players(db: PrismaClient, q: string, filter: string, page: number, size: number) {
  const query = q.trim().replace(/^#/, '');
  const where: Prisma.UserWhereInput = {
    ...(filter === 'frozen'
      ? { status: 'frozen' }
      : filter === 'pending'
        ? { displayName: null }
        : filter === 'active'
          ? { status: 'active', displayName: { not: null } }
          : {}),
    ...(query && {
      OR: [
        { username: { contains: query, mode: 'insensitive' } },
        { displayName: { contains: query, mode: 'insensitive' } },
        ...(/^\d{1,9}$/.test(query) ? [{ playerNo: Number(query) }] : []),
      ],
    }),
  };
  const [total, list] = await Promise.all([
    db.user.count({ where }),
    db.user.findMany({
      where,
      select: playerSelect,
      take: size,
      skip: (page - 1) * size,
      orderBy: [{ save: { lastSyncAt: 'desc' } }, { playerNo: 'asc' }],
    }),
  ]);
  return { total, rows: list.map(profile) };
}
export async function details(db: PrismaClient, playerNo: number): Promise<OpsDetails | null> {
  const user = await db.user.findUnique({
    where: { playerNo },
    select: {
      ...playerSelect,
      logs: { take: 20, orderBy: { createdAt: 'desc' }, select: { actionType: true, createdAt: true } },
      deliveries: {
        take: 30,
        orderBy: { campaign: { createdAt: 'desc' } },
        select: {
          id: true,
          claimedAt: true,
          readAt: true,
          rank: true,
          offeredAt: true,
          campaign: {
            select: {
              title: true,
              status: true,
              kind: true,
              version: true,
              createdAt: true,
              expiresAt: true,
              total: true,
              percent: true,
            },
          },
        },
      },
    },
  });
  if (!user) return null;
  const s = user.save?.stateJson as unknown as PlayerState | undefined;
  const equipment = Object.values(s?.equipmentSlots ?? {}).filter((e) => e !== null);
  return {
    ...profile(user),
    resources: Object.fromEntries(
      RESOURCE_IDS.map((id) => [id, Math.floor(resourceUnits(s?.resources[id] ?? 0))]),
    ) as OpsDetails['resources'],
    equipped: equipment.map((e) => e.instanceId),
    inventory: [...equipment, ...(s?.inventory ?? [])],
    attributes: s
      ? {
          年龄: Math.floor(s.age) + ' 岁',
          寿元上限: s.lifespan.base + s.lifespan.bonusYears + ' 年',
          灵气: s.spiritQi,
          仙缘: s.immortalFate,
          声望: s.reputation,
          体力: s.stamina.current + ' / ' + s.stamina.dailyMax,
          灵阵等级: s.spiritArrayLevel,
          门派贡献: s.sect.contribution,
          修为: (BigInt(s.realm.cultivationMicro) / BigInt(CULTIVATION_MICROS_PER_POINT)).toLocaleString('zh-CN'),
          转生次数: s.reincarnationCount,
        }
      : {},
    growth: s
      ? {
          灵兽: (s.pets?.owned.length ?? 0) + ' 只',
          历练秘境: s.mapProgress.visitedRealmIds.length + ' 处',
          功法:
            Object.entries(s.skills.learned)
              .map(([id, v]) => (getGongfa(id)?.name ?? id) + ' ' + v.level + '级')
              .join('、') || '暂无',
          剧情:
            Object.entries(s.story?.completed ?? {})
              .map(
                ([id, ending]) =>
                  (STORY_SCRIPTS[id]?.title ?? id) + ' · ' + (STORY_SCRIPTS[id]?.endings[ending] ?? ending),
              )
              .join('、') || '暂无',
          装备: equipment.map((e) => getItemConfig(e.itemId)?.name).join('、') || '暂无',
          洞府等级: Object.values(s.caveFacilityLevels).join(' / '),
        }
      : {},
    mail: user.deliveries.map(({ id, claimedAt, readAt, offeredAt, rank, campaign: c }) => ({
      id,
      title: (c.version ? 'v' + c.version + ' · ' : '') + c.title,
      status: claimedAt
        ? '已领取'
        : c.status === 'revoked'
          ? '已撤回'
          : c.expiresAt && c.expiresAt <= new Date()
            ? '已过期'
            : c.kind === 'release'
              ? offeredAt
                ? '已请求'
                : c.status === 'paused'
                  ? '暂停'
                  : rank <= Math.ceil((c.total * c.percent) / 100)
                    ? '已入选'
                    : '待扩批'
              : readAt
                ? '已读'
                : '未读',
      at: (claimedAt ?? offeredAt ?? readAt ?? c.createdAt).toISOString(),
    })),
    actions: user.logs.map((log) => ({ name: log.actionType, at: log.createdAt.toISOString() })),
  };
}
const day = 86400000,
  offset = 8 * 3600000;
export async function report(db: PrismaClient, catalog: Catalog, who: Operator, local: boolean) {
  const now = Date.now(),
    today = Math.floor((now + offset) / day) * day - offset;
  const [all, active, newToday, frozen, uncreated, pending, claimed, sent, campaigns, logs, trend] =
    await Promise.all([
      db.user.count(),
      db.user.count({
        where: {
          status: 'active',
          displayName: { not: null },
          save: { lastSyncAt: { gte: new Date(now - day) } },
        },
      }),
      db.user.count({ where: { createdAt: { gte: new Date(today) } } }),
      db.user.count({ where: { status: 'frozen' } }),
      db.user.count({ where: { displayName: null } }),
      db.opsDelivery.count({
        where: {
          claimedAt: null,
          campaign: {
            status: 'active',
            kind: 'mail',
            expiresAt: { gt: new Date() },
            NOT: { gifts: { equals: [] } },
          },
        },
      }),
      db.opsDelivery.count({ where: { claimedAt: { not: null } } }),
      db.opsDelivery.count({ where: { campaign: { kind: 'mail' } } }),
      Promise.all([
        db.opsCampaign.findMany({
          where: {
            status: { in: ['active', 'paused'] },
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date(now) } }],
          },
          orderBy: { createdAt: 'desc' },
        }),
        db.opsCampaign.findMany({
          where: { OR: [{ status: 'revoked' }, { expiresAt: { lte: new Date(now) } }] },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
      ]),
      db.opsAudit.findMany({ take: 100, orderBy: { createdAt: 'desc' } }),
      Promise.all(
        Array.from({ length: 7 }, async (_, i) => {
          const start = today - (6 - i) * day;
          return {
            date: new Date(start + offset).toISOString().slice(5, 10),
            registered: await db.user.count({
              where: { createdAt: { gte: new Date(start), lt: new Date(start + day) } },
            }),
          };
        }),
      ),
    ]);
  const rows = campaigns.flat();
  const [read, received, offered] = await Promise.all(
    ['readAt', 'claimedAt', 'offeredAt'].map(async (field) => {
      const groups = await db.opsDelivery.groupBy({
        by: ['campaignId'],
        where: { campaignId: { in: rows.map((c) => c.id) }, [field]: { not: null } },
        _count: true,
      });
      return new Map(groups.map((g) => [g.campaignId, g._count]));
    }),
  );
  return {
    ...who,
    local,
    counts: { all, active, newToday, frozen, uncreated, pending, claimed, sent },
    trend,
    logs,
    packages: [...catalog.releases.values()]
      .filter((p) => pilot(catalog, p.version))
      .map(({ raw, digest, ...pkg }) => pkg),
    campaigns: rows.map(({ digest, ...c }) => ({
      ...c,
      read: read.get(c.id) ?? 0,
      claimed: received.get(c.id) ?? 0,
      offered: offered.get(c.id) ?? 0,
    })),
  };
}
