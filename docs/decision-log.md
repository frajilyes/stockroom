# Decision log

> Kept in the repository, as appendix A.4 of the BRD requires.
> Sources: BRD LV/DEL/BRD/2026-115 v1.0, `KASHVI_document_formats.pdf`,
> `KASHVI_STOCK_DUMP_18NOV.xlsx`.

Each decision says what was chosen, why, and what undoing it would cost. The
questions for the client are at the end of the page: the BRD asks us to raise
them with Mr Jain rather than assume.

## Data model

**D1 — The client's "style" is the article; the variant axes are color and
size.** The BRD defines the SKU as "one style in one colour and one size"
(abbreviations, p. 2) and R6 says "a style has colours, and each colour has
sizes". The model follows that sentence: `Style` → `StyleColor` → `Sku`. An
earlier version of this repository treated "style" as a third axis (Anarkali,
A-Line): that was a misreading, there is no such column in the client file.

**D2 — The MRP is held by the style-color.** BRD rule 4. Checked on the 4,806
rows: no style-color has two different MRPs.

**D3 — `first_receipt_at` is held by the style-color, and is the earliest date
in the file.** Rule 2: age runs from the first receipt of that style and color
anywhere in the group, not from arrival at the store.

**D4 — The seven sites use the file's codes** (`S1` to `S5`, `OUT`, `GDN`),
because they are the only keys that link the file to the model. `OUT` is the
Dewas Naka factory outlet, `GDN` the Palda godown, whose address comes from the
header of the client's documents.

**D5 — Computed stock is physical stock, not available stock.** The views are
called `stock_on_hand`. R32 requires that a piece on hold or at the tailor does
not count as available: available stock will be computed by subtracting holds,
once that module ships. Naming the view "available" today would have been a lie.

**D6 — Letter sizes and numeric sizes stay separate**, with their family in
`size.kind`. Open point 6: merging them is the client's decision, and it would
be irreversible if we took it now.

**D7 — Everything carries its company.** R3 and appendix A.2: several companies
on one installation. `record_stock_movement` derives the company from the SKU
and refuses a site belonging to another one.

## Ledger

**D8 — The ledger is append-only, at the database level.** R9 and R10: no screen
can overwrite a quantity, and an entry can no longer be changed. Triggers refuse
`UPDATE`, `DELETE` and `TRUNCATE`, including from `psql`. A mistake is corrected
by a reverse entry (`reverse_stock_movement`).

**D9 — Stock cannot go below zero, and the database enforces it.** R11.
`record_stock_movement` takes an advisory lock on the (SKU, site) pair, writes,
then checks the sum and refuses if it is negative.

**D10 — The advisory lock also answers R13.** Two simultaneous entries on the
same SKU are serialized, so none is lost and the negative-stock check stays
correct. That is acceptance criterion 3 (fifty simultaneous entries).

**D11 — Adjustment reasons are a closed list** (rule 9), and the "other" reason
requires a note — a constraint checked by the database.

## Loading the client file

The details are in [`data-loading.md`](data-loading.md).

**D12 — The 309 rows without a color are loaded under a "not specified"
color**, not dropped: they carry real stock. They are flagged row by row in the
report.

**D13 — The 56 negative quantities are set to 0**, by R11, each one flagged.

**D14 — The 41,598 godown pieces are taken as pieces.** Open point 5: the file
does not say which ones are sets. It is the biggest risk of the load, and it is
written in the `summary` of the import batch.

**D15 — Normalizing a spelling does not count as a fix.** Otherwise 90% of the
rows would be marked "fixed" and the report would be useless. Spellings brought
to a canonical value (style code, color, season, supplier, size) are noted on
the row but leave the outcome at `LOADED`; `FIXED` is kept for rows where a
value was **changed, inferred or dropped**.

**D16 — The fabric and the style name are inferred from the free text `DESC`.**
The fabric from a list of materials, the name by keeping the most frequent and
shortest variant. It is an interpretation; it is easy to revisit since `DESC` is
kept in `import_row.raw`.

**D17 — Staff accounts use the `kashvi.example` domain.** The client supplied no
email addresses. This domain does not exist, so no message can reach a real
mailbox during testing.

## Questions for the client

To raise with Mr Jain through the Team Workspace. The first six open points of
the BRD stay open; these come on top and come from the file.

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q1 | Which store is `S1`, `S2`, `S3`, `S4`, `S5`? The BRD only names Rajwada and Vijay Nagar. | The seven sites are in the database under the provisional names "Store S1"... A screen showing "Store S3" helps nobody |
| Q2 | Which `GDN` quantities are in sets, and with what ratio? (open point 5) | 41,598 pieces at stake; a row in sets is worth 8 to 10 times its loaded value |
| Q3 | Should sizes 38 to 44 be merged with S to XXL? (open point 6) | 1,088 rows; decides whether a customer looking for "L" should see 42 |
| Q4 | Do Palazzo and Legging count as ethnic or casual? | The segment is set per category; it feeds the ageing list totals |
| Q5 | The 309 rows without a color: can the color be recovered from the registers? | They currently sit under "Color not specified"; impossible to find in store |
| Q6 | The 208 rows without an MRP (empty or zero): where should the price come from? | R35 asks for the MRP value in the ageing list; without a price, the row has no value |
| Q7 | The 804 rows without a first receipt date: is there another source? | Without a date, the age of those rows cannot be computed (R35) |
| Q8 | The 56 negative cells: is a count needed before go-live? | Set to 0 at load; the real difference is unknown |

## Movement API (added on 8 December 2026)

**D18 — The API never writes to `stock_movement` directly.** Everything goes
through the ledger's SQL functions. Rules R9 to R13 therefore hold for any
client of the database, not only for this Node server.

**D19 — Refusals coming from the database are translated into HTTP codes.**
PostgreSQL raises a SQLSTATE, Prisma wraps it in a `P2010` error: without
translation, "negative stock refused" came out as a `500`. That was the case on
the first try, and it is fixed.

**D20 — Count approval is outside the site scope for the godown and
administrators.** R2 says you only act on your own sites, but rule 6 gives
differences of more than 2 pieces to the godown or an administrator — who are
not assigned to the store being counted. Rule 6 is more specific, so it wins.
The store manager stays bound by R2.

**D21 — A direct transfer between two stores is refused** (`422`), with a
message pointing to open point 2. The current process goes through the godown;
opening that door before the client decides would have been harder to close.

**D22 — The ledger's sign convention is exposed as is.** A sale is entered as
`quantity: -3`. The API refuses a positive sale instead of silently fixing the
sign: a sign guessed one way or the other distorts the stock.

**D23 — `SOLD` is entered one at a time.** The BRD plans a daily entry of sales
per store while the till stays on the old program (5.2), but the format of that
entry depends on open point 3.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q9 | Rule 6: "up to 2 pieces of difference per rack" — is it the sum of the count's differences, or the difference of one line? | We took the sum of absolute differences, which is the most cautious. A count of 30 lines with 1 piece of difference each goes to the godown today |
| Q10 | Will daily sales arrive line by line or in a batch per store? (open point 3) | Decides whether a sales import route is needed before go-live |
| Q11 | Who defines set ratios, and on which screen? | Receiving them works, but the ratios are entered directly in the database today |

## Purchase orders and part receipts (added on 11 December 2026)

> BRD section 7.4, R14 to R17, and acceptance point 5. Written up in
> [`purchase-orders.md`](purchase-orders.md).

**D24 — The quantity received is stored on the order line, not summed from the
receipt lines.** `purchase_order_line` now carries `quantity_received` beside
`quantity_ordered`, as a running total. The sum over `receipt_line` gave the
same figure and needed no column, but it gave nothing to lock: R16 has to hold
for two deliveries booked at the same second (R13), and a lock needs a row.
With the total on the line there is exactly one row per order line to lock.
Undoing it means dropping the column and going back to the sum — the receipt
lines still carry everything needed to rebuild it, and the migration that adds
the column does rebuild it that way.

**D25 — R16 is enforced twice: in the route and in the database.** The route
compares the delivery against what is still open and answers `422` with a
sentence naming the SKU, the quantity asked and the quantity open — the
message the godown reads. The constraint
`purchase_order_line_not_over_received` then refuses the row whatever the
writer. One without the other was not enough: the constraint alone gives a
message nobody can act on, and the route alone is a rule that any script or
later screen can walk past.

**D26 — An over-receipt is refused, not warned about.** The BRD records the
argument: FS (the client's merchandiser) asked for a warning only, DA raised the
rule, NJ decided it is not allowed, and acceptance point 5 repeats it. So
nothing is written at all — not the receipt, not the ledger entries, not the
part of the delivery that would have fitted. A supplier who sends 6 against an
order for 5 has to be dealt with before anything is booked, which is what
"not allowed" means.

**D27 — The order's status is derived from its lines, never typed.** `SENT`
while nothing has arrived, `PART_RECEIVED` while any line still has pieces
open (R15), `CLOSED` once every line is full. A `CLOSED` or `CANCELLED` order
takes no further delivery.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q12 | Should a purchase order carry a cost price per line? | R14 asks only for supplier, site and item lines, so there is no price on the order today. If accounts want purchase value, it has to be added before the first real order |
| Q13 | Who may short-close an order the supplier will never complete, and does it need a reason? | A part-received order stays open for ever today. Nothing in the BRD says who closes it, so there is no route for it |
| Q14 | Can an order be placed in sets, or only in pieces? | R28 covers receiving in sets, and a set receipt is expanded to pieces before it is matched to the order lines. Ordering in sets is not in the BRD and is not modelled |

## Transfer steps (added on 11 December 2026)

> BRD section 7.5, R18 to R20, rule 5 and acceptance point 6. Written up in
> [`transfers.md`](transfers.md).

**D28 — A transfer has three steps and the status field has exactly three
values:** `DRAFT`, `DISPATCHED`, `RECEIVED`. `IN_TRANSIT` was renamed
`DISPATCHED`, because it named where the stock was rather than the step someone
had taken, and R18 says "dispatched by the sender, received by the
destination". Two values were dropped with it:

- `CLOSED` was set when a transfer arrived complete, while one arriving short
  stayed `RECEIVED`. That put two different questions — *has it arrived?* and
  *is anything missing?* — into one field, and made `RECEIVED` mean "arrived
  short". Arrival is now the step; the shortfall is read from the lines.
- `CANCELLED` was never written by any route. The migration converts `CLOSED`
  to `RECEIVED` and fails loudly on a `CANCELLED` row rather than guessing what
  it meant. Undoing this means adding the values back; no data is lost by the
  conversion, since a complete arrival is exactly a receipt with no shortfall.

**D29 — Stock in transit is derived, never stored.** R19 asks that stock on the
vehicle show at neither site. That falls out of the ledger on its own: dispatch
writes only `TRANSFER_OUT` at the origin, receipt writes `TRANSFER_IN` at the
destination for what actually arrived, and in between the pieces are in no
site's sum. So in transit is `quantity_sent − quantity_received` over the lines
of dispatched transfers, computed on read. A stored in-transit figure would be
a second truth to keep in step with the ledger.

**D30 — A shortfall is not in transit.** If 3 of 5 arrive, the transfer becomes
`RECEIVED` and in transit goes to 0, not to 2. The 2 missing pieces are not on
a vehicle; they are missing, and they show as `shortfall` with the manager's
note (rule 5). They stay missing in the ledger too, which is the discrepancy
R20 wants kept visible. Accounting for them is an adjustment with a reason
(R25), not a change of step.

**D31 — Illegal step changes are refused, and there is no route back.**
Receiving a transfer that was never dispatched is a `422` (nothing left the
origin, so nothing can arrive); receiving or dispatching one twice is a `409`.
No route moves a transfer backwards: the ledger is append-only (R9, R10), so a
transfer sent in error is undone by a reverse entry, not by a status change.
Database constraints back the steps up — a dispatched transfer must carry a
dispatch date, a received one a receipt date, and a line cannot receive more
than was sent.

**D32 — `POST /transfers` still dispatches in one call.** Appendix A.3 fixes
that address as "Dispatch", and the ordinary case is someone loading the tempo
with the paperwork following. `draft: true` splits it in two, for the case R21
describes where a store asks the godown for sizes and the list is prepared
before the tempo leaves; `POST /transfers/{id}/dispatch` then sends it.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q15 | R20: who may close a shortfall, and does closing it write an adjustment? | A shortfall stays visible for ever today, which satisfies "stays visible" but never "until closed". It will be a field on the transfer, not a fourth step |
| Q16 | Does a store's request for stock (R21) need its own document, or is a draft transfer at the godown enough? | `draft: true` covers the sender's half. Who asked, for what, and whether the godown refused, is not recorded |

## Counts and approval (added on 12 December 2026)

> BRD R23 to R25, rule 6, rule 9 and acceptance point 9. Written up in
> [`counts.md`](counts.md).

**D33 — A count records an observation, not a correction.** `POST /counts`
writes the count and its lines and touches nothing else: the stock of the site
is exactly what it was before. Whether the shelf or the system is right is a
second decision, taken by someone else (R25), and that decision is the only
thing that writes to the ledger.

**D34 — The difference decides the status, and the status defaults to
pending.** A count whose lines all agree with the system is written `MATCHED`;
any difference leaves it `PENDING`, which is also the column default. The
alternative — one status for "submitted", with the approver sorting the counts
out — puts the whole morning's counting in front of them when most racks are
right.

**D35 — A count with no difference cannot be approved** (`422`). There is
nothing to approve and nothing to post, and an approval that writes no
adjustment would be an approval nobody can account for. The count is still kept
in full: it is the proof the rack was checked.

**D36 — The difference is derived, never stored.** The lines keep
`counted_quantity` and `system_quantity`, frozen at count time, and the
difference is the subtraction, computed on read. A stored difference is a third
figure that can disagree with the two it comes from. Same reasoning as stock in
transit (D29).

**D37 — "No movement before approval" is enforced in the database too.** A
trigger on `stock_movement` refuses a `COUNT_ADJUSTMENT` whose `document_ref`
names a count that is not approved. The route already never posts one, but the
rule now holds for any writer, as R16 does on purchase orders (D25). It is why
the approve transaction sets the status before posting the movements: the guard
reads the status in the same transaction. An adjustment whose reference matches
no count is untouched — that is rule 7's one-off adjustment, and it keeps its
own limits.

**D38 — `count_status` holds three values:** `PENDING`, `MATCHED`, `APPROVED`.
`OPEN` and `SUBMITTED` described a form being filled in rather than a count,
and a count is recorded in one call. `REJECTED` was never written by any route,
and nothing in the BRD says who may refuse a difference or what the count
becomes afterwards; the migration stops rather than guess what an existing
`REJECTED` row meant. Undoing this means adding the value back with the route
that writes it.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q17 | Who may refuse a counted difference, and is the count then recounted or written off? | A count the approver does not accept stays pending for ever today. It stays visible, which R25 needs, but nothing closes it and `REJECTED` has no route behind it |
| Q18 | Is a recount of the same rack a new count, or a second attempt at the same one? | Each count is its own document today, with its own reference. If the client expects "the count of rack 4 on Tuesday" to be one row, the reference has to carry the rack and the day |
| Q19 | R23 asks for one rack per day at opening: who plans the rotation? | The rack is recorded when the count names one, but nothing schedules the morning count or checks that every rack comes round. It is a planning screen, not a ledger rule |

## Company isolation, and requirements against checks (added on 12 December 2026)

> BRD R3, acceptance point 1 and annexure A.2. The matrix is in
> [`requirements.md`](requirements.md), the check in
> `scripts/company-check.ts`.

**D39 — The company check is its own file, not a section of `api:check`.**
`api:check` runs against the seeded Kashvi database and reads a foreign style as
a Kashvi administrator. Acceptance point 1 asks the opposite question — what a
user *of another company* can see — and that needs a second company with its own
site, its own user and its own stock. Kept apart, it answers one question, it
can be run on its own (`npm run company:check`), and a failure names the rule
rather than a step in a long script.

**D40 — The two test companies hold the same style code and the same SKU code.**
`CHK-0001` exists in both, with 12 pieces in one and 7 in the other. Two
different codes would have proved only that a query for one code does not return
the other. The same code on two companies is the case that actually breaks a
multi-company system: the check asserts the search returns exactly one item and
that it is the signed-in company's row, by id, and that the figure read back is
12 and never 7.

**D41 — The check asserts the body as well as the status.** Annexure A.2 asks
for "not found", so a `404` is the first assertion — not a `403`, which would
confirm the record exists. The second is that the answer carries no id of the
other company and no stock payload at all, because a `404` with a style code in
its message would still leak that the code is in use.

**D42 — The fixtures stay in the database.** The check creates stock, and stock
is ledger rows that `DELETE` cannot remove (R9, R10). So it cannot clean up
after itself, and instead it is idempotent: fixed company codes `CHK-CO-A` and
`CHK-CO-B`, every row an `upsert`, and opening stock posted only for the pieces
missing. Running it ten times leaves the same two companies with 12 and 7
pieces.

**D43 — A requirement is ticked against a named check or marked as missing.**
[`requirements.md`](requirements.md) lists R1 to R40, the ten rules and the ten
acceptance points, each against the check that proves it — by script section and
check label, so a claim can be re-run. Nothing is ticked against an intention:
where the code is there but unproved it says so, and the holds, the ageing list,
breaking sets and every screen are listed as missing rather than quietly left
out. Of the eight fixed addresses in annexure A.3, all eight answer; of the ten
acceptance points, five are proved by a check today, two in part, two are
blocked on holds and the ageing list, and the last one is the client's own
walkthrough.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q20 | R17: can one challan cover receipt lines of two different seasons? | The challan number and the season sit on the receipt today, not on each line as R17 reads. If one delivery can mix seasons, both move to `receipt_line` and become required — a schema change, better made before the first real receipt |
| Q21 | Who switches off a user or retires a style, and from which screen (R4, R8, rule 10)? | `is_active` and `is_discontinued` are in the model and honoured on login and in search, but no route sets either, so "switched off the same day" depends on someone editing the database |

## The checks, run (added on 13 December 2026)

**D44 — A check that has never run proves nothing.** The three series were run
against PostgreSQL 18 once `20261212120000_count_pending_approval` was
applied: `db:check` 27 of 27, `api:check` 98 of 98, `company:check` 25 of 25,
then `company:check` a second time on the same database, which is how D42's
claim of idempotence was tested rather than asserted.
`api:check` failed once on the first run, and the fault was the check, not the
code: `the ledger refuses an adjustment for a count not yet approved` posted
the adjustment as the godown incharge, who is assigned to `GDN` only, so
`assertSiteAccess` answered `403` before the trigger could answer `422` — a
green-looking refusal for the wrong reason. The administrator covers every site
and may adjust five pieces under rule 7, so the request now reaches the trigger
it is there to exercise. Every claim in
[`requirements.md`](requirements.md) now names a check from that run.

## Live stock on screen (added on 16 December 2026)

**D45 — The socket announces, the ledger decides.** `stock:changed` carries a
figure read with `stock_now()` *after* the commit, never a number the route
added up for itself, and never a delta the client applies to what it already
has. A tab that misses an event is stale, not wrong, and its next read of the
grid puts it right. This keeps the one-writer rule of D18: the feed is a
notification, not a second source of stock.

**D46 — The emit sits after the commit, in the route.** `record_stock_movement`
is called from transactions that do several things at once, and announcing from
inside one would publish a figure a rollback could still take back. Each route
announces after its transaction returns: movements, reversal, receipt, transfer
out, transfer in, approved count.

**D47 — A failed emit never fails a write.** `announceStockChange` starts the
work and returns; errors are logged, not raised. The sale is in the ledger, and
the ledger is the record — a broken socket server must not turn an accepted sale
into a 500. The cost is a screen that can be briefly stale, which section 10
already accepts ("a few seconds' delay is acceptable").

**D48 — One room per company, joined from the token.** The socket is
authenticated in a Socket.io middleware with the same JWT the API takes, and the
server itself joins `company:<companyId>`. There is no event a client can send
to join a room. Annexure A.2 would otherwise have been walked around the moment
the feed was added: a change shouted to every socket is a read of another
company's stock. Site scope stays as R2 has it — the feed carries the whole
company, exactly as `GET /stock` returns every site, and posting on a site the
user is not assigned to is still refused.

**D49 — The first screen is the stock grid, and it is honest about being
first.** `src/StockScreen.tsx` signs in, reads one style and listens. It is
deliberately small: lookup by style code, one flash per changed cell, a live
badge and a counter of events received, and a `−1` button on the user's own
sites so the two-tab demonstration needs one browser and no second person.
[`requirements.md`](requirements.md) now says one screen exists rather than
none, and R7 stays `part` — all-day use needs search by name, category and
season, which this screen does not have.

**D50 — Section 10 of the BRD is in the matrix now.** The live-figure
expectation sits in "Other expectations", not in R1 to R40, so the matrix had no
row for it at all and five other expectations with it. They are listed as 10.1
to 10.6, which is how the gap on backups (10.5), a timed load (10.6) and the
one-page guide (10.3) became visible.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q22 | Section 10 asks for a lookup in "not more than a second" on the store machines. Can the team measure one of them, on the shop line, before the review? | A grid read is 44 ms on a developer machine with a local database. That figure says nothing about a 4 GB machine of five to eight years old over a single broadband line, and 10.1 cannot be ticked until someone measures it where it matters |
| Q23 | Who demonstrates the restore (10.5), and from which backup? | Nothing in the repository takes a dump or restores one. On Render the staging database has the provider's own backup; the client asked to be shown a restore once, which needs an agreed drill, not a setting |

## Submission and the walkthrough (added on 16 December 2026)

**D51 — The walkthrough is rehearsed, not predicted.** Acceptance point 10 says
the client's five situations will not be shared beforehand, so no checklist can
be copied out of the BRD. `scripts/walkthrough.ts` instead walks five ordinary
situations taken from section 3, the working week as the analyst observed it:
the Tuesday delivery at the godown, the split to the stores, a customer asking
for a size at the counter, a piece kept aside, and the month-end rack count. It
is a rehearsal and says so; the real five may be different ones.

**D52 — The rehearsal goes through the API only.** `api:check` and
`company:check` reach into the database to build their fixtures, so they cannot
run against a deployment. The walkthrough uses nothing but HTTP and the live
feed, takes its address from `API_BASE`, and can therefore be pointed at staging
on the review day — which is the only place the answer matters. The price is
that it depends on data already being there, and that is the finding: on a
database holding only the seed and the client file there is no purchase order
and no set definition, so two steps of the Tuesday delivery cannot be shown on
the client's own styles.

**D53 — A blocked step stops its situation.** The script does not skip past a
step it could not do and carry on, because the client cannot either. It prints
the reason, abandons that situation and starts the next one, then reports how
many of the five ran from start to finish — 3 of 5 on 16 December.

**D54 — The deployment is unverified, and the document says so.** `render.yaml`
describes the staging service but no address is recorded anywhere, and the
obvious hostname for the service name answers with a different API: one-field
health, a different 404 body, every address of annexure A.3 missing. Service
names on Render are first come, first served and LogicVeda sets these conditions
for every team on this project. So nothing is claimed about staging until
someone with the Render account pastes the address into the README.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q24 | What is the feedback video: who speaks, to whom, about what, and how long? | It is asked for in the submission and appears in no version of the BRD, whose annexure A.4 lists a demo video of 8 minutes at most and nothing else. Nobody can record it against a brief that does not exist |
| Q25 | Was the design document due on 1 December submitted, and in what form? | A.4 asks for it again at release. If it exists outside the repository it has to be found and brought in line with what was actually built, because the matrix has moved a long way since |
| Q26 | Does Release 1.0 go to the review as an API with one screen, or is a screen for receiving, transfers and counts expected on the day? | The client walks through screens, not through curl. It decides whether the nine days left go on screens or on holds, sets and the ageing list |

## The submission, two days on (added on 18 December 2026)

**D55 — The checks run on a pull request, from a file that has never run.**
`.github/workflows/checks.yml` starts Postgres 18 and Redis 8 as services, seeds,
lints, builds, then runs `db:check`, `api:check` and `company:check` against the
real database. Annexure A.4 asks for it and the repository had no `.github/` at
all. It is written and it is honest about its state: GitHub is the only place it
can run, there has been no pull request to run it on, so nothing here claims it
is green.

**D56 — `db:check` can reach a database without Docker.** The runner shelled out
to `docker compose exec postgres psql`, which cannot work on a GitHub runner.
With `CI=true`, or `DB_SQL_DIRECT=true`, it calls `psql "$DATABASE_URL"`
instead. The local path is untouched and still passes 27 of 27; the direct path
has only been shown to be taken, because no `psql` is installed on this machine.

**D57 — The walkthrough stays out of CI.** It is expected to block until holds
exist and the client's own styles carry a set definition, so putting it on every
pull request would mean a red build that everyone learns to ignore. It is run by
hand and its result is quoted with its date, in
[`submission.md`](submission.md) and the [release note](release-note-1.0.md).

**D58 — The release note and the staff guide are written before the things they
describe are finished.** Both are deliverables of annexure A.4 and both can be
written from what exists, so they were, two days before the submission rather
than on the day. Each says plainly what is missing: the release note lists the
six areas that are not built, and the staff guide ends on what the screen cannot
do yet. A release note that described the system the BRD asks for, rather than
the one in the repository, would be the easiest lie in the submission.

## Rehearsing the review (added on 18 December 2026)

**D59 — Each live change was made for real, then undone.** The three changes in
[`review-rehearsal.md`](review-rehearsal.md) are not proposals: a user was
switched off and the sign-in refused in 8 ms, the count limit was moved and the
walkthrough turned red, the screen marked its empty cells and the open page took
the change without a reload. All three were reverted byte for byte. A change
rehearsed in the head is a change that fails in front of the client.

**D60 — The boundary of rule 6 is pinned on both sides now.** Moving
`storeManagerCountLimit` from 2 to 3 breaks a rule the client agreed on 23
November, and it passed 111 of 111 checks — only the 5-piece case was covered.
`api:check` now asserts that a difference of 2 is the manager's, that 3 is not,
and that the godown takes the 3; it stands at **119 checks in 8.4 s**. The
proof is that the suite was run with the limit at 3 and the new checks went red.
Where a figure comes from the client, the check has to sit **on** the figure,
not near it.

**D61 — Backend changes are demonstrated in watch mode.** `npm run api:start`
reads the rules once, at boot, so editing a rule during a presentation changes
nothing. Whoever shows a backend change starts the API with `npm run api:dev`
before the client sits down. It is in the minus-ten-minute line of the running
order, with the containers, Vite and the two browser tabs.

### Added questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q27 | Who holds roles A, B and C, and can each have commits of their own before the review? | Section 12 has each member present the part they built. The history has one author and no pull request, so nothing in the repository supports an answer, and annexure A.4 asks for exactly this |
| Q28 | How long is the review, and how much of it is the team's? | The BRD limits the demo video to 8 minutes and says nothing about the review. The running order assumes 25 minutes, 4 of them for the client's own walkthrough |


## The live feed and the fifty entries, briefed module by module (added on 20 December 2026)

**D62 — The check suite takes the origin to check as an argument.** Until today
`api-check.ts` always read `http://localhost:3001`, so the route a browser
actually takes — Vite proxying `/api` and upgrading `/realtime` to a websocket —
was only ever walked by hand, and the walk was recorded in
[`live-stock.md`](live-stock.md) as if it were proof. It now takes an origin as
its first argument, `npm run api:check:proxy` points it at
`http://localhost:5173`, and the suite is green on both targets: **119 of 119**
each. The run prints the origin it is checking, and against a dead port it stops
with `ECONNREFUSED` instead of falling back, so a green proxy run cannot be a
direct run wearing the proxy's name. A hand-walked path is not a checked path,
and writing the date of the walk down does not make it one.

**D63 — The fifty-entry test now also runs against stock that runs out.** The
original run receives 50 pieces and sells 50, so every entry can succeed and
"stock equals the sum of its movements" holds without any request ever losing a
race. The item also ended on 1 rather than 0, because an earlier section of the
suite had left a piece there. A second run sets one item to exactly **20**
pieces and fires **50** sales at it: 20 are accepted, 30 refused, the item lands
on zero and never below, and zero is still the sum of every movement of that
item. That is where a lost update would show, because the fifty requests compete
for something that runs out. Rule 11 was pinned on a single sale before this;
under concurrency it was not pinned at all.

**D64 — Three key points per member, each tied to a named check.**
[`live-stock-briefing.md`](live-stock-briefing.md) writes out what A, B and C
each have to be able to say about this task without notes: how their module
works and how it is tested, three points apiece, with the check that carries
each one. The pairing is deliberate — A explains to B, B to C, C to A — because
the three parts meet at two seams only, what `onHand` means and what the event
is enough to find, and each seam has one member on either side of it. Practising
across a seam is the reason for pairing; reading one's own notes aloud is not.

## Release 1.0.0 and the week-3 change request (added on 23 December 2026)

**D65 — The tag was not put on the head of `main` as it stood.** Until today
`main` ended at `b9a76e6`, and [`release-note-1.0.md`](release-note-1.0.md)
described live stock as working. It was not in the repository: twenty-nine
files, including `server/realtime.ts`, `src/StockScreen.tsx` and six documents,
were written and never committed. Tagging `b9a76e6` as `v1.0.0` would have
published a release whose own release note names a feature its source does not
contain. The twenty-nine were committed first, after the suite was re-run on
23 December — 27, 119 and 25, build and lint clean — and `v1.0.0` sits on top of
that. A tag is a claim about what the source is; it costs nothing to make it a
true one and it cannot be corrected once other people have fetched it.

**D66 — The submission goes on the BRD's date, 25 December, not the task's last
day of the month.** The two sources were six days apart and both in writing. The
choice was made on the asymmetry rather than by splitting it: submitting on the
31st against a BRD that says the 25th is a late delivery, while submitting on
the 25th is only early against the task. The earlier date costs six days of
polish; the later one costs the delivery. Nothing has been submitted yet and no
confirmation exists; `docs/confirmations/` is in the tag so the confirmation has
somewhere to go the moment there is one, and it is committed beside the thing it
confirms rather than left in a downloads folder.

**D67 — The change request is answered from the request, not from a guess at
it.** The week-3 change request lives in the Team Workspace. It is not in the
repository and it is not on the machine the work is done on — the project,
`Downloads`, `Documents` and `OneDrive` hold only the BRD, the document formats
and the stock dump. [`change-request-week-3.md`](change-request-week-3.md) is
therefore written up to the edge of the three headings and stops: the clock, the
worked example of what "two working days" means, what a usable answer under each
heading contains, and where the reply is filed. The headings themselves stay
empty. A reply that invents what the client asked for is not a reply, and the
two working days have already expired, so the one thing the team can still get
right is that the answer is true (Q31).

**D68 — `v1.0.0` is pushed, and it is a tag and not a GitHub Release.** The tag
object `3939790` points at commit `092d6ec`, which is also the head of `main` on
the remote. A GitHub Release — the page carrying notes and attachments — is a
different object and does not exist; `gh` is not installed on the machine the
work is done on, so one has to be made in the browser. Whether it is needed at
all turns on Q30: the 4,806-row report of the data load is gitignored, so it
cannot travel inside the tag, and if annexure A.4 means it travels *with* the
release then a Release with the CSV attached is the way to do it.
