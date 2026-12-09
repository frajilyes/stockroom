import { Queue, QueueEvents, type RedisOptions } from 'bullmq';
import { env } from '../env.js';
import type { LoadResult } from '../services/stock-load.js';

export const STOCK_LOAD_QUEUE = 'stock-load';

export interface StockLoadData {
  file: string;
  requestedBy: string | null;
}

export function redisConnection(): RedisOptions {
  if (!env.redisUrl) throw new Error('REDIS_URL absent : la file BullMQ a besoin de Redis');
  const url = new URL(env.redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    tls: url.protocol === 'rediss:' ? {} : undefined,
    maxRetriesPerRequest: null,
  };
}

let queue: Queue<StockLoadData, LoadResult> | null = null;

export function stockLoadQueue() {
  queue ??= new Queue<StockLoadData, LoadResult>(STOCK_LOAD_QUEUE, {
    connection: redisConnection(),
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: { count: 50 },
      removeOnFail: { count: 50 },
    },
  });
  return queue;
}

export function stockLoadEvents() {
  return new QueueEvents(STOCK_LOAD_QUEUE, { connection: redisConnection() });
}
