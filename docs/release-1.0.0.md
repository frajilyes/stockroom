# Release v1.0.0 — the tag, the submission, and the confirmation

> BRD LV/DEL/BRD/2026-115 v1.0, annexure A.4 (tagged source among the release
> deliverables) and section 13 (timeline).
>
> This page is the record of three things: what the tag points at, when the
> submission was made, and where the confirmation of it is kept.

## 1. What v1.0.0 points at

| | |
| --- | --- |
| Tag | `v1.0.0`, annotated — `git rev-parse v1.0.0` gives the commit |
| Commit | the head of `main` when the tag was cut, so the tagged archive carries this record and a `submission.md` that describes the tag truthfully |
| The release content | `e11d77f` — *Live stock over Socket.io, and the release documents for 1.0* |
| Tagged on | 23 December 2026 |
| Repository | `https://github.com/frajilyes/stockroom` |
| Pushed to GitHub | **see section 4 — not pushed without the owner's go-ahead** |

The tag is annotated, not lightweight, so it carries its own date and message
and can be read back with `git show v1.0.0` without reference to the branch.

### Why the tag is not on `b9a76e6`

Until 23 December the head of `main` was `b9a76e6`, and
[`release-note-1.0.md`](release-note-1.0.md) described live stock as working.
It was not in the repository: `server/realtime.ts`, `src/StockScreen.tsx`,
`src/live.ts`, `src/api.ts`, `src/LoginForm.tsx`, `scripts/walkthrough.ts` and
six documents were written but never committed — twenty-nine files in all.

A tag on `b9a76e6` would therefore have been a false record: the release note
names a feature the tagged source does not contain. The twenty-nine files were
committed first, as `e11d77f`, and the tag was put on that.

### The state the tag was cut from

Re-run on 23 December 2026, against PostgreSQL 18 in Docker, before the commit:

| Command | Result |
| ------- | ------ |
| `npx tsc -b` | clean |
| `npx eslint .` | clean |
| `npm run db:check` | **27 checks passed** |
| `npm run api:check` | **119 checks passed, 0 failed** |
| `npm run company:check` | **25 checks passed, 0 failed** |

## 2. What a tagged archive still does not contain

Worth knowing before the tag is offered as the deliverable, because annexure
A.4 asks for the row report *and* the tagged source, and `.gitignore` line 29
excludes `reports`:

- **The row report of the data load is not in the repository.**
  `reports/report-KASHVI_STOCK_DUMP_18NOV-5eb307cc.csv`, the 4,806-row report
  that acceptance point 7 names, is ignored by git. A clone of `v1.0.0` does not
  have it, so it has to be attached to the submission separately or the ignore
  rule has to change.
- **No deployment address**, no demo video, no feedback video, no scan result,
  and no design document assembled as one piece. Each is listed with an owner in
  [`submission.md`](submission.md), section 6.

## 3. The submission

> **Step 3 of the task: the submission is made on the last day of the month and
> the confirmation is saved.**

### The date is not settled, and the two sources disagree

| Source | Date it gives |
| ------ | ------------- |
| The BRD, section 13, as recorded in [`submission.md`](submission.md) | **Friday 25 December 2026** |
| This task | **the last day of the month — Thursday 31 December 2026** |

Six days separate them. Nobody on the team can resolve this from the
repository: the BRD is the client's document and the task is the course's, and
only Mr Jain or the Team Lead can say which governs. It is **Q29** below.

Until that is answered the safe reading is the **earlier** of the two, because a
submission made on the 31st is six days late against the BRD, while one made on
the 25th is merely early against the task.

### The record, to be filled in on the day

Nothing has been submitted. These rows are deliberately empty rather than
guessed, and a filled-in row needs a confirmation saved beside it.

| | |
| --- | --- |
| Submitted on | _not yet submitted_ |
| Submitted by | _ _ |
| Submitted to | _ _ |
| What was submitted | _the five items of the task, against the list in [`submission.md`](submission.md)_ |
| Confirmation reference | _ _ |
| Confirmation saved at | `docs/confirmations/` — see below |

### Where the confirmation goes

The task asks for the confirmation to be **saved**, not merely received. A
screenshot in somebody's downloads folder is not saved. On the day:

1. Put the confirmation — the receipt page, the acknowledgement mail, or the
   workspace's own confirmation — in `docs/confirmations/`, named
   `submission-<yyyy-mm-dd>.<ext>`.
2. Fill in the table above with its reference.
3. Commit it, so the confirmation sits in the same history as the thing it
   confirms.

`docs/confirmations/` holds a `.gitkeep` so the folder exists in the tag and
nobody has to remember to create it under time pressure.

## 4. What still needs the owner's go-ahead

- **Pushing the tag.** `git push origin v1.0.0` publishes it. The tag exists
  locally and has not been pushed; the repository is a real one, and a pushed
  tag is what other people and the course will read as the release.
- **`gh` is not installed here**, so a GitHub *Release* — the page with notes
  and attachments, which is a different object from a tag — cannot be created
  from this machine. The tag can be pushed with plain git; the Release has to be
  made in the browser, or `gh` installed first.

## 5. Questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| Q29 | Is the submission due on 25 December, as the BRD's timeline says, or on the last day of the month, as the task says? | The two differ by six days and both are in writing. Submitting on the later date against a BRD that says the earlier one is a late delivery, whoever is at fault for the ambiguity |
| Q30 | Does the row report travel with the tag or beside it? | `reports` is gitignored, so the tagged source does not contain the 4,806-row report that annexure A.4 and acceptance point 7 both name |
