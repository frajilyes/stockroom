# Transfers: the allowed steps

> BRD LV/DEL/BRD/2026-115 v1.0, section 7.5 "Transfers" (page 7), rule 5
> (section 11, page 10) and acceptance point 6 (section 12, page 11).

## The rule, as the BRD writes it

| Ref | Requirement | Raised by | Priority | Remarks |
| --- | ----------- | --------- | -------- | ------- |
| R18 | Transfer in two steps: dispatched by the sender, received by the destination. | FS | M | |
| R19 | Stock on the vehicle shows as in transit, not at either site. | FS | M | |
| R20 | Destination records what actually arrived. A shortfall needs a reason and stays visible until closed. | FS | M | Limit for a manager's note: see rule 5 |
| R21 | A store can request items from the godown. | Stores | S | Replaces the phone calls for sizes |
| R22 | Store-to-store transfers. | Stores | C | NJ is not sure about this. See open point 2 |

Rule 5: *"A transfer shortfall of more than 1 piece per 50 sent needs a note
from the store manager before the transfer can be closed."*

Acceptance point 6: *"a transfer cannot be received twice."*

## The sheet: three steps, two moves

```
                 dispatch                      receive
   DRAFT  ─────────────────────▶  DISPATCHED  ─────────────────────▶  RECEIVED
     │        writes TRANSFER_OUT      │         writes TRANSFER_IN       │
     │        at the origin            │         at the destination       │
     │                                 │                                 │
  nothing has moved:            on the vehicle:                  arrived:
  stock is still at             at no site, counted              stock is at the
  the origin, nothing           as in transit (R19)              destination for
  in the ledger                                                  what arrived
```

| Step | What it means | Who | Stock |
| ---- | ------------- | --- | ----- |
| `DRAFT` | the list is being prepared, the tempo has not left | origin site | still at the origin, no ledger entry |
| `DISPATCHED` | gone from the origin, not yet at the destination | origin site (R18) | in transit, at no site (R19) |
| `RECEIVED` | the destination has recorded what actually arrived | destination site (R18, R20) | at the destination, for the quantity that arrived |

**The two moves are the only ones allowed.** Every other step change is
refused by the API:

| Attempt | Response | Why |
| ------- | -------- | --- |
| Receive a `DRAFT` transfer | `422` | it was never dispatched: nothing left the origin, so nothing can arrive (R18) |
| Receive a `RECEIVED` transfer | `409` | a transfer cannot be received twice (acceptance 6) |
| Dispatch a `DISPATCHED` transfer | `409` | the pieces have already left; dispatching again would take them out twice |
| Dispatch a `RECEIVED` transfer | `409` | the journey is over |
| Go back a step | no route allows it | the ledger is append-only (R9, R10); a transfer sent in error is undone by a reverse entry, not by a status change |

There is no step for "cancelled". A `DRAFT` that will not travel is simply
never dispatched — nothing has moved, so there is nothing to undo. Once
`DISPATCHED`, pieces are out of the origin's stock and only a receipt or a
reverse entry can account for them.

## Why in transit is not a fourth step

`DISPATCHED` **is** in transit. The BRD asks for two things that are easy to
confuse:

- R18 is about **who acts and when**: the sender dispatches, the destination
  receives. That is the status.
- R19 is about **where the stock is**: on the vehicle, at neither site. That is
  a quantity, and it is derived, not stored.

So in transit is computed, never typed:

```
in transit = quantity_sent − quantity_received, over the lines of
             transfers whose status is DISPATCHED
```

The ledger makes this fall out on its own. Dispatch writes only the outgoing
side (`TRANSFER_OUT` at the origin). The incoming side (`TRANSFER_IN` at the
destination) is written at receipt, for what **actually** arrived. In between,
the ledger holds pieces that left without a counterpart — which is the
definition of transit. Nothing has to be reconciled: the stock of both sites is
the sum of its movements, and the pieces on the vehicle are in neither sum.

## The status field

`prisma/schema.prisma`:

```prisma
enum TransferStatus {
  DRAFT
  DISPATCHED
  RECEIVED

  @@map("transfer_status")
}
```

Three values, one per step, and no fourth. `DISPATCHED` replaces the earlier
`IN_TRANSIT`, which named the stock rather than the step and did not match the
word the BRD uses in R18. Two values were dropped with it:

- `CLOSED` was set when a transfer arrived complete, while a transfer arriving
  short stayed `RECEIVED`. That mixed two different questions — *has it
  arrived?* and *is anything missing?* — into one field. Arrival is now the
  status; the shortfall is read from the lines, which is where the pieces are
  counted.
- `CANCELLED` was never written by any route. The migration converts `CLOSED`
  rows to `RECEIVED` and fails loudly if a `CANCELLED` row is ever found,
  rather than guessing what it meant.

The shortfall itself is unchanged: `quantity_sent − quantity_received` on the
lines, with `shortfall_note` holding the manager's reason, required above one
piece per 50 (rule 5).

## The API

| Method | Route | Role | Step |
| ------ | ----- | ---- | ---- |
| `POST` | `/api/v1/transfers` | godown, manager, admin | creates and dispatches in one call (appendix A.3) |
| `POST` | `/api/v1/transfers` with `draft: true` | godown, manager, admin | creates a `DRAFT`, moves nothing |
| `POST` | `/api/v1/transfers/{id}/dispatch` | godown, manager, admin | `DRAFT` → `DISPATCHED` |
| `POST` | `/api/v1/transfers/{id}/receive` | manager, godown, admin | `DISPATCHED` → `RECEIVED` |
| `GET` | `/api/v1/transfers` | everyone signed in | the transfers, with `inTransit` per transfer |
| `GET` | `/api/v1/stock?productId=` | everyone signed in | the grid, with `inTransit` per SKU (appendix A.3) |

Appendix A.3 fixes `POST /api/v1/transfers` as "Dispatch", so that is what it
does by default: one call for the ordinary case, where someone loads the tempo
and the paperwork follows. `draft: true` splits it in two for the case the BRD
describes in R21, where a store asks the godown for sizes and the list is
prepared before the tempo leaves.

### In transit, during the dispatched stage

`GET /stock?productId=` (the screen sales staff watch all day) carries it in
three places:

```json
{
  "rows": [
    { "sizeCode": "M", "bySite": { "GDN": { "onHand": 7 }, "S1": { "onHand": 0 } },
      "inTransit": 5 }
  ],
  "totals": { "onHand": 7, "inTransit": 5 },
  "inTransit": [
    { "skuId": "…", "from": "GDN", "to": "S1", "quantity": 5, "transfer": "TR-4471" }
  ]
}
```

The 5 pieces are at neither `GDN` nor `S1` while the transfer is `DISPATCHED`.
The moment it is received, `inTransit` drops and the destination's `onHand`
rises by what arrived.

`GET /transfers` and `GET /transfers/{id}` give the same figure per transfer,
for the tracking screen: `sent`, `received`, and `inTransit`, which is
`sent − received` while the transfer is `DISPATCHED` and 0 once it is not.

**A shortfall is not in transit.** If 3 of 5 arrive, the transfer becomes
`RECEIVED` and `inTransit` goes to 0, not to 2: the 2 missing pieces are not on
a vehicle, they are missing. They are reported as `shortfall` instead, with the
manager's note, and they stay missing in the ledger too — `TRANSFER_OUT` of 5
at the origin against `TRANSFER_IN` of 3 at the destination, so the company's
stock is 2 lower with no sale and no adjustment behind it. That is the
discrepancy R20 wants kept visible; accounting for it means an adjustment with
a reason (R25), not a change of status.

## Checked by

`npm run api:check` (`scripts/api-check.ts`), section "Transfers":

- the two steps: dispatch takes 5 pieces out of the godown, they show as in
  transit at neither site, and the receipt moves them to the store while in
  transit drops by the same amount;
- a transfer that was never dispatched cannot be received (`422`), and after
  the refusal it is still `DRAFT` with nothing in transit;
- dispatching twice is refused (`409`), as is receiving twice (acceptance 6);
- the shortfall rules: 2 missing out of 5 without a note is refused (rule 5),
  and with a note the 2 stay in transit.

## Still open

- **Closing a shortfall (R20).** A shortfall "stays visible until closed", and
  it does stay visible — but nothing closes it, because the BRD does not say
  who may. When the client answers (question Q15 of the
  [decision log](decision-log.md)), it becomes a field on the transfer, not a
  fourth step: closing a shortfall is a decision about pieces, not a stage of
  the journey.
- **Stock requests (R21).** `draft: true` is the half of it that belongs to the
  sender. The store's request itself — who asks, what they asked for, whether
  the godown refused — is not modelled.
- **Store to store (R22).** Refused with a `422` pointing at open point 2 of
  the BRD, which NJ has not decided.
