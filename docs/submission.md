# Submission and the client walkthrough

> BRD LV/DEL/BRD/2026-115 v1.0: annexure A.4 (deliverables at release),
> section 12 (acceptance), section 13 (timeline).

Written on Wednesday 16 December 2026, every line of it checked again on
**Friday 18 December**. The BRD's dates: **submissions open on Sunday 20
December**, **Release 1.0 and the submission are due Friday 25 December**, and a
status note is due every Friday by 6 pm — **today is one of those Fridays**.
Nothing below has been submitted. Seven days remain.

Between the two checks nothing that was owed to anybody arrived: the same head
commit, no tag, no address recorded, no video, and the work on the live stock
still uncommitted. The three items this list gave to today are therefore late
and are marked so. What was added on 18 December is what needed nobody else —
the release note, the staff guide and the pull-request workflow.

## Two lists, not one

The task names five items: source code, live deployment, demo video, feedback
video, report. Annexure A.4 names eight deliverables. Four of the five map onto
A.4; **the feedback video appears nowhere in the BRD** (Q24). Both lists are
below, because submitting the five and failing A.4 is still a failed
submission.

## 1. The five items

| # | Item | State | Where it stands | Owner |
| - | ---- | ----- | --------------- | ----- |
| 1 | Source code link | **part** | `https://github.com/frajilyes/stockroom` answers 200 to a signed-out reader, so the link works. A.4 asks for **tagged** source: `v1.0.0` now exists and the twenty-nine uncommitted files were committed before it was cut ([`release-1.0.0.md`](release-1.0.0.md)). **The tag and the two commits are still local** — until they are pushed the link shows neither | A |
| 2 | Live deployment link | **no** | No address is recorded anywhere in the repository, and nothing shows the blueprint was ever applied. See section 4 | A |
| 3 | Demo video, 8 minutes at most | **no** | Not started. It needs a running deployment to film and a script agreed between the three of us | A, B, C; Team Lead assembles |
| 4 | Feedback video | **no** | Not in the BRD. Length, audience and subject are unknown (Q24) | Team Lead |
| 5 | Report | **part** | The release note and the staff guide were written on 18 December. The material behind them is in `data-model.md`, `ledger.md`, `data-loading.md`, `api.md`, `live-stock.md`, `requirements.md` and `decision-log.md`, with the row report of the client file. Still missing: the design document assembled as one piece, and any scan result | A, B, C |

## 2. The eight deliverables of annexure A.4

| Deliverable | State | Proved by, or what is missing |
| ----------- | ----- | ----------------------------- |
| Tagged source | **part** | `v1.0.0` is cut, annotated, on the commit that carries the live-stock work and this release record. It has not been pushed, so GitHub does not have it yet ([`release-1.0.0.md`](release-1.0.0.md), section 4). A clone of it also lacks the row report, which is gitignored (Q30) |
| Live address with a test login per role | **no** | No address (section 4). And the Render build command stops at `prisma migrate deploy`: it never seeds, so a deployed database holds no user at all — there is nothing to hand the client to sign in with |
| Row report of the data load | **ok** | `reports/report-KASHVI_STOCK_DUMP_18NOV-5eb307cc.csv`, 4,806 rows plus a header, the figure acceptance point 7 names |
| Design document | **part** | The content exists across `docs/`. Whether the version due on 1 December was submitted is not recorded here (Q25) |
| Release note | **ok** | [`release-note-1.0.md`](release-note-1.0.md), written on 18 December: what the release does, what it does not, the ten acceptance points, the four check series with their figures of that day, and the known limits |
| One-page staff guide | **ok** | [`staff-guide.md`](staff-guide.md), one page for the counter: sign in, read the grid, record a piece sold, what the flash and "offline" mean, and what the screen cannot do yet. It covers the one screen that exists, which is all expectation 10.3 can mean today |
| Test and security scan results | **part** | Four check series run and their counts are quoted in `requirements.md` and the release note — 27, 119, 25 and 3 of 5 on 20 December. `.github/workflows/checks.yml` now runs the first three on every pull request, but it has never been triggered. No scan of any kind has been run |
| Demo video, 8 minutes at most | **no** | As above |

## 3. The working practice A.4 also fixes

This is part of the submission, not a formality: it is checked from the
repository itself.

| Condition | State | What the repository shows |
| --------- | ----- | ------------------------- |
| One repository | **ok** | `origin` only, branch `main` |
| Every change through a reviewed pull request | **no** | Eight commits straight onto `main`, no pull request, no merge commit |
| Each person commits their own work from their own account | **no** | Every commit carries the same author. The three names in [`team-phase-1.md`](team-phase-1.md) were never filled in, so no work can be attributed to a person |
| Automated tests and a build on every pull request | **part** | `.github/workflows/checks.yml`, written on 18 December: Postgres 18 and Redis 8 as services, `npm ci`, `prisma generate`, `migrate deploy`, the seed, `lint`, `build`, then `db:check`, the API started and waited for, `api:check` and `company:check`. It has never run — there has been no pull request to run it on, and GitHub is the only place it can run |
| A decision log in the repository | **ok** | [`decision-log.md`](decision-log.md), D1 to D50 |

## 4. What is actually deployed

`render.yaml` describes a free-plan web service, a free Postgres and a Redis,
tracking branch `main`. That is a blueprint, not a deployment. Nothing in the
repository records an address, and no Render credential is available here to
check whether the blueprint was ever applied.

The obvious hostname for the service name in the blueprint,
`stockroom-api-staging.onrender.com`, does answer. **It is not this API.** Its
health reply is `{"status":"ok"}`, one field; ours returns `status`, `database`,
`redis` and `time`. Its unknown-route reply is `{"error":"Not Found"}`; ours is
`{"error":"Unknown route: GET /api/v1/nope"}`. Every address of annexure A.3
answers 404 there. A service name on Render is first come, first served, and
LogicVeda sets these conditions for every team on this project, so the name was
most likely taken by another team. **Nothing has been verified about our own
deployment, because there is nothing to point at.**

Two things would still block the walkthrough even once the address is in hand:

- **No screens are deployed.** `render.yaml` publishes the API alone. The stock
  grid is served by Vite in `npm run dev`, which also proxies `/realtime`; it is
  not built into anything the client can open.
- **The first request after an idle period takes longer than the client's
  patience.** A free service sleeps. On 16 December the first call to the
  hostname above timed out at 25 seconds and the second answered at once; on 18
  December the first timed out at 30 seconds and the one after it took 21.
  Expectation 10.1 asks for a second. Whatever address we end up publishing sits
  on the same free plan, so the client's first click of the day pays this.

## 5. The walkthrough cannot be copied out of the BRD

Acceptance point 10, in full: *"the client's own walkthrough passes. Mr. Jain
will take the team through five ordinary situations from Kashvi's working week
at the review. These will not be shared beforehand."*

So there is no list of steps to tick off. What can be prepared is a rehearsal
of five ordinary situations taken from BRD section 3, which is the client's
working week as the analyst observed it, and an honest list of what is already
known to block.

### The rehearsal: `npm run walkthrough`

`scripts/walkthrough.ts` signs in as four roles and walks the five situations
**through the API only** — no database access — so it can be pointed at any
deployment: `API_BASE=https://<address> npm run walkthrough`. It prints each
step as `done` or `BLOCKED` with the reason, and exits non-zero if anything
blocked. It writes real movements: the ledger is append-only, so a rehearsal
leaves its pieces where it moved them.

Run against the local API on 16 December and again on **18 December**: both
times **3 of 5 situations end to end, 15 steps done, 2 blocked**, and the second
run picked a different colour and size of the same style (43 ms for the counter
lookup against 63). The three check series were re-run the same day: 27 of 27 in
`db:check`, 119 of 119 in `api:check`, 25 of 25 in `company:check`.

| # | Situation, from BRD section 3 | Result |
| - | ----------------------------- | ------ |
| 1 | Tuesday delivery: cartons arrive at the Palda godown, checked against the supplier challan | **blocked**. Six loose pieces are received and the godown figure rises by exactly six. A receipt beyond the quantity ordered is refused, 422. Receiving one carton **as a set of ratio 1-2-2-2-1 cannot be done at all**: no style of the client carries a set definition |
| 2 | The Tuesday split: the tempo takes pieces to the stores | **done**. The godown dispatches ten pieces to S1, the store sees them in transit before they arrive, the manager receives all ten, and a second receive is refused with 409 |
| 3 | A customer asks for a size at the counter | **done**. The grid for every store comes back in 63 ms. Two screens watch the same item, a piece is sold, and both are told the new figure without a refresh |
| 4 | A piece is kept aside for a customer | **blocked**. No route places, extends or releases a hold. The model exists; R31 and R33 are not built |
| 5 | Month-end rack count at the store | **done**. Floor staff count two pieces short, the manager approves it, the figure follows. A second count five pieces short is refused to the manager, 403, and the administrator approves it |

Two things the printout does not say on its own:

- Situation 1's refused over-receipt passed **against an order left behind by
  `api:check`** (`PO-RACE-…`). On a database holding only the seed and the
  client file there is no purchase order at all, and no read route returns the
  supplier id that `POST /purchase-orders` needs — so on a clean staging that
  step blocks as well. The same leftovers put sixteen `CHK-…` styles in the item
  list that the client would see.
- The set receipt is not a missing feature: `api:check` proves a 1-2-2-2-1 set
  adds exactly eight pieces. What is missing is **client data** — the seed and
  the client file create no set definition, so the thing acceptance point 4
  names cannot be demonstrated on the client's own styles.

### Known to block on the day, whichever five situations Mr. Jain brings

| What he may ask for | Why it blocks | Reference |
| ------------------- | ------------- | --------- |
| Put a piece on hold for a customer, or send one to the tailor | No route | R31, R33, acceptance 2 |
| Break a set and send loose sizes | No route | R29, acceptance 4 |
| The list of stock older than 90 days, or the end-of-season move to Dewas Naka | No route | R35 to R37, acceptance 8, BRD 3.7 |
| Receive, transfer, count or print anything **on a screen** | Only the stock grid is built; everything else is API-only | `requirements.md`, missing item 4 |
| Each member presents the part they built and changes it on the spot | The history has one author and no pull request, so no part can be shown as anyone's | A.4, section 12 |

## 6. Missing, with an owner and a date

| What | Owner | By |
| ---- | ----- | -- |
| Apply the blueprint, record the address in `README.md`, add a seed step so the roles can sign in | A | **18 Dec, late** |
| Serve the screens from that address, or state plainly that Release 1.0 is an API with one screen run locally | A, C | **18 Dec, late** |
| Create the set definitions and an open purchase order in the client's own data, so acceptance 4 and 5 can be shown on real styles | B | **18 Dec, late** |
| Holds (R31, R33) | B | 20 Dec |
| The ageing list (R35, R36) | B | 20 Dec |
| Breaking a set (R29) | B | 20 Dec |
| Open the first pull request, so the workflow written today actually runs | A | 20 Dec |
| ~~Tag the release commit~~ — `v1.0.0` cut on 23 December, local only; pushing it is the open step | A | done, not pushed |
| ~~Release note and the one-page staff guide~~ — written on 18 December | A, C | done |
| Assemble the design document from `docs/`, and run a scan of any kind | A | 22 Dec |
| Demo video, 8 minutes at most | A, B, C | 23 Dec |
| Feedback video, once its brief is known | Team Lead | 23 Dec |
| Fill in the three names in `team-phase-1.md` and commit from each account | Team Lead | **18 Dec, late** |
| The Friday status note due today by 6 pm: completed, planned, blocked, questions pending | Team Lead | today |
| Demonstrate a restore once (10.5) | A, with Mr. Jain | at the review |
| Push `v1.0.0` and the two commits behind it, so the source link shows the release | A | **today** |
| Reply to the client's week-3 change request: what changes, effort, risk ([`change-request-week-3.md`](change-request-week-3.md)) | Team Lead, with A, B, C | **overdue — the two working days expired before 23 Dec** |
| Make the submission and save the confirmation in `docs/confirmations/` | Team Lead | **25 or 31 Dec, unsettled (Q29)** |

## 7. Questions

| No. | Question | Why it matters |
| --- | -------- | -------------- |
| Q24 | What is the feedback video: who speaks, to whom, about what, and how long? | It is in the task and in no version of the BRD. Nobody can record it against a brief that does not exist |
| Q25 | Was the design document due on 1 December submitted, and in what form? | A.4 asks for it again at release. If it exists outside the repository it has to be found and brought in line with what was built |
| Q26 | Does Release 1.0 go to the review as an API with one screen, or is a screen for receiving, transfers and counts expected on the day? | It decides whether the remaining nine days go on screens or on holds, sets and the ageing list |
| Q29 | Is the submission due on 25 December, as the BRD's timeline says, or on the last day of the month, as the task says? | Both are in writing and they differ by six days. Submitting on the later date against a BRD that says the earlier one is a late delivery. See [`release-1.0.0.md`](release-1.0.0.md), section 3 |
| Q30 | Does the row report travel with the tag or beside it? | `reports` is gitignored, so a clone of `v1.0.0` does not contain the 4,806-row report that annexure A.4 and acceptance point 7 both name |
| Q31 | What does the week-3 change request ask for, and on what date was it issued? | It is in the Team Workspace, which is not in the repository and not on the machine the work is done on. Without it the reply's three headings cannot be written, and without the date the two-working-day clock has no start |

## What this document does not claim

The third step of this task — *the client contact confirms the walkthrough
passed* — cannot be ticked by anyone on the team. It happens at the review, with
Mr. Jain, on five situations that will not be shared beforehand. The rehearsal
above is the nearest honest thing: it says what would survive those situations
today, and what would not.
