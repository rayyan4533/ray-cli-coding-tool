# ray for Web Dev: Feature Plan

Source doc: https://claude.ai/artifact/CJDjUeCQWp2BEjkesfg4un (as of 2026-12-06)

## Goals

ray becomes a coding agent built for web and mobile projects. It knows the stack, checks its work in a real browser, and spends as few tokens as the task allows.

- **Cheaper per task:** halve the average cost of a web task against today's run log, with no drop in success rate.
- **Web and mobile aware:** support any framework, web or mobile (React, Next.js, TanStack, Vue, Svelte, Angular, Astro, React Native, Expo, Flutter, and others). ray detects the stack from the project files and turns on matching skills and checks automatically.
- **Verified in the browser:** UI changes are checked with screenshots and console errors, not just type checks.
- **Extensible per project:** each project can add its own skills, MCP servers and checks through files in `.ray/`.

## Today and the gaps

| Area | Today | Gap for web dev |
| --- | --- | --- |
| Model routing | Haiku first, escalates to Sonnet then Opus, $1 cap per task | Cap is the same for a CSS tweak and a new feature |
| Skills | Bugfix, feature, refactor, explain; custom `.md` skills | No web-specific playbooks; no stack detection |
| Quality checks | Types, tests, lint, secrets scan after every task | Runs everything every time; no build or browser check |
| MCP | None: no `mcpServers`, `settingSources: []` | No browser, docs or database tools |
| Hooks | PreToolUse guardrails | No PostToolUse formatting or auto-fix |
| Context | Context meter, memory, `RAY.md` | No ignore list for `node_modules`, `.next`, `dist`, lockfiles |
| Sandbox | macOS only | Windows relies on hooks and approvals only |

## Cost features

Most web-task tokens go to reading files the agent did not need and re-running work. These features cut that first, then make routing smarter.

| Feature | What it does | Where in ray |
| --- | --- | --- |
| Context ignore list | Never read `node_modules`, `.next`, `dist`, `build`, lockfiles, images, `.map` files; configurable in `.ray/ignore` | New rule in `src/agent/guardrails.ts` |
| Budget per skill | A cap per task type: styling $0.15, bugfix $0.40, feature $1.00 | `TASK_COST_CAP` becomes a map in `src/config/models.ts` |
| Haiku-only lane | Copy, CSS and config edits never escalate past Haiku without asking | `src/agent/routing.ts` |
| Stable prompt prefix | Keep the system prompt and skill text identical across turns so prompt caching hits | `buildSystemPrompt()` in `src/agent/modes.ts` |
| Changed-files checks | Lint and test only the files the task touched; full run on request | `src/quality/checks.ts` |
| Cost in `/stats` | Tokens and dollars per skill and model, with the cheapest successful model per skill | `src/quality/stats.ts` |
| Auto-compact | Summarize the session when the context meter passes 70% | `src/agent/context.ts` |

## Web dev skills pack

Eight built-in skills as `.md` playbooks, plus stack detection that reads the project files and turns on only the skills the project can use.

| Skill | Keywords | Playbook in short | Default model |
| --- | --- | --- | --- |
| `component` | component, page, react, jsx | Match existing components, props typed, no new libraries | Haiku |
| `styling` | css, tailwind, layout, responsive | Use the project's classes and tokens; check mobile and desktop | Haiku |
| `route` | route, page, next, api route | Follow the router in use (App or Pages); loading and error states | Haiku |
| `api` | endpoint, api, express, handler | Validate input, typed responses, one test per endpoint | Sonnet |
| `a11y` | accessibility, aria, contrast | Labels, focus order, contrast; fix and list what changed | Haiku |
| `perf` | slow, bundle, lighthouse | Measure first, change one thing, measure again | Sonnet |
| `e2e` | e2e, playwright, flow | Write a Playwright test for the user flow, run it | Haiku |
| `ui-debug` | broken, blank page, hydration | Read console and network errors in the browser before editing | Sonnet |

Stack detection writes a short summary (framework, router, styling, test tool, package manager) to the session start, so the agent stops spending turns finding it.

## MCP servers

ray loads MCP servers from `.ray/mcp.json` (project) and `~/.ray-cli/mcp.json` (personal) and passes them to the SDK's `mcpServers` option in `buildModeOptions`.

```json
{
  "playwright": { "type": "stdio", "command": "npx", "args": ["@playwright/mcp@latest"] },
  "docs": { "type": "http", "url": "https://example-docs-server/mcp" }
}
```

| Server | Used for | Tools allowed in ask mode |
| --- | --- | --- |
| Playwright (browser) | Open the dev server, screenshot, read console errors, click through a flow | Navigate, screenshot, console read |
| Framework docs | Current docs for Next.js, React, Tailwind instead of guessing | All (read-only) |
| GitHub | Read issues and PRs, open a PR when a task is done | Read only |
| Database (Postgres or Supabase) | Inspect schema and sample rows | Read only; writes always ask |
| ray's own tools (`createSdkMcpServer`) | `run_dev_server`, `stack_info`, `project_routes` | All |

Rules: MCP tools go through the same guardrail hook and approvals as built-in tools. A server is only started when a skill needs it, so idle servers cost no tokens.

## Hooks, checks and subagents

Fixes that cost nothing should never use a model turn. Hooks and checks do the cheap, certain work. Subagents do the narrow work on Haiku.

**Hooks**

- `PostToolUse` on Edit/Write: run Prettier and `eslint --fix` on the changed file only.
- `PreToolUse`: block edits to `.env*`, `next.config.*` changes need approval, block `npm publish` and `git push --force`.
- Windows: since the OS sandbox is macOS only, add a hook that blocks network commands except package installs.

**Quality checks**

- `tsc --noEmit` and ESLint on changed files after every task.
- Vitest or Jest `--related` on changed files.
- `next build` or `vite build` only before a commit or on `/checks full`.
- Browser check for UI tasks: load the page, fail on console errors.

**Subagents** (the SDK's `agents` option)

| Subagent | Model | Job |
| --- | --- | --- |
| `reviewer` | Haiku | Read the diff, flag bugs and missing states before the task ends |
| `ui-verifier` | Haiku | Use Playwright to screenshot changed pages at mobile and desktop widths |
| `test-writer` | Haiku | Write tests for new components and endpoints |

## Roadmap

1. **Cost basics:** context ignore list, budget per skill, changed-file checks, cost in `/stats`. Gate: `/stats` shows lower cost.
2. **Web skills:** 8 web skills, stack detection, format-on-edit hook. Gate: the right skill is picked.
3. **MCP and browser:** `mcp.json` loader, Playwright check, docs server. Gate: browser check passes.
4. **Subagents:** reviewer, ui-verifier, test-writer.

| Metric | Source | Target |
| --- | --- | --- |
| Average cost per web task | Run log, `/stats` | Half of today's |
| Task success rate | Ratings and checks | Same or better than today |
| Escalation rate | Run log | Lower than today |
| Checks pass on first try | `src/quality/checks.ts` | Higher than today |
| UI bugs caught before you see them | Browser check results | Tracked from phase 3 |

Open question: measure today's baseline from the run log before phase 1 starts.

---

# Phase 1: chapter by chapter

Each chapter is one small step, tested before the next, with its own commit and note.

## What the code does today (found 2026-12-05)

1. The $1 cap does not stop anything: `task-controller.ts` only prints a note after the money is spent.
2. ray escalates to pricier models because of old errors: checks type-check and lint the whole project, so errors that existed before the task make it fail, and `routing.ts` escalates to Sonnet, then Opus.
3. The run log saves cost per run but not tokens.
4. The run log is empty, so there are no "before" numbers yet.

## Chapter 17: Measure before you save (no code)

- Pick one small web project (or make `ray-test` with Vite + React + TS, with git).
- Write down 6 fixed tasks in `notes/chapter-17-baseline.md`: 2 tiny, 2 medium, 2 bugfixes.
- Run each with `hey ray`, `git checkout .` between runs, `/rate` each run.
- Done when: `hey ray stats` and `hey ray runs` show the 6 runs.

## Chapter 18: Stop wasted reads (ignore list)

- Block reads of `node_modules`, `dist`, `.next`, `build`, lockfiles and `.map` files, and tell the agent "skipped, ignored folder" so it doesn't retry.
- Where: a new rule in `src/agent/guardrails.ts`, next to the secret-file rule.
- Test: ask ray to read `package-lock.json`; it refuses.

## Chapter 19: Log tokens, not just dollars

- Save input, output and cached tokens per run.
- Where: `src/quality/db.ts`, adding columns the same way `skill` was added.
- Test: one task, then `hey ray runs`.

## Chapter 20: Cost per skill in `/stats`

- Average cost and tokens per skill, and the cheapest model that succeeded per skill.
- Where: `src/quality/stats.ts`, `src/quality/db.ts`.
- Test: `/stats` shows lines like "styling: avg $0.04, Haiku is enough".

## Chapter 21: Check only what ray changed (biggest leak)

1. Before a task, save the current check results as the starting state.
2. After the task, count only new failures.
3. Lint only the files ray edited.
4. `/checks full` still runs everything.

- Where: `src/quality/checks.ts`, `src/agent/routing.ts`.
- Test: add a type error yourself, then ask for a small change; ray must not escalate.

## Chapter 22: Real budget per skill, then measure again

- Replace the single $1 note with a cap per skill, set from Chapter 20's numbers. At the cap, ray asks "spent $0.15, keep going?".
- Where: `src/config/models.ts` (caps), `src/agent/task-controller.ts` (asking).
- Test: repeat Chapter 17's 6 tasks and compare.
- Done when: average cost per task is clearly lower, success rate the same or better.
