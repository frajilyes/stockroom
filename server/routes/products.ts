import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../prisma/client.js';
import { requireAuth } from '../middleware/auth.js';
import { notFound } from '../middleware/errors.js';

export const productsRouter = Router();

const searchSchema = z.object({
  search: z.string().trim().default(''),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

productsRouter.get('/products', requireAuth, async (req, res, next) => {
  try {
    const { search, limit } = searchSchema.parse(req.query);
    const { companyId } = req.user!;

    const styles = await prisma.style.findMany({
      where: {
        companyId,
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: 'insensitive' } },
                { name: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        category: { select: { code: true, name: true, segment: true } },
        season: { select: { code: true, name: true } },
        supplier: { select: { name: true } },
        styleColors: {
          select: {
            mrp: true,
            color: { select: { code: true, name: true, hex: true } },
            _count: { select: { skus: true } },
          },
        },
      },
      orderBy: { code: 'asc' },
      take: limit,
    });

    res.json({
      count: styles.length,
      products: styles.map((s) => ({
        id: s.id,
        styleCode: s.code,
        name: s.name,
        fabric: s.fabric,
        category: s.category,
        season: s.season,
        supplier: s.supplier?.name ?? null,
        isDiscontinued: s.isDiscontinued,
        colors: s.styleColors.map((sc) => ({
          ...sc.color,
          mrp: sc.mrp,
          skuCount: sc._count.skus,
        })),
      })),
    });
  } catch (error) {
    next(error);
  }
});

productsRouter.get('/products/:id', requireAuth, async (req, res, next) => {
  try {
    const { companyId } = req.user!;
    const style = await prisma.style.findFirst({
      where: { id: req.params.id, companyId },
      include: {
        category: true,
        season: true,
        supplier: true,
        styleColors: {
          include: {
            color: true,
            skus: { include: { size: true }, orderBy: { size: { sortOrder: 'asc' } } },
            setDefinitions: { include: { lines: { include: { size: true } } } },
          },
        },
      },
    });
    if (!style) throw notFound('Style');

    res.json({
      id: style.id,
      styleCode: style.code,
      name: style.name,
      fabric: style.fabric,
      category: style.category,
      season: style.season,
      supplier: style.supplier?.name ?? null,
      colors: style.styleColors.map((sc) => ({
        styleColorId: sc.id,
        color: sc.color,
        mrp: sc.mrp,
        firstReceiptAt: sc.firstReceiptAt,
        skus: sc.skus.map((k) => ({ id: k.id, code: k.code, size: k.size.code, barcode: k.barcode })),
        sets: sc.setDefinitions.map((d) => ({
          id: d.id,
          code: d.code,
          ratio: d.lines.map((l) => ({ size: l.size.code, quantity: l.quantity })),
        })),
      })),
    });
  } catch (error) {
    next(error);
  }
});
