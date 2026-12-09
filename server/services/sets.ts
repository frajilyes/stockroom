import type { Prisma } from '../../prisma/generated/client/client.js';
import { prisma } from '../../prisma/client.js';
import { notFound, unprocessable } from '../middleware/errors.js';

type Db = Prisma.TransactionClient | typeof prisma;

export async function expandSets(
  db: Db,
  args: { companyId: string; styleColorId: string; sets: number; setDefinitionId?: string },
) {
  if (args.sets <= 0) throw unprocessable('The number of sets must be positive.');

  const definition = await db.setDefinition.findFirst({
    where: {
      ...(args.setDefinitionId ? { id: args.setDefinitionId } : {}),
      styleColorId: args.styleColorId,
      isActive: true,
      styleColor: { style: { companyId: args.companyId } },
    },
    include: { lines: { include: { size: true } } },
  });

  if (!definition) throw notFound('Set definition for this style-color');
  if (definition.lines.length === 0) {
    throw unprocessable(`Set ${definition.code} has no size ratio.`);
  }

  const skus = await db.sku.findMany({
    where: { styleColorId: args.styleColorId, companyId: args.companyId },
    select: { id: true, sizeId: true, code: true },
  });
  const bySize = new Map(skus.map((k) => [k.sizeId, k]));

  return definition.lines.map((line) => {
    const sku = bySize.get(line.sizeId);
    if (!sku) {
      throw unprocessable(
        `Set ${definition.code} contains size ${line.size.code}, ` +
          'but no SKU exists for that size.',
      );
    }
    return { skuId: sku.id, skuCode: sku.code, quantity: line.quantity * args.sets };
  });
}
