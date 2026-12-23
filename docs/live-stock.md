# Live stock: the figure changes while you watch it

> BRD LV/DEL/BRD/2026-115 v1.0, section 10, Other expectations: "When stock
> changes at one site, a person looking at that item at another site should see
> the new figure without refreshing. A few seconds' delay is acceptable."

## The rule

Nobody presses refresh. A sale rung up at Store S1 changes the figure on the
screen at the godown, and on the second screen at S1, within a second or two.
The person watching did not ask for the new figure and did not reload the page.

Two things make that true, and they are separate: the ledger decides what the
figure **is**, and Socket.io decides who is **told**. The socket never carries
a stock change on its own — it carries the news that a change was committed,
with the figure read back from the ledger afterwards. A tab that misses an
event is never wrong for long: it reads the grid again and is back in step.

## How it is wired

```
POST /movements ──► record_stock_movement() ──► COMMIT
                                                  │
                                      announceStockChange()
                                                  │
                                      stock_now(sku, site)
                                                  │
                      io.to("company:<id>").emit("stock:changed", …)
                                                  │
                              ┌───────────────────┴───────────────────┐
                           tab 1                                   tab 2
                     updates one cell                        updates one cell
```

The emit sits **after the commit**, in the route, not inside the transaction.
Inside, it would announce a figure that a rollback could still take back, and
`record_stock_movement` is called from transactions that do several things at
once — a receipt also writes the receipt rows, an approval also closes the
count. After the commit there is nothing left to undo.

The emit is also deliberately **not awaited**. `announceStockChange` starts the
work and returns; a failure is logged, never raised. A broken socket server
must not turn an accepted sale into a 500 — the sale is in the ledger, which is
the record. The screen would be stale for a moment, and its next read fixes it.

## Who is told

| | |
| --- | --- |
| Path | `ws://<host>/realtime` (Socket.io, websocket transport) |
| Handshake | `auth: { token }` — the same JWT the API takes as `Bearer` |
| No token | the connection is refused with `Invalid token`; nothing is sent |
| Room | `company:<companyId>`, joined from the token, never from the client |
| Events out | `realtime:hello` on connection, `stock:changed` per change |
| Event in | `realtime:ping`, answered to the caller only |

The room is the important line. Annexure A.2 says a request for another
company's record must answer "not found"; a live feed that shouted every change
to every socket would have walked around that the moment it was added. The
company comes from the signed token, so a client cannot ask to listen to
another company's room — there is no event to join one.

Site scope works the other way round, and on purpose: R2 says a user **reads**
every site and **acts** on their own. So the feed carries the whole company's
changes, exactly as `GET /stock` returns every site, and the API still refuses a
movement posted on a site the user is not assigned to.

## What a change looks like

```json
{
  "skuId": "7c1e…",
  "siteId": "9ab2…",
  "skuCode": "DRS-1001-BABY_PINK-L",
  "styleId": "41d0…",
  "siteCode": "GDN",
  "onHand": 1,
  "source": "SOLD",
  "at": "2026-12-16T16:58:11.402Z"
}
```

`onHand` is read with `stock_now()` after the commit, so it is the ledger's
figure and not a number the route added up for itself. `styleId` and `siteCode`
are what the screen needs to find the one cell to change: the grid is keyed by
style, and its columns are site codes. `source` is the movement kind, so the
screen can say *why* the figure moved.

Every writer announces: a sale or adjustment (`POST /movements`), a reversal
(`CORRECTION`), a receipt (`RECEIPT`), a transfer leaving (`TRANSFER_OUT`) or
arriving (`TRANSFER_IN`), and an approved count (`COUNT_ADJUSTMENT`).

## The screen

`src/StockScreen.tsx` is the first screen in the project. It signs in, reads
one style's grid through `GET /stock?styleCode=`, and then listens. An event
for the style on screen rewrites one cell and flashes it; an event for another
style is dropped. The header shows **live** while the socket is up, and the
footer counts what arrived, so a demonstration does not depend on anyone
trusting an animation.

The `−1` button next to a cell posts a sale of one piece at that site, and only
appears for a site the signed-in user is assigned to. It is there so the two-tab
demonstration needs one browser and no second person.

## Checked by

`npm run api:check`, section **Live stock over Socket.io**, which opens two
sockets on one token — two tabs of one user — and one more on another company's
token:

| Check | What it pins down |
| --- | --- |
| two tabs of one user both connect | the handshake accepts the API's own token |
| each tab holds its own socket | two tabs, not one connection reused |
| the sale posted in the first tab is accepted | the write path still works |
| the tab that posted it is told, without asking | no polling, no refetch |
| the second tab is told too, without a refresh | step 1 of the task, literally |
| both tabs are given the same figure | and it equals the figure the POST returned |
| the event carries what the screen needs to find the cell | `styleId` and `skuCode` are there |
| another company is told nothing | annexure A.2 holds for the feed too |
| a socket without a token is refused | the feed is not an open door |

The two-tab path through the browser — Vite's dev server proxying `/api` and
upgrading `/realtime` to a websocket — was walked through by hand on
16 December 2026: the page served at `localhost:5173`, both tabs upgraded
through the proxy, a sale of one piece of `DRS-1001-BABY_PINK-L` at `GDN`
posted in one, and both tabs received `onHand: 1`.

Since 20 December that path is checked rather than walked. `api-check.ts` takes
the origin to check as its first argument, and `npm run api:check:proxy` points
the whole suite at `http://localhost:5173`, so every check above runs through
the proxy the browser uses, websocket upgrade included — **119 of 119 on both
targets**. The run prints the origin it is checking, and against a dead port it
fails with `ECONNREFUSED` rather than falling back to the API, so a green proxy
run cannot be a run against something else wearing its name.

## Still open

- **Nothing is replayed.** A tab that was asleep when an event went out learns
  nothing until it reads the grid again. For the review this is fine; a feed
  that catches up would need a sequence number per company and a read of the
  movements above it.
- **No measurement on the client's machines.** A local read of the grid is 44 ms
  (median of 12 reads, this machine). Section 10 asks for "not more than a
  second" on five-to-eight-year-old store computers on one broadband line.
  Nothing here says what that will be.
- **Dev only, so far.** The browser reaches the API and the socket through
  Vite's proxy (`/api` and `/realtime`, `ws: true` in `vite.config.ts`), which
  exists only in `npm run dev`. `api:check:proxy` now checks that route, but it
  is still the development one. `render.yaml` deploys the API alone; nothing
  serves the built screen yet, and no origin is configured for a socket on
  another host.
- **One screen only.** The grid is live; the receipt, transfer, count and
  ageing screens do not exist, so most of the system is still API-only.
