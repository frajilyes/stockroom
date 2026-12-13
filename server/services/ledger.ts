import type { Prisma } from '../../prisma/generated/client/client.js';
import { prisma } from '../../prisma/client.js';

type Db = Prisma.TransactionClient | typeof prisma;

export type MovementKind =
  | 'OPENING' | 'RECEIPT' | 'TRANSFER_OUT' | 'TRANSFER_IN'
  | 'SOLD' | 'COUNT_ADJUSTMENT';

export type AdjustmentReason =
  | 'DAMAGED' | 'STAINED' | 'THEFT_SUSPECTED' | 'MISCOUNT'
  | 'FOUND' | 'SAMPLE' | 'OTHER';

export interface MovementInput {
  skuId: string;
  siteId: string;
  kind: MovementKind;
  quantity: number;
  documentRef?: string | null;
  reason?: AdjustmentReason | null;
  note?: string | null;
  occurredAt?: Date | null;
  userId?: string | null;
}

export async function recordMovement(db: Db, input: MovementInput): Promise<bigint> {
  const rows = await db.$queryRaw<{ id: bigint }[]>`
    SELECT record_stock_movement(
      ${input.skuId}::uuid,
      ${input.siteId}::uuid,
      ${input.kind}::movement_kind,
      ${input.quantity}::numeric,
      ${input.documentRef ?? null},
      ${input.reason ?? null}::adjustment_reason,
      ${input.note ?? null},
      ${input.occurredAt ?? new Date()}::timestamptz,
      ${input.userId ?? null}::uuid
    ) AS id`;
  return rows[0].id;
}

export async function recordTransferPair(
  db: Db,
  input: { skuId: string; fromSiteId: string; toSiteId: string; quantity: number;
           documentRef: string; occurredAt?: Date | null; userId?: string | null },
): Promise<bigint[]> {
  const rows = await db.$queryRaw<{ ids: bigint[] }[]>`
    SELECT record_stock_transfer(
      ${input.skuId}::uuid,
      ${input.fromSiteId}::uuid,
      ${input.toSiteId}::uuid,
      ${input.quantity}::numeric,
      ${input.documentRef},
      ${input.occurredAt ?? new Date()}::timestamptz,
      ${input.userId ?? null}::uuid
    ) AS ids`;
  return rows[0].ids;
}

export async function reverseMovement(
  db: Db, movementId: bigint, note: string | null, userId: string | null,
): Promise<bigint> {
  const rows = await db.$queryRaw<{ id: bigint }[]>`
    SELECT reverse_stock_movement(
      ${movementId}::bigint, ${note}, ${userId}::uuid
    ) AS id`;
  return rows[0].id;
}

export async function stockNow(db: Db, skuId: string, siteId: string): Promise<number> {
  const rows = await db.$queryRaw<{ q: string }[]>`
    SELECT stock_now(${skuId}::uuid, ${siteId}::uuid)::text AS q`;
  return Number(rows[0].q);
}

export interface StockLine {
  sku_id: string;
  sku_code: string;
  color_code: string;
  color_name: string;
  size_code: string;
  size_sort_order: number;
  site_id: string;
  site_code: string;
  site_name: string;
  site_kind: string;
  on_hand: string;
  held: string;
  available: string;
}

export async function stockByStyle(companyId: string, styleId: string) {
  return prisma.$queryRaw<StockLine[]>`
    SELECT
      h.sku_id,
      h.sku_code,
      h.color_code,
      h.color_name,
      h.size_code,
      h.size_sort_order,
      h.site_id,
      h.site_code,
      h.site_name,
      h.site_kind::text AS site_kind,
      h.quantity::text  AS on_hand,
      COALESCE(r.held, 0)::text AS held,
      (h.quantity - COALESCE(r.held, 0))::text AS available
    FROM stock_on_hand_detail h
    LEFT JOIN (
      SELECT sku_id, site_id, SUM(quantity) AS held
      FROM hold WHERE status = 'ACTIVE' GROUP BY sku_id, site_id
    ) r ON r.sku_id = h.sku_id AND r.site_id = h.site_id
    WHERE h.company_id = ${companyId}::uuid AND h.style_id = ${styleId}::uuid
    ORDER BY h.color_name, h.size_sort_order, h.site_code`;
}

export async function inTransitByStyle(companyId: string, styleId: string) {
  return prisma.$queryRaw<
    { sku_id: string; from_site_code: string; to_site_code: string; quantity: string; reference: string }[]
  >`
    SELECT l.sku_id, f.code AS from_site_code, t.code AS to_site_code,
           (l.quantity_sent - COALESCE(l.quantity_received, 0))::text AS quantity,
           tr.reference
    FROM transfer_line l
    JOIN transfer tr ON tr.id = l.transfer_id
    JOIN site f ON f.id = tr.from_site_id
    JOIN site t ON t.id = tr.to_site_id
    JOIN sku k ON k.id = l.sku_id
    JOIN style_color sc ON sc.id = k.style_color_id
    WHERE tr.company_id = ${companyId}::uuid
      AND sc.style_id = ${styleId}::uuid
      AND tr.status = 'DISPATCHED'
      AND l.quantity_sent > COALESCE(l.quantity_received, 0)`;
}

export async function stockCard(
  companyId: string, skuId: string, siteId: string | null, limit: number,
) {
  return prisma.$queryRaw<
    { id: bigint; occurred_at: Date; recorded_at: Date; kind: string; quantity: string;
      balance: string; reason: string | null; document_ref: string | null;
      note: string | null; site_code: string; recorded_by: string | null }[]
  >`
    SELECT m.id, m.occurred_at, m.recorded_at, m.kind::text, m.quantity::text,
           SUM(m.quantity) OVER (
             PARTITION BY m.sku_id, m.site_id ORDER BY m.id
           )::text AS balance,
           m.reason::text, m.document_ref, m.note,
           s.code AS site_code, u.full_name AS recorded_by
    FROM stock_movement m
    JOIN site s ON s.id = m.site_id
    LEFT JOIN app_user u ON u.id = m.recorded_by_id
    WHERE m.company_id = ${companyId}::uuid
      AND m.sku_id = ${skuId}::uuid
      AND (${siteId}::uuid IS NULL OR m.site_id = ${siteId}::uuid)
    ORDER BY m.id DESC
    LIMIT ${limit}`;
}
