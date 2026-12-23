import { defineSubagent } from "./types";

export const leadWriter = defineSubagent({
  id: "lead-writer",
  name: "Lead Writer",
  wave: 0,
  summary:
    "Single accountable writer for application code and shared core files: implements the agreed scope, integrates helper output, verifies its own changes, and reports evidence.",
  owns: ["src/**"],
  mustNotTouch: [
    "tests/**",
    "e2e/**",
    ".agents/contracts/**",
    ".agents/state/**",
    ".agents/memory/**",
    "AGENTS.md",
  ],
  dependsOn: [],
  contractDependsOn: [],
  inputs: ["AGENTS.md", ".agents/contracts/ui-contract.md", "src/"],
  outputs: ["src/** (implementation files listed in the task brief)"],
  verification: [
    "npm run typecheck",
    "npm run lint",
    "Focused tests or smoke checks for the changed behaviour",
  ],
  handoff:
    'Report files changed, exact verification commands + results, contract deviations, and unresolved issues; update the checkpoint and record durable lessons with `npm run agents:learn -- lead-writer "<lesson>"`.',
});
