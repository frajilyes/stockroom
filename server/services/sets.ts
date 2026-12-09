import type { Prisma } from '../../prisma/generated/client/client.js';
import { prisma } from '../../prisma/client.js';
import { notFound, unprocessable } from '../middleware/errors.js';

type Db = Prisma.TransactionClient | typeof prisma;

export async function expandSets(
  db: Db,
  args: { companyId: string; styleColorId: string; sets: number; setDefinitionId?: string },
) {
  if (args.sets <= 0) throw unprocessable('Le nombre de sets doit etre positif.');

  const definition = await db.setDefinition.findFirst({
    where: {
      ...(args.setDefinitionId ? { id: args.setDefinitionId } : {}),
      styleColorId: args.styleColorId,
      isActive: true,
      styleColor: { style: { companyId: args.companyId } },
    },
    include: { lines: { include: { size: true } } },
  });

  if (!definition) throw notFound('Definition de set pour ce style-couleur');
  if (definition.lines.length === 0) {
    throw unprocessable(`Le set ${definition.code} n'a aucun ratio de tailles.`);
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
        `Le set ${definition.code} contient la taille ${line.size.code}, ` +
          'mais aucun SKU ne existe pour cette taille.',
      );
    }
    return { skuId: sku.id, skuCode: sku.code, quantity: line.quantity * args.sets };
  });
}
