# Loading the client file

> BRD LV/DEL/BRD/2026-115, requirements R38 to R40 and section 8.

The client supplied a single file, `KASHVI_STOCK_DUMP_18NOV.xlsx`, sheet
`STOCK`, **4,806 rows**. It is the stock position on 18 November 2026, exported
from the old program, to which Ms Solanki's team added the color and size
columns by hand. The client warned that nobody would clean it up.

```bash
npm run db:seed          # reference data (required first)
npm run db:load          # loads docs/KASHVI_STOCK_DUMP_18NOV.xlsx
npm run db:load -- other-file.xlsx
```

The script is [`scripts/load-stock-dump.ts`](../scripts/load-stock-dump.ts).
The logic lives in [`server/services/stock-load.ts`](../server/services/stock-load.ts).

## As a background job (BullMQ)

The load also runs as a BullMQ job on the `stock-load` queue, in Redis
(`REDIS_URL`).

```bash
npm run worker        # starts the worker (one load at a time)
npm run load:queue    # queues a job and waits for its report
```

With `RUN_WORKER_IN_API=true` (and `REDIS_URL` set), the API process runs the
worker itself, so no separate service is needed. Staging on Render uses this to
stay on the free plan; the worker then sleeps with the API after 15 minutes
without traffic, and the next request wakes both.

From the API (`ADMINISTRATOR` account):

| Route | Purpose |
| ----- | ------- |
| `POST /api/v1/imports/stock-dump` | Queues the load, returns `jobId` (202) |
| `GET /api/v1/imports/jobs/:jobId` | State, progress, log and result of the job |
| `GET /api/v1/imports` | The company's import batches |
| `GET /api/v1/imports/:id/rows` | Every row of the file, filterable with `?outcome=FIXED` |
| `GET /api/v1/imports/:id/rows?format=csv` | The same report as CSV |

Each run writes `reports/report-<file>-<fingerprint>.csv`, one line per row of
the file: `ROW`, `STATUS` (`LOADED`, `FIXED`, `SKIPPED`), the 15 columns as they
appear in the file, the resulting `SKU` and the `FIXES`.

Checked on an empty database: the first run writes 25,615 movements, the second
0. Both produce the same report, byte for byte, and the same database: one batch
per file, its 4,806 rows replaced with identical ones.

## What the file contains

| Column | Content | What profiling found |
| ------ | ------- | -------------------- |
| `STYLE_CD` | Style code | 4 forms: `KRT-1042`, `KRT1042`, `krt 1042`, and `KRT-1042-M` with the size stuck on the end |
| `DESC` | Description | Free text; 455 styles have two variants, one with the color appended |
| `CLR` | Color | 33 spellings for 13 shades; **309 empty rows** |
| `SZ` | Size | `S`..`XXL`, `2XL`, `38`..`44`, `Free`, `F/S`, `Free Size`; **379 empty rows** |
| `SEASON` | Season | 13 spellings for 6 seasons; 363 empty |
| `MRP` | Price | 215 text values (`1299/-`), 118 empty, 90 at zero |
| `S1`..`S5`, `OUT`, `GDN` | Pieces per site | **56 negative cells**; nothing says whether `GDN` is in pieces or in sets |
| `SUPP` | Supplier | 16 spellings for 5 houses |
| `RCPT_DT` | First receipt | `dd-mm-yy` (2,458), `dd/mm/yyyy` (1,544), empty (804) |

Load result: **1,144 styles**, 2,386 style-colors, **4,798 SKUs**,
**132,005 pieces** across the 7 sites, in 25,615 ledger entries.

## The rules applied

**Style code.** Upper-cased, spaces and dashes removed, then `AAA` + 4 digits.
`KRT1042`, `krt 1042` and `KRT-1042` become `KRT-1042`. No row resisted:
0 unreadable codes.

**Size.** Column `SZ` first; if it is empty, the size is taken from the style
code suffix (`KRT-1042-XL` → `XL`). The 379 rows without `SZ` all had one in the
code, and none contradicted the other. `2XL` → `XXL`. `Free`, `F/S`,
`Free Size` → `FREE`.

**Color.** 33 spellings brought down to 13 shades. The BRD itself says that
*Maroon*, *Mehroon*, *MRN* and *Wine* are the same shade: they are grouped under
`MAROON`. The **309 rows without a color** are assigned to a color `UNSPEC` —
"Color not specified". A SKU needs a color, and dropping those rows would have
made real stock disappear.

**Season.** `FEST26` / `Fest-26` / `Festive 26` → `FEST26`; `AW26` / `AW 26` /
`Autumn 26` → `AW26`; `SS26` / `Summer26` → `SS26`; `FEST25` / `Festive 25` →
`FEST25`; `2024` → `S2024`; `OLD` kept.

**Supplier.** 16 spellings → 5 houses (Malwa, Kolkata, Surat, Balaji, Jaipur).

**MRP.** `1299/-` → `1299`. Zero and empty become **missing** (`null`), not
zero: a zero price would distort the MRP value of the ageing list. BRD rule 4 —
the MRP depends on the style and the color, not the size — was checked against
the file: **no conflict**, so it is held by the style-color.

**First receipt date.** Both formats are read, in India time. Per style-color,
the **earliest** date is kept, as rule 2 requires: age runs from the first
receipt of that style and color anywhere in the group.

**Negative quantities.** The 56 negative cells are set to 0, because rule R11
forbids negative stock. Each affected row says so in the report.

**Duplicate rows.** 8 rows landed on a SKU already seen (all without a color).
Their quantities are **added up** and both rows are flagged.

**Style description.** When two descriptions exist, the most frequent and
shortest one is kept — the one without the color stuck on the end. The fabric is
inferred from the description (Cotton, Rayon, Chanderi, Georgette, Linen...).

## The row-by-row report (R39)

Each load creates an `import_batch` and **one `import_row` per row of the
file**, with its number, its outcome and the fixes applied.

| Outcome | Count | Meaning |
| ------- | ----- | ------- |
| `LOADED` | 3,026 | Loaded as is (normalizing a spelling is not a fix) |
| `FIXED` | 1,780 | Loaded with a stated fix |
| `SKIPPED` | 0 | Dropped, with a reason |
| **Total** | **4,806** | Acceptance criterion 7 |

```sql
-- the report of the latest load
SELECT row_number, outcome, messages
FROM import_row
WHERE import_batch_id = (SELECT id FROM import_batch ORDER BY started_at DESC LIMIT 1)
ORDER BY row_number;

-- the most frequent fixes
SELECT unnest(messages) AS fix, count(*)
FROM import_row GROUP BY 1 ORDER BY 2 DESC;
```

## Two loads do not make two stocks (R40)

The script computes the SHA-256 fingerprint of the file and writes the movements
under the reference `LOAD-<first 8 characters>`. If entries with that reference
already exist, **it rewrites nothing**: the catalog only adds what is missing,
and the stock stays as it was. A PostgreSQL lock stops two simultaneous loads
from writing twice.

The report follows the same rule: **one batch per file** (same fingerprint). A
new run replaces its rows with the same ones, instead of adding a second batch.

Checked: two loads in a row leave 132,005 pieces and 25,615 entries, one batch
and 4,806 report rows.

That is also why a load **cannot be undone**: the ledger is append-only. To
start from scratch in development: `npm run db:reset`.

## Not decided yet

Two open points of the BRD affect this load directly. The script does not decide
them: it takes the file literally and flags them in the batch `summary`.

**Point 5 — godown quantities.** `GDN` adds up to 41,598 pieces, with values
like 2, 8, 12 or 24 that look like sets. The file does not say which. Everything
is loaded **as pieces**. If the client confirms that some rows are in sets, the
fix will be a count adjustment, without touching existing entries.

**Point 6 — sizes.** `38` to `44` and `S` to `XXL` stay **separate**, and the
`size.kind` field keeps the family (`LETTER`, `NUMERIC`, `FREE`). If the client
decides to merge them, the information needed is still there; merging them
right away would have been irreversible.
