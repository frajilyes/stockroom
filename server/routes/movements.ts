import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { assertSiteAccess, requireAuth, requireRole } from '../middleware/auth.js';
import { notFound, unprocessable } from '../middleware/errors.js';
import { recordMovement, reverseMovement, stockNow } from '../services/ledger.js';
import { assertAdjustmentAllowed } from '../services/rules.js';
import { announceStockChange } from '../realtime.js';

export const movementsRouter = Router();

const REASONS = [
  'DAMAGED', 'STAINED', 'THEFT_SUSPECTED', 'MISCOUNT', 'FOUND', 'SAMPLE', 'OTHER',
] as const;

const createSchema = z.object({
  skuId: z.string().uuid(),
  siteId: z.string().uuid(),
  kind: z.enum(['SOLD', 'COUNT_ADJUSTMENT']),
  quantity: z.number().refine((n) => n !== 0, 'A zero quantity is not a movement.'),
  reason: z.enum(REASONS).optional(),
  note: z.string().max(500).optional(),
  documentRef: z.string().max(60).optional(),
  occurredAt: z.coerce.date().optional(),
});

movementsRouter.post(
  '/movements',
  requireAuth,
  requireRole('STORE_STAFF', 'STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = createSchema.parse(req.body);
      const { companyId, userId, role } = req.user!;
      assertSiteAccess(req, body.siteId);

      const sku = await prisma.sku.findFirst({
        where: { id: body.skuId, companyId },
        include: { styleColor: { select: { mrp: true } } },
      });
      if (!sku) throw notFound('SKU');

      if (body.kind === 'SOLD' && body.quantity > 0) {
        throw unprocessable(
          'A sale takes stock out: the quantity must be negative (e.g. -3).',
        );
      }

      if (body.kind === 'COUNT_ADJUSTMENT') {
        if (!body.reason) {
          throw unprocessable('An adjustment requires a reason (rule 9).');
        }
        if (body.reason === 'OTHER' && !body.note) {
          throw unprocessable('Reason "OTHER" requires a note (rule 9).');
        }
        if (!['STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'].includes(role)) {
          throw unprocessable('Sales staff cannot enter adjustments.');
        }
        assertAdjustmentAllowed(
          role, body.quantity, sku.styleColor.mrp ? Number(sku.styleColor.mrp) : null,
        );
      }

      const id = await recordMovement(prisma, {
        skuId: body.skuId,
        siteId: body.siteId,
        kind: body.kind,
        quantity: body.quantity,
        reason: body.reason ?? null,
        note: body.note ?? null,
        documentRef: body.documentRef ?? null,
        occurredAt: body.occurredAt ?? null,
        userId,
      });

      announceStockChange(companyId, [{ skuId: body.skuId, siteId: body.siteId }], body.kind);

      res.status(201).json({
        id: Number(id),
        skuId: body.skuId,
        siteId: body.siteId,
        kind: body.kind,
        quantity: body.quantity,
        stockOnHand: await stockNow(prisma, body.skuId, body.siteId),
      });
    } catch (error) {
      next(error);
    }
  },
);

const reverseSchema = z.object({ note: z.string().max(500).optional() });

movementsRouter.post(
  '/movements/:id/reverse',
  requireAuth,
  requireRole('STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const { note } = reverseSchema.parse(req.body ?? {});
      const { companyId, userId } = req.user!;
      const movementId = BigInt(req.params.id);

      const movement = await prisma.stockMovement.findFirst({
        where: { id: movementId, companyId },
        select: { id: true, siteId: true, skuId: true },
      });
      if (!movement) throw notFound('Movement');
      assertSiteAccess(req, movement.siteId);

      const id = await reverseMovement(prisma, movementId, note ?? null, userId);

      announceStockChange(
        companyId, [{ skuId: movement.skuId, siteId: movement.siteId }], 'CORRECTION',
      );

      res.status(201).json({
        id: Number(id),
        reverses: Number(movementId),
        stockOnHand: await stockNow(prisma, movement.skuId, movement.siteId),
      });
    } catch (error) {
      next(error);
    }
  },
);

const listSchema = z.object({
  skuId: z.string().uuid().optional(),
  siteId: z.string().uuid().optional(),
  kind: z.string().optional(),
  documentRef: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

movementsRouter.get('/movements', requireAuth, async (req, res, next) => {
  try {
    const q = listSchema.parse(req.query);
    const { companyId } = req.user!;

    const movements = await prisma.stockMovement.findMany({
      where: {
        companyId,
        ...(q.skuId ? { skuId: q.skuId } : {}),
        ...(q.siteId ? { siteId: q.siteId } : {}),
        ...(q.kind ? { kind: q.kind as never } : {}),
        ...(q.documentRef ? { documentRef: q.documentRef } : {}),
      },
      include: {
        sku: { select: { code: true } },
        site: { select: { code: true } },
        recordedBy: { select: { fullName: true } },
      },
      orderBy: { id: 'desc' },
      take: q.limit,
    });

    res.json({
      count: movements.length,
      movements: movements.map((m) => ({
        id: Number(m.id),
        occurredAt: m.occurredAt,
        recordedAt: m.recordedAt,
        sku: m.sku.code,
        site: m.site.code,
        kind: m.kind,
        quantity: Number(m.quantity),
        reason: m.reason,
        documentRef: m.documentRef,
        note: m.note,
        reversesId: m.reversesId ? Number(m.reversesId) : null,
        recordedBy: m.recordedBy?.fullName ?? null,
      })),
    });
  } catch (error) {
    next(error);
  }
});
