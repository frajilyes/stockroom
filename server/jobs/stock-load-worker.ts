import { Worker } from 'bullmq';
import { loadStockDump, type LoadResult } from '../services/stock-load.js';
import { redisConnection, STOCK_LOAD_QUEUE, type StockLoadData } from './queue.js';

export function startStockLoadWorker() {
  const worker = new Worker<StockLoadData, LoadResult>(
    STOCK_LOAD_QUEUE,
    async (job) => {
      const stamp = () => new Date().toISOString();
      return loadStockDump(job.data.file, {
        log: async (m) => {
          console.log(`[${stamp()}] job ${job.id}: ${m}`);
          await job.log(m);
        },
        progress: (p) => job.updateProgress(p),
      });
    },
    { connection: redisConnection(), concurrency: 1, lockDuration: 120_000 },
  );

  worker.on('ready', () => console.log(`BullMQ worker ready on queue "${STOCK_LOAD_QUEUE}"`));
  worker.on('completed', (job, r) =>
    console.log(`job ${job.id} completed: ${r.rowCount} rows, ${r.counts.LOADED} loaded, ${r.counts.FIXED} fixed, ${r.counts.SKIPPED} skipped`));
  worker.on('failed', (job, err) => console.error(`job ${job?.id} failed: ${err.message}`));
  worker.on('error', (err) => console.error(`BullMQ worker error: ${err.message}`));

  return worker;
}
