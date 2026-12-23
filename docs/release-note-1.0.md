# Release 1.0 — release note

> Kashvi Apparel Retail, Stock Control System. BRD LV/DEL/BRD/2026-115 v1.0.
> Written on 18 December 2026, against commit `b9a76e6` plus the work on the
> live stock that is not committed yet. Submission is due on 25 December.

Release 1.0 is a **stock ledger with an API, one screen and the client's own
data loaded**. It is not the whole system the BRD describes, and the list below
says which part is which. Everything marked here as working is marked against a
check that runs, named in [`requirements.md`](requirements.md).

## What this release does

| Area | What works |
| ---- | ---------- |
| Sign-in and access | One login per person, one role, the sites they may act on. Passwords are stored with scrypt and a per-user salt. Every rule is enforced on the server, never on a screen |
| Several companies | One installation, several companies. A request for another company's record answers 404, never 403 — annexure A.2 |
| The ledger | Stock changes only by a recorded entry. Nothing is updated or deleted: a correction is a reverse entry. Stock can never go below zero. A stock card per item and site shows a running balance |
| Receiving | Goods receipt against a supplier challan, purchase orders with part deliveries, and a receipt beyond the quantity ordered refused. A set of ratio 1-2-2-2-1 adds exactly eight pieces in the right sizes |
| Transfers | Three steps — draft, dispatched, received — with the pieces visible in transit in between, a shortfall rule above 1 piece per 50 sent, and a transfer that cannot be received twice |
| Counts | A count by the floor staff waits for approval. A difference up to 2 pieces per rack is the store manager's to approve; anything larger goes to the godown in-charge or an administrator. Approval posts the adjustment to the ledger |
| Adjustments | A fixed list of reasons, a note required for "other", and an administrator required above 20 pieces or Rs 25,000 at MRP |
| The client's file | The 18 November stock dump loads as a background job, with a row-by-row report of 4,806 rows and the cleaning applied to each. Loading it again does not duplicate anything |
| Live stock | A figure that changes at one site appears at another without a refresh, over Socket.io, one room per company |
| The screen | One: the stock grid for a style, colours against sizes, one column per site, live |

## What this release does not do

| Missing | Consequence |
| ------- | ----------- |
| Holds and alterations (R31 to R34) | A piece kept aside for a customer cannot be recorded, so acceptance point 2 cannot be shown |
| Breaking a set (R29) | Loose sizes cannot be taken out of a set, so the second half of acceptance point 4 cannot be shown |
| The ageing list (R35 to R37) | No list of stock older than 90 days, so acceptance point 8 cannot be shown, and the end-of-season move is manual |
| Every screen but the stock grid | Receiving, transfers, counts, the ageing list and the printed documents are reachable only through the API |
| A deployment the client can open | `render.yaml` describes a staging service; no address is published, and the blueprint serves the API alone with no seeded user. See [`submission.md`](submission.md) |
| A restore, demonstrated once (10.5) | Nothing in the repository takes a dump or restores one |

## Acceptance, point by point

Five of the ten points of BRD section 12 are proved by a check that runs, two
are half-proved, three are not: **1, 3, 5, 6 and 9 pass; 4 and 7 are half; 2, 8
and 10 do not.** The full table, with the name of the check behind each, is in
[`requirements.md`](requirements.md).

## How it is checked

| Command | On 18 December 2026 |
| ------- | ------------------- |
| `npm run db:check` | 27 of 27 — the ledger and the documents, in a transaction that is rolled back |
| `npm run api:check` | 114 of 114 — the API end to end as the five roles, live feed included |
| `npm run company:check` | 25 of 25 — two companies, neither seeing the other |
| `npm run walkthrough` | 3 of 5 situations end to end, 15 steps done, 2 blocked — holds, and a set receipt on the client's own styles |

No security scan has been run. The checks have never run on a pull request: the
workflow in `.github/workflows/checks.yml` was written on 18 December and has
not been triggered yet.

## Known limits

- **Nothing is replayed after a disconnection.** A screen that loses its socket
  shows the figure it last read until the next event or a reload.
- **The live screen runs in development only.** Vite proxies `/api` and
  `/realtime`; nothing builds the screen into the deployed service.
- **The lookup has not been timed where it matters.** 43 to 63 ms on a developer
  machine against a local database; nothing measured on the store computers or
  over the shop's line, which is what expectation 10.1 is about.
- **A free Render service sleeps.** The first request after an idle period takes
  20 to 30 seconds.
- **Check data lives in the development database.** `api:check` leaves styles
  named `CHK-…` and orders named `PO-…` behind; the ledger is append-only, so
  they stay.

## Upgrading

The database is created from the migrations in `prisma/migrations`, applied with
`npx prisma migrate deploy`. There is no data migration to run: release 1.0 is
the first release. `npm run db:reset` rebuilds a development database from
nothing — it destroys the data in it.
