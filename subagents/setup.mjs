#!/usr/bin/env node
/**
 * Portable installer for the `.agents` subagent orchestration framework.
 *
 * Usage:
 *   npx github:it-rps/agents-kit                                (run inside the target project)
 *   node .agents/subagents/setup.mjs [--target <dir>] [--name "<Project Name>"] [--force] [--dry-run] [--skip-install]
 *   node subagents/setup.mjs --target ../new-project            (standalone agents-kit layout)
 *
 * `--target` defaults to the current working directory. When the target has a
 * package.json without tsx, setup installs tsx as a devDependency (using the
 * lockfile-detected package manager) before running agents:plan.
 *
 * Works in two layouts, detected relative to this script:
 *   - in-repo:  <repo>/.agents/subagents/setup.mjs + <repo>/.agents/templates/starter/
 *   - kit:      <kit>/subagents/setup.mjs          + <kit>/template/
 *
 * Zero dependencies (plain Node ESM, Node >= 20). Never edits the target's
 * AGENTS.md — it writes `.agents/AGENTS.snippet.md` for you to paste.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENGINE_FILES = ["types.ts", "orchestrator.ts", "index.ts", "setup.mjs"];
const DESIRED_SCRIPTS = {
  "agents:plan": "tsx .agents/subagents/orchestrator.ts",
  "agents:resume": "tsx .agents/subagents/orchestrator.ts --resume",
  "agents:context": "node .agents/tools/context-usage.mjs",
  "agents:learn": "tsx .agents/tools/agents-learn.ts",
  "agents:setup": "node .agents/subagents/setup.mjs",
};
const GITIGNORE_HEADER = "# agent orchestration: local-only logs, state and per-agent checkpoints";
const GITIGNORE_ENTRIES = [
  ".agents/reports/logs/",
  ".agents/state/checkpoints/*.md",
  "!.agents/state/checkpoints/README.md",
  "!.agents/state/checkpoints/_template.md",
  ".agents/state/status.json",
];
const TEXT_EXTENSIONS = new Set([".ts", ".mjs", ".js", ".md", ".json", ".txt", ".yml", ".yaml"]);
const PLACEHOLDER = "{{PROJECT_NAME}}";

const USAGE = `Usage: npx github:it-rps/agents-kit [options]
       node .agents/subagents/setup.mjs [--target <dir>] [options]
       node subagents/setup.mjs --target <dir> [options]

Install the portable .agents subagent orchestration framework into a project.

Options:
  --target <dir>        Target project directory (default: current directory)
  --name "<name>"       Project name shown in plan/brief headers (default: target folder name)
  --force               Overwrite existing files (existing package.json scripts/.gitignore lines are never clobbered)
  --dry-run             List what would happen without writing or installing anything
  --skip-install        Do not install tsx as a devDependency when it is missing
  -h, --help            Show this help

What it does:
  - copies the generic engine + starter project.ts/agents/tools/memory/state templates
  - copies sanitized .opencode/agents/{hr,research,fetch}.md + the subagent-orchestrator skill
  - scans the target into .agents/memory/project-profile.md
  - adds missing package.json scripts (agents:plan, agents:resume, agents:context, agents:learn, agents:setup)
  - appends missing .gitignore entries (local logs/state/checkpoints)
  - installs tsx as a devDependency when missing (npm/pnpm/yarn/bun, detected from the lockfile)
  - runs agents:plan in the target once node_modules/.bin/tsx exists
  - never edits the target AGENTS.md (paste .agents/AGENTS.snippet.md yourself)`;

function fail(message) {
  console.error(`setup failed: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { target: undefined, name: undefined, force: false, dryRun: false, skipInstall: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") continue;
    if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg === "--force") opts.force = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--skip-install" || arg === "--no-install") opts.skipInstall = true;
    else if (arg === "--target") {
      opts.target = argv[i + 1];
      i += 1;
      if (!opts.target || opts.target.startsWith("--")) fail("--target requires a directory");
    } else if (arg.startsWith("--target=")) {
      opts.target = arg.slice("--target=".length);
    } else if (arg === "--name") {
      opts.name = argv[i + 1];
      i += 1;
      if (!opts.name || opts.name.startsWith("--")) fail("--name requires a value");
    } else if (arg.startsWith("--name=")) {
      opts.name = arg.slice("--name=".length);
    } else {
      fail(`unknown argument: ${arg}\n\n${USAGE}`);
    }
  }
  return opts;
}

function resolveTemplateDir() {
  const candidates = [
    path.resolve(HERE, "..", "templates", "starter"),
    path.resolve(HERE, "..", "template"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, ".agents"))) return dir;
  }
  return null;
}

function walkFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === "node_modules" || entry.name === ".git" || entry.name === ".DS_Store") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, base));
    else if (entry.isFile()) out.push({ full, rel: path.relative(base, full).split(path.sep).join("/") });
  }
  return out;
}

function escapeForTsString(value) {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, " ");
}

function detectStack(target, pkg) {
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  const has = (name) => Object.prototype.hasOwnProperty.call(deps, name);
  const items = [];
  if (has("next")) items.push("Next.js `" + deps.next + "`");
  if (has("react")) items.push("React `" + deps.react + "`");
  if (has("typescript")) items.push("TypeScript `" + deps.typescript + "`");
  if (has("tsx")) items.push("tsx `" + deps.tsx + "` (runs TypeScript scripts/tests)");
  if (has("tailwindcss")) items.push("Tailwind CSS `" + deps.tailwindcss + "`");
  if (has("pg")) items.push("PostgreSQL via `pg`");
  if (has("prisma")) items.push("Prisma ORM");
  if (has("drizzle-orm")) items.push("Drizzle ORM");
  if (has("express")) items.push("Express");
  if (has("fastify")) items.push("Fastify");
  if (has("@playwright/test") || has("playwright")) items.push("Playwright e2e");
  if (has("vitest")) items.push("Vitest");
  if (has("jest")) items.push("Jest");
  if (has("eslint")) items.push("ESLint");
  if (has("zod")) items.push("zod");
  if (has("vue")) items.push("Vue");
  if (has("svelte") || has("@sveltejs/kit")) items.push("Svelte / SvelteKit");
  if (has("vite")) items.push("Vite");
  if (fs.existsSync(path.join(target, "pyproject.toml")) || fs.existsSync(path.join(target, "requirements.txt"))) {
    items.push("Python (`pyproject.toml` / `requirements.txt`)");
  }
  if (fs.existsSync(path.join(target, "go.mod"))) items.push("Go (`go.mod`)");
  if (fs.existsSync(path.join(target, "Cargo.toml"))) items.push("Rust (`Cargo.toml`)");
  if (items.length === 0 && fs.existsSync(path.join(target, "tsconfig.json"))) items.push("TypeScript (`tsconfig.json`)");
  return items;
}

function renderProfile(target, projectName) {
  let pkg = null;
  let pkgWarning = "";
  const pkgPath = path.join(target, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    } catch (error) {
      pkgWarning = `package.json is not valid JSON (${error.message}); document the stack manually.`;
    }
  }
  const stack = detectStack(target, pkg);
  const today = new Date().toISOString().slice(0, 10);
  const lines = [];
  lines.push(`# Project Profile — ${projectName}`, "");
  lines.push("> Shared project facts injected into every subagent brief. Keep concise; no secrets.");
  lines.push(`> Generated by \`agents:setup\` on ${today} from a target scan — edit to add domain rules, ports and test accounts.`, "");
  lines.push("## What it is", "", `${projectName} — add one or two sentences describing the product and its users.`, "");
  lines.push("## Stack", "");
  if (pkgWarning) lines.push(`- ${pkgWarning}`);
  if (pkg?.name) lines.push(`- package name: \`${pkg.name}\`${pkg.version ? ` (v${pkg.version})` : ""}`);
  for (const item of stack) lines.push(`- ${item}`);
  if (stack.length === 0 && !pkg?.name) lines.push("- Not detected — document the stack here.");
  lines.push("");
  lines.push("## Commands", "", "| Command | Purpose / script |", "|---|---|");
  const scripts = pkg && typeof pkg.scripts === "object" && pkg.scripts !== null ? Object.entries(pkg.scripts) : [];
  if (scripts.length > 0) {
    for (const [key, value] of scripts) {
      lines.push(`| \`npm run ${key}\` | \`${String(value).replace(/\|/g, "\\|")}\` |`);
    }
  } else {
    lines.push("| `npm run lint` | Lint (when configured) |");
    lines.push("| `npm run typecheck` | Typecheck (when configured) |");
    lines.push("| `npm test` | Tests (when configured) |");
  }
  const candidates = ["src/", "app/", "pages/", "components/", "lib/", "server/", "tests/", "test/", "e2e/", "docs/", "scripts/", "db/", "migrations/", "public/", "AGENTS.md", "README.md", ".env.example", "tsconfig.json", ".opencode/"];
  const present = candidates.filter((rel) => fs.existsSync(path.join(target, rel)));
  lines.push("", "## Structure (detected)", "");
  if (present.length > 0) {
    for (const rel of present) lines.push(`- \`${rel}\``);
  } else {
    lines.push("- No common directories detected yet.");
  }
  lines.push("- `.agents/` — orchestration config, contract, state, memory, reports");
  lines.push("- `.opencode/agents/` — custom harness agents (`hr`, `research`, `fetch`)", "");
  lines.push("## Starter ownership hints", "");
  lines.push("- `src/**` → `lead-writer` (main implementation + shared core files)");
  lines.push("- `tests/**`, `e2e/**`, `.agents/reports/**` → `qa-verifier`");
  lines.push("- `.opencode/agents/**`, `.agents/subagents/**`, `.agents/README.md`, `AGENTS.md` → `hr`");
  if (present.includes("docs/")) lines.push("- `docs/**` → assign a dedicated docs writer via `hr` when docs work starts");
  lines.push("- Split `src/**` into non-overlapping specialists as the roster grows; `npm run agents:plan` rejects any ownership overlap.");
  lines.push("", "## Ports & accounts", "", "- Add local ports and non-secret demo/test accounts here. Never store real secrets.");
  lines.push("", "## Domain rules worth remembering", "", "- Add durable constraints, invariants and gotchas here as the project evolves.", "");
  return lines.join("\n");
}

function tsxBinPath(target) {
  return path.join(target, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
}

function detectPackageManager(target) {
  if (fs.existsSync(path.join(target, "pnpm-lock.yaml"))) return "pnpm";
  if (fs.existsSync(path.join(target, "yarn.lock"))) return "yarn";
  if (fs.existsSync(path.join(target, "bun.lock")) || fs.existsSync(path.join(target, "bun.lockb"))) return "bun";
  return "npm";
}

function tsxInstallSpec(pm) {
  if (pm === "pnpm") return { command: "pnpm", args: ["add", "-D", "tsx"] };
  if (pm === "yarn") return { command: "yarn", args: ["add", "-D", "tsx"] };
  if (pm === "bun") return { command: "bun", args: ["add", "-d", "tsx"] };
  return { command: "npm", args: ["install", "--save-dev", "tsx"] };
}

/** Install tsx as a devDependency when missing; never fatal — prints manual next steps instead. */
function installTsx(target, opts, summary, log) {
  const bin = tsxBinPath(target);
  if (fs.existsSync(bin)) {
    log("skip    tsx (already installed)");
    summary.skipped.push("tsx (already installed)");
    return;
  }
  const pkgPath = path.join(target, "package.json");
  if (!fs.existsSync(pkgPath)) {
    log("warn    package.json not found in target — skipping tsx install (non-Node project?)");
    summary.skipped.push("tsx (no package.json)");
    return;
  }
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  } catch (error) {
    log(`warn    package.json is not valid JSON (${error.message}) — skipping tsx install`);
    summary.skipped.push("tsx (invalid package.json)");
    return;
  }
  const deps = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
  if (Object.prototype.hasOwnProperty.call(deps, "tsx")) {
    log("skip    tsx (declared in package.json but node_modules/.bin/tsx is missing; run your package install)");
    summary.skipped.push("tsx (declared, not installed)");
    return;
  }
  if (opts.skipInstall) {
    log("skip    tsx install (--skip-install)");
    summary.skipped.push("tsx (--skip-install)");
    return;
  }
  const pm = detectPackageManager(target);
  const { command, args } = tsxInstallSpec(pm);
  const printable = `${command} ${args.join(" ")}`;
  if (opts.dryRun) {
    log(`[dry-run] would install tsx with: ${printable}`);
    summary.patched.push(`tsx via ${pm}`);
    return;
  }
  log(`install tsx → ${printable}`);
  const result = spawnSync(command, args, { cwd: target, stdio: "inherit", shell: process.platform === "win32" });
  if (result.error || result.status !== 0) {
    const reason = result.error ? result.error.message : `exit ${result.status ?? 1}`;
    log(`warn    tsx install failed (${reason}) — run \`${printable}\` manually, then \`npm run agents:plan\``);
    summary.skipped.push("tsx (install failed)");
    return;
  }
  if (fs.existsSync(bin)) {
    summary.patched.push(`tsx via ${pm}`);
  } else {
    log("warn    tsx install finished but node_modules/.bin/tsx was not found — install dependencies then run `npm run agents:plan`");
    summary.skipped.push("tsx (bin missing after install)");
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  const target = path.resolve(process.cwd(), opts.target ?? ".");
  if (fs.existsSync(target) && !fs.statSync(target).isDirectory()) fail(`target is not a directory: ${target}`);
  if (!fs.existsSync(target)) {
    if (opts.dryRun) console.log(`[dry-run] target does not exist yet: ${target}`);
    else fs.mkdirSync(target, { recursive: true });
  }
  const projectName = (opts.name ?? path.basename(target)).replace(/\s+/g, " ").trim() || "Project";
  const templateDir = resolveTemplateDir();
  if (!templateDir) fail("could not locate starter templates (looked for ../templates/starter and ../template relative to setup.mjs)");

  console.log(`agents-kit setup → ${target}`);
  console.log(`Project: ${projectName}${opts.dryRun ? " (dry-run)" : ""}${opts.force ? " (force)" : ""}`);
  console.log("");

  const summary = { created: [], overwritten: [], skipped: [], patched: [] };
  const log = (line) => console.log(line);

  const writeFileAction = (rel, content) => {
    const dest = path.join(target, rel);
    const exists = fs.existsSync(dest);
    let current = null;
    if (exists) {
      try {
        current = fs.readFileSync(dest, "utf8");
      } catch {
        current = null;
      }
    }
    if (exists && current === content) {
      summary.skipped.push(`${rel} (unchanged)`);
      log(`skip    ${rel} (unchanged)`);
      return;
    }
    if (exists && !opts.force) {
      summary.skipped.push(`${rel} (exists)`);
      log(`skip    ${rel} (exists; use --force to overwrite)`);
      return;
    }
    if (opts.dryRun) {
      log(`[dry-run] would ${exists ? "overwrite" : "create"} ${rel}`);
      (exists ? summary.overwritten : summary.created).push(rel);
      return;
    }
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, "utf8");
    if (exists) {
      summary.overwritten.push(rel);
      log(`overwrite ${rel}`);
    } else {
      summary.created.push(rel);
      log(`create  ${rel}`);
    }
  };

  // 1. Template files (subagents/project.ts + starter agents, tools, memory/state templates,
  //    sanitized .opencode agents + skill, README, AGENTS snippet) with {{PROJECT_NAME}} filled in.
  const templateFiles = walkFiles(templateDir);
  for (const file of templateFiles) {
    if (file.rel === ".agents/subagents/types.ts") continue; // engine copy below is authoritative
    if (file.rel === ".agents/memory/project-profile.md") continue; // generated from target scan below
    const ext = path.extname(file.rel).toLowerCase();
    let content = fs.readFileSync(file.full, "utf8");
    if (TEXT_EXTENSIONS.has(ext) && content.includes(PLACEHOLDER)) {
      const replacement = ext === ".ts" || ext === ".mjs" || ext === ".js" ? escapeForTsString(projectName) : projectName;
      content = content.split(PLACEHOLDER).join(replacement);
    }
    writeFileAction(file.rel, content);
  }

  // 2. Generic engine files copied from this script's directory.
  for (const name of ENGINE_FILES) {
    const source = path.join(HERE, name);
    if (!fs.existsSync(source)) continue;
    writeFileAction(`.agents/subagents/${name}`, fs.readFileSync(source, "utf8"));
  }

  // 3. Project profile generated from scanning the target.
  writeFileAction(".agents/memory/project-profile.md", renderProfile(target, projectName));

  // 4. package.json scripts (only add missing keys; never clobber existing values).
  patchPackageJson(target, opts, summary, log);

  // 5. .gitignore entries (append missing only).
  patchGitignore(target, opts, summary, log);

  // 6. Ensure tsx is installed (needed to run the TypeScript engine/CLI).
  installTsx(target, opts, summary, log);

  console.log("");
  if (opts.dryRun) {
    console.log("Dry run — nothing was written.");
    console.log(`Would create: ${summary.created.length} | overwrite: ${summary.overwritten.length} | skip: ${summary.skipped.length} | patch: ${summary.patched.length}`);
    return;
  }
  console.log("Summary:");
  console.log(`  created:   ${summary.created.length}`);
  console.log(`  overwritten: ${summary.overwritten.length}`);
  console.log(`  skipped:   ${summary.skipped.length}`);
  console.log(`  patched:   ${summary.patched.length}`);
  if (summary.patched.length > 0) console.log(`  patched details: ${summary.patched.join("; ")}`);
  console.log("");

  const tsxBin = tsxBinPath(target);
  if (fs.existsSync(tsxBin)) {
    console.log("Running agents:plan in target...");
    const result = spawnSync(tsxBin, [".agents/subagents/orchestrator.ts"], { cwd: target, encoding: "utf8" });
    if (result.stdout) console.log(result.stdout.trim());
    if (result.stderr) console.error(result.stderr.trim());
    if (result.status === 0) console.log("\nagents:plan: OK");
    else {
      console.error(`\nagents:plan failed (exit ${result.status ?? 1}). Fix project.ts/agent definitions and re-run npm run agents:plan.`);
      process.exitCode = 1;
    }
  } else {
    console.log("Next steps:");
    console.log("  1. Install tsx in the target (e.g. `npm i -D tsx`) or make sure node_modules/.bin/tsx exists.");
    console.log("  2. Run `npm run agents:plan` to validate the roster.");
    console.log("  3. Paste .agents/AGENTS.snippet.md into AGENTS.md (setup never edits AGENTS.md).");
    console.log("  4. Edit .agents/subagents/project.ts + .agents/memory/project-profile.md for your project.");
    console.log("  5. Install OpenCode harness agents/skill if needed: .opencode/agents/**, .opencode/skills/**.");
  }
}

function patchPackageJson(target, opts, summary, log) {
  const pkgPath = path.join(target, "package.json");
  if (!fs.existsSync(pkgPath)) {
    log("warn    package.json not found in target — skipping script patch");
    summary.skipped.push("package.json (missing)");
    return;
  }
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  } catch (error) {
    log(`warn    package.json is not valid JSON (${error.message}) — skipping script patch`);
    summary.skipped.push("package.json (invalid JSON)");
    return;
  }
  const existing = pkg && typeof pkg.scripts === "object" && pkg.scripts !== null && !Array.isArray(pkg.scripts) ? { ...pkg.scripts } : {};
  const scripts = { ...existing };
  const additions = [];
  for (const [key, value] of Object.entries(DESIRED_SCRIPTS)) {
    if (scripts[key] === undefined) {
      scripts[key] = value;
      additions.push(key);
    } else if (scripts[key] !== value) {
      log(`skip    package.json scripts.${key} (existing value differs; left untouched)`);
      summary.skipped.push(`package.json scripts.${key} (existing)`);
    }
  }
  if (additions.length === 0) {
    log("skip    package.json scripts (already present)");
    return;
  }
  const next = { ...pkg, scripts };
  if (opts.dryRun) {
    log(`[dry-run] would patch package.json scripts (+${additions.join(", ")})`);
    summary.patched.push(`package.json (+${additions.join(", ")})`);
    return;
  }
  fs.writeFileSync(pkgPath, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  log(`patch   package.json scripts (+${additions.join(", ")})`);
  summary.patched.push(`package.json (+${additions.join(", ")})`);
}

function patchGitignore(target, opts, summary, log) {
  const ignorePath = path.join(target, ".gitignore");
  const exists = fs.existsSync(ignorePath);
  const current = exists ? fs.readFileSync(ignorePath, "utf8") : "";
  const lines = current.split(/\r?\n/);
  const present = new Set(lines.map((line) => line.trim()));
  const missing = GITIGNORE_ENTRIES.filter((entry) => !present.has(entry));
  if (missing.length === 0) {
    log("skip    .gitignore (entries already present)");
    return;
  }
  const additions = [];
  if (!present.has(GITIGNORE_HEADER)) additions.push(GITIGNORE_HEADER);
  additions.push(...missing);
  if (opts.dryRun) {
    log(`[dry-run] would patch .gitignore (+${missing.length} entries)`);
    summary.patched.push(`.gitignore (+${missing.length} entries)`);
    return;
  }
  let next;
  if (current.length === 0) {
    next = `${additions.join("\n")}\n`;
  } else {
    const trimmed = current.replace(/\n+$/, "");
    next = `${trimmed}\n\n${additions.join("\n")}\n`;
  }
  fs.writeFileSync(ignorePath, next, "utf8");
  log(`patch   .gitignore (+${missing.length} entries)`);
  summary.patched.push(`.gitignore (+${missing.length} entries)`);
}

main();
