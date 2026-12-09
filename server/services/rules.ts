import { forbidden, unprocessable } from '../middleware/errors.js';

export const RULES = {
  shortfallPerSent: 1 / 50,
  storeManagerCountLimit: 2,
  adminAdjustmentPieces: 20,
  adminAdjustmentValue: 25_000,
} as const;

export function shortfallNeedsNote(sent: number, received: number) {
  const shortfall = sent - received;
  return shortfall > 0 && shortfall > sent * RULES.shortfallPerSent;
}

export function assertAdjustmentAllowed(
  role: string, pieces: number, mrp: number | null,
) {
  const value = mrp === null ? 0 : Math.abs(pieces) * mrp;
  const large =
    Math.abs(pieces) > RULES.adminAdjustmentPieces || value > RULES.adminAdjustmentValue;

  if (large && role !== 'ADMINISTRATOR') {
    throw forbidden(
      `Ajustement de ${Math.abs(pieces)} piece(s)` +
        (value ? ` (${value.toLocaleString('fr-FR')} Rs au MRP)` : '') +
        ' : au-dela de ' +
        `${RULES.adminAdjustmentPieces} pieces ou ${RULES.adminAdjustmentValue} Rs, ` +
        'seul un administrateur peut le passer (regle 7).',
    );
  }
}

export function assertCountApprovalAllowed(role: string, totalDifference: number) {
  if (Math.abs(totalDifference) <= RULES.storeManagerCountLimit) {
    if (!['STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'].includes(role)) {
      throw forbidden('Seul un responsable, l entrepot ou un administrateur approuve un comptage.');
    }
    return;
  }

  if (!['GODOWN_INCHARGE', 'ADMINISTRATOR'].includes(role)) {
    throw forbidden(
      `Ecart de ${Math.abs(totalDifference)} pieces : au-dela de ` +
        `${RULES.storeManagerCountLimit}, l approbation revient a l entrepot ou a un ` +
        'administrateur (regle 6).',
    );
  }
}

export function assertTransferRouteAllowed(fromKind: string, toKind: string) {
  const bothStores = fromKind !== 'GODOWN' && toKind !== 'GODOWN';
  if (bothStores) {
    throw unprocessable(
      'Transfert direct entre deux magasins : en attente de la decision du client ' +
        '(BRD point ouvert 2). Passer par l entrepot de Palda.',
    );
  }
}
