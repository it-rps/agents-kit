# `.agents/` — Portable Subagent Orchestration Framework

Roster-as-code orchestration for OpenCode projects: exclusive file ownership,
verification-gated waves, cold-start checkpoints, and self-learning memory.
Installed into **{{PROJECT_NAME}}** by `npm run agents:setup`.

## Layout

```
.agents/
  subagents/
    types.ts        generic types + defineSubagent / defineProject
    orchestrator.ts generic engine (plan, resume briefs, state, validation, memory excerpts)
    index.ts        barrel exports
    setup.mjs       installer: copy this framework into any project
    project.ts      THIS project's config: name, orchestrator meta, roster, waves, contract/state paths
    <agent-id>.ts   one definition per roster agent
  contracts/        normative contract(s) (default ui-contract.md)
  memory/           self-learning: project-profile.md + <agent-id>.md lessons (append-only)
  state/
    status.json     live machine state (agents, sessions) — git-ignored
    checkpoints/    per-agent checkpoints + orchestrator.md narrative — git-ignored except README/_template
  templates/starter/  starter sources copied by setup.mjs when installing into another project
  AGENTS.snippet.md copy-paste governance block for AGENTS.md
  reports/          QA reports (logs ignored)
.opencode/
  agents/           custom harness agents: hr, research, fetch
  skills/subagent-orchestrator/SKILL.md   OpenCode skill for using this framework
```

## Setup into another project

```bash
node .agents/subagents/setup.mjs --target ../other --name "My App"
# or, from an installed project / standalone kit:
npm run agents:setup -- --target ../other --name "My App"
```

Flags: `--target <dir>` (required), `--name "<Project Name>"` (default: target folder basename), `--force` (overwrite existing files), `--dry-run` (list actions, write nothing), `--help`.

The installer copies the generic engine, starter `project.ts` + agents (`lead-writer`, `qa-verifier`, `hr`), tools, memory templates, state templates, sanitized `.opencode/agents/{hr,research,fetch}.md` and the skill, patches `package.json` scripts (`agents:plan`, `agents:resume`, `agents:context`, `agents:learn`, `agents:setup`), appends `.gitignore` entries, scans the target (`package.json`, common folders) into `.agents/memory/project-profile.md`, and runs `agents:plan` when `tsx` is available. It never edits the target's `AGENTS.md` — paste `.agents/AGENTS.snippet.md` yourself.

## Customize `project.ts`

`project.ts` is the single project-specific file:

- `name`, `orchestrator.name`, `mission`, `principles`, `integrationGates`, `escalationRules`
- `roster`: import each agent definition from `./<id>.ts`
- `waves`: assign every agent to exactly one wave (`agent.wave` must equal the plan wave)
- `contractFile` / `stateFile` paths

Roster rules enforced by `npm run agents:plan` (`validateRoster`): unique ids, non-empty owns/outputs/verification/handoff, `dependsOn` only on strictly earlier waves, `contractDependsOn` only within the same wave, no ownership overlap (glob `/**` suffix normalized), every agent assigned to a wave.

## Daily workflow

```bash
npm run agents:plan                      # validate + print waves, ownership map, live status
npm run agents:resume                    # cold-start briefs for all agents (incl. memory excerpts)
npm run agents:resume -- qa-verifier     # one agent's brief
npm run agents:learn -- qa-verifier "Run db:reset before e2e; seeded deadlines are 5 minutes."
npm run agents:context -- --all          # context-window usage (OpenCode experimental API)
```

1. **Plan** — edit `project.ts` + agent definitions, run `npm run agents:plan` until `Roster validation: OK`.
2. **Dispatch** — start with wave 0; hand each subagent the resume brief or a task brief with explicit scope, ownership and verification. Record `sessionID`s in `.agents/state/status.json` and your checkpoint.
3. **Verify** — run the wave exit gates yourself; route failures to the owning agent and re-run.
4. **Learn** — at task completion, record durable lessons with `npm run agents:learn -- <id> "<lesson>"` and update `memory/project-profile.md` when stack/commands change.
5. **Recover** — after compaction/restart read `status.json` + checkpoints + memory, then resume stored sessions first via `subagent({ sessionID })`.

## Ownership & waves

- Each path has at most one writer (`owns`); everything else is read-only. Use `mustNotTouch` to call out shared core files explicitly.
- Hard dependencies (`dependsOn`) must point to earlier waves; same-wave interface dependencies use `contractDependsOn` against the frozen contract.
- On-demand roles (e.g. `hr`) sit in their own later wave and are dispatched whenever needed — they are not gated by delivery waves.
- `hr` agent: audits existing agents (roster, `.opencode/agents/`, built-ins), recommends an existing fit or creates the leanest least-privilege specialist (harness `.opencode/agents/<id>.md` or roster `.agents/subagents/<id>.ts` with non-overlapping `owns`), validates discovery/roster, returns a terse dispatch brief. `research`/`fetch` are read-only harness helpers outside the roster.
- `qa-verifier` agent: owns `tests/**`, `e2e/**`, `.agents/reports/**`; runs gates, publishes `.agents/reports/qa-report.md`, reports defects back to the orchestrator.

## Self-learning memory

- `.agents/memory/project-profile.md` — shared stack, commands, directories, ports, non-secret test accounts, domain rules.
- `.agents/memory/<agent-id>.md` — append-only timestamped lessons (`- YYYY-MM-DD: lesson`). No secrets, no task status.
- Briefs embed at most the last 40 lines / 4000 chars of each file; keep lessons concise.
- See `.agents/memory/README.md` and `.agents/memory/_template.md`.

## Checkpoints & state

- `.agents/state/status.json` — `{ updatedAt, agents: { <id>: pending|running|completed|blocked }, sessions: { <id>: { sessionID, state, checkpoint, updatedAt, note } } }`. Missing file is tolerated (defaults to pending).
- `.agents/state/checkpoints/<agent-id>.md` — per-agent source of truth (template + protocol in `.agents/state/checkpoints/README.md`).
- `.agents/state/checkpoints/orchestrator.md` — narrative memory: Objective, Current state, Sessions, Gates & evidence, Decisions, Next moves, Blockers, Updated.

## Requirements

- Node.js >= 20 (for `setup.mjs` and `agents-learn.ts` via `tsx`)
- `tsx` to run the TypeScript engine (`npm i -D tsx` or use the project's existing toolchain)
- OpenCode for harness agents/skills (`opencode api get /api/agent -H "x-opencode-directory: $(pwd)"` to verify discovery)
- Optional: the standalone kit (`agents-kit`) ships the same engine + templates for installing into projects without this repo.
