---
name: subagent-orchestrator
description: Set up and run a portable roster-as-code subagent orchestration framework (.agents/subagents, waves, exclusive ownership, checkpoints, self-learning memory, HR/QA loop) in any project — use when installing agents-kit / agents:setup into a new project, or when coordinating subagents in a project that already has .agents/subagents/project.ts.
---

# Subagent Orchestrator (`.agents/` framework)

Use this skill when you need to **install** the portable orchestration framework into a project, or **run** the orchestration workflow in a project that already has `.agents/subagents/project.ts`.

## When to use

- "Set up subagents / orchestration / agent team in this project" → run the installer (`setup.mjs`).
- Starting, resuming or delegating work across multiple specialist agents in a repo with `.agents/` → follow the plan/resume/learn workflow below.
- Copying the framework into a new codebase from the standalone kit (`agents-kit`) or from a repo that already has it.

## Install into a project

From the standalone kit (`agents-kit/`):

```bash
node subagents/setup.mjs --target ../my-project --name "My Project"
```

From a project that already has the framework:

```bash
node .agents/subagents/setup.mjs --target ../my-project --name "My Project"
# or: npm run agents:setup -- --target ../my-project --name "My Project"
```

Flags: `--target <dir>` (required), `--name "<Project Name>"` (default: target folder basename), `--force` (overwrite existing files), `--dry-run` (list actions without writing), `--help`.

What setup does:

1. Copies the generic engine (`.agents/subagents/{types,orchestrator,index}.ts`, `setup.mjs`) + starter `project.ts` and agents (`lead-writer`, `qa-verifier`, `hr`), tools (`context-usage.mjs`, `agents-learn.ts`), memory + state templates, sanitized `.opencode/agents/{hr,research,fetch}.md`, and this skill's directory.
2. Scans the target (`package.json`, `src/`, `tests/`, `e2e/`, `docs/`, `.env.example`, …) and writes a starter `.agents/memory/project-profile.md`.
3. Patches `package.json` scripts (idempotent): `agents:plan`, `agents:resume`, `agents:context`, `agents:learn`, `agents:setup`.
4. Appends `.gitignore` entries for local-only state/logs/checkpoints (without duplicating existing lines).
5. Never overwrites existing files unless `--force`; never edits the target's `AGENTS.md` — paste `.agents/AGENTS.snippet.md` into it yourself.
6. Runs `agents:plan` when `node_modules/.bin/tsx` exists (otherwise prints next steps: install `tsx`).

## Customize `project.ts`

All project-specific config lives in `.agents/subagents/project.ts` (`defineProject({...})`):

- `name`, `orchestrator.name`, `mission`, `principles`, `integrationGates`, `escalationRules`
- `roster` (import each `.agents/subagents/<id>.ts`), `waves` (every agent in exactly one wave)
- `contractFile` (normative contract, e.g. `.agents/contracts/ui-contract.md`) and `stateFile` (`.agents/state/status.json`)

Add/reshape agents with `defineSubagent({...})` — give each exclusive `owns` (no overlap), `mustNotTouch`, `dependsOn` (earlier waves only), `contractDependsOn` (same wave only), `inputs`, `outputs`, `verification`, `handoff`. Starter roster: `lead-writer` (wave 0, `src/**`), `qa-verifier` (wave 1, `tests/**` + `e2e/**` + `.agents/reports/**`), `hr` (wave 2, on-demand support).

## Workflow

```bash
npm run agents:plan                     # validate roster + print waves, ownership map, live status
npm run agents:resume                   # all cold-start briefs (incl. project profile + agent memory)
npm run agents:resume -- <agent-id>     # one brief
npm run agents:learn -- <agent-id> "<lesson>"
npm run agents:context -- --all         # optional: OpenCode context-window usage
```

1. **Plan** — edit `project.ts` + agent files; `npm run agents:plan` must print `Roster validation: OK`.
2. **Dispatch** — run waves in order; before dispatching read `npm run agents:resume -- <id>` (or pass the brief). Record `sessionID`s in `.agents/state/status.json` and `.agents/state/checkpoints/orchestrator.md`. The orchestrator never writes code/docs/config itself; it assigns, reviews evidence, runs gates, routes defects.
3. **Ownership** — only the owning agent edits its `owns` paths; helpers extend the lead writer's scope with no overlap; shared helpers are exposed by their owner.
4. **Gates** — a wave's exit gate must be green before the next wave; defects go back to the owning agent, then the gate is re-run.
5. **Self-learning memory** — at task completion each agent records durable, timeless lessons with `npm run agents:learn -- <id> "<lesson>"` (append-only in `.agents/memory/<id>.md`; shared facts in `.agents/memory/project-profile.md`; no secrets, no task status). Briefs automatically include memory excerpts.
6. **Resume** — after compaction/restart/rate limit, read `status.json` + checkpoint + memory and resume the stored session first (`subagent({ sessionID })`); otherwise cold-start from `npm run agents:resume -- <id>`.

## HR / QA loop

- **QA verifier** owns `tests/**`, `e2e/**`, `.agents/reports/**`: writes/runs tests and gates, publishes `.agents/reports/qa-report.md` with exact evidence, reports defects to the orchestrator.
- **HR** (`.opencode/agents/hr.md` + roster `hr`) is on-demand: give it the capability gap + target paths; it audits existing agents/harness/built-ins, recommends a fit or creates the leanest least-privilege specialist (`.opencode/agents/<id>.md` or roster `.agents/subagents/<id>.ts` with non-overlapping `owns`), validates discovery (`opencode api get /api/agent -H "x-opencode-directory: $(pwd)"`) and roster (`agents:plan`, `agents:resume -- <id>`), and returns a dispatch brief. HR never implements app work.
- **Research / fetch** (`.opencode/agents/research.md`, `fetch.md`) are read-only harness helpers for web search and explicit URLs; they are not roster entries and never spawn subagents.

## Requirements

- Node.js >= 20 and `tsx` for the TypeScript engine/CLI
- OpenCode for harness agents + skills (discovery via `opencode api get /api/agent -H "x-opencode-directory: $(pwd)"`)
- Works in any stack (Node/TypeScript, Python, Go, docs-only repos) — commands in `project.ts` are just strings
