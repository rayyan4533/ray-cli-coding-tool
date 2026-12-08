# Chapter 17 — Measure before you save

## Why
Phase 1 is about making ray cheaper. "Cheaper" only means something next to a
"before" number, measured on the same tasks. So this chapter changes no code:
it runs 6 fixed tasks on today's ray and writes down what they cost.

## How it was measured
- Project: `~/test-ray` (static todo app: index.html, app.js, styles.css),
  put under git with a `baseline` commit so every run can be reset.
- 6 fixed tasks, written in `notes/chapter-17-baseline.md`:
  2 tiny, 2 medium, 2 bugfixes (bugs described by what you see, not the cause).
- Model `⚡ optimized`. After each run: `/rate`.
- Tasks 1–4 ran back to back in one ray process, no reset between them.
  Then a commit `after tasks 1-4`; tasks 5 and 6 each ran from that commit in a
  fresh `hey ray` process.

## Results
| # | Task | Skill | Turns | Cost |
|---|------|-------|-------|------|
| 1 | heading text | none | 3 | $0.0034 |
| 2 | heading colour (CSS) | feature | 5 | $0.0020 |
| 3 | dark mode toggle | feature | 18 | $0.0086 |
| 4 | search filter | feature | 11 | $0.0034 |
| 5 | heading unreadable in dark mode | bugfix | 4 | $0.0194 |
| 6 | added task vanishes while searching | feature | 2 | $0.0210 |

Total **$0.058**, average **$0.0096** per task. All on Haiku, all checks passed,
no escalations, 5 of 6 rated 👍 (one not rated).

## What the numbers say
1. **Turns don't decide the price, the cache does.** Task 3 took 18 turns for
   $0.0086; task 6 took 2 turns for $0.021. Tasks 5 and 6 were the first message
   of a fresh process, so the whole system prompt + skill text was written to the
   prompt cache (the expensive part). Tasks 2–4 reused that cache.
   → "Stable prompt prefix" from the plan matters more than we thought.
2. **The skill picker is coarse.** A CSS change got `feature`, a bug report got
   `feature`, a heading edit got no skill. → evidence for the web skills (Phase 2).
3. **The plan's caps are far above real costs.** Styling $0.15 / bugfix $0.40
   would never trigger here. Chapter 22's caps must come from these numbers.
4. **Checks were nearly free here**: no `package.json`/`tsconfig.json`, so only the
   secrets check ran. The "checks cause escalations" leak (Chapter 21) needs a
   project with TypeScript to show up.

## Bugs seen while measuring (fix in later chapters)
- "✓ Fixed after 1 escalation(s)" printed when nothing was changed or fixed:
  `escalationReason()` returns "fine" when no files changed. (Chapter 21)
- A guardrail-blocked run still escalates; a stronger model can't pass the same
  rule. (Chapter 22)
- The final reply is printed twice in the UI.
- `/rate` only rates the last run of the current process; quitting first loses it.

## Done when
`hey ray runs` and `hey ray stats` (inside test-ray) show the 6 runs. ✓
