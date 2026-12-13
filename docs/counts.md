# Stock counts: what was found, and what becomes an adjustment

> BRD LV/DEL/BRD/2026-115 v1.0, R23 to R25, rule 6 and rule 9 (section 11) and
> acceptance point 9 (section 12).

## The rule

| Ref | What it asks |
| --- | ------------ |
| R23 | A count is taken rack by rack, at opening. |
| R24 | The counter records what was found and does not see the system figure. |
| R25 | A difference is explained with a reason, and approved, before it changes stock. |

Rule 6: *"up to 2 pieces of difference per rack"* a store manager may approve;
above that, approval belongs to the godown or an administrator. Rule 9: the
reason comes from a closed list, and `OTHER` needs a note. Acceptance point 9:
a store manager approving a difference of more than 2 pieces is refused.

A count is therefore not a stock correction. It is **an observation**: this is
what was on the shelf. Whether that observation changes the stock is a second
decision, taken by someone else.

## The three outcomes

```
   count recorded
        │
        ├─ counted = system ──▶  MATCHED
        │                        nothing to decide: no approval, no adjustment,
        │                        no entry in the ledger
        │
        └─ counted ≠ system ──▶  PENDING ──── approve ────▶  APPROVED
                                 the difference is           one COUNT_ADJUSTMENT
                                 recorded and visible,       per differing line,
                                 the stock has not moved     the stock follows
```

| Status | What it means | Stock |
| ------ | ------------- | ----- |
| `PENDING` | a difference was found and is waiting for an approver (R25) | unchanged, nothing in the ledger |
| `MATCHED` | the count agrees with the system, down to the piece | unchanged, and nothing to change |
| `APPROVED` | the difference was accepted, with a reason per line (rule 9) | one `COUNT_ADJUSTMENT` per differing line |

`PENDING` is the default: a count opens on it, and only a count whose lines all
agree with the system is written as `MATCHED` instead.

## What a count stores

| Field | Table | Why |
| ----- | ----- | --- |
| `sku_id` | `stock_count_line` | the item that was counted |
| `site_id`, `rack_id` | `stock_count` | where it was counted (R23) |
| `counted_quantity` | `stock_count_line` | what the counter found |
| `system_quantity` | `stock_count_line` | what the system held at that moment |
| `status` | `stock_count` | `PENDING`, `MATCHED` or `APPROVED` |
| `reason`, `note` | `stock_count_line` | the explanation, filled at approval (R25, rule 9) |

`system_quantity` is read from the ledger when the count is recorded and frozen
there. Without it the difference could not be explained a week later: the stock
has moved on since, so recomputing it would compare the count against a figure
nobody ever saw.

**The difference is never stored.** It is `counted_quantity − system_quantity`,
computed on read, like every other derived figure in this database. One column
fewer to keep in step, and no way for a stored difference to disagree with the
two quantities beside it.

The counter does not get it back either (R24): `POST /counts` answers with the
status and the counted quantities only, never with the system figure, so
nothing in the response tells the shop floor what the office expected.
`GET /counts/{id}`, read by the approver, shows both quantities and the
difference.

## The status field

`prisma/schema.prisma`:

```prisma
enum CountStatus {
  PENDING
  MATCHED
  APPROVED

  @@map("count_status")
}
```

Three values, one per outcome. Three earlier values went:

- `OPEN` and `SUBMITTED` described a form being filled in, not a count. The API
  records a count in one call — the counter writes the sheet, then posts it —
  so a count never exists in a half-entered state.
- `REJECTED` was never written by any route, and the BRD does not say who may
  refuse a difference or what the count becomes afterwards. A value nothing can
  produce is a value that misleads whoever reads the table; it comes back when
  the client answers question Q17 of the [decision log](decision-log.md). The
  migration refuses to run rather than guess what an existing `REJECTED` row
  meant.

## Nothing moves before approval

The approval is what writes to the ledger, and it is enforced in two places.

**In the route.** `POST /counts` writes the count and its lines, and that is
all: no call to `record_stock_movement`. `POST /counts/{id}/approve` marks the
count approved and then posts one `COUNT_ADJUSTMENT` per differing line, in a
single transaction, carrying the count reference as `document_ref` and the
reason given per line.

**In the database.** A trigger on `stock_movement` refuses any
`COUNT_ADJUSTMENT` whose `document_ref` names a count that is not approved:

```
Count CNT-4471 is pending: a counted difference becomes an adjustment only
once the count is approved.
```

The trigger is what makes the rule hold for a script, a later screen or a bug —
the same belt and braces as R16 on purchase orders (decision D25). It is also
why the approve transaction sets the status **first** and posts the movements
after: the guard reads the count's status in the same transaction, so the order
of the two writes is part of the rule.

An adjustment with no count behind it is untouched: `POST /movements` with
`kind: COUNT_ADJUSTMENT` and a free `documentRef` is how a manager posts a
one-off adjustment (rule 7), and the guard only fires when the reference
actually names a count.

## A count with no difference

Nothing to approve, so approving it is refused:

```
422  Count CNT-4472 matches the system figure: there is no difference to
     approve and no adjustment to post.
```

This is not a formality. A count that agrees with the system is the common case
— most racks are right — and the approver's queue is only useful if those
counts never reach it. They are recorded in full (every counted quantity, the
system figure beside it, who counted and when), they prove the rack was
checked, and they leave the ledger alone.

## The API

| Method | Route | Role | Step |
| ------ | ----- | ---- | ---- |
| `POST` | `/api/v1/counts` | sales staff and above | records what was found: `MATCHED`, or `PENDING` on any difference |
| `GET` | `/api/v1/counts/{id}` | manager, godown, admin, viewer | the differences, for the approver |
| `POST` | `/api/v1/counts/{id}/approve` | manager (≤ 2 pieces), godown, admin | `PENDING` → `APPROVED`, writes the adjustments |

A count with a difference:

```json
POST /api/v1/counts
{ "reference": "CNT-4471", "siteId": "…", "rackId": "…",
  "lines": [{ "skuId": "…", "countedQuantity": 8 }] }

201
{ "id": "…", "reference": "CNT-4471", "site": "S1",
  "status": "PENDING", "approvalRequired": true,
  "lines": [{ "sku": "KRT-1001-MAROON-M", "countedQuantity": 8 }] }
```

Its approval:

```json
POST /api/v1/counts/{id}/approve
{ "lines": [{ "skuId": "…", "reason": "MISCOUNT" }] }

200
{ "reference": "CNT-4471", "status": "APPROVED", "site": "S1",
  "totalDifference": 5,
  "adjustments": [{ "sku": "KRT-1001-MAROON-M", "difference": 5,
                    "reason": "MISCOUNT", "movementId": 1182 }] }
```

### Refusals

| Attempt | Response | Rule |
| ------- | -------- | ---- |
| Approving a difference of more than 2 pieces as a store manager | `403` | rule 6, acceptance 9 |
| Approving a difference without a reason | `422` | R25 |
| Reason `OTHER` without a note | `422` | rule 9 |
| Approving a count with no difference | `422` | nothing to post |
| Approving a count twice | `409` | the adjustments are already in the ledger |
| Posting a count's adjustment before approval | `422` | the ledger's guard |
| Counting for a site the account does not hold | `403` | R2 |
| Reading another company's count | `404` | appendix A.2 |

Approval is outside the site scope for the godown and administrators
(decision D20): rule 6 gives them differences they could not otherwise touch.
The store manager stays bound by R2.

## Checked by

`npm run api:check` (`scripts/api-check.ts`), section "Stock count":

- a count of 8 against a system figure of 3 comes back `PENDING` with
  `approvalRequired`, and the response carries no system figure (R24);
- while it is pending, the store's stock is still 3 and `GET /movements`
  filtered on the count reference is empty;
- posting the adjustment by hand before approval is refused (`422`);
- the approver reads the difference (`+5`), a manager is refused (`403`,
  rule 6), approval without a reason is refused (`422`, R25), the godown
  approves, the adjustment appears in the ledger under the count reference and
  the store's stock becomes 8;
- approving again is refused (`409`);
- a second count, of 8 against 8, comes back `MATCHED` and needs no approval;
  approving it is refused (`422`), it writes no adjustment, and the stock stays
  at 8.

`npm run db:check` (`prisma/checks/ledger.sql`, checks 23 to 27) covers the
same rules below the API: an adjustment for a pending count is refused, a count
cannot be approved without an approval date, an approved count's adjustment
reaches the stock, an adjustment against a `MATCHED` count is refused, and a
line cannot be counted as a negative quantity.

## Still open

- **Who refuses a difference (Q17).** A count that an approver does not accept
  stays `PENDING` for ever today. That keeps it visible, which is what R25
  needs, but the BRD names nobody who may close it without an adjustment, and
  it does not say whether a refused count is recounted or written off.
- **One rack per day (R23).** The rack is recorded when the count names one,
  but nothing schedules the morning count or checks that every rack comes round
  in turn. That is a planning screen, not a rule the ledger can hold.
- **Rule 6 on the sum (Q9).** The manager's 2-piece limit is applied to the sum
  of the absolute differences of the count, which is the most cautious reading:
  a count of 30 lines, each 1 piece out, goes to the godown.
