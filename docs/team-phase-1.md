# Phase 1 — Roles and module split

> **To be reviewed since the BRD arrived.** This split was written before
> reading `docs/Kashvi-BRD-v1.0.pdf`. The eight modules below cover the
> foundation, but the BRD adds three that nobody owns yet: **sets and loose
> pieces** (R27-R30), **holds and alterations** (R31-R34) and the **ageing
> list** (R35-R37). It also adds **supplier purchase orders** (R14-R16) to the
> receipt module. To be assigned at the next team meeting.

> Team of 3 people, with a frontend / backend split.
> Replace A, B and C with real first names in the table below.

| Code | Name | Role |
| ---- | ---- | ---- |
| A    | _to fill in_ | Tech lead — data & reference data (backend) |
| B    | _to fill in_ | Backend — stock flows & integrations |
| C    | _to fill in_ | Frontend — React interface & client-side real time |

---

## 1. The three roles

### A — Tech lead, data & reference data (backend)

**Responsible for:** the PostgreSQL schema and migrations, backend coding
conventions, data model consistency, local infrastructure (Docker Compose,
Postgres, Redis), CI.

**Has the final say on:** the database schema, stock consistency rules, how
migrations are split.

**Does not do:** React screens, file imports.

### B — Backend, stock flows & integrations

**Responsible for:** the modules that write stock movements (receipt,
transfers, stock counts), data import, and publishing real-time events on the
server side (Redis pub/sub → SSE/WebSocket).

**Has the final say on:** the business rules of the flows (statuses of a goods
receipt, a transfer, a count), the format of import files.

**Does not do:** the database schema (B uses it and asks A for changes).

### C — Frontend, interface & client-side real time

**Responsible for:** every React screen, the interface foundation (layout,
navigation, reusable table/form components), the client-side data access layer
(cache, invalidation), wiring live updates into the interface.

**Has the final say on:** frontend architecture, component conventions, screen
ergonomics.

**Veto right on:** the shape of API payloads — if a response forces the
interface to make 4 calls to display one row, C can refuse it.

---

## 2. Split of the 8 modules

Each module has a **backend owner** (schema + API + rules) and a **frontend
owner** (screens). The backend owner is the owner of the module: they answer
questions about it.

| # | Module | Back | Front | Depends on |
| - | ------ | ---- | ----- | ---------- |
| 1 | **Organization** — sites/warehouses, zones and locations, users, roles and permissions, units of measure | **A** | C | — |
| 2 | **Item database** — item record (SKU, description, category, unit, barcode, thresholds, status), search and filters | **A** | C | 1 |
| 3 | **Ledger** — append-only log of stock movements; current stock is an aggregate of that log | **A** | C | 1, 2 |
| 4 | **Receipt** — goods receipt, lines, received quantities, validation that writes to the ledger | **B** | C | 3 |
| 5 | **Transfers** — moves between warehouses/locations, "in transit" state, double entry in the ledger | **B** | C | 3 |
| 6 | **Stock counts** — physical count, difference calculation, adjustments written to the ledger | **B** | C | 3 |
| 7 | **Data loading** — CSV/Excel import of items and opening stock, validation, error report, idempotent re-run | **B** | **B** | 2, 3 |
| 8 | **Live updates** — broadcasting stock changes: Redis pub/sub on the server, SSE/WebSocket, interface refresh | **B** (server) | **C** (client) | 3 |

**Two deliberate exceptions to the front/back rule:**

- **Module 7 (data loading)**: B also builds the screen. It is an internal tool
  (drop a file, read an error report), it needs no real interface work, and it
  takes load off C.
- **Module 8**: split in two, the server for B, the client for C. A provides and
  configures Redis (already in `docker-compose.yml`).

---

## 3. Three milestones

The dependencies set the order: nothing can write to the ledger before the
ledger exists.

### Milestone 1 — The foundation

| A | B | C |
| - | - | - |
| Modules 1, 2, 3: schema, migrations, read/write API | Prepares module 4 against A's schema; writes the test datasets | Interface foundation: layout, navigation, `DataTable`, forms, query layer; organization and item screens |

**Milestone exit:** you can create a warehouse, an item, and see a row appear in
the ledger through the API.

### Milestone 2 — The flows

| A | B | C |
| - | - | - |
| Stock balances (table or materialized view), indexes and performance, review of B's PRs | Modules 4, 5, 6 | Receipt, transfer and count screens |

**Milestone exit:** the three flows write to the ledger and the displayed stock
is correct.

### Milestone 3 — Volume and real time

| A | B | C |
| - | - | - |
| Ledger behavior under volume, recovery after a bulk import | Module 7 (import + its screen), module 8 server side | Module 8 client side, finishing the screens |

**Milestone exit:** an import of several thousand rows goes through, and two
open browsers see the same stock move live.

---

## 4. Contact points between the three

These are the places where one member blocks the others. They are handled
upfront, not when the block happens.

| Interface | Who writes it | Who approves it | When |
| --------- | ------------- | --------------- | ---- |
| PostgreSQL schema and migrations | A | B (writes into it) | Before the milestone starts |
| API contract (routes, payloads) | A and B | C | Before C starts the matching screen |
| Real-time event format | B | C | Start of milestone 3 |
| Import file format | B | A (data constraints) | Start of milestone 3 |

**Practical rule:** a module's API contract is written and approved before the
matching screen is started. C never works against an API that does not exist
yet — if work must go in parallel, B first ships the routes with empty
responses in the right format.

---

## 5. Working rules

- **Branches:** one branch per module (`feat/receipt`, `feat/ledger`).
- **Cross review:** A and B review each other's backend work. C's PRs are
  reviewed by A. Nobody merges their own PR.
- **Definition of "done"** for a module:
  1. migration shipped and replayable from an empty database (`npm run db:reset`);
  2. API covered by at least one integration test that goes through the database;
  3. API contract written in `docs/`;
  4. screen wired to the real API, without mock data;
  5. PR reviewed and merged.
- **Team meeting:** 15 minutes at the start of the day, and an end-of-milestone
  review where the milestone exits above are checked before moving on.

---

## 6. The two risks of this split

**C is the bottleneck.** A single frontend developer for seven screens against
two backend developers. What contains it: the component foundation built in
milestone 1 and reused afterwards, the import screen given to B, and no visual
design work in phase 1 — the screens are functional, not polished.

**The ledger is a single point of passage.** Modules 4, 5, 6 and 8 all depend on
it. If it slips, everything slips. So it is in milestone 1 and owned by A, who
already holds the schema; and it is frozen at the end of milestone 1 — any later
change goes through an additive migration, never a rework of the model.
