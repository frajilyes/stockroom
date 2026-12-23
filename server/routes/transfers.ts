import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import type { Prisma } from '../../prisma/generated/client/client.js';
import { assertSiteAccess, requireAuth, requireRole } from '../middleware/auth.js';
import { HttpError, notFound, unprocessable } from '../middleware/errors.js';
import { recordMovement } from '../services/ledger.js';
import { announceStockChange } from '../realtime.js';
import { expandSets } from '../services/sets.js';
import { assertTransferRouteAllowed, shortfallNeedsNote } from '../services/rules.js';

export const transfersRouter = Router();

type Tx = Prisma.TransactionClient;

const transferInclude = {
  fromSite: { select: { id: true, code: true, kind: true } },
  toSite: { select: { id: true, code: true, kind: true } },
  lines: { include: { sku: { select: { code: true } } } },
} satisfies Prisma.TransferInclude;

async function writeDispatchMovements(
  tx: Tx,
  input: {
    lines: { skuId: string; quantity: number }[];
    fromSiteId: string;
    reference: string;
    occurredAt: Date | null;
    userId: string | null;
  },
) {
  for (const line of input.lines) {
    await recordMovement(tx, {
      skuId: line.skuId,
      siteId: input.fromSiteId,
      kind: 'TRANSFER_OUT',
      quantity: -line.quantity,
      documentRef: input.reference,
      occurredAt: input.occurredAt,
      userId: input.userId,
    });
  }
}

const dispatchSchema = z.object({
  reference: z.string().min(1).max(40),
  fromSiteId: z.string().uuid(),
  toSiteId: z.string().uuid(),
  vehicleNo: z.string().max(30).optional(),
  occurredAt: z.coerce.date().optional(),
  note: z.string().max(500).optional(),
  draft: z.boolean().default(false),
  lines: z.array(z.union([
    z.object({ skuId: z.string().uuid(), quantitySent: z.number().positive() }),
    z.object({
      styleColorId: z.string().uuid(),
      sets: z.number().int().positive(),
      setDefinitionId: z.string().uuid().optional(),
    }),
  ])).min(1),
});

transfersRouter.post(
  '/transfers',
  requireAuth,
  requireRole('GODOWN_INCHARGE', 'STORE_MANAGER', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = dispatchSchema.parse(req.body);
      const { companyId, userId } = req.user!;
      assertSiteAccess(req, body.fromSiteId);

      if (body.fromSiteId === body.toSiteId) {
        throw unprocessable('Origin and destination are the same.');
      }

      const [from, to] = await Promise.all([
        prisma.site.findFirst({ where: { id: body.fromSiteId, companyId } }),
        prisma.site.findFirst({ where: { id: body.toSiteId, companyId } }),
      ]);
      if (!from || !to) throw notFound('Site');
      assertTransferRouteAllowed(from.kind, to.kind);

      const expanded: { skuId: string; quantity: number; fromSets?: number }[] = [];
      for (const line of body.lines) {
        if ('skuId' in line) {
          expanded.push({ skuId: line.skuId, quantity: line.quantitySent });
        } else {
          const pieces = await expandSets(prisma, {
            companyId, styleColorId: line.styleColorId,
            sets: line.sets, setDefinitionId: line.setDefinitionId,
          });
          for (const p of pieces) {
            expanded.push({ skuId: p.skuId, quantity: p.quantity, fromSets: line.sets });
          }
        }
      }

      const merged = new Map<string, { skuId: string; quantity: number; fromSets?: number }>();
      for (const l of expanded) {
        const current = merged.get(l.skuId);
        if (current) current.quantity += l.quantity;
        else merged.set(l.skuId, { ...l });
      }
      const lines = [...merged.values()];

      const skus = await prisma.sku.findMany({
        where: { id: { in: lines.map((l) => l.skuId) }, companyId },
        select: { id: true, code: true },
      });
      if (skus.length !== lines.length) throw notFound('SKU');

      const dispatchedAt = body.occurredAt ?? new Date();

      const transfer = await prisma.$transaction(async (tx) => {
        const created = await tx.transfer.create({
          data: {
            companyId,
            reference: body.reference,
            fromSiteId: body.fromSiteId,
            toSiteId: body.toSiteId,
            vehicleNo: body.vehicleNo,
            status: body.draft ? 'DRAFT' : 'DISPATCHED',
            dispatchedAt: body.draft ? null : dispatchedAt,
            createdById: userId,
            note: body.note,
            lines: {
              create: lines.map((l) => ({
                skuId: l.skuId, quantitySent: l.quantity, setsSent: l.fromSets ?? null,
              })),
            },
          },
        });

        if (!body.draft) {
          await writeDispatchMovements(tx, {
            lines,
            fromSiteId: body.fromSiteId,
            reference: body.reference,
            occurredAt: body.occurredAt ?? null,
            userId,
          });
        }

        return created;
      });

      if (!body.draft) {
        announceStockChange(
          companyId,
          lines.map((l) => ({ skuId: l.skuId, siteId: body.fromSiteId })),
          'TRANSFER_OUT',
        );
      }

      const pieces = lines.reduce((n, l) => n + l.quantity, 0);

      res.status(201).json({
        id: transfer.id,
        reference: transfer.reference,
        status: transfer.status,
        from: from.code,
        to: to.code,
        vehicleNo: transfer.vehicleNo,
        dispatchedAt: transfer.dispatchedAt,
        pieces,
        inTransit: transfer.status === 'DISPATCHED' ? pieces : 0,
        lines: lines.map((l) => ({
          sku: skus.find((s) => s.id === l.skuId)!.code,
          quantitySent: l.quantity,
          fromSets: l.fromSets ?? null,
        })),
      });
    } catch (error) {
      next(error);
    }
  },
);

const dispatchDraftSchema = z.object({
  occurredAt: z.coerce.date().optional(),
  vehicleNo: z.string().max(30).optional(),
});

transfersRouter.post(
  '/transfers/:id/dispatch',
  requireAuth,
  requireRole('GODOWN_INCHARGE', 'STORE_MANAGER', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = dispatchDraftSchema.parse(req.body ?? {});
      const id = z.string().uuid().parse(req.params.id);
      const { companyId, userId } = req.user!;

      const transfer = await prisma.transfer.findFirst({
        where: { id, companyId },
        include: transferInclude,
      });
      if (!transfer) throw notFound('Transfer');
      assertSiteAccess(req, transfer.fromSite.id);

      if (transfer.status !== 'DRAFT') {
        throw new HttpError(
          409,
          `Transfer ${transfer.reference} is already ${transfer.status.toLowerCase()}: ` +
            'only a draft can be dispatched.',
        );
      }

      const lines = transfer.lines.map((l) => ({
        skuId: l.skuId,
        quantity: Number(l.quantitySent),
        code: l.sku.code,
      }));

      const updated = await prisma.$transaction(async (tx) => {
        await writeDispatchMovements(tx, {
          lines,
          fromSiteId: transfer.fromSiteId,
          reference: transfer.reference,
          occurredAt: body.occurredAt ?? null,
          userId,
        });

        return tx.transfer.update({
          where: { id: transfer.id },
          data: {
            status: 'DISPATCHED',
            dispatchedAt: body.occurredAt ?? new Date(),
            vehicleNo: body.vehicleNo ?? transfer.vehicleNo,
          },
        });
      });

      announceStockChange(
        companyId,
        lines.map((l) => ({ skuId: l.skuId, siteId: transfer.fromSiteId })),
        'TRANSFER_OUT',
      );

      const pieces = lines.reduce((n, l) => n + l.quantity, 0);

      res.json({
        id: updated.id,
        reference: updated.reference,
        status: updated.status,
        from: transfer.fromSite.code,
        to: transfer.toSite.code,
        vehicleNo: updated.vehicleNo,
        dispatchedAt: updated.dispatchedAt,
        pieces,
        inTransit: pieces,
        lines: lines.map((l) => ({ sku: l.code, quantitySent: l.quantity })),
      });
    } catch (error) {
      next(error);
    }
  },
);

const receiveSchema = z.object({
  occurredAt: z.coerce.date().optional(),
  shortfallNote: z.string().max(500).optional(),
  lines: z.array(z.object({
    skuId: z.string().uuid(),
    quantityReceived: z.number().min(0),
  })).min(1),
});

transfersRouter.post(
  '/transfers/:id/receive',
  requireAuth,
  requireRole('STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'),
  async (req, res, next) => {
    try {
      const body = receiveSchema.parse(req.body);
      const id = z.string().uuid().parse(req.params.id);
      const { companyId, userId } = req.user!;

      const transfer = await prisma.transfer.findFirst({
        where: { id, companyId },
        include: transferInclude,
      });
      if (!transfer) throw notFound('Transfer');
      assertSiteAccess(req, transfer.toSite.id);

      if (transfer.status === 'DRAFT') {
        throw unprocessable(
          `Transfer ${transfer.reference} has not been dispatched: nothing has left ` +
            `${transfer.fromSite.code}, so nothing can arrive at ` +
            `${transfer.toSite.code}. Dispatch it first (R18).`,
        );
      }
      if (transfer.status !== 'DISPATCHED') {
        throw new HttpError(
          409,
          `Transfer ${transfer.reference} already processed (status ${transfer.status}): ` +
            'a transfer cannot be received twice.',
        );
      }

      let sent = 0;
      let received = 0;
      const toWrite: { lineId: string; skuId: string; quantity: number; code: string }[] = [];

      for (const line of transfer.lines) {
        const declared = body.lines.find((l) => l.skuId === line.skuId);
        if (!declared) {
          throw unprocessable(
            `${line.sku.code} is on the transfer but missing from the receipt: ` +
              'declare 0 if nothing arrived.',
          );
        }
        if (declared.quantityReceived > Number(line.quantitySent)) {
          throw unprocessable(
            `${line.sku.code}: ${declared.quantityReceived} received for ` +
              `${Number(line.quantitySent)} sent. You cannot receive more than was sent.`,
          );
        }
        sent += Number(line.quantitySent);
        received += declared.quantityReceived;
        toWrite.push({
          lineId: line.id, skuId: line.skuId,
          quantity: declared.quantityReceived, code: line.sku.code,
        });
      }

      const shortfall = sent - received;
      if (shortfallNeedsNote(sent, received) && !body.shortfallNote) {
        throw unprocessable(
          `Shortfall of ${shortfall} piece(s) out of ${sent} sent: above one piece ` +
            'per 50, the manager note is required before closing (rule 5).',
        );
      }

      const updated = await prisma.$transaction(async (tx) => {
        for (const line of toWrite) {
          if (line.quantity > 0) {
            await recordMovement(tx, {
              skuId: line.skuId,
              siteId: transfer.toSite.id,
              kind: 'TRANSFER_IN',
              quantity: line.quantity,
              documentRef: transfer.reference,
              occurredAt: body.occurredAt ?? null,
              userId,
            });
          }
          await tx.transferLine.update({
            where: { id: line.lineId },
            data: { quantityReceived: line.quantity },
          });
        }

        return tx.transfer.update({
          where: { id: transfer.id },
          data: {
            status: 'RECEIVED',
            receivedAt: body.occurredAt ?? new Date(),
            shortfallNote: body.shortfallNote,
          },
        });
      });

      announceStockChange(
        companyId,
        toWrite.filter((l) => l.quantity > 0).map((l) => ({
          skuId: l.skuId, siteId: transfer.toSite.id,
        })),
        'TRANSFER_IN',
      );

      res.json({
        id: updated.id,
        reference: updated.reference,
        status: updated.status,
        from: transfer.fromSite.code,
        to: transfer.toSite.code,
        receivedAt: updated.receivedAt,
        sent,
        received,
        shortfall,
        inTransit: 0,
        shortfallNote: updated.shortfallNote,
        lines: toWrite.map((l) => ({ sku: l.code, quantityReceived: l.quantity })),
      });
    } catch (error) {
      next(error);
    }
  },
);

const listSchema = z.object({
  status: z.enum(['DRAFT', 'DISPATCHED', 'RECEIVED']).optional(),
  siteId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

transfersRouter.get('/transfers', requireAuth, async (req, res, next) => {
  try {
    const query = listSchema.parse(req.query);
    const { companyId } = req.user!;

    const transfers = await prisma.transfer.findMany({
      where: {
        companyId,
        status: query.status,
        ...(query.siteId
          ? { OR: [{ fromSiteId: query.siteId }, { toSiteId: query.siteId }] }
          : {}),
      },
      include: {
        fromSite: { select: { code: true } },
        toSite: { select: { code: true } },
        lines: { select: { quantitySent: true, quantityReceived: true } },
      },
      orderBy: [{ dispatchedAt: 'desc' }, { reference: 'desc' }],
      take: query.limit,
    });

    const rows = transfers.map((t) => {
      const sent = t.lines.reduce((n, l) => n + Number(l.quantitySent), 0);
      const received = t.lines.reduce((n, l) => n + Number(l.quantityReceived ?? 0), 0);
      return {
        id: t.id,
        reference: t.reference,
        status: t.status,
        from: t.fromSite.code,
        to: t.toSite.code,
        vehicleNo: t.vehicleNo,
        dispatchedAt: t.dispatchedAt,
        receivedAt: t.receivedAt,
        sent,
        received,
        inTransit: t.status === 'DISPATCHED' ? sent - received : 0,
        shortfall: t.status === 'RECEIVED' ? sent - received : 0,
        shortfallNote: t.shortfallNote,
      };
    });

    res.json({
      count: rows.length,
      inTransit: rows.reduce((n, r) => n + r.inTransit, 0),
      transfers: rows,
    });
  } catch (error) {
    next(error);
  }
});

transfersRouter.get('/transfers/:id', requireAuth, async (req, res, next) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const { companyId } = req.user!;

    const transfer = await prisma.transfer.findFirst({
      where: { id, companyId },
      include: transferInclude,
    });
    if (!transfer) throw notFound('Transfer');

    const lines = transfer.lines.map((l) => ({
      sku: l.sku.code,
      quantitySent: Number(l.quantitySent),
      quantityReceived: l.quantityReceived === null ? null : Number(l.quantityReceived),
      setsSent: l.setsSent,
    }));
    const sent = lines.reduce((n, l) => n + l.quantitySent, 0);
    const received = lines.reduce((n, l) => n + (l.quantityReceived ?? 0), 0);

    res.json({
      id: transfer.id,
      reference: transfer.reference,
      status: transfer.status,
      from: transfer.fromSite.code,
      to: transfer.toSite.code,
      vehicleNo: transfer.vehicleNo,
      dispatchedAt: transfer.dispatchedAt,
      receivedAt: transfer.receivedAt,
      sent,
      received,
      inTransit: transfer.status === 'DISPATCHED' ? sent - received : 0,
      shortfall: transfer.status === 'RECEIVED' ? sent - received : 0,
      shortfallNote: transfer.shortfallNote,
      note: transfer.note,
      lines,
    });
  } catch (error) {
    next(error);
  }
});
