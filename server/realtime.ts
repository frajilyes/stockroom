import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { prisma } from '../prisma/client.js';
import { readToken, type TokenPayload } from './auth/token.js';

export const REALTIME_PATH = '/realtime';

let io: Server | null = null;

function companyRoom(companyId: string) {
  return `company:${companyId}`;
}

export function startRealtime(server: HttpServer) {
  io = new Server(server, { path: REALTIME_PATH, serveClient: false });

  io.use(async (socket, next) => {
    try {
      const token = String(socket.handshake.auth?.token ?? '');
      if (!token) throw new Error('Missing token');
      socket.data.user = await readToken(token);
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as TokenPayload;
    socket.join(companyRoom(user.companyId));
    socket.emit('realtime:hello', {
      socketId: socket.id,
      companyId: user.companyId,
      role: user.role,
      at: new Date().toISOString(),
    });
    socket.on('realtime:ping', (_payload: unknown, ack?: (reply: unknown) => void) => {
      if (typeof ack === 'function') ack({ pong: socket.id, at: new Date().toISOString() });
    });
  });

  return io;
}

export async function stopRealtime() {
  const current = io;
  io = null;
  if (current) await current.close();
}

export interface StockKey {
  skuId: string;
  siteId: string;
}

interface StockRow {
  sku_code: string;
  style_id: string;
  site_code: string;
  on_hand: string;
}

async function changeFor(companyId: string, key: StockKey, source: string) {
  const rows = await prisma.$queryRaw<StockRow[]>`
    SELECT k.code AS sku_code,
           sc.style_id,
           s.code AS site_code,
           stock_now(k.id, s.id)::text AS on_hand
    FROM sku k
    JOIN style_color sc ON sc.id = k.style_color_id
    JOIN site s ON s.id = ${key.siteId}::uuid
    WHERE k.id = ${key.skuId}::uuid
      AND k.company_id = ${companyId}::uuid
      AND s.company_id = ${companyId}::uuid`;
  const row = rows[0];
  if (!row) return null;
  return {
    skuId: key.skuId,
    siteId: key.siteId,
    skuCode: row.sku_code,
    styleId: row.style_id,
    siteCode: row.site_code,
    onHand: Number(row.on_hand),
    source,
    at: new Date().toISOString(),
  };
}

export async function publishStockChange(companyId: string, keys: StockKey[], source: string) {
  if (!io || keys.length === 0) return;
  const unique = new Map(keys.map((k) => [`${k.skuId}|${k.siteId}`, k]));
  for (const key of unique.values()) {
    const change = await changeFor(companyId, key, source);
    if (change) io.to(companyRoom(companyId)).emit('stock:changed', change);
  }
}

export function announceStockChange(companyId: string, keys: StockKey[], source: string) {
  void publishStockChange(companyId, keys, source).catch((error) => {
    console.error('realtime: stock:changed was not sent', error);
  });
}
