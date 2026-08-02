import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyD1ExportBackupRecord } from "./backup.mjs";
import { applyMigrationPlan } from "./executor.mjs";
import { classifyMigrationState, createMigrationPlan, loadAndVerifyManifest } from "./planner.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const backupRoot = path.resolve(
  process.env.SCHEDIO_D1_BACKUP_DIR || path.join(root, "backups"),
);
const args = process.argv.slice(2);
const command = args[0] ?? "inspect";
const remote = args.includes("--remote");
const local = args.includes("--local") || !remote;
const restore = args.includes("--restore-rehearsal");
const allowedConfigs = new Set([
  path.join(root, "dist", "server", "wrangler.json"),
  path.join(root, "tests", "wrangler.restore.jsonc"),
]);
const configPath = restore
  ? path.join(root, "tests", "wrangler.restore.jsonc")
  : path.join(root, "dist", "server", "wrangler.json");
if (!allowedConfigs.has(configPath)) throw new Error("Arbitrary Wrangler config paths are forbidden.");

function value(flag) {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

function readWranglerConfig() {
  const source = fs.readFileSync(configPath, "utf8").replace(/^\s*\/\/.*$/gm, "");
  const config = JSON.parse(source);
  const binding = config.d1_databases?.find((entry) => entry.binding === "DB") ?? config.d1_databases?.[0];
  if (!binding) throw new Error("Wrangler config has no D1 binding.");
  if (remote && /^0{8}-0{4}-4?0{3}-8?0{3}-0{12}$/.test(binding.database_id)) {
    throw new Error("Remote migration refuses a placeholder database id.");
  }
  return binding;
}

async function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

async function workerSession() {
  const binding = readWranglerConfig();
  const port = await availablePort();
  const secret = randomBytes(32).toString("hex");
  const wrangler = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
  const worker = path.join(root, "scripts", "migration-epoch", "d1-executor-worker.mjs");
  const persistTo = value("--persist-to") ?? path.join(root, "dist", "server", ".wrangler", "state");
  const childArgs = [
    wrangler, "dev", worker, remote ? "--remote" : "--local",
    "--port", String(port), "--config", configPath,
    "--var", `SCHEDIO_MIGRATION_SESSION:${secret}`,
  ];
  if (local) childArgs.push("--persist-to", path.resolve(persistTo));
  const child = spawn(process.execPath, childArgs, { cwd: root, stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk.toString(); });
  child.stderr.on("data", (chunk) => { output += chunk.toString(); });
  const base = `http://127.0.0.1:${port}`;
  const call = async (pathname, body) => {
    const response = await fetch(`${base}${pathname}`, {
      method: body ? "POST" : "GET",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(`D1 binding executor rejected ${pathname}: ${JSON.stringify(payload)}`);
    return payload;
  };
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try { await call("/health"); break; } catch {
      if (child.exitCode !== null) throw new Error(`D1 binding executor exited.\n${output}`);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (attempt === 119) throw new Error(`D1 binding executor did not become ready.\n${output}`);
  }
  const dbIdentifier = remote
    ? `d1:${binding.database_id}:remote`
    : `d1:${binding.database_name}:local:${path.resolve(persistTo)}`;
  return {
    dbIdentifier,
    adapter: {
      inspect: () => call("/inspect", { dbIdentifier }),
      executeAtomicUnit: (unit) => call("/atomic-unit", { dbIdentifier, unit }),
    },
    close: async () => {
      if (child.exitCode !== null) return;
      await new Promise((resolve) => {
        const timeout = setTimeout(() => {
          if (child.exitCode === null) child.kill("SIGTERM");
          resolve();
        }, 2_000);
        timeout.unref();
        child.once("exit", () => {
          clearTimeout(timeout);
          resolve();
        });
        child.kill("SIGTERM");
      });
    },
  };
}

function planFile() {
  const name = restore ? "d1-restore.json" : remote ? "d1-remote.json" : "d1-local.json";
  return path.join(root, ".schedio-migration-plans", name);
}

function backupFor(snapshot, state, now) {
  const backupPath = value("--backup-record") ?? process.env.SCHEDIO_D1_BACKUP_RECORD;
  if (backupPath) {
    return verifyD1ExportBackupRecord(
      JSON.parse(fs.readFileSync(path.resolve(backupPath), "utf8")),
      { dbIdentifier: snapshot.dbIdentifier, backupRoot, now },
    );
  }
  if (!local || !args.includes("--ephemeral-empty-approved") || state.kind !== "empty") {
    throw new Error("An exact D1 export backup record is required.");
  }
  const issuedAt = new Date(now);
  return {
    contractVersion: "schedio-ephemeral-empty-backup-v1",
    sourceDbIdentifier: snapshot.dbIdentifier,
    targetDbIdentifier: snapshot.dbIdentifier,
    sha256: "0".repeat(64),
    bytes: 0,
    createdAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + 60 * 60 * 1_000).toISOString(),
  };
}

function persistPlan(plan) {
  fs.mkdirSync(path.dirname(planFile()), { recursive: true });
  fs.writeFileSync(planFile(), `${JSON.stringify(plan, null, 2)}\n`, "utf8");
}

const session = await workerSession();
try {
  const manifest = loadAndVerifyManifest();
  const snapshot = await session.adapter.inspect();
  const state = classifyMigrationState(snapshot, manifest);
  if (command === "inspect") {
    process.stdout.write(`${JSON.stringify(state, null, 2)}\n`);
  } else if (command === "plan" || command === "migrate") {
    const issuedAt = new Date().toISOString();
    const backup = backupFor(snapshot, state, issuedAt);
    const plan = createMigrationPlan(snapshot, manifest, {
      backup,
      issuedAt,
      expiresAt: new Date(Date.now() + 30 * 60 * 1_000).toISOString(),
    });
    persistPlan(plan);
    if (command === "plan") process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    else {
      if (!local || !args.includes("--ephemeral-empty-approved")) {
        throw new Error("Automatic plan approval is restricted to explicit local ephemeral-empty databases.");
      }
      const result = await applyMigrationPlan({
        adapter: session.adapter,
        manifest,
        plan,
        approvePlan: plan.planDigest,
        backup,
      });
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    }
  } else if (command === "apply") {
    const plan = JSON.parse(fs.readFileSync(planFile(), "utf8"));
    const applyAt = new Date().toISOString();
    const backup = backupFor(snapshot, classifyMigrationState(snapshot, manifest), applyAt);
    const result = await applyMigrationPlan({
      adapter: session.adapter,
      manifest,
      plan,
      approvePlan: value("--approve-plan"),
      backup,
      resume: args.includes("--resume"),
      now: applyAt,
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    throw new Error("Usage: d1-cli.mjs <inspect|plan|apply|migrate> <--local|--remote> [fixed gates]");
  }
} finally {
  await session.close();
}
