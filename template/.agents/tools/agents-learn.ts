#!/usr/bin/env tsx
/**
 * Self-learning memory CLI for the agent orchestration layer.
 *
 * Usage: npm run agents:learn -- <agent-id> "<lesson>"
 *
 * Validates <agent-id> against the project roster, creates
 * `.agents/memory/<agent-id>.md` with a short header if missing, and appends
 * a timestamped bullet (`- YYYY-MM-DD: lesson`). Append-only, zero deps.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { project } from "../subagents/project";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const MEMORY_DIR = path.join(REPO_ROOT, ".agents", "memory");

const USAGE = 'Usage: npm run agents:learn -- <agent-id> "<lesson>"';

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function buildHeader(agentId: string): string {
  return [
    `# Agent Memory — \`${agentId}\``,
    "",
    `> Append-only timeless lessons for \`${agentId}\` in ${project.name}. No secrets.`,
    "> One bullet per lesson (`- YYYY-MM-DD: lesson`); full conventions: `.agents/memory/README.md`.",
    "",
    "",
  ].join("\n");
}

function main(): void {
  const args = process.argv.slice(2);
  if (args[0] === "--help" || args[0] === "-h") {
    console.log(USAGE);
    return;
  }

  const agentId = (args[0] ?? "").trim();
  const lesson = args
    .slice(1)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  if (!agentId || !lesson) {
    fail(`${USAGE}\nExample: npm run agents:learn -- qa-verifier "Run db:reset before e2e."`);
  }

  const roster = project.orchestrator.roster;
  const agent = roster.find((entry) => entry.id === agentId);
  if (!agent) {
    fail(
      `Unknown agent id "${agentId}".\nKnown agents: ${roster.map((entry) => entry.id).join(", ")}`,
    );
  }

  const relativePath = `.agents/memory/${agentId}.md`;
  const filePath = path.join(MEMORY_DIR, `${agentId}.md`);
  const today = new Date().toISOString().slice(0, 10);
  const bullet = `- ${today}: ${lesson}\n`;

  try {
    fs.mkdirSync(MEMORY_DIR, { recursive: true });
    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, `${buildHeader(agentId)}${bullet}`, "utf8");
    } else {
      const existing = fs.readFileSync(filePath, "utf8");
      const separator = existing.length === 0 || existing.endsWith("\n") ? "" : "\n";
      fs.appendFileSync(filePath, `${separator}${bullet}`, "utf8");
    }
  } catch (error) {
    fail(
      `Could not update ${relativePath}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  console.log(`Learned → ${relativePath}`);
  console.log(bullet.trimEnd());
}

main();
