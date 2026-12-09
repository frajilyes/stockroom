import { Worker } from 'bullmq';
import { prisma } from '../prisma/client.js';
import { redisConnection, STOCK_LOAD_QUEUE, type StockLoadData } from './jobs/queue.js';
import { loadStockDump, type LoadResult } from './services/stock-load.js';

const worker = new Worker<StockLoadData, LoadResult>(
  STOCK_LOAD_QUEUE,
  async (job) => {
    const stamp = () => new Date().toISOString();
    const result = await loadStockDump(job.data.file, {
      log: async (m) => {
        console.log(`[${stamp()}] job ${job.id} : ${m}`);
        await job.log(m);
      },
      progress: (p) => job.updateProgress(p),
    });
    return result;
  },
  { connection: redisConnection(), concurrency: 1, lockDuration: 120_000 },
);

worker.on('ready', () => console.log(`Worker BullMQ pret sur la file "${STOCK_LOAD_QUEUE}"`));
worker.on('completed', (job, r) =>
  console.log(`job ${job.id} termine : ${r.rowCount} lignes, ${r.counts.LOADED} chargees, ${r.counts.FIXED} corrigees, ${r.counts.SKIPPED} ignorees`));
worker.on('failed', (job, err) => console.error(`job ${job?.id} en echec : ${err.message}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
