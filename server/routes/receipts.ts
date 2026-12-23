import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import type { Prisma } from '../../prisma/generated/client/client.js';
import { assertSiteAccess, requireAuth, requireRole } from '../middleware/auth.js';
import { notFound, unprocessable } from '../middleware/errors.js';
import { recordMovement } from '../services/ledger.js';
import { announceStockChange } from '../realtime.js';
import { expandSets } from '../services/sets.js';

export const receiptsRouter = Router();

/* Purchase orders (R14 to R16, acceptance 5) -- see docs/purchase-orders.md.
   R15: a delivery in parts is normal, the order stays open for the rest.
   R16: the total received on a line never passes the quantity ordered. */

const orderLineSelect = {
  id: true,
  quantityOrdered: true,
  quantityReceived: true,
  sku: { select: { id: true, code: true } },
} satisfies Prisma.PurchaseOrderLineSelect;

type OrderLineRow = {
  id: string;
  quantityOrdered: Prisma.Decimal;
  quantityReceived: Prisma.Decimal;
  sku: { id: string; code: string };
};

function lineView(line: OrderLineRow) {
  const ordered = Number(line.quantityOrdered);
  const received = Number(line.quantityReceived);
  return {
    id: line.id,
    skuId: line.sku.id,
    sku: line.sku.code,
    quantityOrdered: ordered,
    quantityReceived: received,
    quantityOpen: ordered - received,
  };
}

function orderView(order: {
  id: string;
  reference: string;
  status: string;
  orderedAt: Date;
  note: string | null;
  supplier: { code: string; name: string };
  site: { code: string; name: string };
  lines: OrderLineRow[];
}) {
  const lines = order.lines.map(lineView);
  const total = (pick: (l: ReturnType<typeof lineView>) => number) =>
    lines.reduce((n, l) => n + pick(l), 0);

  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    orderedAt: order.orderedAt,
    supplier: { code: order.supplier.code, name: order.supplier.name },
    site: { code: order.site.code, name: order.site.name },
    note: order.note,
    totals: {
      ordered: total((l) => l.quantityOrdered),
      received: total((l) => l.quantityReceived),
      open: total((l) => l.quantityOpen),
    },
    lines,
  };
}

const orderInclude = {
  supplier: { select: { code: true, name: true } },
  site: { select: { code: true, name: true } },
  lines: { select: orderLineSelect, orderBy: { sku: { code: 'asc' } } },
} satisfies Prisma.PurchaseOrderInclude;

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

      const skuIds = [...new Set(body.lines.map((l) => l.skuId))];
      if (skuIds.length !== body.lines.length) {
        throw unprocessable('The same SKU appears twice on the order. Order it once.');
      }
      const known = await prisma.sku.count({ where: { id: { in: skuIds }, companyId } });
      if (known !== skuIds.length) throw notFound('SKU');

      const order = await prisma.purchaseOrder.create({
        data: {
          companyId,
          reference: body.reference,
          supplierId: body.supplierId,
          siteId: body.siteId,
          status: 'SENT',
          note: body.note,
          createdById: userId,
          lines: {
            create: body.lines.map((l) => ({
              skuId: l.skuId,
              quantityOrdered: l.quantityOrdered,
            })),
          },
        },
        include: orderInclude,
      });

      res.status(201).json(orderView(order));
    } catch (error) {
      next(error);
    }
  },
);

const orderListSchema = z.object({
  siteId: z.string().uuid().optional(),
  status: z.enum(['DRAFT', 'SENT', 'PART_RECEIVED', 'CLOSED', 'CANCELLED']).optional(),
  open: z.enum(['true', 'false']).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

receiptsRouter.get('/purchase-orders', requireAuth, async (req, res, next) => {
  try {
    const query = orderListSchema.parse(req.query);
    const { companyId } = req.user!;

    const orders = await prisma.purchaseOrder.findMany({
      where: {
        companyId,
        siteId: query.siteId,
        status: query.open === 'true' ? { in: ['SENT', 'PART_RECEIVED'] } : query.status,
      },
      include: orderInclude,
      orderBy: { orderedAt: 'desc' },
      take: query.limit,
    });

    res.json({ count: orders.length, orders: orders.map(orderView) });
  } catch (error) {
    next(error);
  }
});

receiptsRouter.get('/purchase-orders/:id', requireAuth, async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const { companyId } = req.user!;

    const order = await prisma.purchaseOrder.findFirst({
      where: { id, companyId },
      include: orderInclude,
    });
    if (!order) throw notFound('Purchase order');

    res.json(orderView(order));
  } catch (error) {
    next(error);
  }
});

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
      const skuCode = (id: string) => skus.find((s) => s.id === id)!.code;

      const result = await prisma.$transaction(async (tx) => {
        /* The purchase order is read, checked and updated inside the
           transaction, behind a lock on the order row: two deliveries booked
           at the same moment queue up instead of each seeing a stale total
           and both passing the R16 check (R13). */
        let orderLines: ReturnType<typeof lineView>[] = [];

        if (body.purchaseOrderId) {
          const locked = await tx.$queryRaw<{ id: string }[]>`
            SELECT id
              FROM purchase_order
             WHERE id = ${body.purchaseOrderId}::uuid
               AND company_id = ${companyId}::uuid
               FOR UPDATE`;
          if (!locked.length) throw notFound('Purchase order');

          // Read after the lock, so the totals are the committed ones.
          const order = await tx.purchaseOrder.findUniqueOrThrow({
            where: { id: body.purchaseOrderId },
            include: orderInclude,
          });

          if (order.siteId !== body.siteId) {
            throw unprocessable(
              `Purchase order ${order.reference} is for site ${order.site.code}, ` +
                `not ${site.code}.`,
            );
          }
          if (order.status === 'CLOSED' || order.status === 'CANCELLED') {
            throw unprocessable(
              `Purchase order ${order.reference} is already ` +
                `${order.status.toLowerCase().replace('_', ' ')}: it takes no more ` +
                'deliveries (R15).',
            );
          }

          orderLines = order.lines.map(lineView);

          for (const line of lines) {
            const ordered = orderLines.find((o) => o.skuId === line.skuId);
            if (!ordered) {
              throw unprocessable(
                `${skuCode(line.skuId)} is not on purchase order ${order.reference}: ` +
                  'nothing was ordered, so nothing can be received against it (R16).',
              );
            }
            if (line.quantity > ordered.quantityOpen) {
              throw unprocessable(
                `${skuCode(line.skuId)}: ${line.quantity} received against ` +
                  `${ordered.quantityOpen} still open on ${order.reference} ` +
                  `(${ordered.quantityReceived} of ${ordered.quantityOrdered} already ` +
                  'delivered). Receiving more than was ordered is refused (R16).',
              );
            }
          }
        }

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

        let orderAfter: ReturnType<typeof orderView> | null = null;
        if (body.purchaseOrderId) {
          /* The delivered pieces are added to the order line (R15). The
             constraint purchase_order_line_not_over_received refuses the row
             if the total ever passes the quantity ordered (R16). */
          for (const line of lines) {
            const ordered = orderLines.find((o) => o.skuId === line.skuId)!;
            await tx.purchaseOrderLine.update({
              where: { id: ordered.id },
              data: { quantityReceived: { increment: line.quantity } },
            });
          }

          /* The order was read under the lock, so the open quantity after
             this delivery is known without reading it again: still open on
             any line means the order stays PART_RECEIVED (R15). */
          const stillOpen = orderLines.some((o) => {
            const received = lines.find((l) => l.skuId === o.skuId)?.quantity ?? 0;
            // Rounded to the 3 decimals the column stores, so a float residue
            // cannot leave an order open on 0.0000000001 piece.
            return Math.round((o.quantityOpen - received) * 1000) > 0;
          });

          const updated = await tx.purchaseOrder.update({
            where: { id: body.purchaseOrderId },
            data: { status: stillOpen ? 'PART_RECEIVED' : 'CLOSED' },
            include: orderInclude,
          });
          orderAfter = orderView(updated);
        }

        return { receipt, movementIds, orderAfter };
      });

      announceStockChange(
        companyId,
        lines.map((l) => ({ skuId: l.skuId, siteId: body.siteId })),
        'RECEIPT',
      );

      res.status(201).json({
        id: result.receipt.id,
        reference: result.receipt.reference,
        site: site.code,
        challanNo: result.receipt.challanNo,
        pieces: lines.reduce((n, l) => n + l.quantity, 0),
        lines: lines.map((l) => ({
          sku: skuCode(l.skuId),
          quantity: l.quantity,
          fromSets: l.fromSets ?? null,
        })),
        movements: result.movementIds.map(Number),
        purchaseOrder: result.orderAfter && {
          id: result.orderAfter.id,
          reference: result.orderAfter.reference,
          status: result.orderAfter.status,
          totals: result.orderAfter.totals,
          lines: result.orderAfter.lines
            .filter((l) => lines.some((r) => r.skuId === l.skuId))
            .map((l) => ({
              sku: l.sku,
              quantityOrdered: l.quantityOrdered,
              quantityReceived: l.quantityReceived,
              quantityOpen: l.quantityOpen,
            })),
        },
      });
    } catch (error) {
      next(error);
    }
  },
);
