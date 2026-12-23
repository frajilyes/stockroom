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
| Pushed to GitHub | **yes, 23 December 2026.** `refs/tags/v1.0.0` → tag object `3939790`, which points at commit `092d6ec`; `refs/heads/main` is the same commit |

The tag is annotated, not lightweight, so it carries its own date and message
and can be read back with `git show v1.0.0` without reference to the branch.

One oddity to expect: **the copy of this page inside the tag still says the tag
is unpushed**, because it was written before the push and a commit cannot
describe something that happens after it. The tag was not moved to tidy that up
— re-pointing a tag that other people may already have fetched is worse than the
wrinkle it fixes. The current record is this page on `main`.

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

### The date: settled as 25 December

Two sources disagreed, and they were six days apart:

| Source | Date it gives |
| ------ | ------------- |
| The BRD, section 13, as recorded in [`submission.md`](submission.md) | **Friday 25 December 2026** |
| The task this release answers | the last day of the month — Thursday 31 December 2026 |

**Ruled on 23 December: the BRD's date governs. The submission is due Friday
25 December 2026**, two days from the tag. The reasoning is asymmetric rather
than split-the-difference — a submission made on the 31st against a BRD that
says the 25th is six days late, while one made on the 25th is merely early
against the task. The earlier date costs six days of polish; the later one costs
a late delivery.

What this means for the remaining two days is in
[`submission.md`](submission.md), section 6: the deployment address, the demo
video and the design document are the items still owed, and none of them is
blocked by the tag.

### The record, to be filled in on the day

Nothing has been submitted. These rows are deliberately empty rather than
guessed, and a filled-in row needs a confirmation saved beside it.

| | |
| --- | --- |
| Submitted on | _not yet submitted — due Friday 25 December 2026_ |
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

## 4. A tag is not a GitHub Release

`v1.0.0` is a git tag, pushed and visible under the repository's tags and
releases list. A GitHub **Release** — the page that carries notes and file
attachments — is a different object, and this repository does not have one.

It could not be created from the machine the work was done on: `gh` is not
installed there, so the Release has to be made in the browser, or `gh`
installed first. Whether one is needed at all depends on **Q30**: if the
4,806-row report has to travel *with* the release rather than beside it, a
Release with the CSV attached is the natural way to do it, because the tag
itself cannot carry a gitignored file.

## 5. Questions

| No. | Question | Why it blocks |
| --- | -------- | ------------- |
| ~~Q29~~ | ~~Is the submission due on 25 December or on the last day of the month?~~ | **Answered on 23 December: 25 December, the BRD's date.** See section 3 |
| Q30 | Does the row report travel with the tag or beside it? | `reports` is gitignored, so the tagged source does not contain the 4,806-row report that annexure A.4 and acceptance point 7 both name. If it must travel with the release, that needs a GitHub Release with the CSV attached, or a change to the ignore rule |
