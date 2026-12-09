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
| `GET` | `/api/v1/transfers` | tracking, including what is in transit |
| `GET` | `/api/v1/counts/{id}` | the differences, for the approver |
| `POST` | `/api/v1/imports/stock-dump` | queue the client file load (BullMQ), admin |
| `GET` | `/api/v1/imports/jobs/{jobId}` | state, progress and log of a load job |
| `GET` | `/api/v1/imports` | the company's import batches |
| `GET` | `/api/v1/imports/{id}/rows` | the row-by-row report, JSON or `?format=csv` |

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
| Receiving more than the ordered quantity | `422` | R16 |
| Receiving a transfer twice | `409` | acceptance 6 |
| Closing a transfer with a shortfall > 1 per 50, without a note | `422` | rule 5 |
| Approving a difference > 2 pieces as a store manager | `403` | rule 6, acceptance 9 |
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

## Two cases worth a word

**The two-step transfer.** `POST /transfers` only writes the outgoing side
(`TRANSFER_OUT`). The incoming side is written at receipt, for what
**actually** arrived. In between, the ledger shows pieces that left without a
counterpart: that is exactly the definition of transit (R19). A shortfall
therefore stays in transit, visible, until someone handles it — the transfer
stays in status `RECEIVED` instead of `CLOSED`.

**The 50 simultaneous entries.** `record_stock_movement` takes an advisory lock
on the (SKU, site) pair before writing and checking the balance. The check fires
50 sales in parallel on a SKU with 50 pieces: all 50 are accepted and the stock
ends at 0, without any being lost (R13, acceptance 3).

## Not there yet

- **Holds and alterations** (R31-R34): the model exists and `available` already
  subtracts them, but no route creates them.
- **The ageing list** (R35-R37): the data it needs is in the database
  (`first_receipt_at`, `ageing_days` per category).
- **Live updates** (BRD section 10): Redis is running, nothing publishes yet.
  Socket.io and BullMQ are required by appendix A.1; BullMQ already runs the
  client file load.
- **Set definitions**: ratios are created in the database today, not through
  the API. Receiving and transferring sets, on the other hand, works (R28).
- **Daily sales in bulk**: `POST /movements` takes them one by one. How they
  arrive from the old point-of-sale program is open point 3 of the BRD.
