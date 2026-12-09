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
