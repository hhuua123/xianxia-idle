import type { PrismaClient } from '@prisma/client';
import type { Operator } from './commands';

export interface OpsSettings {
  db: PrismaClient;
  origin?: string;
  operators: (Operator & { key: string })[];
  demo?: { username: string; password: string };
  catalog?: { dir: string; publicKey: string; channel: 'dev' | 'stable'; publicVersion?: string };
}
export function fromEnv(db: PrismaClient, env: NodeJS.ProcessEnv): OpsSettings {
  const origin = env.OPS_ORIGIN;
  const tunnel = env.OPS_SSH_TUNNEL === '1' && origin === 'http://localhost:5192';
  if (origin && !tunnel && (new URL(origin).origin !== origin || !origin.startsWith('https://')))
    throw Error('OPS_ORIGIN 需要独立 HTTPS 来源');
  const operators: OpsSettings['operators'] = [];
  for (const role of ['admin', 'viewer', 'operator'] as const) {
    const key = env['OPS_' + role.toUpperCase() + '_KEY'];
    if (!key) continue;
    if (key.length < 32 || operators.some((o) => o.key === key)) throw Error('管理密钥必须独立且至少 32 字符');
    operators.push({ key, role, actor: { admin: '管理员', viewer: '观察员', operator: '运营员' }[role] });
  }
  return {
    db,
    origin,
    operators,
    catalog: env.OPS_RELEASE_DIR
      ? {
          dir: env.OPS_RELEASE_DIR,
          publicVersion: env.OPS_PUBLIC_VERSION,
          channel: env.XX_UPDATE_CHANNEL === 'stable' ? 'stable' : 'dev',
          publicKey: env.XX_UPDATE_PUBLIC_KEY ?? '',
        }
      : undefined,
  };
}
