# Change request, week 3 — the reply

> **Step 1 of the task:** a written reply to the change request is sent within
> two working days, stating what changes, the effort and the risk.
>
> **Status: not sent. The request itself has not been read yet — see
> "What is missing" below.** Everything on this page that is filled in is filled
> in from the repository; the three headings are empty because only the client's
> request can fill them, and inventing a client's words is worse than a late
> reply.

## What is missing, and why this page stops here

The change request was issued by the client in **week 3**, in the **Team
Workspace**. That is not in this repository and not on this machine: a search of
the project, `Downloads`, `Documents` and the rest of `OneDrive` turns up only
the three files already in `docs/` — the BRD, the document formats and the
18 November stock dump. No change request, in any format.

So the three headings below cannot be written yet. What **can** be fixed in
advance is everything around them: the clock, who answers, what a usable answer
looks like, and where the reply is filed. That is what this page is for, so that
when the request is in hand the reply is a half-hour of work and not a day's.

## The clock

"Within two working days" needs a start, and the start is the moment the client
issued it, not the moment somebody noticed it.

| | |
| --- | --- |
| Issued | _the date on the request in the Team Workspace_ |
| Two working days expire | _issued + 2, Saturdays, Sundays and holidays skipped_ |
| Sent | _not sent_ |

Worked example, so nobody has to reason about it on the day: a request issued on
**Thursday 17 December** is due by end of **Monday 21 December**, because Friday
is the first working day and Monday the second.

**This is very likely already late.** If the project's weeks run to the BRD's
timeline — submissions opening Sunday 20 December, Release 1.0 due Friday
25 December — then week 3 ended around **Sunday 20 December**, and two working
days from any date inside that week expired before **today, Wednesday
23 December**. The honest reply therefore opens by saying so, with the date, and
does not pretend the clock started when the request was found. A late reply that
names its own lateness is worth more than a reply that quietly backdates itself.

## The reply: three headings

Written as a note to Mr Jain, short enough to read on a phone. One paragraph
under each heading is enough; the detail belongs in the repository, linked.

### What changes

_Empty until the request is read._ When it is filled in, it says, in the
client's own terms and not in ours:

- which requirement or rule of the BRD the request touches, by its number
  (`R1`–`R40`, the ten agreed rules, or an acceptance point), so the reply and
  the BRD can be read side by side;
- what the system does today and what it would do instead;
- what the request does **not** change, where that is not obvious — this is the
  half that stops a change growing quietly after it is agreed.

### Effort

_Empty until the request is read._ When it is filled in, it is an estimate with
its shape shown, not a number on its own:

- the modules it lands in, and whose they are — A for the schema and ledger, B
  for the stock flows and the feed, C for the screens
  ([`team-phase-1.md`](team-phase-1.md));
- whether it needs a migration, because a migration is the one change that
  cannot be demonstrated live and cannot be undone cheaply
  ([`review-rehearsal.md`](review-rehearsal.md), what the rehearsal taught);
- what it displaces. With Release 1.0 due this week, effort is not free time: it
  comes out of holds, the ageing list, breaking a set, or the screens — the
  items already listed as missing with an owner in
  [`submission.md`](submission.md), section 6. Naming what slips is part of the
  estimate.

### Risk

_Empty until the request is read._ When it is filled in, it covers both
directions:

- the risk of **doing** it: what it could break, and whether a check already
  covers that. The suite is 27 + 119 + 25 checks; a change that no check
  reaches is riskier than a larger change that several do. Rule 6 is the worked
  example — moving the count limit from 2 to 3 broke a rule the client agreed
  and passed 111 of 111 checks, until three checks were added on the boundary
  itself (D60 in [`decision-log.md`](decision-log.md));
- the risk of **not** doing it, or of doing it after the review;
- whether it touches the ledger. The ledger is append-only and is frozen: it is
  the single point of passage for modules 4, 5, 6 and 8, so a request that
  changes how a movement is recorded is in a different class from one that
  changes a screen.

## Where the reply is filed once sent

1. The reply goes to the client **in the Team Workspace**, in the same thread as
   the request, so the two sit together.
2. Its text is copied into this page, under the three headings, with the date it
   was sent.
3. If it changes what the system will do, it gets a **D-number** in
   [`decision-log.md`](decision-log.md) — annexure A.4 requires a decision log in
   the repository, and an agreed change request is exactly the kind of decision
   it exists for.
4. If it changes a requirement's state, the row moves in
   [`requirements.md`](requirements.md).

## Questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q31 | What does the week-3 change request actually ask for, and on what date was it issued? | It is in the Team Workspace, which is not in the repository and not on this machine. Without it the three headings cannot be written, and without the date the two-working-day clock has no start |
