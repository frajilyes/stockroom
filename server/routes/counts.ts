import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { assertSiteAccess, requireAuth, requireRole } from '../middleware/auth.js';
import { HttpError, notFound, unprocessable } from '../middleware/errors.js';
import { recordMovement, stockNow } from '../services/ledger.js';
import { announceStockChange } from '../realtime.js';
import { assertCountApprovalAllowed } from '../services/rules.js';

export const countsRouter = Router();

const REASONS = [
  'DAMAGED', 'STAINED', 'THEFT_SUSPECTED', 'MISCOUNT', 'FOUND', 'SAMPLE', 'OTHER',
] as const;

const createSchema = z.object({
  reference: z.string().min(1).max(40),
  siteId: z.string().uuid(),
  rackId: z.string().uuid().optional(),
  note: z.string().max(500).optional(),
  lines: z.array(z.object({
    skuId: z.string().uuid(),
    countedQuantity: z.number().min(0),
  })).min(1),
});

countsRouter.post(
  '/counts',
  requireAuth,
  requireRole('STORE_STAFF', 'STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = createSchema.parse(req.body);
      const { companyId, userId } = req.user!;
      assertSiteAccess(req, body.siteId);

      const site = await prisma.site.findFirst({ where: { id: body.siteId, companyId } });
      if (!site) throw notFound('Site');

      if (body.rackId) {
        const rack = await prisma.rack.findFirst({
          where: { id: body.rackId, siteId: body.siteId },
        });
        if (!rack) throw notFound('Rack');
      }

      const skuIds = [...new Set(body.lines.map((l) => l.skuId))];
      if (skuIds.length !== body.lines.length) {
        throw unprocessable('A SKU can only appear once in a count.');
      }
      const skus = await prisma.sku.findMany({
        where: { id: { in: skuIds }, companyId },
        select: { id: true, code: true },
      });
      if (skus.length !== skuIds.length) throw notFound('SKU');

      const lines: { skuId: string; countedQuantity: number; systemQuantity: number }[] = [];
      for (const line of body.lines) {
        lines.push({
          skuId: line.skuId,
          countedQuantity: line.countedQuantity,
          systemQuantity: await stockNow(prisma, line.skuId, body.siteId),
        });
      }

      const differences = lines.filter((l) => l.countedQuantity !== l.systemQuantity);
      const status = differences.length > 0 ? 'PENDING' : 'MATCHED';

      const count = await prisma.stockCount.create({
        data: {
          companyId,
          reference: body.reference,
          siteId: body.siteId,
          rackId: body.rackId,
          status,
          createdById: userId,
          note: body.note,
          lines: {
            create: lines.map((l) => ({
              skuId: l.skuId,
              countedQuantity: l.countedQuantity,
              systemQuantity: l.systemQuantity,
            })),
          },
        },
      });

      res.status(201).json({
        id: count.id,
        reference: count.reference,
        site: site.code,
        status: count.status,
        approvalRequired: count.status === 'PENDING',
        countedAt: count.countedAt,
        lines: body.lines.map((l) => ({
          sku: skus.find((s) => s.id === l.skuId)!.code,
          countedQuantity: l.countedQuantity,
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);

countsRouter.get(
  '/counts/:id',
  requireAuth,
  requireRole('STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR', 'VIEWER'),
  async (req, res, next) => {
    try {
      const { companyId } = req.user!;
      const count = await prisma.stockCount.findFirst({
        where: { id: req.params.id, companyId },
        include: {
          site: { select: { code: true } },
          rack: { select: { code: true } },
          lines: { include: { sku: { select: { code: true } } } },
        },
      });
      if (!count) throw notFound('Count');

      const lines = count.lines.map((l) => ({
        skuId: l.skuId,
        sku: l.sku.code,
        countedQuantity: Number(l.countedQuantity),
        systemQuantity: Number(l.systemQuantity),
        difference: Number(l.countedQuantity) - Number(l.systemQuantity),
        reason: l.reason,
      }));

      res.json({
        id: count.id,
        reference: count.reference,
        site: count.site.code,
        rack: count.rack?.code ?? null,
        status: count.status,
        approvalRequired: count.status === 'PENDING',
        countedAt: count.countedAt,
        approvedAt: count.approvedAt,
        totalDifference: lines.reduce((n, l) => n + Math.abs(l.difference), 0),
        lines,
      });
    } catch (error) {
      next(error);
    }
  },
);

const approveSchema = z.object({
  note: z.string().max(500).optional(),
  lines: z.array(z.object({
    skuId: z.string().uuid(),
    reason: z.enum(REASONS),
    note: z.string().max(500).optional(),
  })).default([]),
});

countsRouter.post(
  '/counts/:id/approve',
  requireAuth,
  requireRole('STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = approveSchema.parse(req.body ?? {});
      const { companyId, userId, role } = req.user!;

      const count = await prisma.stockCount.findFirst({
        where: { id: req.params.id, companyId },
        include: {
          site: { select: { id: true, code: true } },
          lines: { include: { sku: { select: { code: true } } } },
        },
      });
      if (!count) throw notFound('Count');

      if (role === 'STORE_MANAGER') assertSiteAccess(req, count.site.id);

      if (count.status === 'APPROVED') {
        throw new HttpError(
          409,
          `Count ${count.reference} is already approved: it cannot be approved twice.`,
        );
      }

      const differences = count.lines
        .map((l) => ({
          lineId: l.id,
          skuId: l.skuId,
          code: l.sku.code,
          difference: Number(l.countedQuantity) - Number(l.systemQuantity),
        }))
        .filter((l) => l.difference !== 0);

      if (count.status === 'MATCHED' || differences.length === 0) {
        throw unprocessable(
          `Count ${count.reference} matches the system figure: there is no difference ` +
            'to approve and no adjustment to post.',
        );
      }

      const totalDifference = differences.reduce((n, l) => n + Math.abs(l.difference), 0);
      assertCountApprovalAllowed(role, totalDifference);

      for (const d of differences) {
        const given = body.lines.find((l) => l.skuId === d.skuId);
        if (!given) {
          throw unprocessable(
            `${d.code}: difference of ${d.difference} piece(s) without a reason. ` +
              'Every difference needs a reason (R25, rule 9).',
          );
        }
        if (given.reason === 'OTHER' && !given.note) {
          throw unprocessable(`${d.code}: reason "OTHER" requires a note (rule 9).`);
        }
      }

      const movementIds = await prisma.$transaction(async (tx) => {
        await tx.stockCount.update({
          where: { id: count.id },
          data: {
            status: 'APPROVED',
            approvedAt: new Date(),
            approvedById: userId,
            note: body.note ?? count.note,
          },
        });

        const ids: bigint[] = [];
        for (const d of differences) {
          const given = body.lines.find((l) => l.skuId === d.skuId)!;
          ids.push(
            await recordMovement(tx, {
              skuId: d.skuId,
              siteId: count.site.id,
              kind: 'COUNT_ADJUSTMENT',
              quantity: d.difference,
              reason: given.reason,
              note: given.note ?? null,
              documentRef: count.reference,
              userId,
            }),
          );
          await tx.stockCountLine.update({
            where: { id: d.lineId },
            data: { reason: given.reason, note: given.note },
          });
        }

        return ids;
      });

      announceStockChange(
        companyId,
        differences.map((d) => ({ skuId: d.skuId, siteId: count.site.id })),
        'COUNT_ADJUSTMENT',
      );

      res.json({
        id: count.id,
        reference: count.reference,
        status: 'APPROVED',
        site: count.site.code,
        totalDifference,
        adjustments: differences.map((d, i) => ({
          sku: d.code,
          difference: d.difference,
          reason: body.lines.find((l) => l.skuId === d.skuId)!.reason,
          movementId: Number(movementIds[i]),
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);
