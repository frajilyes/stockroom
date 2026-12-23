# Requirements: what proves each one

> BRD LV/DEL/BRD/2026-115 v1.0: section 7 (R1 to R40), section 11 (the ten
> agreed rules), section 12 (acceptance) and annexure A.

Every client requirement is listed below against the thing that proves it: a
named check in one of the three automated check scripts, a database constraint,
or — where there is nothing yet — the test that would close the gap. Nothing is
ticked off against an intention.

| Script | Command | What it drives |
| ------ | ------- | -------------- |
| `scripts/company-check.ts` | `npm run company:check` | two companies, one signed-in user each: no company sees the other's stock (R3, acceptance 1) |
| `scripts/api-check.ts` | `npm run api:check` | the API end to end, through the real database, as the five roles |
| `prisma/checks/ledger.sql` | `npm run db:check` | the ledger and the documents below the API, in a transaction that is rolled back |
| `scripts/walkthrough.ts` | `npm run walkthrough` | the five ordinary situations of a client walkthrough, through the API only, against any address ([`submission.md`](submission.md)) |

All three ran against PostgreSQL 18, last on 20 December 2026: **27 of 27** in
`db:check`, **119 of 119** in `api:check`, **25 of 25** in `company:check`, and
`company:check` again on the same database to prove it is idempotent. The 119
ran twice: once against the API directly and once through the Vite proxy
(`npm run api:check:proxy`), which is the route a browser tab takes, websocket
upgrade included. A row below marked **ok** is ticked against a check from that
run, not against a check that merely exists.

**One screen exists.** `src/StockScreen.tsx` reads a style's grid and keeps it
live over Socket.io (see [`live-stock.md`](live-stock.md)). It is the only one:
receiving, transfers, counts, the ageing list and the printed documents are
still API-only, so module 9 of [`team-phase-1.md`](team-phase-1.md) is barely
started. A row below is ticked against a screen only where that screen is named.

Legend: **ok** proved by a check that runs; **part** implemented but not fully
proved or not fully built; **no** not built.

## 7.1 Sites, users and access

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R1 | One login per person, tied to one or more sites, with one role. | M | ok | `api:check` "Health and authentication": login as the four roles, `wrong password -> 401`, `no token -> 401`; `app_user` + `user_site` + `staff_role` |
| R2 | A user sees stock at all sites but acts only at their own. | M | ok | `api:check` "Site scope (R2)": `selling on a site you are not assigned to -> refused`, `but reading covers all sites` |
| R3 | Several companies on one installation, without their data mixing. | M | ok | `company:check`, the whole file: two companies holding the same style code and SKU code, 12 pieces against 7, neither visible to the other |
| R4 | A user who leaves is switched off the same day. | S | part | `app_user.is_active`, and `POST /auth/login` refuses an inactive account. No check asserts it: one login attempt as a deactivated account, expecting `401`, closes this |

## 7.2 Item master

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R5 | Style with name, category, fabric, supplier, season and MRP. | M | ok | `style` + `style_color.mrp` (rule 4: MRP per style and colour); `api:check` "Search and stock reading (R7)" reads them back through `GET /products` |
| R6 | A style has colours, each colour has sizes, each style-colour-size is one SKU with its own stock. | M | ok | `style_color` + `sku` with `@@unique([styleColorId, sizeId])`; `db:check` FAIL 14 refuses a duplicate style-colour + size |
| R7 | Look up a style and see colours against sizes, with stock at own store and the others. | M | part | `GET /stock?productId=` returns the grid, proved by `api:check` "Search and stock reading (R7)", and `src/StockScreen.tsx` now draws it colour by size with a column per site. Still thin for all-day use: lookup is by style code only, with no search by name, category or season, and no set view |
| R8 | A style can be marked discontinued and stays in history. | S | part | `style.is_discontinued` exists and is returned by `GET /products`. No route sets it and no check covers it |

## 7.3 Stock and its history

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R9 | Stock changes only through a recorded transaction; no screen overwrites a quantity. | M | ok | `record_stock_movement` is the only writer (decision D18); `db:check` FAIL 3 and FAIL 4 refuse `UPDATE` and `DELETE` on `stock_movement` |
| R10 | Each transaction carries item, site, quantity, type, reason, user and time, and cannot be edited. Corrections by reverse entry. | M | ok | `api:check` "Movements, negative stock (R11) and correction (R10)": `reversal -> new entry (R10)`, `the original sale is still in the ledger` |
| R11 | Stock can never go below zero. | M | ok | `api:check` `selling below zero -> refused (R11)`; `db:check` FAIL 5 on the same rule below the API |
| R12 | A stock card per item and site with a running balance. | S | ok | `api:check` `the stock card shows a running balance (R12)` against `GET /stock/card` |
| R13 | Two people on the same item at once must not lose each other's entries. | M | ok | `api:check` "Concurrency (R13, acceptance 3)", two runs: 50 parallel entries against ample stock, all 50 accepted and the stock exact; then 50 against **20** pieces, exactly 20 accepted, 30 refused, the item landing on zero and never below (R11 under concurrency) |

## 7.4 Receiving

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R14 | Record a purchase order with supplier, site and item lines. | M | ok | `api:check` "Purchase orders: part receipt and over-receipt (R14, R15, R16)"; `POST /purchase-orders`, `GET /purchase-orders` |
| R15 | Receive against a PO in one or more deliveries; part delivery is normal. | M | ok | `api:check` same section: 3 of 5 leaves the order `PART_RECEIVED` with 2 open, the last 2 close it; `db:check` FAIL 15 |
| R16 | Receiving more than was ordered is not allowed. | M | ok | `api:check` same section (6 of 5, and 3 + 3 of 5, both `422`); `db:check` FAIL 16 on the constraint. See [`purchase-orders.md`](purchase-orders.md) |
| R17 | Each received line records the supplier challan number and the season. | M | part | `receipt.challan_no` and `receipt.season_id` are filled by `POST /receipts`, but they sit **on the receipt, not on each line**, and both are optional. Making them required per line is a schema change; the client has to confirm one challan can cover lines of two seasons |

## 7.5 Transfers

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R18 | Transfer in two steps: dispatched by the sender, received by the destination. | M | ok | `api:check` "Transfer steps: draft, dispatched, received (R18, R19)"; `db:check` FAIL 19 and FAIL 22 on the dates. See [`transfers.md`](transfers.md) |
| R19 | Stock on the vehicle shows as in transit, at neither site. | M | ok | `api:check` "Transfers (R18, R19, R20, rule 5, acceptance 6)": in transit at neither site between the two moves |
| R20 | The destination records what actually arrived; a shortfall needs a reason and stays visible until closed. | M | part | Arrival and shortfall are recorded and stay visible (`api:check`, same section, with rule 5). **Nothing closes a shortfall**: the BRD does not say who may (question Q15) |
| R21 | A store can request items from the godown. | S | part | `POST /transfers` with `draft: true` covers the sender's half. The request itself — who asked, for what, whether it was refused — is not modelled (question Q16) |
| R22 | Store-to-store transfers. | C | no | Refused with a `422` pointing at open point 2, which NJ has not decided (decision D21) |

## 7.6 Counts and adjustments

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R23 | Count part of a store at a time, by rack or item group. | M | part | `stock_count.rack_id` records the rack counted. Nothing plans the rotation or checks every rack comes round (question Q19) |
| R24 | The person counting does not see the system figure. | M | ok | `api:check` `the response does not show the system figure (R24)`, and the approver's own read shows it |
| R25 | A difference becomes an adjustment only when approved, with a reason. | M | ok | `api:check` "Stock count (R23 to R25, rule 6, acceptance 9)": pending count moves no stock and writes nothing in the ledger, approval writes the adjustment; `db:check` FAIL 23 to FAIL 27. See [`counts.md`](counts.md) |
| R26 | Counting should not stop sales at the store. | S | part | True by construction: a count writes nothing until it is approved, so stock stays sellable while it is pending (`api:check`, `a pending count moves no stock`). No check sells a piece mid-count: one sale between the count and its approval, expecting `201`, closes this |

## 7.7 Sets and loose pieces

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R27 | A set is defined per style-colour with a size ratio (1-2-2-2-1). | M | part | `set_definition` + `set_ratio_line`, used by the receipt and transfer routes. Ratios are entered in the database, not through the API (question Q11) |
| R28 | Receiving or transferring a set moves the right number of pieces of each size in one entry. | M | ok | `api:check` `a 1-2-2-2-1 set adds exactly 8 pieces (acceptance 4)` and `the 8 pieces are in the right sizes` |
| R29 | A set can be broken at any site into loose pieces, recorded with who and when; a broken set cannot be transferred as a set. | M | no | Not built: no route breaks a set, so the second half of acceptance point 4 has nothing to refuse. Needs a `POST /sets/{id}/break` writing the operation to the ledger, and a check that transferring the broken set as a set is refused |
| R30 | Loose pieces can be made up into a set again. | C | no | Not built. PS doubts it is needed; lowest priority in the BRD |

## 7.8 Holds and alterations

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R31 | A piece can be held for a customer, with name and phone, for up to 3 days. | M | no | The `hold` model exists with its dates and status; no route creates a hold |
| R32 | A piece on hold or at the tailor is not available for sale or transfer. | M | part | `available = on_hand − held` is computed over active holds in `stockByStyle`, so the read side is done and `GET /stock` returns it. Untested, because nothing can create a hold yet — which is also acceptance point 2, still open |
| R33 | A hold past its date is released automatically and listed for the store manager. | M | no | Not built. BullMQ is already running for the file load, so the release job has somewhere to live |
| R34 | Alteration: who has the piece and when it is due back. | S | no | Not modelled: whether the tailor is a site or a status is open point 4 |

## 7.9 Seasons and ageing

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R35 | Stock older than 90 days from first receipt, by style, colour and size, with site and MRP value. | M | no | Not built. The data it needs is in place: `style_color.first_receipt_at`, `category.ageing_days` (rule 8), `style_color.mrp`. Questions Q6 and Q7 affect the rows with no MRP and no first-receipt date |
| R36 | Styles on the list can be marked "move to outlet", creating the transfer to Dewas Naka. | M | no | Not built; it is the ageing list plus a transfer to site `OUT`, which already exists |
| R37 | Stock at the outlet is excluded from the ageing list. | S | no | Not built. `site.kind = OUTLET` is the filter it needs |

## 7.10 Loading existing data

| Ref | Requirement | Pri | State | Proved by |
| --- | ----------- | --- | ----- | --------- |
| R38 | Load all items and opening stock from the old system's export. | M | ok | `npm run db:load` and `POST /imports/stock-dump` (BullMQ); 4,806 rows of `KASHVI_STOCK_DUMP_18NOV.xlsx`. See [`data-loading.md`](data-loading.md) |
| R39 | A row-by-row report of what was loaded, corrected and left out. | M | ok | `import_batch` + `import_row`, one row per row of the file, read through `GET /imports/{id}/rows` |
| R40 | Loading the file again must not create duplicates. | M | part | The loader recognises a file it has already loaded (`import_batch.file_hash`) and writes with `upsert`. Proved by hand, not by a check: loading twice and comparing the totals is acceptance point 7 and belongs in a script |

## 10 Other expectations (section 10)

The BRD's section 10 is not numbered as requirements, so these are its bullets
in order.

| Ref | Expectation | State | Proved by |
| --- | ----------- | ----- | --------- |
| 10.1 | Looking up an item should feel instant, "not more than a second", on store computers five to eight years old on one broadband line. | part | A grid read is 44 ms here (median of 12 reads, developer machine, local database). Nothing has been measured on the client's machines or over their line, and no check asserts a ceiling |
| 10.2 | Stock changing at one site shows at another without refreshing; a few seconds' delay is acceptable. | ok | `api:check` "Live stock over Socket.io": two sockets on one token both receive `stock:changed` after a sale, with the figure the POST returned. Since 20 December the whole suite also runs through the Vite proxy (`npm run api:check:proxy`), so the browser's own route — including the websocket upgrade on `/realtime` — is checked rather than walked by hand. See [`live-stock.md`](live-stock.md) and [`live-stock-briefing.md`](live-stock-briefing.md) |
| 10.3 | Staff can use the main screens after a one-page guide; no classroom training. | part | [`staff-guide.md`](staff-guide.md) is that page for the stock grid: sign in, read the grid, record a piece sold, what the flash means, when to ask for a count. It covers the only screen there is, so the expectation is met for one screen out of the seven the BRD implies |
| 10.4 | Passwords are never stored readable; access rules are enforced on the server. | ok | scrypt with a per-user salt in `server/auth/password.ts`; every rule is a middleware or a database constraint, never a screen check — `api:check` proves the role and site refusals (R2, rule 6, rule 7) and `wrong password -> 401` |
| 10.5 | Data can be restored if something goes wrong, demonstrated once. | no | Nothing on backups or restore: no dump schedule, no restore run |
| 10.6 | Loading the item file takes minutes, not hours. | part | The load runs as a BullMQ job and the 4,806-row file loads (R38 to R40), but no run has been timed and recorded |

## The ten agreed rules (section 11)

| No. | Rule | State | Proved by |
| --- | ---- | ----- | --------- |
| 1 | Stock is kept in pieces; a set is a way of moving pieces. | ok | `stock_movement.quantity` is always pieces; `api:check` set receipt (R28) |
| 2 | Age counts from first receipt of that style and colour anywhere in the group. | part | `style_color.first_receipt_at` is group-wide, as the rule asks. Unused until R35 exists |
| 3 | A hold lasts 3 days including the day it is placed; one 2-day extension. | no | `hold.expires_at` and `extended_at` are modelled; no route (R31) |
| 4 | MRP is per style and colour; size does not change the price. | ok | `mrp` sits on `style_color`, not on `sku` |
| 5 | A shortfall above 1 piece per 50 sent needs the manager's note. | ok | `RULES.shortfallPerSent`; `api:check` transfers section, with and without the note |
| 6 | A count difference up to 2 pieces per rack can be approved by the store manager; above that, godown or administrator. | ok | `assertCountApprovalAllowed`; `api:check` pins the boundary from both sides — `a difference of 2 is the manager's to approve -> 200`, `a difference of 3 is not -> refused`, `difference of 5 approved by a manager -> refused`. Until 18 December only the 5-piece case was pinned, so moving the limit to 3 passed every check ([`review-rehearsal.md`](review-rehearsal.md)) |
| 7 | A manual adjustment above 20 pieces or Rs 25,000 at MRP needs an administrator. | ok | `assertAdjustmentAllowed`; `api:check` `adjustment of 25 pieces by the godown -> refused (rule 7)` |
| 8 | The ageing threshold is 90 days and can be set per category. | part | `category.ageing_days` defaults to 90 and is per category. Unused until R35 exists |
| 9 | Adjustment reasons come from a fixed list; "other" needs a note. | ok | `adjustment_reason` enum and the `stock_movement_other_reason_needs_note` constraint; `api:check` `reason OTHER without a note -> refused (rule 9)` |
| 10 | Nothing is deleted; styles, users and sites are made inactive. | part | `is_active` / `is_discontinued` everywhere, and the ledger refuses `DELETE` (`db:check` FAIL 4). No route deactivates anything yet (see R4, R8) |

## Acceptance (section 12)

| No. | Acceptance point | State | Proved by |
| --- | ---------------- | ----- | --------- |
| 1 | A user from another company cannot see any Kashvi record. | ok | `company:check`: a signed-in administrator of another company gets `404` on the other company's stock, stock card, item record and ledger, and `GET /products?search=` returns the company's own item only. The same file asks for a real Kashvi style and gets `404` |
| 2 | A piece on hold cannot be transferred or counted as available by any route. | no | Blocked on R31: nothing can place a hold, so there is nothing to refuse. `available` already subtracts holds |
| 3 | Fifty simultaneous entries on one SKU leave the stock exact. | ok | `api:check` "Concurrency (R13, acceptance 3)". Proved both where every entry can succeed and where the pieces run out: in each case stock on hand equals the sum of every movement of that item, read back from SQL and from `stock_now()` |
| 4 | A set of ratio 1-2-2-2-1 adds exactly eight pieces; transferring a broken set as a set is refused. | part | First half: `api:check` `a 1-2-2-2-1 set adds exactly 8 pieces (acceptance 4)`. Second half blocked on R29 |
| 5 | A receipt beyond the ordered quantity is refused. | ok | `api:check` purchase order section; `db:check` FAIL 16 |
| 6 | A transfer cannot be received twice. | ok | `api:check` transfer steps section (`409`) |
| 7 | The stock file loaded twice gives the same result and a row report totalling 4,806. | part | The loader is idempotent (R40) and the report exists (R39). Not yet a check that loads twice and compares |
| 8 | The ageing list for a date chosen at the review matches a hand count. | no | Blocked on R35 |
| 9 | A large count difference cannot be approved by a store manager. | ok | `api:check` `difference of 5 approved by a manager -> refused (rule 6, acceptance 9)` |
| 10 | The client's walkthrough passes: five situations, not shared beforehand. | **no** | Nothing to automate: the five are not shared beforehand. Rehearsed instead on five ordinary situations from BRD section 3 — `npm run walkthrough`, **3 of 5 end to end on 16 December and again on 18 December**, blocked on holds and on a set receipt in the client's own data. See [`submission.md`](submission.md) |

## Annexure A, the conditions LogicVeda sets

| Ref | Condition | State | Proved by |
| --- | --------- | ----- | --------- |
| A.2 | A request for another company's record must return "not found". | ok | `company:check`: `404`, never `403`, on every read path tested, and the body carries no id or figure of the other company |
| A.3 | The fixed addresses behave as listed. | part | All eight exist and answer: `api:check` exercises each one. `GET /api/v1/health` included |
| A.4 | Automated tests and a build run on every pull request. | part | `.github/workflows/checks.yml` runs lint, build, `db:check`, `api:check` and `company:check` against Postgres 18 and Redis 8. It has never run: no change has gone through a pull request yet — eight commits straight onto `main`, all from one account |
| A.4 | The deliverables at release: tagged source, live address with a test login per role, row report, design document, release note, staff guide, test and scan results, demo video. | part | Three of the eight are ready — the row report, the [release note](release-note-1.0.md) and the [staff guide](staff-guide.md) — and two are half-done. Item by item, with an owner and a date, in [`submission.md`](submission.md) |

## What is missing, in one list

Ordered by what the BRD marks must-have:

1. **Holds** (R31, R33, acceptance 2) — the model is there, the routes are not.
2. **Breaking sets** (R29, second half of acceptance 4).
3. **The ageing list** (R35, R36, acceptance 8), with R37 behind it.
4. **Nearly every screen** — the stock grid is live (R7, 10.2), the receipt,
   transfer, count, ageing and printing screens are not built.
5. **Challan and season per receipt line** (R17), today per receipt and optional.
6. **Closing a shortfall** (R20) and **refusing a count** (Q17), both waiting on
   the client.
7. **A check that loads the file twice** (R40, acceptance 7), and a timed load
   (10.6).
8. **The pull-request workflow** (annexure A.4).
9. **A restore, demonstrated once** (10.5), and a one-page guide for the staff
   (10.3).
10. **The submission itself** — no tag, no recorded live address, no release
    note, no demo video: [`submission.md`](submission.md).
