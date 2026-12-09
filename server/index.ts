import { createApp } from './app.js';
import { env } from './env.js';
import { prisma } from '../prisma/client.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`API StockRoom sur http://localhost:${env.port}/api/v1`);
  console.log(`Sante : http://localhost:${env.port}/api/v1/health`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => prisma.$disconnect().then(() => process.exit(0)));
  });
}
