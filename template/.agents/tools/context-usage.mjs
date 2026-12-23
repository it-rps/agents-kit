#!/usr/bin/env node
// Agent orchestration — session context usage helper (plain Node ESM, zero npm deps).
//
// Reads context-window usage from the local OpenCode background service via:
//   opencode api get "/api/experimental/session/<sessionID>/context/usage"
// The endpoint is experimental and may change across OpenCode versions; this
// tool degrades gracefully when the CLI or session is unavailable.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const STATUS_FILE = path.join(REPO_ROOT, ".agents", "state", "status.json");

const CURRENT_LABEL = "orchestrator (current)";
const DEFAULT_LABEL = "current";
const WARN_PERCENT = 70;
const WARN_HEADROOM = 20_000;
const WARN_TEXT =
  "⚠ context ใกล้เต็ม: เขียน checkpoint ทันที แล้วแบ่งงานให้ helper / ตัดงานต่อ";
const TIMEOUT_MS = 15_000;

const USAGE = `Usage: npm run agents:context -- [options] [sessionID]

Show context-window usage for an OpenCode session. Queries the local OpenCode
experimental API: /api/experimental/session/<sessionID>/context/usage

Targets:
  (no args)          Current session from $OPENCODE_SESSION_ID
  <sessionID>        A specific session, e.g. ses_d5d8113e9ffe2d83bt2fIG4gpb
  --all, --roster    Every sessionID in .agents/state/status.json (sessions.*)
                     plus the current $OPENCODE_SESSION_ID (deduped, labeled
                     "${CURRENT_LABEL}")

Options:
  --json             Print machine-readable JSON (array of session entries)
  -h, --help         Show this help

Examples:
  npm run agents:context
  npm run agents:context -- ses_d5d8113e9ffe2d83bt2fIG4gpb
  npm run agents:context -- --all
  npm run agents:context -- --all --json
  npm run agents:context -- --json

How to read the numbers:
  estimatedTotal        Estimated tokens currently in the session context
  window.limit          Model context window size
  window.compactionTrigger  estimatedTotal near this value triggers compaction
                        (default ~85% of limit, reserving ~15% buffer)
  window.reserve        Tokens reserved as compaction headroom
  headroom              compactionTrigger - estimatedTotal
  compactionCount       How many times this session has been auto-compacted
  percent               estimatedTotal / window.limit * 100 (1 decimal)

Threshold rule: >= ${WARN_PERCENT}% of limit OR <= ${WARN_HEADROOM.toLocaleString("en-US")} tokens of headroom to the
trigger -> write/update your checkpoint and split remaining work to helpers /
a fresh session. Warnings are informational; exit code stays 0.

Exit codes: 0 when at least one query succeeded (warnings are not errors);
1 on usage error or when every queried session failed.`;

function parseArgs(argv) {
  const opts = { all: false, json: false, help: false, sessionID: undefined };
  for (const arg of argv) {
    if (arg === "--") continue;
    if (arg === "--all" || arg === "--roster") opts.all = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("-")) return { error: `Unknown option: ${arg}` };
    else if (opts.sessionID !== undefined) return { error: `Unexpected extra argument: ${arg}` };
    else opts.sessionID = arg;
  }
  if (opts.all && opts.sessionID !== undefined) {
    return { error: "Cannot combine --all/--roster with a positional sessionID." };
  }
  return opts;
}

function asFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value) {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function parseJsonLoose(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (!trimmed) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
}

function normalizeUsage(data, fallbackSessionID) {
  const record = data && typeof data === "object" && !Array.isArray(data) ? data : {};
  const win =
    record.window && typeof record.window === "object" && !Array.isArray(record.window)
      ? record.window
      : {};
  const modelRaw =
    win.model && typeof win.model === "object" && !Array.isArray(win.model) ? win.model : {};

  const providerID = asString(modelRaw.providerID);
  const modelID = asString(modelRaw.id);
  const variant = asString(modelRaw.variant);
  let model = null;
  if (providerID && modelID) model = `${providerID}/${modelID}${variant ? `#${variant}` : ""}`;
  else if (modelID) model = `${modelID}${variant ? `#${variant}` : ""}`;

  const estimatedTotal = asFiniteNumber(record.estimatedTotal);
  const measured = asFiniteNumber(win.measured);
  const limit = asFiniteNumber(win.limit);
  const compactionTrigger = asFiniteNumber(win.compactionTrigger);
  const reserve = asFiniteNumber(win.reserve);
  const compactionCount = asFiniteNumber(record.compactionCount) ?? 0;
  const compacted = typeof record.compacted === "boolean" ? record.compacted : null;
  const percent =
    estimatedTotal !== null && limit !== null && limit > 0
      ? Math.round((estimatedTotal / limit) * 1000) / 10
      : null;
  const headroomToTrigger =
    estimatedTotal !== null && compactionTrigger !== null
      ? compactionTrigger - estimatedTotal
      : null;

  return {
    sessionID: asString(record.sessionID) ?? fallbackSessionID,
    estimatedTotal,
    measured,
    limit,
    compactionTrigger,
    reserve,
    percent,
    headroomToTrigger,
    compactionCount,
    compacted,
    model,
  };
}

function querySession(sessionID) {
  const endpoint = `/api/experimental/session/${encodeURIComponent(sessionID)}/context/usage`;
  const result = spawnSync("opencode", ["api", "get", endpoint], {
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    stdio: ["ignore", "pipe", "pipe"],
  });

  if (result.error) {
    const code = result.error.code;
    if (code === "ENOENT") return { ok: false, error: "`opencode` CLI not found in PATH" };
    if (code === "ETIMEDOUT") return { ok: false, error: `timed out after ${TIMEOUT_MS}ms` };
    return { ok: false, error: result.error.message || String(code || "spawn failed") };
  }

  const stdout = typeof result.stdout === "string" ? result.stdout : "";
  const stderr = typeof result.stderr === "string" ? result.stderr : "";
  const parsed = parseJsonLoose(stdout);

  if (result.status !== 0) {
    let detail = "";
    if (parsed && typeof parsed === "object") {
      const payload =
        parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data)
          ? parsed.data
          : parsed;
      detail = asString(payload.message) ?? asString(payload._tag) ?? "";
    }
    if (!detail) detail = asString(stdout.slice(0, 200)) ?? asString(stderr.slice(0, 200)) ?? "";
    return { ok: false, error: detail || `opencode exited with status ${result.status ?? "?"}` };
  }

  if (!parsed || typeof parsed !== "object") {
    return { ok: false, error: "unexpected response from opencode (not JSON)" };
  }
  const data =
    parsed.data && typeof parsed.data === "object" && !Array.isArray(parsed.data)
      ? parsed.data
      : parsed;
  return { ok: true, usage: normalizeUsage(data, sessionID) };
}

function readRosterSessions() {
  const entries = [];
  if (!fs.existsSync(STATUS_FILE)) {
    return {
      entries,
      warnings: [`status file not found: ${path.relative(REPO_ROOT, STATUS_FILE)}`],
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(STATUS_FILE, "utf8"));
    const sessions =
      raw && typeof raw === "object" && !Array.isArray(raw) ? raw.sessions : undefined;
    if (sessions && typeof sessions === "object" && !Array.isArray(sessions)) {
      for (const [agentId, record] of Object.entries(sessions)) {
        if (!record || typeof record !== "object" || Array.isArray(record)) continue;
        const sessionID = asString(record.sessionID);
        if (sessionID) entries.push({ label: agentId, agent: agentId, sessionID });
      }
    }
  } catch (error) {
    const message = error && error.message ? error.message : String(error);
    return {
      entries,
      warnings: [`could not read ${path.relative(REPO_ROOT, STATUS_FILE)}: ${message}`],
    };
  }
  return { entries, warnings: [] };
}

function buildEntry(target, result) {
  const base = { agent: target.label, label: target.label, sessionID: target.sessionID };
  if (!result.ok) return { ...base, ok: false, error: result.error };
  const usage = result.usage;
  const warning =
    (usage.percent !== null && usage.percent >= WARN_PERCENT) ||
    (usage.headroomToTrigger !== null && usage.headroomToTrigger <= WARN_HEADROOM);
  return {
    ...base,
    ok: true,
    estimatedTotal: usage.estimatedTotal,
    measured: usage.measured,
    limit: usage.limit,
    compactionTrigger: usage.compactionTrigger,
    reserve: usage.reserve,
    percent: usage.percent,
    headroomToTrigger: usage.headroomToTrigger,
    compactionCount: usage.compactionCount,
    compacted: usage.compacted,
    model: usage.model,
    warning,
  };
}

function fmtInt(value) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.round(value).toLocaleString("en-US")
    : "-";
}

function fmtPercent(value, withSuffix = true) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-";
  return `${value.toFixed(1)}${withSuffix ? "%" : ""}`;
}

function shortenSessionID(sessionID) {
  return sessionID.length <= 16
    ? sessionID
    : `${sessionID.slice(0, 6)}…${sessionID.slice(-8)}`;
}

function renderDetailLine(entry) {
  if (!entry.ok) {
    return `ctx ${entry.label} (${entry.sessionID}): unavailable — ${entry.error}`;
  }
  return [
    `ctx ${entry.label} (${entry.sessionID}):`,
    `${fmtInt(entry.estimatedTotal)}/${fmtInt(entry.limit)} tokens (${fmtPercent(entry.percent)})`,
    `· trigger ${fmtInt(entry.compactionTrigger)}`,
    `· headroom ${fmtInt(entry.headroomToTrigger)}`,
    `· compactions ${fmtInt(entry.compactionCount)}`,
    `· model ${entry.model ?? "-"}`,
  ].join(" ");
}

function renderTable(entries) {
  const header = ["SESSION", "ID", "TOKENS/LIMIT", "%", "HEADROOM", "COMPACT", "STATUS"];
  const rows = entries.map((entry) => {
    const shortId = shortenSessionID(entry.sessionID);
    if (!entry.ok) {
      return [entry.label, shortId, "-", "-", "-", "-", `✗ unreachable: ${entry.error}`];
    }
    return [
      entry.label,
      shortId,
      `${fmtInt(entry.estimatedTotal)}/${fmtInt(entry.limit)}`,
      fmtPercent(entry.percent, false),
      fmtInt(entry.headroomToTrigger),
      fmtInt(entry.compactionCount),
      entry.warning ? "warn" : "ok",
    ];
  });
  const widths = header.map((title, index) =>
    Math.max(title.length, ...rows.map((row) => row[index].length)),
  );
  const formatRow = (row) =>
    row
      .map((cell, index) => (index === row.length - 1 ? cell : cell.padEnd(widths[index])))
      .join("  ");
  const lines = [formatRow(header), ...rows.map(formatRow)];
  const warned = entries.filter((entry) => entry.ok && entry.warning);
  if (warned.length > 0) {
    lines.push("");
    for (const entry of warned) {
      lines.push(WARN_TEXT);
      lines.push(
        `  → ${entry.label} (${entry.sessionID}) ${fmtPercent(entry.percent)} · headroom ${fmtInt(entry.headroomToTrigger)}`,
      );
    }
  }
  return lines.join("\n");
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if ("error" in opts) {
    console.error(`context-usage: ${opts.error}\n`);
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }
  if (opts.help) {
    console.log(USAGE);
    return;
  }

  const currentSessionID = asString(process.env.OPENCODE_SESSION_ID);
  let targets = [];
  let statusWarnings = [];

  if (opts.all) {
    const roster = readRosterSessions();
    statusWarnings = roster.warnings;
    const seen = new Set();
    for (const entry of roster.entries) {
      if (seen.has(entry.sessionID)) continue;
      seen.add(entry.sessionID);
      targets.push({ label: entry.label, sessionID: entry.sessionID });
    }
    if (currentSessionID && !seen.has(currentSessionID)) {
      seen.add(currentSessionID);
      targets.push({ label: CURRENT_LABEL, sessionID: currentSessionID });
    }
  } else if (opts.sessionID) {
    const { entries } = readRosterSessions();
    const match = entries.find((entry) => entry.sessionID === opts.sessionID);
    targets = [{ label: match ? match.agent : "session", sessionID: opts.sessionID }];
  } else if (currentSessionID) {
    targets = [{ label: DEFAULT_LABEL, sessionID: currentSessionID }];
  } else {
    console.error("context-usage: OPENCODE_SESSION_ID is not set in this environment.\n");
    console.error("Pass a sessionID explicitly or use --all to read sessions from status.json.\n");
    console.error(USAGE);
    process.exitCode = 1;
    return;
  }

  if (targets.length === 0) {
    console.error(
      `context-usage: no sessionID found in ${path.relative(REPO_ROOT, STATUS_FILE)} (sessions.*) and OPENCODE_SESSION_ID is not set.`,
    );
    process.exitCode = 1;
    return;
  }

  for (const warning of statusWarnings) {
    console.error(`context-usage: warning: ${warning}`);
  }

  const entries = targets.map((target) => buildEntry(target, querySession(target.sessionID)));
  const succeeded = entries.filter((entry) => entry.ok).length;

  if (opts.json) {
    console.log(JSON.stringify(entries, null, 2));
  } else if (opts.all) {
    console.log(renderTable(entries));
  } else {
    for (const entry of entries) {
      console.log(renderDetailLine(entry));
      if (entry.ok && entry.warning) console.log(WARN_TEXT);
    }
  }

  if (succeeded === 0) {
    console.error(
      `context-usage: all ${entries.length} session ${entries.length === 1 ? "query" : "queries"} failed.`,
    );
    process.exitCode = 1;
    return;
  }
  process.exitCode = 0;
}

try {
  main();
} catch (error) {
  const message = error && error.message ? error.message : String(error);
  console.error(`context-usage: unexpected error: ${message}`);
  process.exitCode = 1;
}
