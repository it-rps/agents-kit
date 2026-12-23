/**
 * Shared types for the portable `.agents` subagent orchestration layer.
 *
 * The engine is project-agnostic: the roster, waves and paths live in
 * `project.ts` (via `defineProject`), while ownership, dependencies and
 * verification gates are checked by `.agents/subagents/orchestrator.ts`.
 */

export type SubagentId = string;

export type AgentId = "orchestrator" | string;

export type AgentStatus = "pending" | "running" | "completed" | "blocked";

/** Operational state of the OpenCode child session bound to a subagent. */
export type AgentSessionState = "active" | "quota_blocked" | "completed" | "lost";

/**
 * Persisted memory for one subagent: which child session owns the work and
 * where its durable checkpoint lives. All fields are optional so partial
 * hand-written records in `.agents/state/status.json` remain valid.
 */
export interface AgentSessionRecord {
  readonly sessionID?: string;
  readonly state?: AgentSessionState;
  readonly checkpoint?: string;
  readonly updatedAt?: string;
  readonly note?: string;
}

/** Directory (relative to repo root) holding one checkpoint file per subagent. */
export const CHECKPOINT_DIR = ".agents/state/checkpoints";

/** Directory (relative to repo root) holding per-agent timeless lessons. */
export const MEMORY_DIR = ".agents/memory";

/** Conventional checkpoint path for a subagent: `.agents/state/checkpoints/<id>.md`. */
export function checkpointFileFor(id: string): string {
  return `${CHECKPOINT_DIR}/${id}.md`;
}

/** Conventional memory file for a subagent: `.agents/memory/<id>.md`. */
export function memoryFileFor(id: string): string {
  return `${MEMORY_DIR}/${id}.md`;
}

/** Shared cross-agent project profile inside the memory directory. */
export const PROJECT_PROFILE_FILE = `${MEMORY_DIR}/project-profile.md`;

export function isAgentSessionState(value: unknown): value is AgentSessionState {
  return (
    value === "active" ||
    value === "quota_blocked" ||
    value === "completed" ||
    value === "lost"
  );
}

/** Dispatch wave number. Lower waves run first; gaps are allowed. */
export type Wave = number;

export interface SubagentDefinition {
  readonly id: SubagentId;
  readonly name: string;
  readonly wave: Wave;
  readonly summary: string;
  /** Glob-like paths this agent is the ONLY writer of. */
  readonly owns: readonly string[];
  /** Paths the agent must never modify. */
  readonly mustNotTouch: readonly string[];
  /** Hard prerequisites that must be completed before dispatch (strictly earlier wave). */
  readonly dependsOn: readonly AgentId[];
  /** Same-wave interface dependencies implemented against the frozen contract. */
  readonly contractDependsOn: readonly AgentId[];
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly verification: readonly string[];
  readonly handoff: string;
}

export interface WavePlan {
  readonly wave: Wave;
  readonly title: string;
  readonly goal: string;
  readonly agents: readonly SubagentId[];
  readonly exitGate: string;
}

export interface OrchestratorDefinition {
  readonly id: "orchestrator";
  readonly name: string;
  readonly mission: string;
  readonly principles: readonly string[];
  readonly roster: readonly SubagentDefinition[];
  readonly waves: readonly WavePlan[];
  readonly integrationGates: readonly string[];
  readonly escalationRules: readonly string[];
}

/** Project-specific configuration consumed by the generic engine. */
export interface ProjectConfig {
  /** Human-readable project name used in plan/resume headers. */
  readonly name: string;
  readonly orchestrator: OrchestratorDefinition;
  /** Path (relative to the repo root) of the normative contract document. */
  readonly contractFile: string;
  /** Path (relative to the repo root) of the orchestration state JSON. */
  readonly stateFile: string;
}

export interface OrchestrationState {
  readonly updatedAt: string;
  readonly agents: Readonly<Record<SubagentId, AgentStatus>>;
  /** Optional so state files written before session tracking still parse. */
  readonly sessions?: Readonly<Record<SubagentId, AgentSessionRecord>>;
}

export function defineSubagent<const T extends SubagentDefinition>(
  definition: T,
): T {
  return definition;
}

export function defineProject<const T extends ProjectConfig>(project: T): T {
  return project;
}
