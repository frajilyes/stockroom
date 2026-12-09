import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { requireAuth } from '../middleware/auth.js';
import { notFound } from '../middleware/errors.js';
import { inTransitByStyle, stockByStyle, stockCard } from '../services/ledger.js';

export const stockRouter = Router();

const stockQuery = z.object({
  productId: z.string().uuid().optional(),
  styleCode: z.string().optional(),
});

stockRouter.get('/stock', requireAuth, async (req, res, next) => {
  try {
    const { productId, styleCode } = stockQuery.parse(req.query);
    const { companyId } = req.user!;

    const style = await prisma.style.findFirst({
      where: { companyId, ...(productId ? { id: productId } : { code: styleCode }) },
      select: { id: true, code: true, name: true },
    });
    if (!style) throw notFound('Style');

    const [lines, inTransit, sites] = await Promise.all([
      stockByStyle(companyId, style.id),
      inTransitByStyle(companyId, style.id),
      prisma.site.findMany({
        where: { companyId, isActive: true },
        select: { id: true, code: true, name: true, kind: true },
        orderBy: { code: 'asc' },
      }),
    ]);

    const grid = new Map<string, {
      colorCode: string; colorName: string; sizeCode: string; sizeSortOrder: number;
      skuId: string; skuCode: string;
      bySite: Record<string, { onHand: number; held: number; available: number }>;
      total: number; inTransit: number;
    }>();

    for (const l of lines) {
      const key = `${l.color_code}|${l.size_code}`;
      const row = grid.get(key) ?? {
        colorCode: l.color_code, colorName: l.color_name,
        sizeCode: l.size_code, sizeSortOrder: l.size_sort_order,
        skuId: l.sku_id, skuCode: l.sku_code,
        bySite: {}, total: 0, inTransit: 0,
      };
      row.bySite[l.site_code] = {
        onHand: Number(l.on_hand),
        held: Number(l.held),
        available: Number(l.available),
      };
      row.total += Number(l.on_hand);
      grid.set(key, row);
    }

    for (const t of inTransit) {
      for (const row of grid.values()) {
        if (row.skuId === t.sku_id) row.inTransit += Number(t.quantity);
      }
    }

    const rows = [...grid.values()].sort(
      (a, b) => a.colorName.localeCompare(b.colorName) || a.sizeSortOrder - b.sizeSortOrder,
    );

    res.json({
      style,
      sites,
      rows,
      totals: {
        onHand: rows.reduce((n, r) => n + r.total, 0),
        inTransit: inTransit.reduce((n, t) => n + Number(t.quantity), 0),
      },
      inTransit: inTransit.map((t) => ({
        skuId: t.sku_id, from: t.from_site_code, to: t.to_site_code,
        quantity: Number(t.quantity), transfer: t.reference,
      })),
    });
  } catch (error) {
    next(error);
  }
});

const cardQuery = z.object({
  skuId: z.string().uuid(),
  siteId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
});

stockRouter.get('/stock/card', requireAuth, async (req, res, next) => {
  try {
    const { skuId, siteId, limit } = cardQuery.parse(req.query);
    const { companyId } = req.user!;

    const sku = await prisma.sku.findFirst({
      where: { id: skuId, companyId },
      select: { id: true, code: true },
    });
    if (!sku) throw notFound('SKU');

    const movements = await stockCard(companyId, skuId, siteId ?? null, limit);

    res.json({
      sku,
      movements: movements.map((m) => ({
        id: Number(m.id),
        occurredAt: m.occurred_at,
        recordedAt: m.recorded_at,
        kind: m.kind,
        quantity: Number(m.quantity),
        balance: Number(m.balance),
        reason: m.reason,
        documentRef: m.document_ref,
        note: m.note,
        site: m.site_code,
        recordedBy: m.recorded_by,
      })),
    });
  } catch (error) {
    next(error);
  }
});
