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
      `Adjustment of ${Math.abs(pieces)} piece(s)` +
        (value ? ` (Rs ${value.toLocaleString('en-IN')} at MRP)` : '') +
        ': above ' +
        `${RULES.adminAdjustmentPieces} pieces or Rs ${RULES.adminAdjustmentValue}, ` +
        'only an administrator can post it (rule 7).',
    );
  }
}

export function assertCountApprovalAllowed(role: string, totalDifference: number) {
  if (Math.abs(totalDifference) <= RULES.storeManagerCountLimit) {
    if (!['STORE_MANAGER', 'GODOWN_INCHARGE', 'ADMINISTRATOR'].includes(role)) {
      throw forbidden('Only a manager, the godown or an administrator can approve a count.');
    }
    return;
  }

  if (!['GODOWN_INCHARGE', 'ADMINISTRATOR'].includes(role)) {
    throw forbidden(
      `Difference of ${Math.abs(totalDifference)} pieces: above ` +
        `${RULES.storeManagerCountLimit}, approval belongs to the godown or an ` +
        'administrator (rule 6).',
    );
  }
}

export function assertTransferRouteAllowed(fromKind: string, toKind: string) {
  const bothStores = fromKind !== 'GODOWN' && toKind !== 'GODOWN';
  if (bothStores) {
    throw unprocessable(
      'Direct store-to-store transfer: awaiting the client decision ' +
        '(BRD open point 2). Route it through the Palda godown.',
    );
  }
}
