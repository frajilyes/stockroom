# Data model — Kashvi Apparel Retail

> Based on the BRD LV/DEL/BRD/2026-115 v1.0.
> Source of truth: [`prisma/schema.prisma`](../prisma/schema.prisma).
> Table and column names are `snake_case` on the database side, so that
> hand-written SQL stays readable.

## The catalog principle

The BRD defines the SKU in one sentence: *"one style in one colour and one
size"*. The model follows it to the letter.

```
Style         KRT-1042, "Cotton Kurta Straight", category Kurta, season FEST26,
              supplier, fabric
  └ StyleColor   KRT-1042 + Maroon  -> holds the MRP (rule 4) and the first
                 receipt date (rule 2)
      └ Sku        KRT-1042 + Maroon + M  -> the stock unit, with its code
                   and its barcode
```

What is in the database after loading the client file: **1,144 styles**, 2,386
style-colors, **4,798 SKUs** — the order of magnitude the BRD announced
("around 1,200 styles... close to 4,800 SKUs").

| Model | Table | Role |
| ----- | ----- | ---- |
| `Style` | `style` | The product: code, name, category, fabric, supplier, season, retired or not (R5, R8) |
| `StyleColor` | `style_color` | A style in one color: MRP, first receipt |
| `Sku` | `sku` | Style + color + size: the stock unit |
| `Color`, `Size` | `color`, `size` | The two variant axes |
| `Category` | `category` | Category, ethnic/casual segment, ageing threshold (rule 8) |
| `Season`, `Supplier` | `season`, `supplier` | Season (drives ageing) and supplier |

Sizes keep their family in `size.kind`: `LETTER` (S to XXL), `NUMERIC` (38 to
44), `FREE`. Merging them is an open point of the BRD.

## The seven sites

Five stores in Indore, a factory outlet in Dewas Naka, a godown in Palda. The
codes are those of the client file columns.

| Code | Name | `kind` |
| ---- | ---- | ------ |
| `S1` to `S5` | Store S1 … Store S5 — **real names to be confirmed** | `STORE` |
| `OUT` | Dewas Naka Outlet | `OUTLET` |
| `GDN` | Palda Godown, 27 Palda Industrial Area, Indore 452020 | `GODOWN` |

The BRD only names two stores (Rajwada, the first one, and Vijay Nagar, which
was visited) and does not say which ones are `S1` to `S5`: that is question Q1
of the [decision log](decision-log.md).

A `Rack` belongs to a site: stores count one rack per day at opening (R23). No
rack list was supplied, so the table is empty.

## Users

The six roles of BRD 6, in `StaffRole`: `ADMINISTRATOR`, `GODOWN_INCHARGE`,
`MERCHANDISER`, `STORE_MANAGER`, `STORE_STAFF`, `VIEWER`.

A user is assigned to **one or more sites** (`user_site`): they see stock
everywhere but only act on their own sites (R1, R2). Someone leaving is handled
by `is_active = false` the same day (R4, rule 10).

The accounts in the database are the people named in the BRD — Nikhil Jain
(administrator), Farukh Sheikh (godown), Pooja Solanki (merchandising), Dinesh
Agrawal (read only) — plus one account per store and the announced deputies.
The ~35 sales staff accounts are not created: the client supplied no names.

## The ledger

`StockMovement` / `stock_movement`: append-only ledger, one row per change. See
[`ledger.md`](ledger.md).

## Working documents

| Model | Table | Requirements |
| ----- | ----- | ------------ |
| `PurchaseOrder` + `PurchaseOrderLine` | `purchase_order`, `purchase_order_line` | R14 to R16: order, partial receipt, no receipt beyond what was ordered |
| `Receipt` + `ReceiptLine` | `receipt`, `receipt_line` | R17: challan number and season on every line |
| `Transfer` + `TransferLine` | `transfer`, `transfer_line` | R18 to R20: three steps (draft, dispatched, received), quantity actually arrived, shortfall note (rule 5) |
| `StockCount` + `StockCountLine` | `stock_count`, `stock_count_line` | R23 to R25: count per rack, the counter does not see the system figure, pending approval on any difference, approval with a reason |
| `Hold` | `hold` | R31 to R33: 3-day customer hold, one 2-day extension |
| `SetDefinition` + `SetRatioLine` | `set_definition`, `set_ratio_line` | R27 to R29: a set is a size ratio, not a stock unit (rule 1) |

These documents **can be changed while they are drafts**: they are intentions.
Validating them writes to the ledger, and that entry is final. Hence two regimes
in the same database.

`PurchaseOrderLine` keeps `quantity_ordered` **and** `quantity_received` side by
side. The received figure is a running total fed by each validated receipt line,
so what is still open on a line is one subtraction instead of a sum over the
receipt lines — and one row to lock when two deliveries are booked at the same
moment (R13). The constraint `purchase_order_line_not_over_received` keeps it
from passing the ordered quantity, which is R16. See
[`purchase-orders.md`](purchase-orders.md).

`Transfer.status` holds one of three values — `DRAFT`, `DISPATCHED`,
`RECEIVED` — one per step of the journey, and nothing else. Stock in transit is
**not** a fourth value: it is `quantity_sent − quantity_received` over the lines
of dispatched transfers, derived from the ledger every time it is read. See
[`transfers.md`](transfers.md).

`StockCountLine` keeps `counted_quantity` **and** `system_quantity`: without the
second one, frozen at submission, the difference could not be explained later.
The difference itself is not a column — it is the subtraction, read when
needed. `StockCount.status` follows from it: `PENDING` on any difference,
which is the column default, `MATCHED` when the count agrees with the system
to the piece, `APPROVED` once the differences have become
`COUNT_ADJUSTMENT` entries in the ledger. A trigger on `stock_movement`
refuses a count's adjustment while the count is not approved. See
[`counts.md`](counts.md).

## Data loading

`ImportBatch` + `ImportRow`: one batch per file, and **one report row per row of
the file** (R39). See [`data-loading.md`](data-loading.md).

## Setup

```bash
npm run db:up       # PostgreSQL + Redis
npm run db:deploy   # migrations
npm run db:seed     # reference data: sites, accounts, seasons, suppliers,
                    # categories, sizes, colors
npm run db:load     # catalog and opening stock, from the client file
```

`db:seed` and `db:load` can be run again: the first one writes with `upsert`,
the second one recognizes a file that was already loaded.
