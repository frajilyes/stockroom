# Stock movement API

> Routes required by appendix A.3 of the BRD. The rest of the design is the
> team's own.
> Code: [`server/`](../server). Checks: `npm run api:check`.

```bash
npm run api:start     # http://localhost:3001/api/v1
npm run api:dev       # with reload
npm run api:check     # 51 end-to-end checks
```

## The principle

**No route overwrites a quantity.** Every change adds a row to the ledger,
carrying the SKU, the site, the signed quantity and the timestamp. Stock is not
stored anywhere: it is computed by adding up the movements.

All writes go through the SQL functions `record_stock_movement`,
`record_stock_transfer` and `reverse_stock_movement`. The API **never** runs an
`INSERT` into `stock_movement`. As a result, rules R9 to R13 hold even if
another program hits the database tomorrow — they are not in the Node code,
they are in PostgreSQL.

Sign convention, the ledger's own: a sale or an outgoing movement is entered as
a **negative quantity** (`-3`), an incoming one as positive.

## Authentication

`POST /api/v1/auth/login` → `{ token, user }`. The token is an 8-hour HS256 JWT,
sent as `Authorization: Bearer <token>`. Passwords are stored with scrypt (BRD
section 10); an unknown email, a wrong password and a disabled account all get
the same 401 response.

The token carries the person's company and sites. Two rules follow from that:

- **Read**: every site of their company (R2). A record from another company
  returns `404`, never `403` (appendix A.2, acceptance 1).
- **Write**: only their own sites (R2). One deliberate exception: count approval
  by the godown or an administrator, which rule 6 gives them precisely for
  differences that go beyond the store.

Test accounts created by `npm run db:seed`, password `SEED_PASSWORD`
(`Kashvi@2026` by default, **development only**):

| Role | Email |
| ---- | ----- |
| `ADMINISTRATOR` | `nikhil.jain@kashvi.example` |
| `GODOWN_INCHARGE` | `farukh.sheikh@kashvi.example` |
| `MERCHANDISER` | `pooja.solanki@kashvi.example` |
| `STORE_MANAGER` | `manager.s1@kashvi.example` … `manager.out@kashvi.example` |
| `STORE_STAFF` | `vente.s1@kashvi.example` |
| `VIEWER` | `dinesh.agrawal@kashvi.example` |

## Routes

### Required by appendix A.3

| Method | Route | Role |
| ------ | ----- | ---- |
| `GET` | `/api/v1/health` | public |
| `POST` | `/api/v1/auth/login` | public |
| `GET` | `/api/v1/products?search=` | everyone |
| `GET` | `/api/v1/stock?productId=` | everyone |
| `POST` | `/api/v1/receipts` | godown, manager, admin |
| `POST` | `/api/v1/transfers` | godown, manager, admin |
| `POST` | `/api/v1/transfers/{id}/receive` | manager, godown, admin |
| `POST` | `/api/v1/counts` | sales staff and above |
| `POST` | `/api/v1/counts/{id}/approve` | manager (≤ 2 pieces), godown, admin |

### Added by the team

| Method | Route | What it is for |
| ------ | ----- | -------------- |
| `GET` | `/api/v1/auth/me` | the account and its sites |
| `GET` | `/api/v1/products/{id}` | a style, its colors, its sizes, its sets |
| `GET` | `/api/v1/stock/card?skuId=&siteId=` | stock card with running balance (R12) |
| `POST` | `/api/v1/movements` | daily sale, manual adjustment |
| `POST` | `/api/v1/movements/{id}/reverse` | correction by reverse entry (R10) |
| `GET` | `/api/v1/movements` | the ledger, filterable |
| `POST` | `/api/v1/purchase-orders` | supplier purchase order (R14) |
| `GET` | `/api/v1/purchase-orders` | the orders of a site, or only those still open |
| `GET` | `/api/v1/purchase-orders/{id}` | ordered, received and still open, line by line (R15) |
| `POST` | `/api/v1/transfers/{id}/dispatch` | sends a draft transfer on its way (R18) |
| `GET` | `/api/v1/transfers` | tracking, including what is in transit |
| `GET` | `/api/v1/transfers/{id}` | one transfer: step, quantities, what is in transit |
| `GET` | `/api/v1/counts/{id}` | the differences, for the approver |
| `POST` | `/api/v1/counts/{id}/approve` | turns the differences into ledger adjustments (R25) |
| `POST` | `/api/v1/imports/stock-dump` | queue the client file load (BullMQ), admin |
| `GET` | `/api/v1/imports/jobs/{jobId}` | state, progress and log of a load job |
| `GET` | `/api/v1/imports` | the company's import batches |
| `GET` | `/api/v1/imports/{id}/rows` | the row-by-row report, JSON or `?format=csv` |

### The live feed

| Transport | Address | Who is told |
| --------- | ------- | ----------- |
| Socket.io | `ws://<host>/realtime` | the signed-in user's company, nobody else |

The handshake carries the same JWT as the API, as `auth: { token }`; without a
valid one the socket is refused. A connection is answered with
`realtime:hello` and then receives one `stock:changed` per committed change —
sale, adjustment, reversal, receipt, transfer out, transfer in and approved
count — with `skuId`, `styleId`, `siteCode`, `onHand` read back from the
ledger, and `source`. The details and what is not covered are in
[`live-stock.md`](live-stock.md).

## The stock grid

`GET /api/v1/stock?productId=<styleId>` returns colors against sizes, one column
per site — the screen sales staff look at all day (R7). Three figures per cell,
which do not say the same thing:

| Field | Meaning |
| ----- | ------- |
| `onHand` | sum of movements: what is physically there |
| `held` | pieces held for a customer (R31) |
| `available` | `onHand − held`: the only figure you can promise (R32) |

`inTransit` counts pieces that left but have not been received yet: they are at
no site (R19).

## Rules the API refuses to break

| Attempt | Response | Rule |
| ------- | -------- | ---- |
| Taking stock below zero | `422` | R11 |
| Receiving more than the ordered quantity | `422` | R16, acceptance 5 |
| Receiving a SKU that is not on the purchase order | `422` | R16 |
| Receiving against a closed or cancelled order | `422` | R15 |
| Receiving a transfer that was never dispatched | `422` | R18 |
| Receiving a transfer twice | `409` | acceptance 6 |
| Dispatching a transfer that already left or arrived | `409` | R18 |
| Closing a transfer with a shortfall > 1 per 50, without a note | `422` | rule 5 |
| Approving a difference > 2 pieces as a store manager | `403` | rule 6, acceptance 9 |
| Approving a count with no difference | `422` | nothing to post |
| Posting a count's adjustment before the count is approved | `422` | R25 |
| Approving a difference without a reason | `422` | R25 |
| Adjustment > 20 pieces or > Rs 25,000 without being an administrator | `403` | rule 7 |
| Reason "OTHER" without a note | `422` | rule 9 |
| Changing or deleting an entry | no route allows it | R9, R10 |
| Acting on a site you are not assigned to | `403` | R2 |
| Reading a record from another company | `404` | appendix A.2 |
| Direct transfer between two stores | `422` | open point 2, not decided |

Refusals coming from the database (negative stock, sign, note) arrive as a
SQLSTATE inside a Prisma `P2010` error; the handler turns them into `422` or
`409` with the PostgreSQL message. Without that translation, a business rule
would come out as a `500` and the caller would think something crashed.

## Four cases worth a word

**The part receipt.** A supplier who was ordered 5 pieces and sends 3 is doing
nothing wrong (R15), so the receipt is saved in full and the order keeps the 2
that have not come. A sixth piece, on the other hand, is refused (R16): the BRD records that
the client's merchandiser asked for a warning only and that the decision went
the other way. Each order line therefore carries its ordered quantity and a
running received total side by side; the route reads them behind a lock on the
order row and a database constraint refuses the row anyway if the total ever
passes what was ordered. Three parallel deliveries of 3 against an order for 5
leave exactly one accepted. Details in
[`docs/purchase-orders.md`](purchase-orders.md).

**The two-step transfer.** A transfer has three steps and two moves:
`DRAFT` → `DISPATCHED` → `RECEIVED`. Dispatch writes only the outgoing side
(`TRANSFER_OUT`). The incoming side is written at receipt, for what
**actually** arrived. In between, the ledger shows pieces that left without a
counterpart: that is exactly the definition of transit (R19), so in transit is
computed from the ledger and never stored. Every other step change is refused —
receiving a transfer that was never dispatched is a `422`, receiving or
dispatching one twice a `409` — and there is no route back: a transfer sent in
error is undone by a reverse entry (R10), not by a status change. Details in
[`docs/transfers.md`](transfers.md).

**The count that waits.** A count records what was found and moves no stock. If
its lines agree with the system it is `MATCHED` and that is the end of it: no
approval, no adjustment, nothing in the ledger. Any difference leaves it
`PENDING` until an approver accepts it with a reason per line (R25, rule 9),
and that approval is what writes one `COUNT_ADJUSTMENT` per differing line.
Approving a count with no difference is refused, as is posting a count's
adjustment by hand before the approval — the second one by a trigger on
`stock_movement`, so the rule holds for any writer. Details in
[`docs/counts.md`](counts.md).

**The 50 simultaneous entries.** `record_stock_movement` takes an advisory lock
on the (SKU, site) pair before writing and checking the balance. The check fires
50 sales in parallel on a SKU with 50 pieces: all 50 are accepted and the stock
ends at 0, without any being lost (R13, acceptance 3).

## Not there yet

- **Holds and alterations** (R31-R34): the model exists and `available` already
  subtracts them, but no route creates them.
- **The ageing list** (R35-R37): the data it needs is in the database
  (`first_receipt_at`, `ageing_days` per category).
- **Replay after a disconnection** (BRD section 10): `stock:changed` goes out
  live and is not kept, so a tab that was asleep learns nothing until it reads
  the grid again. Socket.io and BullMQ, both required by appendix A.1, are now
  wired: BullMQ runs the client file load, Socket.io carries the live figure.
- **Set definitions**: ratios are created in the database today, not through
  the API. Receiving and transferring sets, on the other hand, works (R28).
- **Daily sales in bulk**: `POST /movements` takes them one by one. How they
  arrive from the old point-of-sale program is open point 3 of the BRD.
