# Agent Memory (self-learning)

Timeless, append-only lessons that make every subagent smarter on the next run.
**Checkpoints** track the state of the current task; **memory** records durable
facts and lessons that stay useful across tasks and sessions.

## Files

| File | Purpose |
|---|---|
| `project-profile.md` | Shared project profile: stack, commands, key directories, ports, test accounts (no secrets). Read by every agent. |
| `<agent-id>.md` | One file per roster agent, append-only timestamped lessons learned on the job. |

`README.md` and `_template.md` are documentation only and are never injected into briefs.

## Conventions

- **Append only** — never rewrite or delete earlier lessons; add a newer bullet that supersedes if needed.
- **Timestamped bullets** — `- YYYY-MM-DD: lesson` (one concise sentence or two per bullet).
- **Timeless & reusable** — capture gotchas, verified commands, env quirks, design constraints, "always/never" rules. Not task status.
- **No secrets** — never store tokens, API keys, real passwords, connection strings, or personal data. Demo/test accounts are fine.
- **Keep it short** — briefs inject only the last 40 lines / 4000 chars per file.

## Recording a lesson

```bash
npm run agents:learn -- <agent-id> "lesson text"
```

The CLI validates `<agent-id>` against the project roster, creates `.agents/memory/<agent-id>.md` with a short header if missing, and appends the timestamped bullet. It prints the file path.

## How memory is used

- `npm run agents:resume` / `npm run agents:resume -- <id>` embeds the project profile and that agent's memory excerpt in the brief, and instructs the agent to record durable lessons at task completion.
- `npm run agents:plan` prints `Memory: .agents/memory (N files, project-profile present|missing)`.
- Refresh `project-profile.md` when the stack, commands, ports or accounts change.
