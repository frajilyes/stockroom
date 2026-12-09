import { connect } from 'node:net';
import { connect as connectTls } from 'node:tls';
import { Router } from 'express';
import { prisma } from '../../prisma/client.js';
import { env } from '../env.js';

export const healthRouter = Router();

const resp = (...args: string[]) =>
  `*${args.length}\r\n` + args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join('');

function pingRedis(url: string, timeout = 2000) {
  return new Promise<boolean>((resolve) => {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return resolve(false); }

    const host = parsed.hostname;
    const port = Number(parsed.port || 6379);
    const secure = parsed.protocol === 'rediss:';
    const socket = secure
      ? connectTls({ host, port, servername: host, timeout })
      : connect({ host, port, timeout });

    let buffer = '';
    const done = (ok: boolean) => { socket.destroy(); resolve(ok); };

    socket.on(secure ? 'secureConnect' : 'connect', () => {
      const user = decodeURIComponent(parsed.username);
      const pass = decodeURIComponent(parsed.password);
      const auth = pass ? (user ? resp('AUTH', user, pass) : resp('AUTH', pass)) : '';
      socket.write(auth + resp('PING'));
    });
    socket.on('data', (chunk) => {
      buffer += chunk.toString();
      if (buffer.includes('+PONG')) done(true);
      else if (buffer.startsWith('-')) done(false);
    });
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
    redis: redis === null ? 'not configured' : redis ? 'up' : 'down',
    time: new Date().toISOString(),
  });
});
