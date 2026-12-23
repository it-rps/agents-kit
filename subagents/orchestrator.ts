import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { project } from "./project";
import {
  CHECKPOINT_DIR,
  MEMORY_DIR,
  PROJECT_PROFILE_FILE,
  checkpointFileFor,
  isAgentSessionState,
  memoryFileFor,
  type AgentId,
  type AgentSessionRecord,
  type AgentStatus,
  type OrchestrationState,
  type SubagentDefinition,
  type SubagentId,
  type Wave,
  type WavePlan,
} from "./types";

export { CHECKPOINT_DIR, checkpointFileFor };

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..", "..");
export const CONTRACT_FILE = project.contractFile;
export const STATE_FILE = project.stateFile;

const ROSTER: readonly SubagentDefinition[] = project.orchestrator.roster;
const WAVES: readonly WavePlan[] = project.orchestrator.waves;

const MEMORY_MAX_LINES = 40;
const MEMORY_MAX_CHARS = 4000;

export function getSubagent(id: SubagentId): SubagentDefinition {
  const found = ROSTER.find((agent) => agent.id === id);
  if (!found) throw new Error(`Unknown subagent: ${id}`);
  return found;
}

export function getWave(wave: Wave): WavePlan {
  const found = WAVES.find((plan) => plan.wave === wave);
  if (!found) throw new Error(`Unknown wave: ${wave}`);
  return found;
}

export function getAgentsInWave(wave: Wave): readonly SubagentDefinition[] {
  return ROSTER.filter((agent) => agent.wave === wave);
}

export function normalizeOwnershipPattern(pattern: string): string {
  return pattern.replace(/\/\*\*$/, "").replace(/\/$/, "");
}

export function patternsOverlap(a: string, b: string): boolean {
  const left = normalizeOwnershipPattern(a);
  const right = normalizeOwnershipPattern(b);
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

/** Returns human-readable issues; an empty array means the roster is valid. */
export function validateRoster(
  roster: readonly SubagentDefinition[] = ROSTER,
  waves: readonly WavePlan[] = WAVES,
): string[] {
  const issues: string[] = [];
  const ids = new Set<SubagentId>();
  const byId = new Map<SubagentId, SubagentDefinition>();

  for (const agent of roster) {
    if (ids.has(agent.id)) issues.push(`Duplicate subagent id: ${agent.id}`);
    ids.add(agent.id);
    byId.set(agent.id, agent);
    if (agent.owns.length === 0) issues.push(`${agent.id}: owns must not be empty`);
    if (agent.outputs.length === 0) issues.push(`${agent.id}: outputs must not be empty`);
    if (agent.verification.length === 0) issues.push(`${agent.id}: verification must not be empty`);
    if (agent.handoff.trim().length === 0) issues.push(`${agent.id}: handoff must not be empty`);
  }

  for (const agent of roster) {
    for (const depId of agent.dependsOn) {
      const dep = byId.get(depId as SubagentId);
      if (!dep) {
        if (depId !== "orchestrator") issues.push(`${agent.id}: unknown dependency ${depId}`);
        continue;
      }
      if (depId === agent.id) issues.push(`${agent.id}: cannot depend on itself`);
      if (dep.wave >= agent.wave) {
        issues.push(`${agent.id}: hard dependency ${depId} must be in an earlier wave`);
      }
    }
    for (const depId of agent.contractDependsOn) {
      const dep = byId.get(depId as SubagentId);
      if (!dep) {
        issues.push(`${agent.id}: unknown contract dependency ${depId}`);
        continue;
      }
      if (depId === agent.id) issues.push(`${agent.id}: cannot contract-depend on itself`);
      if (dep.wave !== agent.wave) {
        issues.push(`${agent.id}: contract dependency ${depId} must share the same wave`);
      }
    }
  }

  for (let i = 0; i < roster.length; i += 1) {
    for (let j = i + 1; j < roster.length; j += 1) {
      const first = roster[i];
      const second = roster[j];
      if (!first || !second) continue;
      for (const firstPattern of first.owns) {
        for (const secondPattern of second.owns) {
          if (patternsOverlap(firstPattern, secondPattern)) {
            issues.push(
              `Ownership overlap: ${first.id} (${firstPattern}) <-> ${second.id} (${secondPattern})`,
            );
          }
        }
      }
    }
  }

  const planned = new Map<SubagentId, Wave>();
  for (const plan of waves) {
    for (const agentId of plan.agents) {
      if (planned.has(agentId)) issues.push(`Agent ${agentId} is planned in more than one wave`);
      planned.set(agentId, plan.wave);
      const agent = byId.get(agentId);
      if (!agent) issues.push(`Wave ${plan.wave} references unknown agent ${agentId}`);
      else if (agent.wave !== plan.wave) {
        issues.push(`Wave plan mismatch for ${agentId}: plan ${plan.wave}, definition ${agent.wave}`);
      }
    }
  }
  for (const agent of roster) {
    if (!planned.has(agent.id)) issues.push(`${agent.id} is not assigned to a wave plan`);
  }

  return issues;
}

export function defaultState(): OrchestrationState {
  const agents = Object.fromEntries(
    ROSTER.map((agent) => [agent.id, "pending" satisfies AgentStatus]),
  ) as Record<SubagentId, AgentStatus>;
  return { updatedAt: new Date(0).toISOString(), agents, sessions: {} };
}

/** Shallowly validate one `sessions.<id>` entry; returns undefined if invalid. */
function parseSessionRecord(value: unknown): AgentSessionRecord | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const { sessionID, state, checkpoint, updatedAt, note } = raw;
  if (sessionID !== undefined && typeof sessionID !== "string") return undefined;
  if (state !== undefined && !isAgentSessionState(state)) return undefined;
  if (checkpoint !== undefined && typeof checkpoint !== "string") return undefined;
  if (updatedAt !== undefined && typeof updatedAt !== "string") return undefined;
  if (note !== undefined && typeof note !== "string") return undefined;

  const record: {
    sessionID?: string;
    state?: AgentSessionRecord["state"];
    checkpoint?: string;
    updatedAt?: string;
    note?: string;
  } = {};
  if (sessionID !== undefined) record.sessionID = sessionID;
  if (state !== undefined) record.state = state;
  if (checkpoint !== undefined) record.checkpoint = checkpoint;
  if (updatedAt !== undefined) record.updatedAt = updatedAt;
  if (note !== undefined) record.note = note;
  return Object.keys(record).length > 0 ? record : undefined;
}

export function loadState(root: string = REPO_ROOT): OrchestrationState {
  const statePath = path.join(root, project.stateFile);
  const base = defaultState();
  if (!fs.existsSync(statePath)) return base;
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, "utf8")) as Partial<OrchestrationState>;
    const agents = { ...base.agents };
    for (const agent of ROSTER) {
      const value = parsed.agents?.[agent.id];
      if (value === "pending" || value === "running" || value === "completed" || value === "blocked") {
        agents[agent.id] = value;
      }
    }
    const sessions: Record<SubagentId, AgentSessionRecord> = {};
    const rawSessions: unknown = parsed.sessions;
    if (typeof rawSessions === "object" && rawSessions !== null && !Array.isArray(rawSessions)) {
      const entries = rawSessions as Record<string, unknown>;
      for (const agent of ROSTER) {
        const record = parseSessionRecord(entries[agent.id]);
        if (record) sessions[agent.id] = record;
      }
    }
    return { updatedAt: parsed.updatedAt ?? base.updatedAt, agents, sessions };
  } catch {
    return base;
  }
}

/** Subagents that are ready to dispatch given the set of completed agent ids. */
export function runnableSubagents(
  completed: ReadonlySet<AgentId>,
): readonly SubagentDefinition[] {
  return ROSTER.filter(
    (agent) =>
      !completed.has(agent.id) &&
      agent.dependsOn.every((dep) => completed.has(dep)),
  );
}

/** Read the tail of a memory file (line- and char-capped), or null if absent. */
function readMemoryExcerpt(root: string, relativePath: string): string | null {
  const fullPath = path.join(root, relativePath);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const raw = fs.readFileSync(fullPath, "utf8").replace(/\r\n/g, "\n").trimEnd();
    const lineClipped = raw.split("\n").slice(-MEMORY_MAX_LINES).join("\n");
    const clipped =
      lineClipped.length > MEMORY_MAX_CHARS
        ? lineClipped.slice(-MEMORY_MAX_CHARS)
        : lineClipped;
    const trimmed = clipped.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function renderMemoryStats(root: string = REPO_ROOT): string {
  const dir = path.join(root, MEMORY_DIR);
  const profilePresent = fs.existsSync(path.join(root, PROJECT_PROFILE_FILE));
  let count = 0;
  if (fs.existsSync(dir)) {
    count = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".md") && name !== "README.md" && name !== "_template.md")
      .length;
  }
  return `${MEMORY_DIR} (${count} file${count === 1 ? "" : "s"}, project-profile ${
    profilePresent ? "present" : "missing"
  })`;
}

export function renderPlan(state: OrchestrationState = loadState()): string {
  const statusIcon: Record<AgentStatus, string> = {
    pending: "[ ]",
    running: "[~]",
    completed: "[x]",
    blocked: "[!]",
  };
  const lines: string[] = [];
  lines.push(`${project.name} — ${project.orchestrator.name}`);
  lines.push(`Contract: ${project.contractFile}`);
  lines.push(`State:    ${project.stateFile} (updated ${state.updatedAt})`);
  lines.push(`Memory:   ${renderMemoryStats()}`);
  lines.push("");

  for (const plan of WAVES) {
    lines.push(`Wave ${plan.wave} — ${plan.title}`);
    lines.push(`  Goal: ${plan.goal}`);
    for (const agent of getAgentsInWave(plan.wave)) {
      lines.push(`  ${statusIcon[state.agents[agent.id] ?? "pending"]} ${agent.id} — ${agent.name}`);
      lines.push(`      owns: ${agent.owns.join(", ")}`);
      const hard = agent.dependsOn.length > 0 ? agent.dependsOn.join(", ") : "none";
      const contract =
        agent.contractDependsOn.length > 0 ? agent.contractDependsOn.join(", ") : "none";
      lines.push(`      depends on: ${hard} | contract: ${contract}`);
      const session = state.sessions?.[agent.id];
      const sessionID = session?.sessionID ?? "-";
      const sessionState = session?.state ? ` [${session.state}]` : "";
      const checkpoint = session?.checkpoint ?? checkpointFileFor(agent.id);
      lines.push(`      memory: sessionID ${sessionID}${sessionState} | checkpoint ${checkpoint}`);
    }
    lines.push(`  Exit gate: ${plan.exitGate}`);
    lines.push("");
  }

  lines.push("Integration gates:");
  for (const gate of project.orchestrator.integrationGates) lines.push(`  - ${gate}`);
  lines.push("");
  lines.push("Escalation rules:");
  for (const rule of project.orchestrator.escalationRules) lines.push(`  - ${rule}`);
  lines.push("");
  lines.push("Ownership map:");
  for (const agent of ROSTER) {
    for (const owned of agent.owns) lines.push(`  ${owned}  ->  ${agent.id}`);
  }
  return lines.join("\n");
}

function renderAgentBrief(agent: SubagentDefinition, state: OrchestrationState): string {
  const session = state.sessions?.[agent.id];
  const status = state.agents[agent.id] ?? "pending";
  const checkpoint = session?.checkpoint ?? checkpointFileFor(agent.id);
  const sessionID = session?.sessionID;
  const sessionState = session?.state ? ` [${session.state}]` : "";
  const sessionLine = sessionID
    ? `${sessionID}${sessionState}`
    : `none recorded${sessionState}`;

  const lines: string[] = [];
  lines.push(`=== Resume brief: ${agent.id} ===`);
  lines.push(`Agent:          ${agent.name} (${agent.id})`);
  lines.push(`Wave:           ${agent.wave}`);
  lines.push(`Status:         ${status}`);
  lines.push(`Stored session: ${sessionLine}`);
  lines.push(`Checkpoint:     ${checkpoint}`);
  if (session?.updatedAt) lines.push(`Session update: ${session.updatedAt}`);
  if (session?.note) lines.push(`Session note:   ${session.note}`);
  lines.push(`Summary:        ${agent.summary}`);
  lines.push(`Owns:           ${agent.owns.join(", ")}`);
  lines.push(`Must not touch: ${agent.mustNotTouch.join(", ")}`);
  const hardDeps = agent.dependsOn.length > 0 ? agent.dependsOn.join(", ") : "none";
  const contractDeps =
    agent.contractDependsOn.length > 0 ? agent.contractDependsOn.join(", ") : "none";
  lines.push(`Depends on:     ${hardDeps}`);
  lines.push(`Contract deps:  ${contractDeps}`);
  lines.push(`Inputs:         ${agent.inputs.join(", ")}`);
  lines.push(`Outputs:        ${agent.outputs.join(", ")}`);
  lines.push("Verification:");
  for (const command of agent.verification) lines.push(`  - ${command}`);
  lines.push(`Handoff:        ${agent.handoff}`);

  const projectProfile = readMemoryExcerpt(REPO_ROOT, PROJECT_PROFILE_FILE);
  const agentMemoryPath = memoryFileFor(agent.id);
  const agentMemory = readMemoryExcerpt(REPO_ROOT, agentMemoryPath);
  lines.push("");
  lines.push("Memory (self-learning excerpts — timeless lessons; disk is authoritative):");
  if (projectProfile) {
    lines.push(`  Project profile (${PROJECT_PROFILE_FILE}):`);
    for (const line of projectProfile.split("\n")) lines.push(`    | ${line}`);
  } else {
    lines.push(`  Project profile: none yet (${PROJECT_PROFILE_FILE})`);
  }
  if (agentMemory) {
    lines.push(`  Agent memory (${agentMemoryPath}):`);
    for (const line of agentMemory.split("\n")) lines.push(`    | ${line}`);
  } else {
    lines.push(`  Agent memory: none yet (${agentMemoryPath})`);
  }

  lines.push("");
  lines.push("Resume instructions:");
  if (sessionID) {
    lines.push(
      `  a. Resume first: stored sessionID "${sessionID}" — reuse it via subagent({ sessionID }) if that session still exists (keeps context; cheapest). Start a new session only if resume fails.`,
    );
  } else {
    lines.push(
      `  a. Resume first: no sessionID is stored for ${agent.id} in ${project.stateFile}; if a live sessionID for this agent exists elsewhere, resume it via subagent({ sessionID }) instead of starting fresh (keeps context; cheapest).`,
    );
  }
  lines.push(
    `  b. New session: read AGENTS.md, ${project.contractFile}, your definition .agents/subagents/${agent.id}.ts, ${project.stateFile}, your checkpoint ${checkpoint}, and your memory ${agentMemoryPath}; inspect existing files before editing. If a needed capability has no suitable agent/owner, report the gap to the orchestrator — the hr agent (.opencode/agents/hr.md) sources/creates it; never edit agent definitions or config yourself.`,
  );
  lines.push(
    "  c. Continue from the checkpoint's Next steps; do not redo work already verified in the checkpoint.",
  );
  lines.push(
    `  d. Append/update your checkpoint (${checkpoint}) after each milestone, before long gates, and when blocked.`,
  );
  lines.push(
    `  e. Before acting (especially after compaction/restart): re-read ${project.stateFile} and your checkpoint ${checkpoint}; disk state is authoritative, not memory.`,
  );
  lines.push(
    '  f. Lead writer: you may delegate bounded sub-tasks to helper subagents (agent: "general") via subagent — remain accountable for integration + verification; helpers must not spawn further subagents and must never edit the same file concurrently.',
  );
  lines.push(
    `  g. Write full evidence (exact commands + results) and next steps to your checkpoint; return a terse final reply (files, gates, deviations, blockers ≤ ~15 lines). At task completion, record durable timeless lessons with \`npm run agents:learn -- ${agent.id} "<lesson>"\` (append-only, no secrets).`,
  );
  lines.push(
    `  h. Context check: run \`npm run agents:context\` at start and before big context loads (reading large files, long gates, spawning helpers); if >= 70% of window.limit or headroom to compactionTrigger <= 20k tokens, write/update your checkpoint (${checkpoint}) immediately and delegate/split remaining work to helpers or a fresh session — near the trigger stop loading new context and hand off via checkpoint + terse report.`,
  );
  return lines.join("\n");
}

/**
 * Cold-start bootstrap brief for one subagent or all of them. A fresh
 * orchestrator session can hand this straight to a new subagent without
 * relying on the original conversation.
 */
export function renderResumeBrief(
  state: OrchestrationState = loadState(),
  agentId?: SubagentId,
): string {
  if (agentId) return renderAgentBrief(getSubagent(agentId), state);
  const header = [
    `${project.name} — Resume Briefs (${ROSTER.length} agents)`,
    `State: ${project.stateFile} (updated ${state.updatedAt})`,
    `Checkpoints: ${CHECKPOINT_DIR}/<agent-id>.md | orchestrator: ${CHECKPOINT_DIR}/orchestrator.md (protocol: ${CHECKPOINT_DIR}/README.md)`,
    `Memory: ${renderMemoryStats()}`,
  ].join("\n");
  return [header, ...ROSTER.map((agent) => renderAgentBrief(agent, state))].join("\n\n");
}

function isSubagentId(value: string): value is SubagentId {
  return ROSTER.some((agent) => agent.id === value);
}

function main(): void {
  const args = process.argv.slice(2);
  const issues = validateRoster();

  if (args.includes("--resume")) {
    if (issues.length > 0) {
      console.error("Roster validation failed:");
      for (const issue of issues) console.error(`  - ${issue}`);
      process.exitCode = 1;
      return;
    }
    const rest = args.filter((arg) => arg !== "--resume");
    if (rest.length > 1 || (rest.length === 1 && rest[0]?.startsWith("--"))) {
      console.error("Usage: orchestrator.ts [--resume [agentId]]");
      process.exitCode = 1;
      return;
    }
    const requested = rest[0];
    if (requested !== undefined && !isSubagentId(requested)) {
      console.error(`Unknown subagent: ${requested}`);
      console.error(`Known subagents: ${ROSTER.map((agent) => agent.id).join(", ")}`);
      process.exitCode = 1;
      return;
    }
    const state = loadState();
    console.log(renderResumeBrief(state, requested));
    return;
  }

  if (args.length > 0) {
    console.error(`Unknown argument${args.length > 1 ? "s" : ""}: ${args.join(" ")}`);
    console.error("Usage: orchestrator.ts [--resume [agentId]]");
    process.exitCode = 1;
    return;
  }

  const state = loadState();
  console.log(renderPlan(state));
  if (issues.length > 0) {
    console.error("\nRoster validation failed:");
    for (const issue of issues) console.error(`  - ${issue}`);
    process.exitCode = 1;
    return;
  }
  console.log("\nRoster validation: OK");
  const completed = new Set<AgentId>(
    ROSTER.filter((agent) => state.agents[agent.id] === "completed").map((agent) => agent.id),
  );
  const runnable = runnableSubagents(completed).map((agent) => agent.id);
  console.log(`Runnable now: ${runnable.length > 0 ? runnable.join(", ") : "none (waiting on dependencies)"}`);
}

const entry = process.argv[1];
if (entry) {
  try {
    if (import.meta.url === pathToFileURL(fs.realpathSync(entry)).href) {
      main();
    }
  } catch {
    // Running from a virtual/embedded loader; do nothing.
  }
}
