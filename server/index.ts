import { createApp } from './app.js';
import { env } from './env.js';
import { prisma } from '../prisma/client.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`StockRoom API on http://localhost:${env.port}/api/v1`);
  console.log(`Health: http://localhost:${env.port}/api/v1/health`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => prisma.$disconnect().then(() => process.exit(0)));
  });
}
