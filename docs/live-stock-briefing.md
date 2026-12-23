# Live stock and the 50-entry test: three key points each, and the pair practice

> **The task.** Stock levels update on screen without refresh over Socket.io,
> and a 50-parallel-entry test on one item leaves stock equal to the sum of its
> movements.
>
> **The method.** Each member writes three key points describing how their
> module works and how it is tested. Each member then practises explaining
> those points to a teammate.

This is the task-scoped briefing. [`review-rehearsal.md`](review-rehearsal.md)
is the wider one, for the whole system at the client review; this one covers
only the live feed and the concurrency guarantee, and it is written against the
run below rather than against intentions.

## The run this briefing is written against

Everything claimed on this page was re-run on **20 December 2026** against
PostgreSQL 18 in Docker, with the API in `api:start` and Vite in `dev`.

| Command | Target | Result |
| ------- | ------ | ------ |
| `npm run api:check` | `http://localhost:3001` — the API directly | **119 checks passed, 0 failed** |
| `npm run api:check:proxy` | `http://localhost:5173` — the Vite proxy, the path a browser tab takes | **119 checks passed, 0 failed** |
| `npm run db:check` | the ledger below the API, in a rolled-back transaction | **27 checks passed** |
| `npm run company:check` | two companies, one user each | **25 checks passed, 0 failed** |
| `npx tsc -b` and `npx eslint .` | the whole project | clean, no output |

The second row is the one that is new. Until today `api-check.ts` always read
`http://localhost:3001`, so the browser's own route — Vite proxying `/api` and
upgrading `/realtime` to a websocket — was only ever walked by hand. The script
now takes an origin as its first argument, `api:check:proxy` passes the Vite
one, and the run prints the target it is checking so a green result cannot be
mistaken for a run against something else. Pointed at a dead port it fails with
`ECONNREFUSED` instead of quietly falling back, which is how the proxy run was
shown to be a real one.

### The three steps of the task, and the check that carries each

| Step | Check in `api:check` | Section |
| ---- | -------------------- | ------- |
| 1 — a movement posted in one tab changes the figure in a second open tab, with no refresh | `the second tab is told too, without a refresh (step 1)` | Live stock over Socket.io |
| 2 — the 50-parallel-entry test runs and passes | `50 simultaneous entries: 50 accepted` | Concurrency (R13, acceptance 3) |
| 3 — stock on hand then equals the sum of every movement of that item | `stock on hand equals the sum of every movement of that item (step 3)` | Concurrency (R13, acceptance 3) |
| 2 and 3 again, with the pieces running out | `50 entries against 20 pieces: exactly 20 accepted (R11)`, `the item lands exactly on zero, never below`, `and zero is still the sum of every movement of that item (step 3)` | Concurrency (R13, acceptance 3) |

All of them are green on both targets. Step 1 is proved with two sockets opened
on **one** user's token — two tabs of one person, which is the demonstration the
client will be shown — plus a third socket on another company's token that must
be told nothing.

The last row is the harder half of steps 2 and 3, and it was added today. The
original run sells 50 pieces out of 50-odd, so every entry can succeed and the
identity holds trivially. The new run gives the item **20** pieces and fires
**50** sales at it: 20 must be accepted, 30 refused, and the item must land on
zero with the sum of its movements still equal to its stock. That is where a
race would actually show, because the fifty requests are competing for a
resource that runs out.

---

## A — the ledger under fifty entries at once

A owns the schema, the ledger and the stock functions (module 3). In this task
A owns the answer to *why the figure is right*, not *who sees it*.

| # | How the module works | How it is tested |
| - | -------------------- | ---------------- |
| 1 | **Stock is not stored, it is summed.** There is no stock column to race over. `stock_now(sku, site)` adds the movement rows, and `record_stock_movement` is the only thing that writes one. Fifty requests at once write fifty rows; none of them reads a total, decides, and writes it back, so there is no lost update to find | `db:check`, 27 checks in a transaction that is rolled back: FAIL 3 and FAIL 4 refuse `UPDATE` and `DELETE` on `stock_movement`, so nothing can edit history even by mistake |
| 2 | **The identity is the test, not a tolerance.** After the 50 entries, three numbers must agree exactly: the sum of the rows, `stock_now()`, and the figure the stock screen is served. Not "approximately", not "eventually" — the same integer | `api:check` concurrency section, four checks: `50 simultaneous entries: 50 accepted`, `stock equals opening minus accepted entries`, `stock on hand equals the sum of every movement of that item`, `stock_now() agrees with the sum of the rows it reads`. And read straight from SQL afterwards, across the test items every recorded run of the suite has left behind, a query for any row where the sum differs from `stock_now()`, or where the sum is negative, returns **0 rows** |
| 3 | **It still cannot go below zero while all fifty are in flight.** The no-negative guard is in the database, inside the same function, not in a route that checks first and writes second. A sale that would cross zero is refused whichever request gets there first, and the surplus requests lose the race cleanly instead of overselling | A second concurrency run, added on 20 December: the item is set to exactly **20** pieces and **50** sales are fired at once. `50 entries against 20 pieces: exactly 20 accepted (R11)`, `the other entries are refused, none oversells (R11)`, `the item lands exactly on zero, never below`, `and zero is still the sum of every movement of that item (step 3)`. Until then only a *single* oversell was pinned (`db:check` FAIL 5, `api:check` `selling below zero -> refused (R11)`), and the 50-entry run never reached zero — it sold 50 of 51 and ended on 1 |

**A's sentence, if there is time for one:** *fifty at once is not a special case
here, because nothing in the write path reads a total first.*

---

## B — the live feed, server side

B owns the server half of module 8: `server/realtime.ts` and the call that every
writing route makes after it commits.

| # | How the module works | How it is tested |
| - | -------------------- | ---------------- |
| 1 | **The socket carries news, never the figure itself.** `announceStockChange` is called after the commit, in the route, never inside the transaction. It then reads the figure back with `stock_now()` and emits that. Inside the transaction it would announce a number a rollback could still take away; a receipt and a count approval each commit several things at once | `api:check` `both tabs are given the same figure`, which also checks it equals the figure the `POST` returned — the socket and the HTTP answer cannot drift apart |
| 2 | **One room per company, joined from the signed token.** The room is `company:<id>`, taken from the JWT during the handshake. There is no event a client can send to join a room, so a client cannot ask to listen to another company. A socket with no token is refused outright | `api:check` `another company is told nothing (annexure A.2)` — a third socket on another company's token hears nothing for 2.5 s while the sale goes through — and `a socket without a token is refused`. `company:check` covers the same boundary on the HTTP side, 25 checks |
| 3 | **A broken feed must not break a sale.** The emit is not awaited and its failure is logged, never raised. If the socket server is down the sale is still in the ledger, which is the record; the screen is stale for a moment and its next read fixes it | Shown by construction and by what `api:check` does *not* do: no check waits on the emit before asserting the `POST` is `201`. `the sale posted in the first tab is accepted` is asserted on the HTTP reply alone |

**B's sentence:** *the ledger decides what the figure is; the socket only decides
who is told, and it is told after the commit.*

---

## C — the screen, client side

C owns the client half of module 8: `src/live.ts`, `src/StockScreen.tsx` and the
one cell that changes.

| # | How the module works | How it is tested |
| - | -------------------- | ---------------- |
| 1 | **The screen never works the figure out for itself.** `applyChange` takes `onHand` from the event and writes it into one cell; it recomputes the row total from the cells it now holds and nothing else. An event for a style that is not on screen is dropped. So the screen cannot invent a figure the server never sent | `api:check` `the event carries what the screen needs to find the cell` — `styleId` and `skuCode` are on every event — and `the stock screen is served the same figure`, which compares the grid's cell to the summed ledger |
| 2 | **It connects with the same token the API takes, and says so on screen.** `useStockFeed` opens the socket with `auth: { token }`, shows **live** in the header while it is up and the refusal text when it is not, and counts what arrived in the footer. A demonstration does not rest on anyone trusting an animation | `api:check` `two tabs of one user both connect` and `each tab holds its own socket` — two sockets on one token, which is two tabs of one person, each with its own id |
| 3 | **The two-tab demonstration needs one browser and no second person.** The `−1` button posts a sale of one piece at that site and appears only for a site the signed-in user is assigned to. Open the same screen twice, press `−1` in one, and the other cell changes and flashes for 1.6 s | `npm run api:check:proxy`: the whole suite, live feed included, through `http://localhost:5173` — Vite proxying `/api` and upgrading `/realtime` — so the path the two tabs actually take is checked and not merely walked once by hand |

**C's sentence:** *the screen draws what the server sends and rewrites one cell;
if it is ever wrong, one read of the grid puts it back.*

---

## The pair practice

Thirty minutes, the day before the review. Three rounds of ten, each a different
pair, so every member explains once and listens once.

| Round | Speaker | Listener | The speaker has five minutes for |
| ----- | ------- | -------- | -------------------------------- |
| 1 | A | B | the three points above, ending on the 50-entry run |
| 2 | B | C | the three points above, ending on the company room |
| 3 | C | A | the three points above, ending on two tabs in one browser |

**The listener has exactly one job: ask "how do you know?" after every claim.**
An answer that is not a command, a file or the name of a check is not an answer
yet. The review will find that out too, so it is cheaper to find it here.

Two questions to ask whoever is not speaking, because the three parts meet there
and that is where an explanation usually breaks:

- *to B, from A's round:* if the emit happened inside the transaction instead of
  after it, which of the 119 checks would still pass? (Most of them. That is the
  point: the ordering is a decision, not something the suite would catch.)
- *to C, from B's round:* a tab was closed when an event went out. What does it
  show when it is reopened? (The grid it reads on mount, which is correct.
  Nothing is replayed — see below.)

### The pairing rule, and why it is not optional

A explains to B, B to C, C to A — never A to A's own code. The three parts meet
at two seams only, and each seam has one member on either side of it:

```
A ── stock_now(), the only figure there is ──► B ── stock:changed ──► C
     the ledger                                   the company room       one cell
```

The seams are the two things a pair can get wrong on the day: **what `onHand`
means** (A to B) and **what the event is enough to find** (B to C). Rehearsing
across a seam is the whole reason for pairing rather than each member reading
their own notes aloud.

## What nobody should claim

Said plainly in the practice, so it is not discovered in front of the client:

- **Nothing is replayed.** A tab asleep when an event went out learns nothing
  until it reads the grid again. A feed that caught up would need a sequence
  number per company.
- **The proxy run is still a development path.** `api:check:proxy` proves the
  browser's route through Vite, which exists only in `npm run dev`.
  `render.yaml` deploys the API alone: nothing serves the built screen yet and
  no origin is configured for a socket on another host.
- **The 50 entries were never timed.** The checks pin that the figure is right,
  not how long fifty at once take. Expectation 10.1 asks for "not more than a
  second" on five-to-eight-year-old store computers, and nothing here has been
  measured on the client's machines.
- **One screen is live, not the system.** The stock grid is the only screen
  there is. Receiving, transfers, counts and the ageing list are API-only.
