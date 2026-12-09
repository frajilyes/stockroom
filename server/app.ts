import express from 'express';
import { errorHandler, HttpError } from './middleware/errors.js';
import { authRouter } from './routes/auth.js';
import { countsRouter } from './routes/counts.js';
import { healthRouter } from './routes/health.js';
import { importsRouter } from './routes/imports.js';
import { movementsRouter } from './routes/movements.js';
import { productsRouter } from './routes/products.js';
import { receiptsRouter } from './routes/receipts.js';
import { stockRouter } from './routes/stock.js';
import { transfersRouter } from './routes/transfers.js';

export function createApp() {
  const app = express();

  app.use(express.json({ limit: '1mb' }));
  app.disable('x-powered-by');

  app.set('json replacer', (_key: string, value: unknown) =>
    typeof value === 'bigint' ? Number(value) : value,
  );

  const v1 = express.Router();
  v1.use(healthRouter);
  v1.use(authRouter);
  v1.use(productsRouter);
  v1.use(stockRouter);
  v1.use(movementsRouter);
  v1.use(receiptsRouter);
  v1.use(transfersRouter);
  v1.use(countsRouter);
  v1.use(importsRouter);
  app.use('/api/v1', v1);

  app.use((req, _res, next) => next(new HttpError(404, `Adresse inconnue : ${req.method} ${req.path}`)));
  app.use(errorHandler);

  return app;
}
