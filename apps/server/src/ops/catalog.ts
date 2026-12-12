import { createHash, createPublicKey, verify, createHmac, timingSafeEqual } from 'node:crypto';
import { readFileSync, readdirSync, statSync, createReadStream } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { FastifyInstance, preHandlerAsyncHookHandler } from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { GAME_RULES_VERSION } from '@xianxia/shared';

const version = z.string().regex(/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/);
const manifest = z.strictObject({
  format: z.literal(1),
  version,
  channel: z.enum(['dev', 'stable']),
  rules: version,
  minShell: version,
  expires: z.int().positive(),
  files: z
    .array(
      z.strictObject({
        path: z
          .string()
          .max(240)
          .regex(/^(index\.html|assets\/(?:[\w-]+\/)*[\w.-]+\.(js|css|webp|png|svg|jpg|jpeg|woff2|json))$/),
        hash: z.string().regex(/^[a-f0-9]{64}$/),
        size: z
          .int()
          .positive()
          .max(32 * 1024 ** 2),
      }),
    )
    .max(10000),
});
export function compareVersions(a: string, b: string) {
  return a.localeCompare(b, 'en', { numeric: true });
}
export function readCatalog(config?: {
  dir: string;
  publicKey: string;
  channel: 'dev' | 'stable';
  publicVersion?: string;
}) {
  const releases = new Map<
    string,
    {
      version: string;
      files: number;
      bytes: number;
      channel: string;
      minShell: string;
      expires: number;
      digest: string;
      raw: string;
    }
  >();
  const objects = new Map<string, string>();
  const artwork = new Map<string, { path: string; hash: string; size: number }[]>();
  const result = { releases, objects, artwork, publicVersion: config?.publicVersion };
  if (!config) return result;
  const { dir, publicKey, channel } = config;
  if (!/^[a-f0-9]{64}$/.test(publicKey)) throw Error('更新公钥格式错误');
  const key = createPublicKey({
    key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(publicKey, 'hex').toString('base64url') },
    format: 'jwk',
  });
  const sha = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
  for (const file of readdirSync(dir)) {
    if (!file.startsWith(channel + '-') || !file.endsWith('.json')) continue;
    const path = join(dir, file);
    if (statSync(path).size > 2 * 1024 ** 2) throw Error('版本清单过大');
    const raw = readFileSync(path, 'utf8');
    const envelope = z
      .strictObject({ payload: z.string(), signature: z.string().regex(/^[0-9a-f]{128}$/) })
      .parse(JSON.parse(raw));
    if (!verify(null, Buffer.from(envelope.payload), key, Buffer.from(envelope.signature, 'hex')))
      throw Error('版本签名无效');
    const data = manifest.parse(JSON.parse(envelope.payload));
    if (data.rules !== GAME_RULES_VERSION) continue;
    const { version, files, minShell, expires } = data;
    const bytes = files.reduce((n, f) => n + f.size, 0);
    if (
      file !== channel + '-' + version + '.json' ||
      data.channel !== channel ||
      (channel === 'dev' && !version.startsWith('0.')) ||
      compareVersions(version, minShell) < 0 ||
      bytes > 512 * 1024 ** 2 ||
      new Set(files.map((f) => f.path)).size !== files.length ||
      !files.some((f) => f.path === 'index.html') ||
      !files.some((f) => f.path.endsWith('.js'))
    )
      throw Error('版本清单无效');
    for (const { hash, size } of files) {
      const object = join(dir, 'objects', hash);
      if (statSync(object).size !== size || (!objects.has(hash) && sha(readFileSync(object)) !== hash))
        throw Error('版本资源缺失或损坏');
      objects.set(hash, object);
    }
    artwork.set(
      version,
      files.filter((f) => /\.(png|jpg|jpeg|webp)$/.test(f.path)),
    );
    releases.set(version, {
      version,
      files: files.length,
      bytes,
      channel,
      minShell,
      expires,
      raw,
      digest: sha(envelope.payload),
    });
  }
  if (config.publicVersion && (releases.get(config.publicVersion)?.expires ?? 0) * 1000 <= Date.now())
    throw Error('公共兼容版本不在当前规则的签名包目录中');
  return result;
}
export type Catalog = ReturnType<typeof readCatalog>;
export function pilot(catalog: Catalog, version: string) {
  const pkg = catalog.releases.get(version);
  if (
    !pkg ||
    pkg.expires * 1000 <= Date.now() ||
    (catalog.publicVersion && compareVersions(version, catalog.publicVersion) <= 0)
  )
    return;
  return pkg;
}

// The client still uses its compiled-in HTTPS host, channel, verification key and signed bytes.
// The short-lived capability is only a selector, never a login token.
export function registerFeed(
  app: FastifyInstance,
  db: PrismaClient,
  catalog: Catalog,
  secret: string,
  auth: preHandlerAsyncHookHandler,
) {
  const mac = (s: string) =>
    createHmac('sha256', secret)
      .update('rollout/v1/' + s)
      .digest('hex');
  async function eligible(userId: string) {
    const rows = await db.opsDelivery.findMany({
      where: { userId, user: { status: 'active' }, campaign: { kind: 'release', status: 'active' } },
      include: { campaign: true },
    });
    return rows
      .filter((row) => {
        const c = row.campaign,
          pkg = pilot(catalog, c.version!);
        return (
          pkg &&
          pkg.digest === c.digest &&
          pkg.expires * 1000 > Date.now() &&
          row.rank <= Math.ceil((c.percent * c.total) / 100)
        );
      })
      .sort((a, b) => compareVersions(b.campaign.version!, a.campaign.version!))[0];
  }
  app.get('/api/updates/ticket', { preHandler: auth }, async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store');
    const row = await eligible((req.user as { sub: string }).sub);
    if (!row) return { ticket: null };
    const value = row.id + '.' + (Date.now() + 60000);
    return { ticket: value + '.' + mac(value) };
  });
  app.get('/api/updates/:channel.json', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store').header('Vary', 'X-Rollout-Ticket');
    const channel = (req.params as { channel: string }).channel;
    const base = catalog.publicVersion && catalog.releases.get(catalog.publicVersion);
    const fallback = () =>
      base && base.channel === channel && base.expires * 1000 > Date.now()
        ? reply.type('application/json').send(base.raw)
        : reply.code(204).send();
    const ticket = req.headers['x-rollout-ticket'];
    if (typeof ticket !== 'string' || !/^[0-9a-f-]{36}\.\d{13}\.[a-f0-9]{64}$/.test(ticket)) return fallback();
    const [id, until, sig] = ticket.split('.');
    if (Number(until) < Date.now() || !timingSafeEqual(Buffer.from(sig), Buffer.from(mac(id + '.' + until))))
      return fallback();
    const recipient = await db.opsDelivery.findUnique({ where: { id }, select: { userId: true } });
    const row = recipient && (await eligible(recipient.userId));
    if (!row || row.id !== id) return fallback();
    const pkg = catalog.releases.get(row.campaign.version!)!;
    if (pkg.channel !== channel || (base && compareVersions(pkg.version, base.version) < 0)) return fallback();
    const count = await db.opsDelivery.updateMany({
      where: { id, campaign: { revision: row.campaign.revision, status: 'active' }, user: { status: 'active' } },
      data: { offeredAt: new Date() },
    });
    if (!count.count) return fallback();
    return reply.type('application/json').send(pkg.raw);
  });
  app.get('/api/updates/objects/:hash', { config: { rateLimit: false } }, async (req, reply) => {
    const file = catalog.objects.get((req.params as { hash: string }).hash);
    if (!file) return reply.code(404).send();
    return reply
      .header('Cache-Control', 'public,max-age=31536000,immutable')
      .type('application/octet-stream')
      .send(createReadStream(file));
  });
}
