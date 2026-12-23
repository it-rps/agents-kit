/**
 * Generic barrel for the `.agents` orchestration engine.
 *
 * Project-specific data (roster, waves, agent definitions) lives in
 * `project.ts`: use `project.roster` / `project.orchestrator`, or import an
 * individual agent file directly (e.g. `./qa-verifier`). Never re-export
 * project agent definitions from here — this file is copied into every target
 * project by `setup.mjs`, where those project files do not exist.
 *
 * Runtime exports are listed explicitly (not only via `export *`) so the
 * namespace works identically under tsx/CJS interop and native ESM loaders.
 */
export * from "./types";
export * from "./orchestrator";

export type {
  AgentId,
  AgentSessionRecord,
  AgentSessionState,
  AgentStatus,
  OrchestrationState,
  OrchestratorDefinition,
  ProjectConfig,
  SubagentDefinition,
  SubagentId,
  Wave,
  WavePlan,
} from "./types";

export {
  MEMORY_DIR,
  PROJECT_PROFILE_FILE,
  memoryFileFor,
  isAgentSessionState,
  defineSubagent,
  defineProject,
} from "./types";

export {
  CHECKPOINT_DIR,
  checkpointFileFor,
  REPO_ROOT,
  getSubagent,
  getWave,
  getAgentsInWave,
  normalizeOwnershipPattern,
  patternsOverlap,
  validateRoster,
  defaultState,
  loadState,
  runnableSubagents,
  renderPlan,
  renderResumeBrief,
} from "./orchestrator";

export { project, orchestrator, CONTRACT_FILE, STATE_FILE } from "./project";
