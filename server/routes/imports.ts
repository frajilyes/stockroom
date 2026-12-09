import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { env } from '../env.js';
import { stockLoadQueue } from '../jobs/queue.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { HttpError, notFound } from '../middleware/errors.js';
import { DEFAULT_STOCK_FILE, OUTCOME_LABEL, reportCsv, type Outcome } from '../services/stock-load.js';

export const importsRouter = Router();

const admin = [requireAuth, requireRole('ADMINISTRATOR')];

function queueOrFail() {
  if (!env.redisUrl) throw new HttpError(503, 'File de taches indisponible : REDIS_URL non configure');
  return stockLoadQueue();
}

importsRouter.post('/imports/stock-dump', ...admin, async (req, res, next) => {
  try {
    const company = await prisma.company.findUnique({ where: { id: req.user!.companyId } });
    if (company?.code !== 'KASHVI') throw new HttpError(403, 'Ce fichier appartient a une autre entreprise');
    const job = await queueOrFail().add('load-stock-dump', {
      file: DEFAULT_STOCK_FILE,
      requestedBy: req.user!.userId,
    });
    res.status(202).json({ jobId: job.id, file: DEFAULT_STOCK_FILE, status: 'waiting' });
  } catch (error) {
    next(error);
  }
});

importsRouter.get('/imports/jobs/:jobId', ...admin, async (req, res, next) => {
  try {
    const queue = queueOrFail();
    const job = await queue.getJob(String(req.params.jobId));
    if (!job) throw notFound('Tache');
    const { logs } = await queue.getJobLogs(job.id!);
    res.json({
      jobId: job.id,
      state: await job.getState(),
      progress: job.progress,
      attemptsMade: job.attemptsMade,
      failedReason: job.failedReason ?? null,
      logs,
      result: job.returnvalue ?? null,
    });
  } catch (error) {
    next(error);
  }
});

importsRouter.get('/imports', ...admin, async (req, res, next) => {
  try {
    const batches = await prisma.importBatch.findMany({
      where: { companyId: req.user!.companyId },
      orderBy: { startedAt: 'desc' },
      select: {
        id: true, fileName: true, fileHash: true, status: true, rowCount: true,
        loadedCount: true, fixedCount: true, skippedCount: true,
        startedAt: true, finishedAt: true, summary: true,
      },
    });
    res.json(batches);
  } catch (error) {
    next(error);
  }
});

const rowsQuery = z.object({
  outcome: z.enum(['LOADED', 'FIXED', 'SKIPPED']).optional(),
  format: z.enum(['json', 'csv']).default('json'),
});

importsRouter.get('/imports/:id/rows', ...admin, async (req, res, next) => {
  try {
    const q = rowsQuery.parse(req.query);
    const batch = await prisma.importBatch.findFirst({
      where: { id: String(req.params.id), companyId: req.user!.companyId },
    });
    if (!batch) throw notFound('Chargement');

    const rows = await prisma.importRow.findMany({
      where: { importBatchId: batch.id, ...(q.outcome ? { outcome: q.outcome } : {}) },
      orderBy: { rowNumber: 'asc' },
      select: { rowNumber: true, outcome: true, messages: true, raw: true, sku: { select: { code: true } } },
    });

    if (q.format === 'csv') {
      const summary = (batch.summary ?? {}) as { columns?: string[] };
      const columns = summary.columns ?? Object.keys((rows[0]?.raw as object) ?? {});
      const csv = reportCsv(columns, rows.map((r) => ({
        rowNumber: r.rowNumber,
        outcome: r.outcome as Outcome,
        skuCode: r.sku?.code ?? null,
        messages: r.messages,
        raw: r.raw as Record<string, unknown>,
      })));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="rapport-${batch.fileName.replace(/\.[^.]+$/, '')}.csv"`);
      return res.send(csv);
    }

    res.json({
      batch: {
        id: batch.id, fileName: batch.fileName, rowCount: batch.rowCount,
        loaded: batch.loadedCount, fixed: batch.fixedCount, skipped: batch.skippedCount,
      },
      rows: rows.map((r) => ({
        rowNumber: r.rowNumber,
        status: OUTCOME_LABEL[r.outcome as Outcome],
        outcome: r.outcome,
        sku: r.sku?.code ?? null,
        messages: r.messages,
        raw: r.raw,
      })),
    });
  } catch (error) {
    next(error);
  }
});
