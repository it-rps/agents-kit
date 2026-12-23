import { leadWriter } from "./lead-writer";
import { qaVerifier } from "./qa-verifier";
import { hr } from "./hr";
import { defineProject, type OrchestratorDefinition, type WavePlan } from "./types";

export const CONTRACT_FILE = ".agents/contracts/ui-contract.md";
export const STATE_FILE = ".agents/state/status.json";

const ROSTER = [leadWriter, qaVerifier, hr] as const;

const WAVES: readonly WavePlan[] = [
  {
    wave: 0,
    title: "Build",
    goal: "Implement the agreed scope for {{PROJECT_NAME}} as one accountable lead writer with exclusive file ownership.",
    agents: ["lead-writer"],
    exitGate:
      "Owned files pass typecheck + lint and the focused smoke checks for the changed behaviour; handoff reports exact evidence.",
  },
  {
    wave: 1,
    title: "QA & Integration",
    goal: "Verify the implementation against the contract with automated tests and gates; publish a QA report and route defects back to owners.",
    agents: ["qa-verifier"],
    exitGate:
      "All available gates (typecheck, lint, tests, and build/e2e when configured) are green; QA report published with exact command evidence.",
  },
  {
    wave: 2,
    title: "On-demand Support",
    goal: "Source/create the leanest least-privilege specialist when no existing owner fits, and keep agent definitions + governance docs valid; not gated by delivery waves — dispatched whenever a capability gap appears.",
    agents: ["hr"],
    exitGate:
      "New/recommended agent validated: opencode api get /api/agent lists it (or file-on-disk recorded), npm run agents:plan reports OK with no ownership overlap, npm run agents:resume -- <id> exits 0, and the terse HR dispatch brief is returned.",
  },
];

export const orchestrator: OrchestratorDefinition = {
  id: "orchestrator",
  name: "{{PROJECT_NAME}} Orchestrator",
  mission:
    "Deliver {{PROJECT_NAME}} by freezing a shared contract, dispatching subagents with disjoint file ownership, and gating every merge on executable verification.",
  principles: [
    "Ownership is exclusive: one writer per path pattern, listed in each subagent definition.",
    "The contract is normative: agents implement against the frozen contract instead of waiting on each other.",
    "Every handoff needs executable evidence: typecheck, lint, tests, build or e2e output.",
    "The orchestrator never writes application code, docs or config itself — it assigns work, reviews evidence, runs gates, routes defects, updates state and reports.",
    "Start small: adjust the starter roster, waves and ownership map in .agents/subagents/*.ts before dispatching parallel writers.",
  ],
  roster: ROSTER,
  waves: WAVES,
  integrationGates: [
    "npm run typecheck",
    "npm run lint",
    "npm test",
    "Focused smoke check for the changed behaviour (update these gates in project.ts for your project's scripts)",
  ],
  escalationRules: [
    "Contract mismatch or missing export: orchestrator amends the contract, routes the fix to the owning agent, and re-runs that agent's verification.",
    "Shared helper needed outside ownership: owning agent exposes it; the requesting agent never edits another owner's file.",
    "Capability gap (no suitable owner): dispatch the hr agent to recommend or create the leanest least-privilege specialist, validate it, then dispatch it.",
    "A failed gate blocks the next wave until the owning agent reports a green re-run.",
  ],
};

export const project = defineProject({
  name: "{{PROJECT_NAME}}",
  orchestrator,
  contractFile: CONTRACT_FILE,
  stateFile: STATE_FILE,
});
