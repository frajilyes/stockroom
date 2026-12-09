import { prisma } from '../prisma/client.js';
import { startStockLoadWorker } from './jobs/stock-load-worker.js';

const worker = startStockLoadWorker();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await worker.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
