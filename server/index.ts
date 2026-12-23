import { createApp } from './app.js';
import { env } from './env.js';
import { startStockLoadWorker } from './jobs/stock-load-worker.js';
import { prisma } from '../prisma/client.js';
import { REALTIME_PATH, startRealtime, stopRealtime } from './realtime.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`StockRoom API on http://localhost:${env.port}/api/v1`);
  console.log(`Health: http://localhost:${env.port}/api/v1/health`);
  console.log(`Live stock: ws://localhost:${env.port}${REALTIME_PATH}`);
});

startRealtime(server);

const worker = env.runWorkerInApi ? startStockLoadWorker() : null;

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, async () => {
    await worker?.close();
    await stopRealtime();
    server.close(() => prisma.$disconnect().then(() => process.exit(0)));
  });
}
