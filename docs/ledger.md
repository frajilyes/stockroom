# Stock ledger

> BRD LV/DEL/BRD/2026-115, section 7.3.
> Mr Jain, quoted in the BRD: *"No more pencil corrections."*

Four requirements drive everything below:

| Ref | Requirement |
| --- | ----------- |
| R9 | Stock only changes through a recorded transaction. No screen can overwrite a quantity. |
| R10 | Each transaction carries the item, the site, the quantity, the type, the reason, the user and the time, and can no longer be changed. Corrections go through a reverse entry. |
| R11 | Stock can never go below zero. |
| R13 | Two people working on the same item at the same time must not lose their entries. |

So: **every change adds a row** carrying the SKU, the site, the signed quantity
and the timestamp. Stock is not stored anywhere, it is **computed by adding up
the movements**.

| File | Role |
| ---- | ---- |
| [`prisma/schema.prisma`](../prisma/schema.prisma) | `StockMovement` model |
| `prisma/migrations/*_grand_livre_ajout_seul/` | Triggers, constraints, views, functions |
| `prisma/migrations/*_ledger_english_messages/` | English names and error messages for the above |
| [`prisma/checks/ledger.sql`](../prisma/checks/ledger.sql) | 14 checks (`npm run db:check`) |

## The ledger

```
stock_movement
  id              recording order (bigint, never reused)
  company_id      the company (appendix A.2)
  occurred_at     timestamp of the real-world event
  recorded_at     timestamp of the entry
  sku_id          style + color + size concerned
  site_id         the site concerned
  kind            OPENING | RECEIPT | TRANSFER_OUT | TRANSFER_IN | SOLD
                  | COUNT_ADJUSTMENT | CORRECTION
  quantity        signed delta: > 0 in, < 0 out — never a state
  reason          closed list (rule 9); "OTHER" requires a note
  document_ref    GRN-…, TR-…, CNT-…, LOAD-…
  reverses_id     the movement being cancelled, for corrections
  recorded_by_id  the user; recorded_by_db keeps the PostgreSQL user
```

Two timestamps, because they differ: when the client file is loaded, the event
is dated at the first receipt (sometimes 2024) while the entry was written
today. Stock calculations rely on `occurred_at`.

`SOLD` exists because invoicing stays on the old program until the new financial
year: stock is reduced by a daily entry of sales (BRD 5.2). How those sales
arrive is open point 3.

## Writing

One path only, the SQL function — never a direct `INSERT`:

```sql
SELECT record_stock_movement(
  p_sku_id       => '…',
  p_site_id      => '…',
  p_kind         => 'RECEIPT',
  p_quantity     => 8,
  p_document_ref => 'GRN-2026-001'
);
```

It derives the company from the SKU, refuses a site from another company, takes
an advisory lock on the (SKU, site) pair — that is the answer to R13 —, writes,
then checks that the stock has not gone negative (R11).

A transfer writes **two rows** under the same reference: a negative outgoing row
at the origin, a positive incoming row at the destination.

```sql
SELECT record_stock_transfer(:sku, :origin, :destination, 5, 'TR-2026-001');
```

## Correcting

No in-place correction. You add the reverse:

```sql
SELECT reverse_stock_movement(42, 'Quantity entered twice');
```

A `CORRECTION` row with the opposite quantity points to row 42. Both stay
visible. A movement can only be reversed once, and a reversal that would make
the stock negative is refused — the pieces are already gone, so it is a count
difference, not an entry mistake.

## Reading stock

```sql
-- physical stock per SKU and per site
SELECT * FROM stock_on_hand;

-- the grid sales staff look at all day (R7)
SELECT color_name, size_code, site_code, quantity
FROM stock_on_hand_detail
WHERE style_code = 'DRS-3860'
ORDER BY color_name, size_sort_order, site_code;

-- all sites together
SELECT * FROM stock_on_hand_by_sku;

-- a single value, and stock at a past date (R35, acceptance 8)
SELECT stock_now(:sku, :site);
SELECT stock_at(:sku, :site, '2026-09-30 18:00+05:30');
```

**`on_hand`, not `available`.** A piece held for a customer or away at the
tailor is physically there but not available (R32). Available stock will
subtract holds once that module ships; these views do not do it yet.

These views are not declared in `schema.prisma`: they are read with
`prisma.$queryRaw`. Prisma Migrate leaves them in place.

## What the database refuses

| Attempt | Result |
| ------- | ------ |
| `UPDATE` or `DELETE` on `stock_movement` | Trigger `stock_movement_append_only` |
| `TRUNCATE stock_movement` | Trigger `stock_movement_append_only_truncate` |
| Taking out more than the stock | R11 check in `record_stock_movement` |
| Negative receipt, incoming or opening movement | Constraint `stock_movement_sign_matches_kind` |
| Positive sale or outgoing movement | The same constraint |
| Quantity 0 | Constraint `stock_movement_quantity_non_zero` |
| Reason "OTHER" without a note | Constraint `stock_movement_other_reason_needs_note` |
| `CORRECTION` written by hand | Refused by `record_stock_movement` |
| Reversing the same movement twice | Unique index on `reverses_id` |
| One company's SKU on another company's site | Check in `record_stock_movement` |

All of this lives in the database: a query run by hand from `npm run db:psql`
is refused too.

## Still to do

**The views recompute the sum on every read.** Today 25,615 entries and 4,798
SKUs: it is instant. The BRD asks for "no more than one second" on machines five
to eight years old (section 10); once the ledger grows, it will need a balance
table or a materialized view. The `(sku_id, site_id, occurred_at)` index is
already there. The ledger will stay the source of truth; the balance will only
be a rebuildable cache.

**Stock in transit is not computed yet.** R19 wants pieces on the truck to count
at no site, and `GET /api/v1/stock` must expose them. The entries exist
(`TRANSFER_OUT` without `TRANSFER_IN`); the view is still to be written with the
transfers module.

**Sets are not expanded yet.** R28 wants a set receipt to add the right number
of pieces per size in one entry. The ratio is modeled (`set_definition`); the
function that expands it belongs to the receipt module.

## Careful with migrations

The three views read `occurred_at` and the catalog columns. PostgreSQL refuses
to alter a column a view depends on: a migration that touches those types must
drop the views and recreate them in the same file.
