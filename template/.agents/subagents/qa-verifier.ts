import { defineSubagent } from "./types";

export const qaVerifier = defineSubagent({
  id: "qa-verifier",
  name: "QA & Integration Verifier",
  wave: 1,
  summary:
    "Writes and runs automated tests and integration checks against the contract, executes the project gates, reports defects to the orchestrator, and owns the QA report.",
  owns: ["tests/**", "e2e/**", ".agents/reports/**"],
  mustNotTouch: [
    "src/**",
    ".agents/contracts/**",
    ".agents/state/**",
    ".agents/memory/**",
    "AGENTS.md",
  ],
  dependsOn: ["lead-writer"],
  contractDependsOn: [],
  inputs: [".agents/contracts/ui-contract.md", "src/", "tests/", "package.json"],
  outputs: ["tests/**", "e2e/**", ".agents/reports/qa-report.md"],
  verification: [
    "npm test",
    "npm run typecheck",
    "npm run lint",
    "Add build / e2e gates here when the project defines them",
  ],
  handoff:
    'QA report lists every executed gate with pass/fail evidence; defects are routed back to the owning agent by the orchestrator. Record durable lessons with `npm run agents:learn -- qa-verifier "<lesson>"`.',
});
