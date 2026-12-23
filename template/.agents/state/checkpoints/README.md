# Checkpoints — durable per-agent memory

This folder stores **one checkpoint per agent**, the on-disk source of truth for
in-flight work. When you hit a rate limit, lose a session, or restart the
orchestrator from scratch, read the checkpoint first.

- **Per-agent checkpoint:** `.agents/state/checkpoints/<agent-id>.md` (copy `_template.md`)
- **Orchestrator checkpoint:** `.agents/state/checkpoints/orchestrator.md` — narrative memory (Objective, Current state, Sessions, Gates & evidence, Decisions, Next moves, Blockers, Updated)

## Rules

- **1 agent = 1 file**, named after its roster id (e.g. `qa-verifier.md`).
- **When to write:** after each milestone, before long gates/e2e runs, and whenever blocked (including quota/rate-limit errors).
- Short and factual: exact commands and real results only, never guessed.
- Record the `sessionID` both in the checkpoint and in `.agents/state/status.json` at `sessions.<agent-id>`.
- Never delete verified evidence — summarize it under Verification run / Decisions.
- Keep `README.md` and `_template.md` tracked; per-agent checkpoints and `status.json` are git-ignored by default.
- Cold start: read `AGENTS.md`, the contract (`.agents/contracts/`), your `.agents/subagents/<agent-id>.ts` definition, `.agents/state/status.json`, your checkpoint and your memory `.agents/memory/<agent-id>.md`.

## Required sections (per-agent checkpoint)

| Section | Content |
|---|---|
| Objective | What remains of this task (1–2 lines) |
| Status | `in-progress` / `blocked` / `completed` |
| Files created/changed | paths + what changed |
| Verification run | exact command → result (pass/fail + short evidence) |
| Decisions / notes | agreements, contract details, constraints, gotchas |
| Next steps | immediately actionable next steps |
| Blockers | what is blocking (or `none`) + unblock condition |
| Session notes | `sessionID` if known + how to resume + last context usage |

## Orchestrator checkpoint (8 sections)

`orchestrator.md` uses these narrative sections: **Objective**, **Current state**,
**Sessions** (agent → sessionID → state), **Gates & evidence**, **Decisions**,
**Next moves**, **Blockers**, **Updated**. It complements (does not replace)
`.agents/state/status.json`.
