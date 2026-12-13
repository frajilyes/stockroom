# Purchase orders and receiving

> BRD LV/DEL/BRD/2026-115 v1.0, section 7.4 "Receiving" (page 6),
> and acceptance point 5 (section 12, page 11).

## The rule, as the BRD writes it

Section 7.4 of the BRD holds four requirements. Quoted as they stand, with the
columns the BRD gives them:

| Ref | Requirement | Raised by | Priority | Remarks |
| --- | ----------- | --------- | -------- | ------- |
| R14 | Record a purchase order with supplier, site and item lines. | FS | M | New for the client; today orders are by phone |
| R15 | Receive against a PO in one or more deliveries. Part delivery is normal. | FS | M | |
| R16 | Receiving more than was ordered is not allowed. | DA | M | FS would prefer a warning only. NJ decided: not allowed |
| R17 | Each received line records the supplier challan number and the season. | PS | M | Season drives the ageing list |

Acceptance point 5, agreed with the client on 23 November:

> a receipt beyond the ordered quantity is refused.

### What that means for part receipts

Two sentences, pulling in opposite directions, settle the whole behaviour:

- **R15: part delivery is normal.** A supplier who was ordered 5 pieces and
  sends 3 is doing nothing wrong. The receipt of 3 is accepted and saved in
  full; the order stays open for the 2 that have not come. There is no limit on
  the number of deliveries against one order, and no requirement that a
  delivery close the order.
- **R16: over-receipt is not allowed.** The total received against an order
  line can never exceed the quantity ordered on that line. Not a warning, not
  something a manager can push through — **refused**. The BRD records the
  argument and who won it: FS (the client's own merchandiser) asked for a
  warning only, DA (accounts) raised the rule, and NJ decided it is not
  allowed. So the API returns an error and writes nothing.

Taken together, the quantity still open on a line is the only figure that
matters at receiving time:

```
quantity_open = quantity_ordered − quantity_received
```

A receipt is accepted when every one of its lines asks for at most
`quantity_open`. Receiving exactly `quantity_open` is allowed and closes the
line; receiving one piece more is refused. A SKU that is not on the order is
refused too — nothing was ordered, so nothing is open.

The order's own status follows from the lines:

| Status | When |
| ------ | ---- |
| `SENT` | sent to the supplier, nothing received yet |
| `PART_RECEIVED` | some pieces received, at least one line still open (R15) |
| `CLOSED` | every line received in full |
| `CANCELLED` | dropped; a receipt against it is refused |

A `CLOSED` or `CANCELLED` order takes no further receipt.

## Where the figures live

`quantity_ordered` and `quantity_received` sit **side by side on the order
line**, in `purchase_order_line`:

```
purchase_order_line
  id
  purchase_order_id
  sku_id
  quantity_ordered    what was ordered from the supplier (R14)
  quantity_received   running total already delivered (R15)
```

`quantity_received` is a running total, not a state someone types: every
validated receipt line adds its pieces to it, inside the same transaction that
writes the receipt and the ledger entries. It starts at 0 and only ever goes
up. `quantity_open` is `quantity_ordered − quantity_received`, computed on read.

Two guards keep it honest, because R16 has to hold even when two people receive
the same order at the same time (R13):

1. **The check in the route** compares the asked quantity against
   `quantity_open` and returns `422` with a message naming the SKU, what was
   asked and what is still open. This is the error the user reads.
2. **The database constraint** `purchase_order_line_not_over_received`:
   `quantity_received <= quantity_ordered`. The route reads the line
   `FOR UPDATE` before it writes, so the second of two parallel receipts waits
   and sees the first one's total; if anything ever gets past the route — a
   script, a later screen, a bug — PostgreSQL still refuses the row. The
   handler turns that `check_violation` into a `422`, so the rule cannot be
   broken by any route.

Keeping the total on the line rather than summing receipt lines on every read
is what lets a lock exist at all: there is one row to lock per order line. It
also means "2 still open" is one read, on the screen the godown uses.

## The API

| Method | Route | Role |
| ------ | ----- | ---- |
| `POST` | `/api/v1/purchase-orders` | godown, merchandiser, admin |
| `GET` | `/api/v1/purchase-orders/{id}` | everyone signed in |
| `GET` | `/api/v1/purchase-orders` | everyone signed in |
| `POST` | `/api/v1/receipts` | godown, manager, admin |

`POST /receipts` with a `purchaseOrderId` receives against the order.
`GET /purchase-orders/{id}` answers the question the godown asks the morning
after a part delivery — what is still coming:

```json
{
  "reference": "PO-4471",
  "status": "PART_RECEIVED",
  "totals": { "ordered": 5, "received": 3, "open": 2 },
  "lines": [
    { "sku": "KRT-0012-MAROON-M",
      "quantityOrdered": 5, "quantityReceived": 3, "quantityOpen": 2 }
  ]
}
```

The receipt's own answer carries the same figures for the lines it touched, so
the screen that posts a receipt can show "2 still open" without a second call.

## Refusals

| Attempt | Response | Rule |
| ------- | -------- | ---- |
| Receiving 3 of 5 ordered | `201`, order `PART_RECEIVED`, 2 open | R15 |
| Receiving the last 2 of 5 | `201`, order `CLOSED` | R15 |
| Receiving 6 of 5 ordered | `422` | R16, acceptance 5 |
| Receiving 3, then 3 more, of 5 ordered | `422` on the second | R16, acceptance 5 |
| Receiving a SKU that is not on the order | `422` | R16 |
| Receiving against a `CLOSED` or `CANCELLED` order | `422` | R15 |
| Receiving against an order raised for another site | `422` | R14 |
| Receiving against another company's order | `404` | appendix A.2 |

## Checked by

`npm run api:check` (`scripts/api-check.ts`), section "Purchase orders
(R14, R15, R16)":

- a part receipt: 3 of 5 ordered is accepted, the order comes back
  `PART_RECEIVED` with 2 still open, and the ledger gains 3 pieces;
- an over-receipt attempt: 3 more pieces on a line with 2 open is refused with
  `422`, and nothing moves — the received total and the stock are unchanged
  after the refusal.

`npm run db:check` (`prisma/checks/ledger.sql`) checks the constraint itself:
an `UPDATE` pushing `quantity_received` above `quantity_ordered` is refused by
PostgreSQL.

## Still open

- **Sets on an order.** R28 lets a receipt arrive as sets. An order line is a
  SKU, so a set receipt is expanded to pieces first and then matched line by
  line. Ordering *in sets* is not in the BRD and is not modelled.
- **Prices.** The order carries no cost price: the BRD never asks for one
  (R14 says supplier, site and item lines), and the MRP lives on the
  style-color (rule 4). Accounts may want it — question Q12 of the
  [decision log](decision-log.md).
- **Short-closing an order.** When a supplier simply never sends the rest,
  someone must be able to close a part-received order with a reason. The BRD
  does not say who, so there is no route for it yet.
