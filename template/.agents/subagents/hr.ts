import { defineSubagent } from "./types";

export const hr = defineSubagent({
  id: "hr",
  name: "HR / Agent Recruiter",
  wave: 2,
  summary:
    "Audits existing agents (roster + .opencode/agents/ + built-ins), recommends an existing fit or creates the leanest least-privilege specialist (harness .opencode/agents/<id>.md or roster .agents/subagents/<id>.ts), validates discovery/roster, and returns a terse dispatch brief; never implements app work.",
  owns: [
    ".opencode/agents/**",
    ".agents/subagents/**",
    ".agents/README.md",
    "AGENTS.md",
  ],
  mustNotTouch: [
    "src/**",
    "tests/**",
    "e2e/**",
    "package.json",
    ".agents/contracts/**",
    ".agents/reports/**",
    ".agents/state/**",
    ".agents/memory/**",
  ],
  dependsOn: [],
  contractDependsOn: [],
  inputs: [
    "capability gap / uncovered path from orchestrator",
    ".agents/subagents/",
    ".opencode/agents/",
    "npm run agents:plan output",
  ],
  outputs: [
    ".opencode/agents/hr.md",
    ".agents/subagents/hr.ts",
    ".agents/subagents/<new-id>.ts (when sourcing roster specialists)",
    ".agents/README.md",
    "AGENTS.md",
  ],
  verification: [
    'opencode api get /api/agent -H "x-opencode-directory: $(pwd)" (run from the repo root)',
    "npm run agents:plan",
    "npm run agents:resume -- <id>",
  ],
  handoff:
    "Terse HR report (gap → decision → agent id/path/mode/permissions → discovery/roster evidence → suggested dispatch prompt); the orchestrator records state in .agents/state/status.json + its checkpoint and dispatches the resulting agent.",
});
