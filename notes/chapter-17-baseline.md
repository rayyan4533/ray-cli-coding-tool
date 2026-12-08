# Chapter 17 — Baseline (no code)

## Why
Phase 1 is about cost. Before changing anything we need numbers for today,
on the same tasks, so the later chapters can be compared with them.

## Project
`/Users/mohama023/test-ray` — static site (index.html, app.js, styles.css),
no `package.json`, git not initialised. Checks will mostly skip here
(only the secrets check runs), so the baseline measures the agent's own cost.
Before running, `git init && git add -A && git commit -m "baseline"` so
`git checkout .` restores the exact starting state between runs.

## The 6 fixed tasks
Run each one with `hey ray` from inside `test-ray`, then `/rate` the run.
Start every run from the same commit (`git checkout . && git clean -fd`).

| # | Size | Task (paste exactly) |
|---|------|----------------------|
| 1 | tiny | `change the main heading from "Today" to "My Tasks"` |
| 2 | tiny | `make the main heading text colour dark blue` |
| 3 | medium | `add a dark mode toggle button in the header that remembers the choice` |
| 4 | medium | `add a search box that filters the list as you type` |
| 5 | bugfix | `the My Tasks heading is almost invisible in dark mode, fix it so it is readable in both themes` |
| 6 | bugfix | `when there is text in the search box and I add a new task, the task seems to disappear. fix it` |

Rules for the runs:
- Model: `⚡ optimized` (the default), so escalation is part of what we measure.
- Do not edit the code by hand between runs; only `git checkout` to reset.
- Note anything odd in the table below (stuck, asked a question, wrong file).

## Results

| # | Task | Skill | Turns | Cost $ | Checks | Escalations | Notes |
|---|------|-------|-------|--------|--------|-------------|-------|
| 1 | heading → "My Tasks" | none | 3 | 0.0034 | pass | 0 | run 15, 👍 |
| 2 | heading dark blue | feature | 5 | 0.0020 | pass | 0 | run 16, 👍 (CSS task picked "feature") |
| 3 | dark mode toggle | feature | 18 | 0.0086 | pass | 0 | run 17, 👍 |
| 4 | search filter | feature | 11 | 0.0034 | pass | 0 | run 18, 👍 |
| 5 | heading readable in dark mode | bugfix | 4 | 0.0194 | pass | 0 | run 19, not rated (new process, /rate missed) |
| 6 | added task vanishes while searching | feature | 2 | 0.0210 | pass | 0 | run 20, 👍 (a bug, but picked "feature") |

Method note: tasks 1–4 ran one after another **without** a reset, so each
started from the previous task's result. The tasks touch different things, so
the effect is small (files a little bigger later). When Chapter 22 repeats the
tasks, run them the same way: same order, no reset between 1–4, then commit, then 5 and 6 each from that commit
in a fresh `hey ray` process.

## Done when
`hey ray stats` and `hey ray runs` both show the 6 runs above.
