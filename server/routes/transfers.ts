import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { assertSiteAccess, requireAuth, requireRole } from '../middleware/auth.js';
import { HttpError, notFound, unprocessable } from '../middleware/errors.js';
import { recordMovement } from '../services/ledger.js';
import { expandSets } from '../services/sets.js';
import { assertTransferRouteAllowed, shortfallNeedsNote } from '../services/rules.js';

export const transfersRouter = Router();

const dispatchSchema = z.object({
  reference: z.string().min(1).max(40),
  fromSiteId: z.string().uuid(),
  toSiteId: z.string().uuid(),
  vehicleNo: z.string().max(30).optional(),
  occurredAt: z.coerce.date().optional(),
  note: z.string().max(500).optional(),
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
        throw unprocessable('Origine et destination identiques.');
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

      const transfer = await prisma.$transaction(async (tx) => {
        const created = await tx.transfer.create({
          data: {
            companyId,
            reference: body.reference,
            fromSiteId: body.fromSiteId,
            toSiteId: body.toSiteId,
            vehicleNo: body.vehicleNo,
            status: 'IN_TRANSIT',
            dispatchedAt: body.occurredAt ?? new Date(),
            createdById: userId,
            note: body.note,
            lines: {
              create: lines.map((l) => ({
                skuId: l.skuId, quantitySent: l.quantity, setsSent: l.fromSets ?? null,
              })),
            },
          },
        });

        for (const line of lines) {
          await recordMovement(tx, {
            skuId: line.skuId,
            siteId: body.fromSiteId,
            kind: 'TRANSFER_OUT',
            quantity: -line.quantity,
            documentRef: body.reference,
            occurredAt: body.occurredAt ?? null,
            userId,
          });
        }

        return created;
      });

      res.status(201).json({
        id: transfer.id,
        reference: transfer.reference,
        status: transfer.status,
        from: from.code,
        to: to.code,
        vehicleNo: transfer.vehicleNo,
        pieces: lines.reduce((n, l) => n + l.quantity, 0),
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
      const { companyId, userId } = req.user!;

      const transfer = await prisma.transfer.findFirst({
        where: { id: req.params.id, companyId },
        include: {
          lines: { include: { sku: { select: { code: true } } } },
          fromSite: { select: { code: true } },
          toSite: { select: { id: true, code: true } },
        },
      });
      if (!transfer) throw notFound('Transfert');
      assertSiteAccess(req, transfer.toSite.id);

      if (transfer.status !== 'IN_TRANSIT') {
        throw new HttpError(
          409,
          `Transfert ${transfer.reference} deja traite (statut ${transfer.status}) : ` +
            'un transfert ne se recoit pas deux fois.',
        );
      }

      let sent = 0;
      let received = 0;
      const toWrite: { lineId: string; skuId: string; quantity: number; code: string }[] = [];

      for (const line of transfer.lines) {
        const declared = body.lines.find((l) => l.skuId === line.skuId);
        if (!declared) {
          throw unprocessable(
            `${line.sku.code} est sur le transfert mais absent de la reception : ` +
              'declarer 0 si rien n est arrive.',
          );
        }
        if (declared.quantityReceived > Number(line.quantitySent)) {
          throw unprocessable(
            `${line.sku.code} : ${declared.quantityReceived} recues pour ` +
              `${Number(line.quantitySent)} envoyees. On ne recoit pas plus que l envoi.`,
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
          `Manque de ${shortfall} piece(s) sur ${sent} envoyees : au-dela d une piece ` +
            'pour 50, la note du responsable est exigee avant la cloture (regle 5).',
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
            status: shortfall > 0 ? 'RECEIVED' : 'CLOSED',
            receivedAt: body.occurredAt ?? new Date(),
            shortfallNote: body.shortfallNote,
          },
        });
      });

      res.json({
        id: updated.id,
        reference: updated.reference,
        status: updated.status,
        from: transfer.fromSite.code,
        to: transfer.toSite.code,
        sent,
        received,
        shortfall,
        shortfallNote: updated.shortfallNote,
        lines: toWrite.map((l) => ({ sku: l.code, quantityReceived: l.quantity })),
      });
    } catch (error) {
      next(error);
    }
  },
);

transfersRouter.get('/transfers', requireAuth, async (req, res, next) => {
  try {
    const { companyId } = req.user!;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;

    const transfers = await prisma.transfer.findMany({
      where: { companyId, ...(status ? { status: status as never } : {}) },
      include: {
        fromSite: { select: { code: true } },
        toSite: { select: { code: true } },
        lines: { select: { quantitySent: true, quantityReceived: true } },
      },
      orderBy: { dispatchedAt: 'desc' },
      take: 50,
    });

    res.json({
      count: transfers.length,
      transfers: transfers.map((t) => {
        const sent = t.lines.reduce((n, l) => n + Number(l.quantitySent), 0);
        const received = t.lines.reduce((n, l) => n + Number(l.quantityReceived ?? 0), 0);
        return {
          id: t.id, reference: t.reference, status: t.status,
          from: t.fromSite.code, to: t.toSite.code,
          vehicleNo: t.vehicleNo, dispatchedAt: t.dispatchedAt, receivedAt: t.receivedAt,
          sent, received, inTransit: t.status === 'IN_TRANSIT' ? sent - received : 0,
          shortfallNote: t.shortfallNote,
        };
      }),
    });
  } catch (error) {
    next(error);
  }
});
