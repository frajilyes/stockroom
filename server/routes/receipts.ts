import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { assertSiteAccess, requireAuth, requireRole } from '../middleware/auth.js';
import { notFound, unprocessable } from '../middleware/errors.js';
import { recordMovement } from '../services/ledger.js';
import { expandSets } from '../services/sets.js';

export const receiptsRouter = Router();

const poSchema = z.object({
  reference: z.string().min(1).max(40),
  supplierId: z.string().uuid(),
  siteId: z.string().uuid(),
  note: z.string().max(500).optional(),
  lines: z.array(z.object({
    skuId: z.string().uuid(),
    quantityOrdered: z.number().positive(),
  })).min(1),
});

receiptsRouter.post(
  '/purchase-orders',
  requireAuth,
  requireRole('GODOWN_INCHARGE', 'MERCHANDISER', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = poSchema.parse(req.body);
      const { companyId, userId } = req.user!;

      const [site, supplier] = await Promise.all([
        prisma.site.findFirst({ where: { id: body.siteId, companyId } }),
        prisma.supplier.findFirst({ where: { id: body.supplierId, companyId } }),
      ]);
      if (!site) throw notFound('Site');
      if (!supplier) throw notFound('Supplier');

      const order = await prisma.purchaseOrder.create({
        data: {
          companyId,
          reference: body.reference,
          supplierId: body.supplierId,
          siteId: body.siteId,
          status: 'SENT',
          note: body.note,
          createdById: userId,
          lines: { create: body.lines.map((l) => ({ skuId: l.skuId, quantityOrdered: l.quantityOrdered })) },
        },
        include: { lines: { include: { sku: { select: { code: true } } } } },
      });

      res.status(201).json({
        id: order.id,
        reference: order.reference,
        status: order.status,
        lines: order.lines.map((l) => ({
          id: l.id, sku: l.sku.code, quantityOrdered: Number(l.quantityOrdered),
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);

const receiptSchema = z.object({
  reference: z.string().min(1).max(40),
  siteId: z.string().uuid(),
  purchaseOrderId: z.string().uuid().optional(),
  challanNo: z.string().max(40).optional(),
  seasonId: z.string().uuid().optional(),
  occurredAt: z.coerce.date().optional(),
  note: z.string().max(500).optional(),
  lines: z.array(z.union([
    z.object({ skuId: z.string().uuid(), quantity: z.number().positive() }),
    z.object({
      styleColorId: z.string().uuid(),
      sets: z.number().int().positive(),
      setDefinitionId: z.string().uuid().optional(),
    }),
  ])).min(1),
});

receiptsRouter.post(
  '/receipts',
  requireAuth,
  requireRole('GODOWN_INCHARGE', 'STORE_MANAGER', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = receiptSchema.parse(req.body);
      const { companyId, userId } = req.user!;
      assertSiteAccess(req, body.siteId);

      const site = await prisma.site.findFirst({ where: { id: body.siteId, companyId } });
      if (!site) throw notFound('Site');

      const expanded: { skuId: string; quantity: number; fromSets?: number }[] = [];
      for (const line of body.lines) {
        if ('skuId' in line) {
          expanded.push({ skuId: line.skuId, quantity: line.quantity });
        } else {
          const pieces = await expandSets(prisma, {
            companyId,
            styleColorId: line.styleColorId,
            sets: line.sets,
            setDefinitionId: line.setDefinitionId,
          });
          for (const p of pieces) {
            expanded.push({ skuId: p.skuId, quantity: p.quantity, fromSets: line.sets });
          }
        }
      }

      const merged = new Map<string, { skuId: string; quantity: number; fromSets?: number }>();
      for (const line of expanded) {
        const current = merged.get(line.skuId);
        if (current) current.quantity += line.quantity;
        else merged.set(line.skuId, { ...line });
      }
      const lines = [...merged.values()];

      const skus = await prisma.sku.findMany({
        where: { id: { in: lines.map((l) => l.skuId) }, companyId },
        select: { id: true, code: true },
      });
      if (skus.length !== lines.length) throw notFound('SKU');

      let orderLines: { id: string; skuId: string; remaining: number }[] = [];
      if (body.purchaseOrderId) {
        const order = await prisma.purchaseOrder.findFirst({
          where: { id: body.purchaseOrderId, companyId },
          include: {
            lines: { include: { receiptLines: { select: { quantityReceived: true } } } },
          },
        });
        if (!order) throw notFound('Purchase order');
        if (order.siteId !== body.siteId) {
          throw unprocessable('The purchase order is for another site.');
        }
        if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
          throw unprocessable(`Purchase order ${order.reference} is already ${order.status.toLowerCase()}.`);
        }

        orderLines = order.lines.map((l) => ({
          id: l.id,
          skuId: l.skuId,
          remaining:
            Number(l.quantityOrdered) -
            l.receiptLines.reduce((n, r) => n + Number(r.quantityReceived), 0),
        }));

        for (const line of lines) {
          const ordered = orderLines.find((o) => o.skuId === line.skuId);
          const sku = skus.find((s) => s.id === line.skuId)!;
          if (!ordered) {
            throw unprocessable(`${sku.code} is not on the purchase order (R16).`);
          }
          if (line.quantity > ordered.remaining) {
            throw unprocessable(
              `${sku.code}: ${line.quantity} received for ${ordered.remaining} ` +
                'still to deliver. Receiving more than ordered is refused (R16).',
            );
          }
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const receipt = await tx.receipt.create({
          data: {
            companyId,
            reference: body.reference,
            siteId: body.siteId,
            purchaseOrderId: body.purchaseOrderId,
            challanNo: body.challanNo,
            seasonId: body.seasonId,
            status: 'VALIDATED',
            validatedAt: new Date(),
            createdById: userId,
            note: body.note,
            lines: {
              create: lines.map((l) => ({
                skuId: l.skuId,
                quantityReceived: l.quantity,
                setsReceived: l.fromSets ?? null,
                purchaseOrderLineId: orderLines.find((o) => o.skuId === l.skuId)?.id,
              })),
            },
          },
        });

        const movementIds: bigint[] = [];
        for (const line of lines) {
          movementIds.push(
            await recordMovement(tx, {
              skuId: line.skuId,
              siteId: body.siteId,
              kind: 'RECEIPT',
              quantity: line.quantity,
              documentRef: body.reference,
              note: body.challanNo ? `Challan ${body.challanNo}` : null,
              occurredAt: body.occurredAt ?? null,
              userId,
            }),
          );
        }

        if (body.purchaseOrderId) {
          const stillOpen = orderLines.some((o) => {
            const received = lines.find((l) => l.skuId === o.skuId)?.quantity ?? 0;
            return o.remaining - received > 0;
          });
          await tx.purchaseOrder.update({
            where: { id: body.purchaseOrderId },
            data: { status: stillOpen ? 'PART_RECEIVED' : 'CLOSED' },
          });
        }

        return { receipt, movementIds };
      });

      res.status(201).json({
        id: result.receipt.id,
        reference: result.receipt.reference,
        site: site.code,
        pieces: lines.reduce((n, l) => n + l.quantity, 0),
        lines: lines.map((l) => ({
          sku: skus.find((s) => s.id === l.skuId)!.code,
          quantity: l.quantity,
          fromSets: l.fromSets ?? null,
        })),
        movements: result.movementIds.map(Number),
      });
    } catch (error) {
      next(error);
    }
  },
);
