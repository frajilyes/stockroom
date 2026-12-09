import { connect } from 'node:net';
import { Router } from 'express';
import { prisma } from '../../prisma/client.js';
import { env } from '../env.js';

export const healthRouter = Router();

function pingRedis(url: string, timeout = 1000) {
  return new Promise<boolean>((resolve) => {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return resolve(false); }

    const socket = connect({
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      timeout,
    });
    const done = (ok: boolean) => { socket.destroy(); resolve(ok); };

    socket.on('connect', () => socket.write('PING\r\n'));
    socket.on('data', (chunk) => done(chunk.toString().startsWith('+PONG')));
    socket.on('error', () => done(false));
    socket.on('timeout', () => done(false));
  });
}

healthRouter.get('/health', async (_req, res) => {
  const [database, redis] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false),
    env.redisUrl ? pingRedis(env.redisUrl) : Promise.resolve(null),
  ]);

  const ok = database && redis !== false;
  res.status(ok ? 200 : 503).json({
    status: ok ? 'ok' : 'degraded',
    database: database ? 'up' : 'down',
    redis: redis === null ? 'non configure' : redis ? 'up' : 'down',
    time: new Date().toISOString(),
  });
});
